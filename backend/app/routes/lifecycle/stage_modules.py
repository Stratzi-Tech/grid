"""Modules inside one stage: imported from the global list or local to the stage.

Each carries the teams working on it and how far each team has got, so a module
added by Product and Design shows one line of progress per team.
"""

from typing import Annotated, Dict, List, Optional

from fastapi import Depends, HTTPException, status
from motor.motor_asyncio import AsyncIOMotorDatabase

from ...core.security import CurrentUser, get_current_user
from ...db.mongo import get_mongo_db
from ...schemas.lifecycle import (
    StageModuleIn,
    StageModuleOut,
    StageModulesOut,
    StageModuleTeamOut,
    StageModuleUpdate,
)
from ...services.project_lifecycle import MODULES, STAGE_MODULES, get_or_create, record_event

from ._shared import *  # noqa: F401,F403
from ._shared import _as_date, _next_number, _now, _project, _stage_or_404, _text, _to_datetime, stage_team
from ...services.standup_time import ist_today


async def _listing(db: AsyncIOMotorDatabase, project_id: int, stage_key: str) -> StageModulesOut:
    lifecycle = await get_or_create(db, project_id)
    stage = next((item for item in lifecycle.get("stages") or [] if item["key"] == stage_key), None)
    team = stage_team(stage) if stage else None
    rows = await db[STAGE_MODULES].find({"project_id": project_id, "stage_key": stage_key}).sort("stage_module_number", -1).to_list(length=None)
    globals_ = {
        row["module_number"]: row
        async for row in db[MODULES].find({"project_id": project_id}, {"_id": 0, "module_number": 1, "name": 1, "deadline": 1})
    }
    today = ist_today()

    out = []
    for row in rows:
        glob = row.get("global_module_id")
        linked = globals_.get(glob) if glob is not None else None
        status_value = row.get("status") or "not_started"
        due = _as_date(linked.get("deadline") if linked else row.get("deadline"))
        out.append(StageModuleOut(
            id=row["stage_module_number"],
            stage_key=stage_key,
            # An imported module follows the global name, so a rename shows up here too.
            name=(linked.get("name") if linked else None) or row.get("name") or "",
            global_module_id=glob,
            is_local=glob is None,
            team=team,
            status=status_value,
            deadline=due,
            is_overdue=bool(due and due < today and status_value != "done"),
            teams=[StageModuleTeamOut(team=team, status=status_value)] if team else [],
        ))
    return StageModulesOut(stage_key=stage_key, modules=out)


@router.get("/{project_id}/lifecycle/stages/{stage_key}/modules", response_model=StageModulesOut)
async def list_stage_modules(
    project_id: int,
    stage_key: str,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    await _project(db, project_id, current_user)
    await _stage_or_404(db, project_id, stage_key, current_user.email)
    return await _listing(db, project_id, stage_key)


@router.post("/{project_id}/lifecycle/stages/{stage_key}/modules", response_model=StageModulesOut, status_code=status.HTTP_201_CREATED)
async def add_stage_module(
    project_id: int,
    stage_key: str,
    payload: StageModuleIn,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Import a global module into the stage, or create one that lives only here."""
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)

    name: Optional[str] = (payload.name or "").strip() or None
    if payload.global_module_id is not None:
        glob = await db[MODULES].find_one({"project_id": project_id, "module_number": payload.global_module_id})
        if not glob:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Global module not found")
        if await db[STAGE_MODULES].find_one({"project_id": project_id, "stage_key": stage_key, "global_module_id": payload.global_module_id}):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="That module is already in this stage")
        name = glob.get("name") or ""
    elif not name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Name the module, or pick a global one.")

    await db[STAGE_MODULES].insert_one({
        "stage_module_number": await _next_number(db, f"stage_modules_{project_id}"),
        "project_id": project_id,
        "stage_key": stage_key,
        "global_module_id": payload.global_module_id,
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
    return await _listing(db, project_id, stage_key)


@router.patch("/{project_id}/lifecycle/stages/{stage_key}/modules/{module_id}", response_model=StageModulesOut)
async def update_stage_module(
    project_id: int,
    stage_key: str,
    module_id: int,
    payload: StageModuleUpdate,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    where = {"project_id": project_id, "stage_key": stage_key, "stage_module_number": module_id}
    row = await db[STAGE_MODULES].find_one(where)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Module not found")

    changes: Dict[str, object] = {}

    events: List[tuple] = []
    new_name = (payload.name or "").strip()
    if new_name and row.get("global_module_id") is None and new_name != row.get("name"):
        changes["name"] = new_name
        events.append(("name", row.get("name"), new_name))
    if payload.status is not None and payload.status != (row.get("status") or "not_started"):
        changes["status"] = payload.status
        events.append(("status", row.get("status") or "not_started", payload.status))
    if row.get("global_module_id") is None:
        if "deadline" in payload.clear:
            if row.get("deadline") is not None:
                changes["deadline"] = None
                events.append(("deadline", _text(row.get("deadline")), None))
        elif payload.deadline is not None and _as_date(row.get("deadline")) != payload.deadline:
            changes["deadline"] = _to_datetime(payload.deadline)
            events.append(("deadline", _text(row.get("deadline")), _text(payload.deadline)))

    if changes:
        changes["updated_at"] = _now()
        await db[STAGE_MODULES].update_one(where, {"$set": changes})
        for field, old_value, new_value in events:
            await record_event(
                db, project_id, action="stage_module_updated", actor=current_user.email,
                stage_key=stage_key, stage_name=stage["name"], field=field,
                old_value=old_value, new_value=new_value, note=row.get("name"),
            )
    return await _listing(db, project_id, stage_key)


@router.delete("/{project_id}/lifecycle/stages/{stage_key}/modules/{module_id}", response_model=StageModulesOut)
async def remove_stage_module(
    project_id: int,
    stage_key: str,
    module_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    await _project(db, project_id, current_user)
    stage = await _stage_or_404(db, project_id, stage_key, current_user.email)
    removed = await db[STAGE_MODULES].find_one_and_delete({"project_id": project_id, "stage_key": stage_key, "stage_module_number": module_id})
    if removed:
        await record_event(
            db, project_id, action="stage_module_removed", actor=current_user.email,
            stage_key=stage_key, stage_name=stage["name"], old_value=removed.get("name"),
        )
    return await _listing(db, project_id, stage_key)
