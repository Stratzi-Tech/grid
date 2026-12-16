"""Ticket permissions: create / edit (due date) / move / delete per role, toggle and grant.

Rules under test (core/ticket_access.py):
- Global admin: everything, manages access everywhere.
- Project admin: create, move, delete; edit and manage access only with the toggle on.
- Member / viewer: create; edit, move, delete from their grant (default: all on).
- Non-member: nothing.
"Edit" covers only the due date; other ticket fields are open to everyone on the project.
"""

import itertools
from datetime import datetime, timedelta, timezone

import pytest

from app.core.security import CurrentUser
from app.core.ticket_access import MEMBER_DEFAULTS, changed_actions, permissions_for

pytestmark = pytest.mark.anyio

PROJECT = 1
BACKLOG, IN_PROGRESS = 101, 102

GLOBAL = CurrentUser(user_id=1, email="admin@example.com", name="Admin", role="admin")
PADMIN = CurrentUser(user_id=2, email="padmin@example.com", name="Pat Admin", role="user")
MEMBER = CurrentUser(user_id=3, email="member@example.com", name="Mo Member", role="user")
VIEWER = CurrentUser(user_id=4, email="viewer@example.com", name="Vi Viewer", role="user")
OUTSIDER = CurrentUser(user_id=5, email="out@example.com", name="Oz Outsider", role="user")


# ---------------------------------------------------------------- pure rule table

GRANTS = [dict(zip(("edit", "move", "delete"), bits)) for bits in itertools.product([False, True], repeat=3)]


@pytest.mark.parametrize("enabled", [False, True])
def test_global_admin_has_everything(enabled):
    p = permissions_for(True, None, enabled)
    assert all(p[a] for a in ("create", "edit", "move", "delete", "manage_access"))


@pytest.mark.parametrize("enabled", [False, True])
@pytest.mark.parametrize("grant", GRANTS)
def test_project_admin_ignores_grants_and_follows_toggle(enabled, grant):
    p = permissions_for(False, "admin", enabled, {"ticket_access": grant})
    assert p["create"] and p["move"] and p["delete"]
    assert p["edit"] is enabled
    assert p["manage_access"] is enabled


@pytest.mark.parametrize("role", ["member", "viewer"])
@pytest.mark.parametrize("enabled", [False, True])
@pytest.mark.parametrize("grant", GRANTS)
def test_member_follows_own_grant_regardless_of_toggle(role, enabled, grant):
    p = permissions_for(False, role, enabled, {"ticket_access": grant})
    assert p["create"] is True
    assert {a: p[a] for a in ("edit", "move", "delete")} == grant
    assert p["manage_access"] is False


@pytest.mark.parametrize("role", ["member", "viewer"])
def test_member_defaults_are_full_access(role):
    p = permissions_for(False, role, True, {})
    assert {a: p[a] for a in ("edit", "move", "delete")} == MEMBER_DEFAULTS == {"edit": True, "move": True, "delete": True}


def test_partial_grant_keeps_other_defaults():
    # An action an admin turned off stays off; the rest fall back to the defaults.
    p = permissions_for(False, "member", False, {"ticket_access": {"delete": False}})
    assert (p["edit"], p["move"], p["delete"]) == (True, True, False)


@pytest.mark.parametrize("enabled", [False, True])
def test_non_member_has_nothing(enabled):
    p = permissions_for(False, None, enabled)
    assert not any(p[a] for a in ("create", "edit", "move", "delete", "manage_access"))


def test_changed_actions_only_counts_real_changes():
    ticket = {"status_id": BACKLOG, "priority": "medium", "title": "A", "labels": [],
              "due_date": datetime(2027, 1, 1)}
    assert changed_actions(ticket, {"status_id": BACKLOG, "priority": "medium", "title": "A"}) == set()
    assert changed_actions(ticket, {"status_id": IN_PROGRESS, "title": "A"}) == {"move"}
    # Only the due date needs "edit"; other fields are open.
    assert changed_actions(ticket, {"priority": "high", "title": "B"}) == set()
    assert changed_actions(ticket, {"status_id": IN_PROGRESS, "priority": "high"}) == {"move"}
    assert changed_actions(ticket, {"status_id": IN_PROGRESS, "due_date": datetime(2027, 2, 1)}) == {"move", "edit"}
    # Empty list vs missing and tz-aware vs naive of the same instant are not changes.
    assert changed_actions(ticket, {"labels": None}) == set()
    assert changed_actions(ticket, {"due_date": datetime(2027, 1, 1, tzinfo=timezone.utc)}) == set()
    assert changed_actions(ticket, {"due_date": datetime(2027, 1, 2)}) == {"edit"}


# ---------------------------------------------------------------- API

# Most tests want a restricted member, so seed rows with a move-only grant unless a
# test passes its own grant, or None to store no grant and get MEMBER_DEFAULTS.
MOVE_ONLY = {"edit": False, "move": True, "delete": False}


async def seed(db, enabled=False, member_grant=MOVE_ONLY, viewer_grant=MOVE_ONLY):
    await db.projects.insert_one({"project_number": PROJECT, "key": "WEB", "name": "Website",
                                  "owner_id": GLOBAL.id, "created_at": datetime(2026, 1, 1),
                                  "member_access_enabled": enabled})
    await db.ticket_statuses.insert_many([
        {"status_number": BACKLOG, "project_id": PROJECT, "name": "Backlog", "position": 1},
        {"status_number": IN_PROGRESS, "project_id": PROJECT, "name": "In Progress", "position": 2},
    ])
    await db.users.insert_many([
        {"user_number": u.id, "email": u.email, "name": u.name, "role": u.role}
        for u in (GLOBAL, PADMIN, MEMBER, VIEWER, OUTSIDER)
    ])
    rows = [
        {"project_id": PROJECT, "user_id": PADMIN.id, "user_email": PADMIN.email, "role": "admin", "active": True},
        {"project_id": PROJECT, "user_id": MEMBER.id, "user_email": MEMBER.email, "role": "member", "active": True},
        {"project_id": PROJECT, "user_id": VIEWER.id, "user_email": VIEWER.email, "role": "viewer", "active": True},
    ]
    if member_grant is not None:
        rows[1]["ticket_access"] = member_grant
    if viewer_grant is not None:
        rows[2]["ticket_access"] = viewer_grant
    await db.project_members.insert_many(rows)


async def add_ticket(db, number, **overrides):
    doc = {
        "ticket_number": number, "project_id": PROJECT, "key": f"WEB-{number}",
        "title": f"Ticket {number}", "type": "task", "status_id": BACKLOG, "priority": "medium",
        "assignee_email": None, "reporter_email": MEMBER.email, "labels": [],
        "epic_id": None, "parent_id": None, "sprint_id": None,
        "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
    }
    doc.update(overrides)
    await db.tickets.insert_one(doc)
    return doc


def as_user(api, user):
    api.state["user"] = user


def future(days=30):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


async def attempt(api, action, n):
    """Run one user action against ticket n; return the HTTP status."""
    url = f"/projects/{PROJECT}/tickets"
    if action == "edit_title":
        r = await api.put(f"{url}/{n}", json={"title": "Renamed"})
    elif action == "edit_priority":
        r = await api.put(f"{url}/{n}", json={"priority": "high"})
    elif action == "edit_due":
        r = await api.put(f"{url}/{n}", json={"due_date": future()})
    elif action == "put_status":
        r = await api.put(f"{url}/{n}", json={"status_id": IN_PROGRESS})
    elif action == "move":
        r = await api.post(f"{url}/{n}/move", json={"status_id": IN_PROGRESS})
    elif action == "bulk_status":
        r = await api.post(f"{url}/bulk_update", json={"ticket_numbers": [n], "updates": {"status_id": IN_PROGRESS}})
    elif action == "bulk_priority":
        r = await api.post(f"{url}/bulk_update", json={"ticket_numbers": [n], "updates": {"priority": "high"}})
    elif action == "archive":
        r = await api.post(f"{url}/{n}/archive")
    elif action == "delete":
        r = await api.delete(f"{url}/{n}")
    elif action == "bulk_delete":
        r = await api.post(f"{url}/bulk_delete", json={"ticket_numbers": [n]})
    else:
        raise AssertionError(action)
    return r.status_code


# None = open to everyone on the project (as before access control).
NEEDS = {
    "edit_title": None, "edit_priority": None, "archive": None, "bulk_priority": None,
    "edit_due": "edit",
    "put_status": "move", "move": "move", "bulk_status": "move",
    "delete": "delete", "bulk_delete": "delete",
}
OK = {200, 201, 204}

USERS = {"global": GLOBAL, "padmin": PADMIN, "member": MEMBER, "viewer": VIEWER}


@pytest.mark.parametrize("enabled", [False, True])
@pytest.mark.parametrize("grant", GRANTS, ids=lambda g: "".join(k[0] if v else "-" for k, v in g.items()))
@pytest.mark.parametrize("who", list(USERS))
async def test_api_matrix(api, mongo_db, enabled, grant, who):
    """Every role x toggle x member grant x action: the API allows exactly what the table says."""
    await seed(mongo_db, enabled=enabled, member_grant=grant, viewer_grant=grant)
    user = USERS[who]
    role = None if who == "global" else {"padmin": "admin", "member": "member", "viewer": "viewer"}[who]
    expected = permissions_for(who == "global", role, enabled, {"ticket_access": grant})

    for i, action in enumerate(NEEDS, start=1):
        await add_ticket(mongo_db, i)
        as_user(api, user)
        code = await attempt(api, action, i)
        if NEEDS[action] is None or expected[NEEDS[action]]:
            assert code in OK, (who, enabled, grant, action, code)
        else:
            assert code == 403, (who, enabled, grant, action, code)


async def test_outsider_is_refused_everything(api, mongo_db):
    await seed(mongo_db, enabled=True)
    for i, action in enumerate(NEEDS, start=1):
        await add_ticket(mongo_db, i)
        as_user(api, OUTSIDER)
        assert await attempt(api, action, i) == 403, action


@pytest.mark.parametrize("who", ["global", "padmin", "member", "viewer"])
@pytest.mark.parametrize("enabled", [False, True])
async def test_everyone_in_project_can_create(api, mongo_db, who, enabled):
    await seed(mongo_db, enabled=enabled, member_grant={"edit": False, "move": False, "delete": False})
    as_user(api, USERS[who])
    r = await api.post(f"/projects/{PROJECT}/tickets", json={
        "title": "New", "type": "task", "status_id": BACKLOG, "priority": "high", "due_date": future(),
    })
    assert r.status_code == 201, r.text


async def test_move_only_user_may_resend_unchanged_fields_with_status(api, mongo_db):
    await seed(mongo_db)  # member: move-only grant
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    r = await api.put(f"/projects/{PROJECT}/tickets/1",
                      json={"status_id": IN_PROGRESS, "priority": "medium", "title": "Ticket 1"})
    assert r.status_code == 200, r.text
    r = await api.put(f"/projects/{PROJECT}/tickets/1", json={"status_id": BACKLOG, "due_date": future()})
    assert r.status_code == 403
    assert (await mongo_db.tickets.find_one({"ticket_number": 1}))["status_id"] == IN_PROGRESS


async def test_refused_change_writes_nothing(api, mongo_db):
    await seed(mongo_db, member_grant={"edit": True, "move": False, "delete": False})
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    r = await api.put(f"/projects/{PROJECT}/tickets/1", json={"status_id": IN_PROGRESS, "title": "X"})
    assert r.status_code == 403
    t = await mongo_db.tickets.find_one({"ticket_number": 1})
    assert (t["status_id"], t["title"]) == (BACKLOG, "Ticket 1")


async def test_reporter_without_delete_grant_cannot_delete_own_ticket(api, mongo_db):
    await seed(mongo_db)
    await add_ticket(mongo_db, 1, reporter_email=MEMBER.email)
    as_user(api, MEMBER)
    assert (await api.delete(f"/projects/{PROJECT}/tickets/1")).status_code == 403
    assert await mongo_db.tickets.find_one({"ticket_number": 1})


async def test_same_column_move_needs_no_move_permission(api, mongo_db):
    await seed(mongo_db, member_grant={"edit": False, "move": False, "delete": False})
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    r = await api.post(f"/projects/{PROJECT}/tickets/1/move", json={"status_id": BACKLOG})
    assert r.status_code != 403


async def test_subtask_rules(api, mongo_db):
    await seed(mongo_db, member_grant={"edit": False, "move": True, "delete": False})
    await add_ticket(mongo_db, 1)
    await add_ticket(mongo_db, 2, type="subtask", parent_id=1)
    as_user(api, MEMBER)
    base = f"/projects/{PROJECT}/issues/1/subtasks/2"
    assert (await api.put(base, json={"title": "Changed"})).status_code == 200
    assert (await api.put(base, json={"status_id": IN_PROGRESS})).status_code == 200
    assert (await api.delete(base)).status_code == 403
    # Creating a subtask is "create", always allowed.
    r = await api.post(f"/projects/{PROJECT}/issues/1/subtasks", json={"title": "Child"})
    assert r.status_code in (200, 201), r.text


async def test_promote_is_open_without_edit(api, mongo_db):
    await seed(mongo_db)
    await add_ticket(mongo_db, 1)
    await add_ticket(mongo_db, 2, type="subtask", parent_id=1)
    as_user(api, MEMBER)
    assert (await api.post(f"/projects/{PROJECT}/tickets/2/promote", json={"type": "task"})).status_code != 403


async def test_comments_stay_open_to_members_without_edit(api, mongo_db):
    await seed(mongo_db)
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    r = await api.post(f"/projects/{PROJECT}/tickets/1/comments", json={"content": "hello"})
    assert r.status_code in (200, 201), r.text


# ---------------------------------------------------------------- managing access

async def test_only_global_admin_flips_the_toggle(api, mongo_db):
    await seed(mongo_db)
    as_user(api, GLOBAL)
    r = await api.put(f"/projects/{PROJECT}/settings", json={"member_access_enabled": True})
    assert r.status_code == 200, r.text
    assert r.json()["member_access_enabled"] is True
    assert (await api.get(f"/projects/{PROJECT}/settings")).json()["member_access_enabled"] is True


async def test_project_admin_cannot_flip_the_toggle(api, mongo_db, monkeypatch):
    await seed(mongo_db)
    # require_project_admin reads the app's own client; point its check at this db's rows.
    from app.routes.settings import project as project_routes
    from app.main import app

    async def _padmin():
        return PADMIN
    app.dependency_overrides[project_routes.require_project_admin] = _padmin
    as_user(api, PADMIN)
    r = await api.put(f"/projects/{PROJECT}/settings", json={"member_access_enabled": True})
    assert r.status_code == 403
    assert (await mongo_db.projects.find_one({"project_number": PROJECT}))["member_access_enabled"] is False


@pytest.mark.parametrize("enabled,allowed", [(False, False), (True, True)])
async def test_project_admin_manages_access_only_when_enabled(api, mongo_db, enabled, allowed):
    await seed(mongo_db, enabled=enabled)
    as_user(api, PADMIN)
    r = await api.put(f"/projects/{PROJECT}/members/{MEMBER.id}/access", json={"edit": True})
    assert r.status_code == (200 if allowed else 403), r.text
    row = await mongo_db.project_members.find_one({"user_id": MEMBER.id})
    assert bool((row.get("ticket_access") or {}).get("edit")) is allowed


@pytest.mark.parametrize("enabled", [False, True])
async def test_global_admin_manages_access_always(api, mongo_db, enabled):
    await seed(mongo_db, enabled=enabled)
    as_user(api, GLOBAL)
    r = await api.put(f"/projects/{PROJECT}/members/{VIEWER.id}/access", json={"delete": True, "move": False})
    assert r.status_code == 200, r.text
    assert r.json()["ticket_access"] == {"edit": False, "move": False, "delete": True}


async def test_members_cannot_manage_access(api, mongo_db):
    await seed(mongo_db, enabled=True, member_grant={"edit": True, "move": True, "delete": True})
    as_user(api, MEMBER)
    r = await api.put(f"/projects/{PROJECT}/members/{VIEWER.id}/access", json={"edit": True})
    assert r.status_code == 403


async def test_admin_rows_are_not_configurable(api, mongo_db):
    await seed(mongo_db, enabled=True)
    as_user(api, GLOBAL)
    assert (await api.put(f"/projects/{PROJECT}/members/{PADMIN.id}/access", json={"edit": False})).status_code == 400
    assert (await api.put(f"/projects/{PROJECT}/members/{GLOBAL.id}/access", json={"edit": False})).status_code == 400
    assert (await api.put(f"/projects/{PROJECT}/members/999/access", json={"edit": True})).status_code == 404


async def test_grant_takes_effect_immediately(api, mongo_db):
    await seed(mongo_db, enabled=True)
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    assert await attempt(api, "edit_due", 1) == 403
    as_user(api, PADMIN)
    await api.put(f"/projects/{PROJECT}/members/{MEMBER.id}/access", json={"edit": True})
    as_user(api, MEMBER)
    assert await attempt(api, "edit_due", 1) == 200


async def test_members_list_and_projects_list_carry_access(api, mongo_db):
    await seed(mongo_db, enabled=True, member_grant={"edit": True, "move": False, "delete": False}, viewer_grant=None)
    as_user(api, GLOBAL)
    members = {m["email"]: m for m in (await api.get(f"/projects/{PROJECT}/members")).json()}
    assert members[MEMBER.email]["ticket_access"] == {"edit": True, "move": False, "delete": False}
    assert members[VIEWER.email]["ticket_access"] == MEMBER_DEFAULTS
    assert members[PADMIN.email]["ticket_access"] is None

    as_user(api, MEMBER)
    projects = (await api.get("/projects")).json()
    perms = next(p for p in projects if p["id"] == PROJECT)["ticket_permissions"]
    assert (perms["edit"], perms["move"], perms["delete"], perms["manage_access"]) == (True, False, False, False)

    as_user(api, PADMIN)
    perms = next(p for p in (await api.get("/projects")).json() if p["id"] == PROJECT)["ticket_permissions"]
    assert (perms["edit"], perms["manage_access"]) == (True, True)


async def test_bulk_update_status_needs_move_other_fields_are_open(api, mongo_db):
    await seed(mongo_db, member_grant={"edit": False, "move": False, "delete": False})
    await add_ticket(mongo_db, 1)
    as_user(api, MEMBER)
    url = f"/projects/{PROJECT}/tickets/bulk_update"
    r = await api.post(url, json={"ticket_numbers": [1], "updates": {"status_id": IN_PROGRESS, "assignee_email": MEMBER.email}})
    assert r.status_code == 403
    assert (await mongo_db.tickets.find_one({"ticket_number": 1}))["status_id"] == BACKLOG
    r = await api.post(url, json={"ticket_numbers": [1], "updates": {"assignee_email": MEMBER.email, "priority": "high"}})
    assert r.status_code == 200, r.text


async def test_clearing_assignee_is_open_without_edit(api, mongo_db):
    await seed(mongo_db)
    await add_ticket(mongo_db, 1, assignee_email=MEMBER.email)
    as_user(api, MEMBER)
    r = await api.put(f"/projects/{PROJECT}/tickets/1", json={"assignee_email": None})
    assert r.status_code == 200, r.text


async def test_resent_values_in_other_shape_are_not_changes(api, mongo_db):
    due = datetime(2027, 3, 1, 12, 0)
    await seed(mongo_db)  # member: move only
    await add_ticket(mongo_db, 1, labels=["a", "b"], due_date=due)
    as_user(api, MEMBER)
    r = await api.put(f"/projects/{PROJECT}/tickets/1", json={
        "status_id": IN_PROGRESS, "labels": ["b", "a"], "due_date": "2027-03-01T17:30:00+05:30",
    })
    assert r.status_code == 200, r.text


async def test_sprint_assignment_is_open_without_edit(api, mongo_db):
    await seed(mongo_db)
    await add_ticket(mongo_db, 1)
    await mongo_db.sprints.insert_one({"sprint_number": 1, "project_id": PROJECT, "name": "S1", "status": "planned"})
    as_user(api, MEMBER)
    assert (await api.post(f"/projects/{PROJECT}/sprints/1/issues", json={"issue_ids": [1]})).status_code != 403
    assert (await api.delete(f"/projects/{PROJECT}/sprints/1/issues/1")).status_code != 403


async def test_duplicate_membership_rows_get_and_honour_the_grant(api, mongo_db):
    await seed(mongo_db, enabled=True)
    # A legacy duplicate row for the same member, matched by email only.
    await mongo_db.project_members.insert_one({"project_id": PROJECT, "user_email": MEMBER.email, "role": "member", "active": True})
    await add_ticket(mongo_db, 1)
    as_user(api, PADMIN)
    assert (await api.put(f"/projects/{PROJECT}/members/{MEMBER.id}/access", json={"edit": True})).status_code == 200
    rows = await mongo_db.project_members.find({"user_email": MEMBER.email}).to_list(None)
    assert all(r["ticket_access"]["edit"] for r in rows)
    as_user(api, MEMBER)
    assert await attempt(api, "edit_due", 1) == 200


async def test_inactive_row_is_not_granted(api, mongo_db):
    await seed(mongo_db, enabled=True)
    await mongo_db.project_members.update_one({"user_id": MEMBER.id}, {"$set": {"active": False}})
    as_user(api, GLOBAL)
    assert (await api.put(f"/projects/{PROJECT}/members/{MEMBER.id}/access", json={"edit": True})).status_code == 404


async def test_user_without_identity_gets_no_access(mongo_db):
    from app.core.ticket_access import get_ticket_permissions
    await seed(mongo_db)
    p = await get_ticket_permissions(mongo_db, PROJECT, None, None, "user")
    assert not any(p[a] for a in ("create", "edit", "move", "delete"))


async def test_member_without_stored_grant_has_full_access(api, mongo_db):
    await seed(mongo_db, member_grant=None)
    await add_ticket(mongo_db, 1)
    await add_ticket(mongo_db, 2)
    as_user(api, MEMBER)
    assert await attempt(api, "edit_priority", 1) == 200
    assert await attempt(api, "move", 1) == 200
    assert await attempt(api, "delete", 2) in (200, 204)


async def test_turning_off_a_default_sticks(api, mongo_db):
    await seed(mongo_db, member_grant=None)
    await add_ticket(mongo_db, 1)
    as_user(api, GLOBAL)
    r = await api.put(f"/projects/{PROJECT}/members/{MEMBER.id}/access", json={"delete": False})
    assert r.json()["ticket_access"] == {"edit": True, "move": True, "delete": False}
    as_user(api, MEMBER)
    assert await attempt(api, "delete", 1) == 403
    assert await attempt(api, "edit_priority", 1) == 200
