"""Modules inside one stage.

Every global module is in every stage by default; a stage can take one out and put
it back. A stage can also have modules of its own. Each carries a status for the
stage's team and its own due date, and only people assigned to that team (or an
admin) may change them.
"""

import re
from datetime import datetime, timezone
from typing import Annotated, Dict, List, Optional, Tuple

from fastapi import Depends, HTTPException, Query, status
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from ...core.security import CurrentUser, get_current_user
from ...db.mongo import get_mongo_db
from ...db.queries import NOT_ARCHIVED
from ...schemas.lifecycle import (
    RemovedStageModule,
    StageModuleIn,
    StageModuleOut,
    StageModulesOut,
    StageModuleTicketIn,
    StageModuleTicketOut,
    StageModuleUpdate,
    normalize_team,
)
from ...services.project_lifecycle import MODULES, STAGE_MODULES, get_or_create, record_event, sync_stage_states
from ...services.standup_time import ist_today
from ...services.status_category import categorize_status

from ._shared import *  # noqa: F401,F403
from ._shared import (
    _as_date,
    _next_number,
    _now,
    _project,
    _stage_or_404,
    _text,
    _to_datetime,
    can_edit_team_modules,
    stage_team,
)

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def _when(value) -> datetime:
    if not isinstance(value, datetime):
        return _EPOCH
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def _stages(db: AsyncIOMotorDatabase, project_id: int) -> List[dict]:
    lifecycle = await get_or_create(db, project_id)
    return sorted(lifecycle.get("stages") or [], key=lambda item: item.get("position", 0))


TICKET_FIELDS = {"_id": 0, "ticket_number": 1, "key": 1, "title": 1, "status_id": 1}


async def _statuses(db: AsyncIOMotorDatabase, project_id: int) -> Dict[int, str]:
    return {
        row["status_number"]: row.get("name") or ""
        async for row in db["ticket_statuses"].find({"project_id": project_id}, {"_id": 0, "status_number": 1, "name": 1})
    }


def _ticket_out(ticket: dict, statuses: Dict[int, str]) -> StageModuleTicketOut:
    name = statuses.get(ticket.get("status_id"), "")
    category = categorize_status(name)
    return StageModuleTicketOut(
        id=ticket["ticket_number"],
        key=ticket.get("key") or f"#{ticket['ticket_number']}",
        title=ticket.get("title") or "",
        status=name or "Unknown",
        category=category,
        done=category == "done",
    )


async def _listing(db: AsyncIOMotorDatabase, project_id: int, stage_key: str, user: CurrentUser) -> StageModulesOut:
    # Every change to a module comes back through here, so this is where the stages
    # follow it: a stage's state is read off its modules, and the change is credited to who made it.
    await sync_stage_states(db, project_id, user.email)
    stages = await _stages(db, project_id)
    stage = next((item for item in stages if item["key"] == stage_key), None)
    label = stage_team(stage) if stage else None
    today = ist_today()

    rows = await db[STAGE_MODULES].find({"project_id": project_id, "stage_key": stage_key}).to_list(length=None)
    by_global = {row["global_module_id"]: row for row in rows if row.get("global_module_id") is not None}
    globals_ = await db[MODULES].find({"project_id": project_id}).to_list(length=None)

    items: List[Tuple[datetime, StageModuleOut]] = []
    removed: List[RemovedStageModule] = []

    # Every linked ticket in this stage, in one query. One that was archived or deleted
    # since it was linked simply does not come back.
    wanted = sorted({int(number) for row in rows for number in (row.get("ticket_ids") or [])})
    found: Dict[int, StageModuleTicketOut] = {}
    if wanted:
        statuses = await _statuses(db, project_id)
        async for ticket in db["tickets"].find(
            {"project_id": project_id, "ticket_number": {"$in": wanted}, **NOT_ARCHIVED}, TICKET_FIELDS,
        ):
            found[ticket["ticket_number"]] = _ticket_out(ticket, statuses)

    def build(ref: str, number: int, name: str, glob: Optional[int], row: Optional[dict], created: Optional[datetime] = None) -> StageModuleOut:
        value = (row or {}).get("status") or "not_started"
        due = _as_date((row or {}).get("deadline"))
        linked = [found[number] for number in ((row or {}).get("ticket_ids") or []) if number in found]
        return StageModuleOut(
            ref=ref, id=number, stage_key=stage_key, name=name,
            global_module_id=glob, is_local=glob is None, team=label,
            status=value, deadline=due, is_overdue=bool(due and due < today and value != "done"),
            created_at=created, tickets=linked,
        )

    for module in globals_:
        row = by_global.get(module["module_number"])
        name = module.get("name") or ""
        if row and row.get("excluded"):
            removed.append(RemovedStageModule(global_module_id=module["module_number"], name=name))
            continue
        created = module.get("created_at")
        items.append((_when(created), build(f"g{module['module_number']}", module["module_number"], name, module["module_number"], row, _when(created) if created else None)))

    for row in rows:
        if row.get("global_module_id") is None:
            created = row.get("created_at")
            items.append((_when(created), build(f"l{row['stage_module_number']}", row["stage_module_number"], row.get("name") or "", None, row, _when(created) if created else None)))

    # Newest first, so something added later shows at the top rather than under the pile.
    items.sort(key=lambda pair: pair[0], reverse=True)
    allowed = bool(stage) and await can_edit_team_modules(db, project_id, stages, stage, user)
    return StageModulesOut(stage_key=stage_key, team=label, can_edit=allowed, modules=[item for _, item in items], removed=removed)


async def _require_team(db: AsyncIOMotorDatabase, project_id: int, stage: dict, user: CurrentUser) -> None:
    stages = await _stages(db, project_id)
    if not await can_edit_team_modules(db, project_id, stages, stage, user):
        team = normalize_team(stage.get("team"))
        detail = (
            f"Only people assigned to the {team} team can change its modules."
            if team else "This stage has no team, so only an admin can change its modules."
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


async def _row_for(db: AsyncIOMotorDatabase, project_id: int, stage_key: str, ref: str) -> Tuple[Optional[dict], Optional[dict]]:
    """(global module or None, the row holding its progress here or None) for a module ref."""
    kind, digits = ref[:1], ref[1:]
    if kind not in ("g", "l") or not digits.isdigit():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")
    number = int(digits)
    if kind == "g":
        glob = await db[MODULES].find_one({"project_id": project_id, "module_number": number})
        if not glob:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")
        row = await db[STAGE_MODULES].find_one({"project_id": project_id, "stage_key": stage_key, "global_module_id": number})
        return glob, row
    row = await db[STAGE_MODULES].find_one(
        {"project_id": project_id, "stage_key": stage_key, "stage_module_number": number, "global_module_id": None},
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")
    return None, row


async def _ensure_row(db: AsyncIOMotorDatabase, project_id: int, stage_key: str, glob: dict, user: CurrentUser) -> dict:
    """The row that holds a global module's progress in this stage, made when first needed."""
    where = {"project_id": project_id, "stage_key": stage_key, "global_module_id": glob["module_number"]}
    row = await db[STAGE_MODULES].find_one(where)
    if row:
        return row
    doc = {
        "stage_module_number": await _next_number(db, f"stage_modules_{project_id}"),
        **where,
        "name": glob.get("name"),
        "status": "not_started",
        "excluded": False,
        "created_by": user.email,
        "created_at": _now(),
        "updated_at": _now(),
    }
    try:
        await db[STAGE_MODULES].insert_one(doc)
    except DuplicateKeyError:
        # Two requests raced to create it: the other one's row is the row.
        return await db[STAGE_MODULES].find_one(where)
    return doc


@router.get("/{project_id}/lifecycle/stages/{stage_key}/modules", response_model=StageModulesOut)
async def list_stage_modules(
    project_id: int,
    stage_key: str,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    await _project(db, project_id, current_user)
    await _stage_or_404(db, project_id, stage_key, current_user.email)
    return await _listing(db, project_id, stage_key, current_user)


@router.post("/{project_id}/lifecycle/stages/{stage_key}/modules", response_model=StageModulesOut, status_code=status.HTTP_201_CREATED)
async def add_stage_module(
    project_id: int,
    stage_key: str,
    payload: StageModuleIn,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Create a module that lives only in this stage, or put back a global one the stage took out."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    await _require_team(db, project_id, stage, current_user)

    if payload.global_module_id is not None:
        glob = await db[MODULES].find_one({"project_id": project_id, "module_number": payload.global_module_id})
        if not glob:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Global module not found")
        row = await db[STAGE_MODULES].find_one(
            {"project_id": project_id, "stage_key": stage_key, "global_module_id": payload.global_module_id},
        )
        if not (row and row.get("excluded")):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="That module is already in this stage")
        await db[STAGE_MODULES].update_one({"_id": row["_id"]}, {"$set": {"excluded": False, "updated_at": _now()}})
        name = glob.get("name") or ""
    else:
        name = (payload.name or "").strip()
        if not name:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Name the module.")
        await db[STAGE_MODULES].insert_one({
            "stage_module_number": await _next_number(db, f"stage_modules_{project_id}"),
            "project_id": project_id,
            "stage_key": stage_key,
            "global_module_id": None,
            "name": name,
            "status": "not_started",
            "created_by": current_user.email,
            "created_at": _now(),
            "updated_at": _now(),
        })

    await record_event(
        db, project_id, action="stage_module_added", actor=current_user.email,
        stage_key=stage_key, stage_name=stage["name"], new_value=name,
    )
    return await _listing(db, project_id, stage_key, current_user)


@router.patch("/{project_id}/lifecycle/stages/{stage_key}/modules/{ref}", response_model=StageModulesOut)
async def update_stage_module(
    project_id: int,
    stage_key: str,
    ref: str,
    payload: StageModuleUpdate,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Change a module's status or due date in this stage; a stage's own module can also be renamed."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    await _require_team(db, project_id, stage, current_user)

    glob, row = await _row_for(db, project_id, stage_key, ref)
    if glob is not None:
        row = await _ensure_row(db, project_id, stage_key, glob, current_user)
        if row.get("excluded"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")
    shown_name = (glob.get("name") if glob else row.get("name")) or ""

    changes: Dict[str, object] = {}
    events: List[tuple] = []
    new_name = (payload.name or "").strip()
    if glob is None and new_name and new_name != row.get("name"):
        changes["name"] = new_name
        events.append(("name", row.get("name"), new_name))
    if payload.status is not None and payload.status != (row.get("status") or "not_started"):
        changes["status"] = payload.status
        events.append(("status", row.get("status") or "not_started", payload.status))
    if "deadline" in payload.clear:
        if row.get("deadline") is not None:
            changes["deadline"] = None
            events.append(("deadline", _text(row.get("deadline")), None))
    elif payload.deadline is not None and _as_date(row.get("deadline")) != payload.deadline:
        changes["deadline"] = _to_datetime(payload.deadline)
        events.append(("deadline", _text(row.get("deadline")), _text(payload.deadline)))

    if changes:
        changes["updated_at"] = _now()
        await db[STAGE_MODULES].update_one({"_id": row["_id"]}, {"$set": changes})
        for field, old_value, new_value in events:
            await record_event(
                db, project_id, action="stage_module_updated", actor=current_user.email,
                stage_key=stage_key, stage_name=stage["name"], field=field,
                old_value=old_value, new_value=new_value, note=shown_name,
            )
    return await _listing(db, project_id, stage_key, current_user)


@router.delete("/{project_id}/lifecycle/stages/{stage_key}/modules/{ref}", response_model=StageModulesOut)
async def remove_stage_module(
    project_id: int,
    stage_key: str,
    ref: str,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Take a module out of this stage. A global one can be put back; a stage's own is deleted."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    await _require_team(db, project_id, stage, current_user)

    glob, row = await _row_for(db, project_id, stage_key, ref)
    if glob is not None:
        row = await _ensure_row(db, project_id, stage_key, glob, current_user)
        if row.get("excluded"):
            return await _listing(db, project_id, stage_key, current_user)
        # Progress recorded here goes with it: putting it back starts clean.
        await db[STAGE_MODULES].update_one(
            {"_id": row["_id"]},
            {"$set": {"excluded": True, "status": "not_started", "deadline": None, "ticket_ids": [], "updated_at": _now()}},
        )
        name = glob.get("name")
    else:
        await db[STAGE_MODULES].delete_one({"_id": row["_id"]})
        name = row.get("name")

    await record_event(
        db, project_id, action="stage_module_removed", actor=current_user.email,
        stage_key=stage_key, stage_name=stage["name"], old_value=name,
    )
    return await _listing(db, project_id, stage_key, current_user)


@router.get("/{project_id}/lifecycle/tickets", response_model=List[StageModuleTicketOut])
async def search_tickets_to_link(
    project_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    q: Annotated[str, Query(max_length=120)] = "",
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
):
    """Tickets on this project, for choosing which to link to a module."""
    await _project(db, project_id, current_user)
    where: Dict[str, object] = {"project_id": project_id, **NOT_ARCHIVED}
    term = q.strip()
    if term:
        # Escaped: a search box is not a place to accept a regular expression.
        pattern = {"$regex": re.escape(term), "$options": "i"}
        where["$or"] = [{"title": pattern}, {"key": pattern}]
    tickets = await db["tickets"].find(where, TICKET_FIELDS).sort("ticket_number", -1).to_list(length=limit)
    statuses = await _statuses(db, project_id)
    return [_ticket_out(ticket, statuses) for ticket in tickets]


async def _live_row(db: AsyncIOMotorDatabase, project_id: int, stage_key: str, ref: str, user: CurrentUser) -> Tuple[dict, str]:
    """(the row that holds this module's links in the stage, the module's name); 404 if the stage took it out."""
    glob, row = await _row_for(db, project_id, stage_key, ref)
    if glob is not None:
        row = await _ensure_row(db, project_id, stage_key, glob, user)
        if row.get("excluded"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")
    return row, ((glob.get("name") if glob else row.get("name")) or "")


@router.post("/{project_id}/lifecycle/stages/{stage_key}/modules/{ref}/tickets", response_model=StageModulesOut, status_code=status.HTTP_201_CREATED)
async def link_ticket_to_module(
    project_id: int,
    stage_key: str,
    ref: str,
    payload: StageModuleTicketIn,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Link a ticket to this module in this stage. Linking twice does nothing."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    await _require_team(db, project_id, stage, current_user)
    row, module_name = await _live_row(db, project_id, stage_key, ref, current_user)

    ticket = await db["tickets"].find_one(
        {"project_id": project_id, "ticket_number": payload.ticket_id, **NOT_ARCHIVED}, {"_id": 0, "ticket_number": 1, "key": 1},
    )
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="That ticket is not on this project")

    if payload.ticket_id not in (row.get("ticket_ids") or []):
        await db[STAGE_MODULES].update_one(
            {"_id": row["_id"]}, {"$addToSet": {"ticket_ids": payload.ticket_id}, "$set": {"updated_at": _now()}},
        )
        await record_event(
            db, project_id, action="stage_module_ticket_added", actor=current_user.email,
            stage_key=stage_key, stage_name=stage["name"], new_value=ticket.get("key"), note=module_name,
        )
    return await _listing(db, project_id, stage_key, current_user)


@router.delete("/{project_id}/lifecycle/stages/{stage_key}/modules/{ref}/tickets/{ticket_id}", response_model=StageModulesOut)
async def unlink_ticket_from_module(
    project_id: int,
    stage_key: str,
    ref: str,
    ticket_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Take a ticket off this module in this stage. The ticket itself is untouched."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    await _require_team(db, project_id, stage, current_user)
    row, module_name = await _live_row(db, project_id, stage_key, ref, current_user)

    if ticket_id in (row.get("ticket_ids") or []):
        await db[STAGE_MODULES].update_one(
            {"_id": row["_id"]}, {"$pull": {"ticket_ids": ticket_id}, "$set": {"updated_at": _now()}},
        )
        ticket = await db["tickets"].find_one({"project_id": project_id, "ticket_number": ticket_id}, {"_id": 0, "key": 1})
        await record_event(
            db, project_id, action="stage_module_ticket_removed", actor=current_user.email,
            stage_key=stage_key, stage_name=stage["name"], old_value=(ticket or {}).get("key") or f"#{ticket_id}", note=module_name,
        )
    return await _listing(db, project_id, stage_key, current_user)
