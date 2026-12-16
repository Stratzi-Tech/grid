"""Per-project ticket permissions: create, edit (due date), move, delete.

Rules (always enforced):
- Global admin: everything, and manages member access in every project.
- Project admin: create, move and delete. Edit, and managing member access, only
  when the project's `member_access_enabled` toggle (set by a global admin) is on.
- Member / viewer: create always. Edit, move and delete come from the member's
  `ticket_access` on their `project_members` row, defaulting to MEMBER_DEFAULTS.

"Move" is changing a ticket's status. "Edit" is changing the due date; every other
ticket field stays open to anyone with project access, as before access control.
"""

from datetime import datetime, timezone
from typing import Iterable, Optional

from fastapi import HTTPException, status
from motor.motor_asyncio import AsyncIOMotorDatabase

ACTIONS = ("edit", "move", "delete")
# Members start with full ticket access; admins turn actions off per member.
# Only keys missing from a stored ticket_access fall back to these, so access an
# admin already turned off stays off.
MEMBER_DEFAULTS = {"edit": True, "move": True, "delete": True}

# Fields whose change counts as a move.
MOVE_FIELDS = frozenset({"status_id"})
# Fields whose change counts as an edit. Other fields need no ticket permission.
EDIT_FIELDS = frozenset({"due_date"})

DENIED = {
    "edit": "You don't have permission to change the due date in this project",
    "move": "You don't have permission to move tickets in this project",
    "delete": "You don't have permission to delete tickets in this project",
}


def _active_member_query(project_id: int, email: Optional[str], user_id: Optional[int]) -> dict:
    ors: list = []
    if email:
        ors.append({"user_email": email})
    if user_id is not None:
        ors.append({"user_id": user_id})
    return {
        "project_id": project_id,
        "$or": ors,
        "$and": [{"$or": [{"active": True}, {"active": {"$exists": False}}]}],
    }


def member_ticket_access(member: Optional[dict]) -> dict:
    """A member row's stored overrides merged over the defaults."""
    stored = (member or {}).get("ticket_access") or {}
    return {a: bool(stored.get(a, MEMBER_DEFAULTS[a])) for a in ACTIONS}


def permissions_for(
    is_global_admin: bool,
    project_role: Optional[str],
    enabled: bool,
    member: Optional[dict] = None,
) -> dict:
    """Pure rule table. `project_role` is None when the user is not an active member.

    Keys: create, edit, move, delete, manage_access, access_enabled.
    """
    if is_global_admin:
        return {"create": True, "edit": True, "move": True, "delete": True,
                "manage_access": True, "access_enabled": enabled}
    if project_role is None:
        return {"create": False, "edit": False, "move": False, "delete": False,
                "manage_access": False, "access_enabled": enabled}
    if project_role == "admin":
        return {"create": True, "edit": enabled, "move": True, "delete": True,
                "manage_access": enabled, "access_enabled": enabled}
    return {"create": True, **member_ticket_access(member),
            "manage_access": False, "access_enabled": enabled}


async def get_ticket_permissions(
    db: AsyncIOMotorDatabase,
    project_id: int,
    user_id: Optional[int],
    email: Optional[str],
    role: str,
) -> dict:
    """The user's effective permissions on this project's tickets (see permissions_for)."""
    project = await db["projects"].find_one(
        {"project_number": project_id}, {"member_access_enabled": 1}
    )
    enabled = bool(project and project.get("member_access_enabled"))
    if role == "admin":
        return permissions_for(True, None, enabled)
    if not email and user_id is None:
        return permissions_for(False, None, enabled)

    rows = await db["project_members"].find(
        _active_member_query(project_id, email, user_id)
    ).to_list(length=None)
    if not rows:
        return permissions_for(False, None, enabled)
    # "admin" on any row wins, so a duplicate membership row can't downgrade access.
    if any(r.get("role") == "admin" for r in rows):
        return permissions_for(False, "admin", enabled)
    return permissions_for(False, rows[0].get("role") or "member", enabled, rows[0])


async def require_ticket_permission(
    db: AsyncIOMotorDatabase,
    project_id: int,
    user,
    actions: Iterable[str],
) -> None:
    """403 unless `user` (a CurrentUser) holds every action in `actions`."""
    wanted = [a for a in actions if a in ACTIONS]
    if not wanted:
        return
    perms = await get_ticket_permissions(db, project_id, user.id, user.email, user.role)
    for action in ("edit", "move", "delete"):
        if action in wanted and not perms[action]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=DENIED[action])


def _norm(value):
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(timezone.utc).replace(tzinfo=None)
        return value
    if value in (None, "", []):
        return None
    if isinstance(value, list):
        # Same labels in another order are not a change.
        return sorted(value, key=str)
    return value


def changed_actions(ticket: dict, changes: dict) -> set:
    """Which actions a set of requested field values needs against the stored ticket.

    Only fields whose value actually differs count, so a client that re-sends
    unchanged fields alongside a status change still only needs "move".
    """
    needed: set = set()
    for field, value in changes.items():
        if _norm(ticket.get(field)) == _norm(value):
            continue
        if field in MOVE_FIELDS:
            needed.add("move")
        elif field in EDIT_FIELDS:
            needed.add("edit")
    return needed
