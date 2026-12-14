"""Integration tests for project lifecycle tracking."""

from datetime import date, datetime, timedelta, timezone

import pytest

from app.core.security import CurrentUser

pytestmark = pytest.mark.anyio

PROJECT = 1
OTHER_PROJECT = 2
MEMBER = "dev@example.com"
OUTSIDER = "outsider@example.com"


async def seed(db):
    await db.users.insert_many([
        {"email": MEMBER, "name": "Dev Kumar", "user_number": 11, "role": "user"},
        {"email": OUTSIDER, "name": "Outsider", "user_number": 12, "role": "user"},
    ])
    await db.projects.insert_many([
        {"project_number": PROJECT, "key": "DEMO", "name": "Demo Platform"},
        {"project_number": OTHER_PROJECT, "key": "SCR", "name": "Scribe"},
    ])
    await db.project_members.insert_one(
        {"project_id": PROJECT, "user_id": 11, "user_email": MEMBER, "role": "member", "active": True}
    )


def as_member(api):
    api.state["user"] = CurrentUser(user_id=11, email=MEMBER, name="Dev Kumar", role="user")


def stage(board, key):
    return next(item for item in board["stages"] if item["key"] == key)


async def move(api, db, key, state, project=PROJECT):
    """Put a stage into a state directly. The API only lets people block or skip a stage;
    the rest follow its modules, so tests that need a stage already running or finished do it here."""
    from app.services.project_lifecycle import apply_state

    await api.get(f"/projects/{project}/lifecycle")
    doc = await db.project_lifecycles.find_one({"project_id": project})
    stages = doc["stages"]
    apply_state(next(item for item in stages if item["key"] == key), state)
    await db.project_lifecycles.update_one({"project_id": project}, {"$set": {"stages": stages}})


async def test_lifecycle_starts_from_the_company_flow(api, mongo_db):
    await seed(mongo_db)
    as_member(api)

    response = await api.get(f"/projects/{PROJECT}/lifecycle")
    assert response.status_code == 200, response.text
    board = response.json()

    assert [item["key"] for item in board["stages"]] == [
        "prd_received", "product_prd", "design", "design_review", "design_approval", "dev_handoff",
        "dev_review", "scoping", "module_development", "uat_deployment", "prod_deployment", "delivery",
    ]
    assert [item["codename"] for item in board["stages"]][:4] == ["Signal", "Blueprint", "Canvas", "Calibrate"]
    assert {item["key"] for item in board["stages"] if item["is_milestone"]} == {
        "design_approval", "dev_handoff", "uat_deployment", "prod_deployment", "delivery",
    }
    assert all(item["state"] == "not_started" for item in board["stages"])
    assert board["project_name"] == "Demo Platform" and board["project_key"] == "DEMO"
    assert board["current_stage"] is None
    assert board["summary"] == {
        "total_days": 0, "stages_done": 0, "stages_total": 12,
        "modules_done": 0, "modules_total": 0, "started_on": None, "delivered_on": None,
    }
    # created once, not on every read
    await api.get(f"/projects/{PROJECT}/lifecycle")
    assert await mongo_db.project_lifecycles.count_documents({"project_id": PROJECT}) == 1


async def test_new_company_stages_reach_projects_still_on_the_default_flow(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await api.get(f"/projects/{PROJECT}/lifecycle")

    # a lifecycle saved before deployment stages existed
    await mongo_db.project_lifecycles.update_one(
        {"project_id": PROJECT},
        {"$set": {"stages": [s for s in (await mongo_db.project_lifecycles.find_one({"project_id": PROJECT}))["stages"]
                             if s["key"] not in ("uat_deployment", "prod_deployment")]}},
    )
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert [item["key"] for item in board["stages"]][-3:] == ["uat_deployment", "prod_deployment", "delivery"]
    assert board["stages"][0]["name"] == "Requirement Intake"   # wording refreshed with the company flow
    assert [item["position"] for item in board["stages"]] == list(range(len(board["stages"])))

    # a project that tailored its own flow is left exactly as it is
    await api.put(f"/projects/{PROJECT}/lifecycle/flow", json={"stages": [{"name": "Only This"}]})
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert [item["name"] for item in board["stages"]] == ["Only This"]


async def test_a_stage_follows_its_modules(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Plan", "team": "Product"}, {"name": "Art", "team": "Design"}]})
    plan = (await api.get(BOARD)).json()["stages"][0]["key"]
    first, second = await _global(api, "Layout page"), await _global(api, "Login page")

    def plan_stage(board):
        return stage(board, plan)

    # nothing started: the stage is not started, and says so
    board = (await api.get(BOARD)).json()
    assert plan_stage(board)["state"] == "not_started"
    assert (plan_stage(board)["modules_total"], plan_stage(board)["modules_in_progress"], plan_stage(board)["modules_done"]) == (2, 0, 0)

    # one module under way is enough to start the stage; all of them under way changes nothing
    await api.patch(f"{_modules_url(plan)}/g{first}", json={"status": "in_progress"})
    board = (await api.get(BOARD)).json()
    assert plan_stage(board)["state"] == "in_progress" and plan_stage(board)["started_at"]
    assert board["current_stage"] == plan
    await api.patch(f"{_modules_url(plan)}/g{second}", json={"status": "in_progress"})
    board = (await api.get(BOARD)).json()
    assert plan_stage(board)["state"] == "in_progress" and plan_stage(board)["modules_in_progress"] == 2

    # done only when every module is
    await api.patch(f"{_modules_url(plan)}/g{first}", json={"status": "done"})
    board = (await api.get(BOARD)).json()
    assert plan_stage(board)["state"] == "in_progress" and plan_stage(board)["modules_done"] == 1
    await api.patch(f"{_modules_url(plan)}/g{second}", json={"status": "done"})
    board = (await api.get(BOARD)).json()
    assert plan_stage(board)["state"] == "done" and plan_stage(board)["completed_at"]
    assert board["summary"]["stages_done"] == 1

    # reverting a module takes the stage back, and back again to not started
    await api.patch(f"{_modules_url(plan)}/g{second}", json={"status": "in_progress"})
    assert plan_stage((await api.get(BOARD)).json())["state"] == "in_progress"
    await api.patch(f"{_modules_url(plan)}/g{first}", json={"status": "not_started"})
    await api.patch(f"{_modules_url(plan)}/g{second}", json={"status": "not_started"})
    assert plan_stage((await api.get(BOARD)).json())["state"] == "not_started"

    # a module added to a finished stage reopens it
    await api.patch(f"{_modules_url(plan)}/g{first}", json={"status": "done"})
    await api.patch(f"{_modules_url(plan)}/g{second}", json={"status": "done"})
    await api.post(_modules_url(plan), json={"name": "Extra"})
    assert plan_stage((await api.get(BOARD)).json())["state"] == "in_progress"

    # the moves are in the trail, credited to whoever made the module change
    moves = [e for e in (await api.get(f"{BOARD}/activity")).json() if e["action"] == "stage_moved" and e["stage_key"] == plan]
    assert moves[0]["actor"] == ADMIN and moves[0]["new_value"] == "in_progress"


async def test_blocked_and_skipped_hold_until_released(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"
    await _global(api, "Layout page")

    board = (await api.patch(url, json={"state": "blocked"})).json()
    assert stage(board, "design")["state"] == "blocked"
    # a blocked stage is not moved by its modules...
    await api.patch(f"{_modules_url('design')}/g1", json={"status": "in_progress"})
    assert stage((await api.get(BOARD)).json(), "design")["state"] == "blocked"
    # ...and when released it goes back to what they say
    board = (await api.patch(url, json={"release": True})).json()
    assert stage(board, "design")["state"] == "in_progress"

    board = (await api.patch(url, json={"state": "skipped"})).json()
    assert stage(board, "design")["state"] == "skipped"
    board = (await api.patch(url, json={"release": True})).json()
    assert stage(board, "design")["state"] == "in_progress"

    # releasing a stage nobody blocked or skipped changes nothing
    board = (await api.patch(url, json={"release": True})).json()
    assert stage(board, "design")["state"] == "in_progress"


async def test_any_state_can_be_set_by_hand(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"
    await _global(api, "Layout page")

    # straight out of blocked or skipped into each of the other states
    for manual in ("blocked", "skipped"):
        for wanted in ("not_started", "in_progress", "done"):
            assert stage((await api.patch(url, json={"state": manual})).json(), "design")["state"] == manual
            board = (await api.patch(url, json={"state": wanted})).json()
            assert stage(board, "design")["state"] == wanted
            # and it holds when read back, though the modules say otherwise
            assert stage((await api.get(BOARD)).json(), "design")["state"] == wanted

    # between the module-driven states too
    board = (await api.patch(url, json={"state": "in_progress"})).json()
    assert stage(board, "design")["state"] == "in_progress" and stage(board, "design")["started_at"]
    board = (await api.patch(url, json={"state": "done"})).json()
    assert stage(board, "design")["state"] == "done" and stage(board, "design")["completed_at"]

    # the move is in the trail
    moves = [e for e in (await api.get(f"{BOARD}/activity")).json() if e["action"] == "stage_moved" and e["stage_key"] == "design"]
    assert any(e["old_value"] == "in_progress" and e["new_value"] == "done" and e["actor"] == ADMIN for e in moves)
    assert stage(board, "design")["is_pinned"] is True

    # releasing a hand-set status hands it back to the modules
    board = (await api.patch(url, json={"release": True})).json()
    assert stage(board, "design")["state"] == "not_started" and stage(board, "design")["is_pinned"] is False
    board = (await api.patch(url, json={"state": "done"})).json()
    assert stage(board, "design")["state"] == "done"

    # once a module moves, the modules decide again
    await api.patch(f"{_modules_url('design')}/g1", json={"status": "in_progress"})
    assert stage((await api.get(BOARD)).json(), "design")["state"] == "in_progress"
    await api.patch(f"{_modules_url('design')}/g1", json={"status": "done"})
    assert stage((await api.get(BOARD)).json(), "design")["state"] == "done"


async def test_a_hand_set_status_yields_to_any_module_move(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"
    first, second = await _global(api, "Layout page"), await _global(api, "Login page")
    await api.patch(f"{_modules_url('design')}/g{first}", json={"status": "in_progress"})
    await api.patch(f"{_modules_url('design')}/g{second}", json={"status": "blocked"})
    assert stage((await api.get(BOARD)).json(), "design")["state"] == "in_progress"

    assert stage((await api.patch(url, json={"state": "done"})).json(), "design")["state"] == "done"
    # the two modules swap statuses: the counts are the same, but the modules moved
    await api.patch(f"{_modules_url('design')}/g{first}", json={"status": "blocked"})
    await api.patch(f"{_modules_url('design')}/g{second}", json={"status": "in_progress"})
    board = (await api.get(BOARD)).json()
    assert stage(board, "design")["state"] == "in_progress" and stage(board, "design")["is_pinned"] is False


async def test_stage_days_are_banked_and_kept(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages"

    await move(api, mongo_db, "prd_received", "done")
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "prd_received")["started_at"] and stage(board, "prd_received")["completed_at"]

    await move(api, mongo_db, "design", "in_progress")
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert board["current_stage"] == "design"
    assert board["summary"]["stages_done"] == 1 and board["summary"]["started_on"] == date.today().isoformat()

    # a stage that has been running for three days reports three days
    three_days_ago = datetime.now(timezone.utc) - timedelta(days=3, hours=1)
    await mongo_db.project_lifecycles.update_one(
        {"project_id": PROJECT, "stages.key": "design"}, {"$set": {"stages.$.started_at": three_days_ago}},
    )
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["days"] == 3

    # finishing banks the time; reopening keeps it
    await move(api, mongo_db, "design", "done")
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["days"] == 3
    await move(api, mongo_db, "design", "in_progress")
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["days"] == 3 and stage(board, "design")["completed_at"] is None


async def test_stage_people_target_date_and_notes(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"
    overdue = (date.today() - timedelta(days=2)).isoformat()

    board = (await api.patch(url, json={
        "assignees": [" DEV@example.com ", "outsider@example.com", "dev@example.com"],
        "target_date": overdue,
        "note": "Figma link in a doc",
    })).json()
    design = stage(board, "design")
    # normalised, de-duplicated, and in the order they were picked
    assert [person["email"] for person in design["assignees"]] == [MEMBER, OUTSIDER]
    assert design["assignees"][0]["name"] == "Dev Kumar"
    assert design["target_date"] == overdue and design["note"] == "Figma link in a doc"
    assert design["is_overdue"] is True                      # past its date and not finished

    # an address nobody owns is refused rather than quietly stored
    typo = await api.patch(url, json={"assignees": ["nobody@example.com"]})
    assert typo.status_code == 422 and "nobody@example.com" in typo.json()["detail"]

    await move(api, mongo_db, "design", "done")
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["is_overdue"] is False     # finished, so no longer chased

    board = (await api.patch(url, json={"clear": ["assignees", "target_date"]})).json()
    assert stage(board, "design")["assignees"] == [] and stage(board, "design")["target_date"] is None
    assert stage(board, "design")["note"] == "Figma link in a doc"   # untouched fields stay

    assert (await api.patch(f"/projects/{PROJECT}/lifecycle/stages/nope", json={"state": "done"})).status_code == 404


async def test_a_stage_written_before_multiple_people_keeps_its_owner(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await api.get(f"/projects/{PROJECT}/lifecycle")
    await mongo_db.project_lifecycles.update_one(
        {"project_id": PROJECT, "stages.key": "design"},
        {"$set": {"stages.$.owner_email": MEMBER}, "$unset": {"stages.$.assignees": ""}},
    )

    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert [person["email"] for person in stage(board, "design")["assignees"]] == [MEMBER]


async def test_flow_can_be_tailored_without_losing_history(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await move(api, mongo_db, "design", "done")

    flow = [
        {"key": "prd_received", "name": "PRD / DPR Received"},
        {"key": "design", "name": "Design & Prototype", "team": "Design"},   # renamed, same stage
        {"name": "Client Demo", "team": "Product"},                          # new
    ]
    board = (await api.put(f"/projects/{PROJECT}/lifecycle/flow", json={"stages": flow})).json()
    assert [item["name"] for item in board["stages"]] == ["PRD / DPR Received", "Design & Prototype", "Client Demo"]
    assert [item["position"] for item in board["stages"]] == [0, 1, 2]
    assert stage(board, "design")["state"] == "done"            # history kept through the rename
    assert stage(board, "design")["team"] == "Design"
    assert stage(board, "client_demo")["state"] == "not_started"

    activity = (await api.get(f"/projects/{PROJECT}/lifecycle/activity")).json()
    flow_event = next(event for event in activity if event["action"] == "flow_updated")
    assert "Removed:" in (flow_event["note"] or "")
    assert (await api.put(f"/projects/{PROJECT}/lifecycle/flow", json={"stages": []})).status_code == 422


async def test_module_checklist(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/modules"

    first = (await api.post(url, json={"name": " Demo creation ", "assignees": [MEMBER]})).json()
    assert first["modules"][0]["name"] == "Demo creation"
    assert [person["name"] for person in first["modules"][0]["assignees"]] == ["Dev Kumar"]
    assert "deadline" not in first["modules"][0]          # dates live on the stage, not the global module
    second = (await api.post(url, json={"name": "CSV import"})).json()
    assert [module["position"] for module in second["modules"]] == [0, 1]
    assert second["summary"]["modules_total"] == 2

    module_id = second["modules"][0]["id"]
    # a module can be carried by more than one person, checked the same way a stage is
    board = (await api.patch(f"{url}/{module_id}", json={"assignees": [" DEV@example.com ", OUTSIDER, MEMBER]})).json()
    assert [person["email"] for person in board["modules"][0]["assignees"]] == [MEMBER, OUTSIDER]
    assert (await api.patch(f"{url}/{module_id}", json={"assignees": ["ghost@example.com"]})).status_code == 422
    board = (await api.patch(f"{url}/{module_id}", json={"clear": ["assignees"]})).json()
    assert board["modules"][0]["assignees"] == []

    # every stage carries it by default, so the stages decide and the tick box is refused
    refused = await api.patch(f"{url}/{module_id}", json={"done": True})
    assert refused.status_code == 422
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()

    ids = [module["id"] for module in board["modules"]]
    board = (await api.put(f"{url}/order", json={"module_ids": list(reversed(ids))})).json()
    assert [module["id"] for module in board["modules"]] == list(reversed(ids))

    board = (await api.delete(f"{url}/{module_id}")).json()
    assert [module["id"] for module in board["modules"]] == [ids[1]]
    assert (await api.patch(f"{url}/99999", json={"done": True})).status_code == 404
    assert (await api.post(url, json={"name": "   "})).status_code == 422

    actions = {event["action"] for event in (await api.get(f"/projects/{PROJECT}/lifecycle/activity")).json()}
    assert {"module_added", "module_removed"} <= actions


async def test_only_project_members_can_see_or_change_it(api, mongo_db):
    await seed(mongo_db)
    api.state["user"] = CurrentUser(user_id=12, email=OUTSIDER, name="Outsider", role="user")
    assert (await api.get(f"/projects/{PROJECT}/lifecycle")).status_code == 403
    assert (await api.patch(f"/projects/{PROJECT}/lifecycle/stages/design", json={"state": "done"})).status_code == 403
    assert (await api.post(f"/projects/{PROJECT}/lifecycle/modules", json={"name": "nope"})).status_code == 403
    assert (await api.get(f"/projects/{PROJECT}/lifecycle/activity")).status_code == 403

    # a global admin reaches every project, and an unknown project is still a 404
    api.state["user"] = CurrentUser(user_id=1, email="admin@example.com", name="Admin", role="admin")
    assert (await api.get(f"/projects/{OTHER_PROJECT}/lifecycle")).status_code == 200
    assert (await api.get("/projects/9999/lifecycle")).status_code == 404


async def test_each_project_tracks_its_own_lifecycle(api, mongo_db):
    await seed(mongo_db)
    api.state["user"] = CurrentUser(user_id=1, email="admin@example.com", name="Admin", role="admin")

    await move(api, mongo_db, "design", "in_progress")
    await api.post(f"/projects/{PROJECT}/lifecycle/modules", json={"name": "Demo creation"})

    other = (await api.get(f"/projects/{OTHER_PROJECT}/lifecycle")).json()
    assert other["current_stage"] is None and other["modules"] == []
    assert (await api.get(f"/projects/{OTHER_PROJECT}/lifecycle/activity")).json() == []


async def test_the_project_is_delivered_once_every_stage_is_done_or_skipped(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle"
    stages = (await api.get(url)).json()["stages"]
    for item in stages[:-1]:
        await move(api, mongo_db, item["key"], "done")
    board = (await api.get(url)).json()
    assert board["summary"]["delivered_on"] is None

    await move(api, mongo_db, stages[-1]["key"], "done")
    board = (await api.get(url)).json()
    assert all(item["state"] == "done" for item in board["stages"])
    assert board["summary"]["delivered_on"] == date.today().isoformat()


async def test_the_advance_endpoint_is_gone(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    assert (await api.post(f"/projects/{PROJECT}/lifecycle/advance", json={"stage_key": "design"})).status_code in (404, 405, 422)


async def test_stage_remarks_are_appended_and_only_removed_by_their_author(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"

    detail = (await api.post(f"{url}/remarks", json={"body": "  Client wants the CSV step split  "})).json()
    assert detail["remarks"][0]["body"] == "Client wants the CSV step split"
    assert detail["remarks"][0]["author_name"] == "Dev Kumar"
    await api.post(f"{url}/remarks", json={"body": "Second pass agreed"})

    # newest first, and neither remark overwrote the other
    detail = (await api.get(f"{url}/details")).json()
    assert [remark["body"] for remark in detail["remarks"]] == ["Second pass agreed", "Client wants the CSV step split"]
    assert (await api.post(f"{url}/remarks", json={"body": "   "})).status_code == 422

    # the count reaches the board, so a card can show there is something to read
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["remark_count"] == 2

    mine = detail["remarks"][0]["id"]
    api.state["user"] = CurrentUser(user_id=12, email=OUTSIDER, name="Outsider", role="user")
    await mongo_db.project_members.insert_one(
        {"project_id": PROJECT, "user_id": 12, "user_email": OUTSIDER, "role": "member", "active": True}
    )
    assert (await api.delete(f"{url}/remarks/{mine}")).status_code == 403     # not theirs

    as_member(api)
    detail = (await api.delete(f"{url}/remarks/{mine}")).json()
    assert [remark["body"] for remark in detail["remarks"]] == ["Client wants the CSV step split"]
    assert (await api.delete(f"{url}/remarks/99999")).status_code == 404


async def test_stage_links_and_files(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"

    detail = (await api.post(f"{url}/links", json={"url": "https://figma.com/file/abc", "label": "Demo flows"})).json()
    assert detail["attachments"][0]["kind"] == "link"
    assert detail["attachments"][0]["label"] == "Demo flows"
    assert (await api.post(f"{url}/links", json={"url": "figma.com/file/abc"})).status_code == 422

    detail = (await api.post(
        f"{url}/files", files={"file": ("brief.pdf", b"%PDF-1.4 sample brief", "application/pdf")},
    )).json()
    stored = detail["attachments"][0]
    assert stored["kind"] == "file" and stored["label"] == "brief.pdf" and stored["size_bytes"] == 21

    # what is not a document or an image is refused before anything is written
    assert (await api.post(
        f"{url}/files", files={"file": ("run.sh", b"#!/bin/sh", "application/x-sh")},
    )).status_code == 415

    download = await api.get(f"{url}/attachments/{stored['id']}/download")
    assert download.status_code == 200 and download.content == b"%PDF-1.4 sample brief"

    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["attachment_count"] == 2

    detail = (await api.delete(f"{url}/attachments/{stored['id']}")).json()
    assert [row["kind"] for row in detail["attachments"]] == ["link"]
    assert (await api.get(f"{url}/attachments/{stored['id']}/download")).status_code == 404


async def test_stage_remarks_and_files_are_closed_to_outsiders(api, mongo_db):
    await seed(mongo_db)
    api.state["user"] = CurrentUser(user_id=12, email=OUTSIDER, name="Outsider", role="user")
    url = f"/projects/{PROJECT}/lifecycle/stages/design"

    assert (await api.get(f"{url}/details")).status_code == 403
    assert (await api.post(f"{url}/remarks", json={"body": "nope"})).status_code == 403
    assert (await api.post(f"{url}/links", json={"url": "https://example.com"})).status_code == 403
    assert (await api.post(f"{url}/files", files={"file": ("a.pdf", b"x", "application/pdf")})).status_code == 403
    assert (await api.get(f"{url}/attachments/1/download")).status_code == 403

    as_member(api)
    assert (await api.get(f"/projects/{PROJECT}/lifecycle/stages/nope/details")).status_code == 404


async def test_build_keeps_frontend_and_backend_apart(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "module_development")["tracks"] == ["Frontend", "Backend"]
    assert stage(board, "design")["tracks"] == []            # a single thread of work

    url = f"/projects/{PROJECT}/lifecycle/stages/module_development"
    await api.post(f"{url}/remarks", json={"body": "Demo form validation done", "track": "Frontend"})
    await api.post(f"{url}/remarks", json={"body": "CSV import endpoint is slow", "track": "Backend"})
    await api.post(f"{url}/links", json={"url": "https://figma.com/x", "label": "Screens", "track": "frontend"})

    detail = (await api.get(f"{url}/details")).json()
    assert {remark["body"]: remark["track"] for remark in detail["remarks"]} == {
        "Demo form validation done": "Frontend",
        "CSV import endpoint is slow": "Backend",
    }
    # the track is matched however it was typed, and stored the way the stage spells it
    assert detail["attachments"][0]["track"] == "Frontend"

    # a stream the stage does not run is refused, as is one on a stage with no streams
    assert (await api.post(f"{url}/remarks", json={"body": "x", "track": "Mobile"})).status_code == 422
    design = f"/projects/{PROJECT}/lifecycle/stages/design"
    assert (await api.post(f"{design}/remarks", json={"body": "x", "track": "Frontend"})).status_code == 422

    # a file carries its stream through the multipart form
    detail = (await api.post(
        f"{url}/files",
        files={"file": ("api.pdf", b"%PDF-1.4 spec", "application/pdf")},
        data={"track": "Backend"},
    )).json()
    assert next(row for row in detail["attachments"] if row["label"] == "api.pdf")["track"] == "Backend"


async def test_uploads_that_could_run_as_script_are_refused(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"

    svg = await api.post(f"{url}/files", files={"file": ("logo.svg", b"<svg onload=alert(1)>", "image/svg+xml")})
    assert svg.status_code == 415 and "SVG" in svg.json()["detail"]

    # what a browser can show safely is shown in place; the rest is saved
    detail = (await api.post(f"{url}/files", files={"file": ("brief.pdf", b"%PDF-1.4", "application/pdf")})).json()
    shown = await api.get(f"{url}/attachments/{detail['attachments'][0]['id']}/download")
    assert shown.headers["content-disposition"].startswith("inline")
    assert shown.headers["x-content-type-options"] == "nosniff"

    # A real .docx is a ZIP container (PK\x03\x04 signature); it must be accepted
    # and served as a download, not refused for looking like a plain zip.
    detail = (await api.post(
        f"{url}/files",
        files={"file": ("plan.docx", b"PK\x03\x04 docx bytes", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )).json()
    saved = await api.get(f"{url}/attachments/{detail['attachments'][0]['id']}/download")
    assert saved.headers["content-disposition"].startswith("attachment")


async def test_backfilling_a_stage_that_ran_before_it_was_tracked(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"
    began = (date.today() - timedelta(days=20)).isoformat()
    ended = (date.today() - timedelta(days=6)).isoformat()

    # a stage that ran before anyone opened this page: its dates are the truth,
    # and the day count is rebuilt from them rather than from a clock nobody ran
    await move(api, mongo_db, "design", "done")
    board = (await api.patch(url, json={"started_at": began, "completed_at": ended})).json()
    design = stage(board, "design")
    assert design["started_at"][:10] == began and design["completed_at"][:10] == ended
    assert design["days"] == 14

    # correcting one date corrects the count with it
    board = (await api.patch(url, json={"completed_at": (date.today() - timedelta(days=1)).isoformat()})).json()
    assert stage(board, "design")["days"] == 19

    # a stage still running counts from the start date that was entered
    await move(api, mongo_db, "design", "in_progress")
    board = (await api.patch(url, json={"started_at": began})).json()
    assert stage(board, "design")["days"] == 20 and stage(board, "design")["completed_at"] is None

    backwards = await api.patch(url, json={"started_at": ended, "completed_at": began})
    assert backwards.status_code == 422 and "before it started" in backwards.json()["detail"]

    ahead = await api.patch(url, json={"started_at": (date.today() + timedelta(days=3)).isoformat()})
    assert ahead.status_code == 422 and "future" in ahead.json()["detail"]

    board = (await api.patch(url, json={"clear": ["started_at"]})).json()
    assert stage(board, "design")["started_at"] is None and stage(board, "design")["days"] == 0

    trail = (await api.get(f"/projects/{PROJECT}/lifecycle/activity")).json()
    assert {event["field"] for event in trail if event["action"] == "stage_updated"} >= {"started_at", "completed_at"}


async def test_a_file_the_browser_cannot_name_is_typed_by_its_extension(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/stages/design"

    # Chrome and Safari disagree about Markdown, and often send nothing useful
    for sent in ("", "application/octet-stream", "text/x-markdown"):
        detail = (await api.post(f"{url}/files", files={"file": ("notes.md", b"# Notes", sent)})).json()
        assert detail["attachments"][0]["content_type"] == "text/markdown"

    # an extension nobody asked for stays unknown, and unknown is still refused
    assert (await api.post(
        f"{url}/files", files={"file": ("payload.svg", b"<svg/>", "application/octet-stream")},
    )).status_code == 415
    assert (await api.post(
        f"{url}/files", files={"file": ("run.sh", b"#!/bin/sh", "application/octet-stream")},
    )).status_code == 415


async def test_a_module_written_before_multiple_people_keeps_its_owner(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle/modules"
    created = (await api.post(url, json={"name": "CSV import"})).json()
    module_id = created["modules"][0]["id"]

    await mongo_db.project_modules.update_one(
        {"project_id": PROJECT, "module_number": module_id},
        {"$set": {"owner_email": MEMBER}, "$unset": {"assignees": ""}},
    )
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert [person["email"] for person in board["modules"][0]["assignees"]] == [MEMBER]

    # renaming is just another field, and leaves the people alone
    board = (await api.patch(f"{url}/{module_id}", json={"name": "CSV import and mapping"})).json()
    assert board["modules"][0]["name"] == "CSV import and mapping"
    assert [person["email"] for person in board["modules"][0]["assignees"]] == [MEMBER]



async def test_days_move_with_the_indian_calendar_not_with_24_hour_blocks(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = f"/projects/{PROJECT}/lifecycle"
    await move(api, mongo_db, "design", "in_progress")

    from app.services.standup_time import IST, ist_now

    async def started(at):
        await mongo_db.project_lifecycles.update_one(
            {"project_id": PROJECT, "stages.key": "design"}, {"$set": {"stages.$.started_at": at}},
        )
        board = (await api.get(url)).json()
        return stage(board, "design")["days"]

    now_ist = ist_now()
    # started two hours ago: still today, so nothing has been spent yet
    assert await started((now_ist - timedelta(hours=2)).astimezone(timezone.utc)) == 0

    # started at 11pm last night: seven hours old, but a day has turned, so it is day one
    last_night = (now_ist - timedelta(days=1)).replace(hour=23, minute=0, second=0, microsecond=0, tzinfo=IST)
    assert await started(last_night.astimezone(timezone.utc)) == 1

    # and three midnights back is three days, whatever the hour
    three_back = (now_ist - timedelta(days=3)).replace(hour=1, minute=30, second=0, microsecond=0, tzinfo=IST)
    assert await started(three_back.astimezone(timezone.utc)) == 3


async def test_days_banked_before_the_calendar_rule_are_kept(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await api.get(f"/projects/{PROJECT}/lifecycle")

    # a finished stage recorded when time was banked in seconds
    await mongo_db.project_lifecycles.update_one(
        {"project_id": PROJECT, "stages.key": "design"},
        {"$set": {"stages.$.state": "done", "stages.$.elapsed_seconds": 5 * 86400 + 3600},
         "$unset": {"stages.$.elapsed_days": ""}},
    )
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    assert stage(board, "design")["days"] == 5



async def test_active_lifecycles_lists_projects_that_are_moving(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    url = "/projects/lifecycle/active"

    # a lifecycle nobody has started yet is not "moving"
    await api.get(f"/projects/{PROJECT}/lifecycle")
    assert (await api.get(url)).json()["project_ids"] == []

    await move(api, mongo_db, "design", "in_progress")
    assert (await api.get(url)).json()["project_ids"] == [PROJECT]

    # once every stage is finished it stops being in flight
    board = (await api.get(f"/projects/{PROJECT}/lifecycle")).json()
    for item in board["stages"]:
        await move(api, mongo_db, item["key"], "done")
    assert (await api.get(url)).json()["project_ids"] == []


# ---------- modules inside a stage ----------

BOARD = f"/projects/{PROJECT}/lifecycle"
ADMIN = "boss@example.com"


def _modules_url(stage="prd_received"):
    return f"{BOARD}/stages/{stage}/modules"


async def _global(api, name):
    board = (await api.post(f"{BOARD}/modules", json={"name": name})).json()
    return next(item for item in board["modules"] if item["name"] == name)["id"]


async def _join_team(api, stage_key):
    """Assign the member to a stage, which is what makes them part of its team."""
    await api.patch(f"{BOARD}/stages/{stage_key}", json={"assignees": [MEMBER]})


def as_admin(api):
    api.state["user"] = CurrentUser(user_id=99, email=ADMIN, name="Boss", role="admin")


def _find(listing, name):
    return next(item for item in listing["modules"] if item["name"] == name)


async def test_every_global_module_is_in_every_stage_by_default(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await _join_team(api, "prd_received")
    await _global(api, "Layout page")
    await _global(api, "Login page")

    for stage_key in ("prd_received", "design", "delivery"):
        listing = (await api.get(_modules_url(stage_key))).json()
        assert [item["name"] for item in listing["modules"]] == ["Login page", "Layout page"]   # newest first
        assert all(item["status"] == "not_started" and item["deadline"] is None for item in listing["modules"])
        assert listing["removed"] == []

    # a stage added later gets them too
    flow = [{"name": "Kickoff", "team": "Product"}, {"name": "Build", "team": "Development"}]
    await api.put(f"{BOARD}/flow", json={"stages": flow})
    key = (await api.get(BOARD)).json()["stages"][1]["key"]
    assert len((await api.get(_modules_url(key))).json()["modules"]) == 2


async def test_modules_have_stage_wise_due_dates_and_there_is_no_global_one(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    await _join_team(api, "prd_received")
    await _join_team(api, "design")
    glob = await _global(api, "Layout page")
    ref = f"g{glob}"

    listing = (await api.patch(f"{_modules_url('prd_received')}/{ref}", json={"deadline": "2031-02-03"})).json()
    assert _find(listing, "Layout page")["deadline"] == "2031-02-03"
    # another stage's date for the same module is its own
    assert (await api.get(_modules_url("design"))).json()["modules"][0]["deadline"] is None
    listing = (await api.patch(f"{_modules_url('design')}/{ref}", json={"deadline": "2032-04-05"})).json()
    assert listing["modules"][0]["deadline"] == "2032-04-05"
    assert (await api.get(_modules_url("prd_received"))).json()["modules"][0]["deadline"] == "2031-02-03"

    listing = (await api.patch(f"{_modules_url('prd_received')}/{ref}", json={"clear": ["deadline"]})).json()
    assert listing["modules"][0]["deadline"] is None
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    listing = (await api.patch(f"{_modules_url('prd_received')}/{ref}", json={"deadline": yesterday})).json()
    assert listing["modules"][0]["is_overdue"] is True


async def test_a_global_module_is_done_when_every_stage_carrying_it_is(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    stages = [item["key"] for item in (await api.get(BOARD)).json()["stages"]]

    def module(board):
        return next(item for item in board["modules"] if item["id"] == glob)

    board = (await api.get(BOARD)).json()
    assert module(board)["done"] is False and module(board)["stage_count"] == len(stages)
    assert [(t["team"], t["status"]) for t in module(board)["teams"]] == [
        ("Product", "not_started"), ("Design", "not_started"), ("Development", "not_started"), ("QA", "not_started"),
    ]

    for key in stages[:-1]:
        await api.patch(f"{_modules_url(key)}/g{glob}", json={"status": "done"})
    board = (await api.get(BOARD)).json()
    assert module(board)["done"] is False and board["summary"]["modules_done"] == 0

    await api.patch(f"{_modules_url(stages[-1])}/g{glob}", json={"status": "done"})
    board = (await api.get(BOARD)).json()
    assert module(board)["done"] is True and board["summary"]["modules_done"] == 1
    assert all(item["status"] == "done" for item in module(board)["teams"])

    # the tick box does not decide while stages carry it
    assert (await api.patch(f"{BOARD}/modules/{glob}", json={"done": False})).status_code == 422


async def test_a_team_shows_one_rolled_up_status_across_its_stages(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    await api.patch(f"{_modules_url('product_prd')}/g{glob}", json={"status": "done"})   # one of Product's four stages

    board = (await api.get(BOARD)).json()
    teams = {t["team"]: t["status"] for t in next(m for m in board["modules"] if m["id"] == glob)["teams"]}
    assert teams["Product"] == "in_progress" and teams["Design"] == "not_started"


async def test_a_skipped_stage_does_not_hold_a_module_open(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Plan", "team": "Product"}, {"name": "Art", "team": "Design"}]})
    keys = [item["key"] for item in (await api.get(BOARD)).json()["stages"]]
    glob = await _global(api, "Layout page")
    await api.patch(f"{_modules_url(keys[0])}/g{glob}", json={"status": "done"})
    await api.patch(f"{BOARD}/stages/{keys[1]}", json={"state": "skipped"})

    board = (await api.get(BOARD)).json()
    assert next(item for item in board["modules"] if item["id"] == glob)["done"] is True


async def test_a_stage_can_take_a_global_module_out_and_put_it_back(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Plan", "team": "Product"}, {"name": "Art", "team": "Design"}]})
    keys = [item["key"] for item in (await api.get(BOARD)).json()["stages"]]
    glob = await _global(api, "Layout page")
    await api.patch(f"{_modules_url(keys[0])}/g{glob}", json={"status": "done"})

    # Art takes it out: the module is now carried by Plan alone, which is done
    listing = (await api.delete(f"{_modules_url(keys[1])}/g{glob}")).json()
    assert listing["modules"] == [] and listing["removed"] == [{"global_module_id": glob, "name": "Layout page"}]
    board = (await api.get(BOARD)).json()
    assert next(item for item in board["modules"] if item["id"] == glob)["done"] is True

    assert (await api.post(_modules_url(keys[0]), json={"global_module_id": glob})).status_code == 409   # already in Plan
    listing = (await api.post(_modules_url(keys[1]), json={"global_module_id": glob})).json()
    assert listing["removed"] == [] and listing["modules"][0]["name"] == "Layout page"
    board = (await api.get(BOARD)).json()
    assert next(item for item in board["modules"] if item["id"] == glob)["done"] is False

    # taken out of every stage, nothing carries it, so the tick box speaks again
    await api.delete(f"{_modules_url(keys[0])}/g{glob}")
    await api.delete(f"{_modules_url(keys[1])}/g{glob}")
    board = (await api.patch(f"{BOARD}/modules/{glob}", json={"done": True})).json()
    assert next(item for item in board["modules"] if item["id"] == glob)["done"] is True


async def test_local_modules_belong_to_one_stage_and_can_be_renamed(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    listing = (await api.post(_modules_url(), json={"name": "Client info"})).json()
    assert [item["name"] for item in listing["modules"]] == ["Client info", "Layout page"]   # newest first
    local = listing["modules"][0]
    assert local["is_local"] is True and local["ref"].startswith("l")
    assert (await api.get(_modules_url("design"))).json()["modules"][0]["name"] == "Layout page"

    listing = (await api.patch(f"{_modules_url()}/{local['ref']}", json={"name": "  Collect client details "})).json()
    assert listing["modules"][0]["name"] == "Collect client details"
    await api.patch(f"{_modules_url()}/{local['ref']}", json={"name": "   "})            # a slip, not a rename
    listing = (await api.patch(f"{_modules_url()}/g{glob}", json={"name": "Hacked"})).json()  # global names are global
    assert [item["name"] for item in listing["modules"]] == ["Collect client details", "Layout page"]

    assert (await api.post(_modules_url(), json={"name": "  "})).status_code == 422
    listing = (await api.delete(f"{_modules_url()}/{local['ref']}")).json()
    assert [item["name"] for item in listing["modules"]] == ["Layout page"] and listing["removed"] == []
    assert (await api.patch(f"{_modules_url()}/x9", json={"status": "done"})).status_code == 404


async def test_only_people_on_the_stages_team_can_change_its_modules(api, mongo_db):
    await seed(mongo_db)
    glob_owner = as_admin(api)
    glob = await _global(api, "Layout page")

    as_member(api)                       # a project member, but on no team
    listing = (await api.get(_modules_url("design"))).json()
    assert listing["can_edit"] is False and listing["team"] == "Design"
    denied = await api.patch(f"{_modules_url('design')}/g{glob}", json={"status": "done"})
    assert denied.status_code == 403 and "Design" in denied.json()["detail"]
    assert (await api.post(_modules_url("design"), json={"name": "Moodboard"})).status_code == 403
    assert (await api.delete(_modules_url("design") + f"/g{glob}")).status_code == 403

    # assigned to a Product stage makes them Product, not Design
    await _join_team(api, "product_prd")
    assert (await api.get(_modules_url("design"))).json()["can_edit"] is False
    assert (await api.get(_modules_url("design_review"))).json()["can_edit"] is True      # also Product
    ok = await api.patch(f"{_modules_url('design_review')}/g{glob}", json={"status": "in_progress"})
    assert ok.status_code == 200
    # joining any Design stage makes the whole Design team's modules editable
    await _join_team(api, "design")
    assert (await api.patch(f"{_modules_url('design')}/g{glob}", json={"status": "done"})).status_code == 200

    # an admin can change anyone's
    as_admin(api)
    assert (await api.patch(f"{_modules_url('dev_review')}/g{glob}", json={"status": "done"})).status_code == 200


async def test_a_stage_without_a_team_is_for_admins_only(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Kickoff"}, {"name": "Build", "team": "Development"}]})
    key = (await api.get(BOARD)).json()["stages"][0]["key"]
    glob = await _global(api, "Layout page")
    assert (await api.patch(f"{_modules_url(key)}/g{glob}", json={"status": "done"})).status_code == 200
    # labelled by its own name in the team progress
    board = (await api.get(BOARD)).json()
    assert [t["team"] for t in board["modules"][0]["teams"]] == ["Development", "Kickoff"]

    as_member(api)
    await _join_team(api, key)
    assert (await api.get(_modules_url(key))).json()["can_edit"] is False


async def test_only_the_four_teams_are_allowed_and_account_means_product(api, mongo_db):
    await seed(mongo_db)
    as_member(api)
    board = (await api.get(BOARD)).json()
    assert {item["team"] for item in board["stages"]} == {"Product", "Design", "Development", "QA"}

    bad = await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Plan", "team": "Marketing"}]})
    assert bad.status_code == 422
    ok = await api.put(f"{BOARD}/flow", json={"stages": [{"name": "Plan", "team": " design "}, {"name": "Old", "team": "Account"}, {"name": "None"}]})
    assert [item["team"] for item in ok.json()["stages"]] == ["Design", "Product", None]

    # a stage written before the list was fixed still reads as Product
    await mongo_db.project_lifecycles.update_one({"project_id": PROJECT}, {"$set": {"stages.0.team": "Account"}})
    assert (await api.get(BOARD)).json()["stages"][0]["team"] == "Product"


async def test_removing_a_global_module_or_a_stage_clears_what_pointed_at_it(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    keep, gone = await _global(api, "Keep"), await _global(api, "Gone")
    await api.patch(f"{_modules_url('prd_received')}/g{gone}", json={"status": "done"})
    await api.patch(f"{_modules_url('design')}/g{keep}", json={"status": "done"})
    await api.delete(f"{_modules_url('design')}/g{gone}")

    await api.delete(f"{BOARD}/modules/{gone}")
    assert await mongo_db.project_stage_modules.count_documents({"global_module_id": gone}) == 0

    # dropping the Design stage takes the progress recorded in it
    flow = [{"key": s["key"], "name": s["name"], "team": s["team"]} for s in (await api.get(BOARD)).json()["stages"] if s["key"] != "design"]
    await api.put(f"{BOARD}/flow", json={"stages": flow})
    assert await mongo_db.project_stage_modules.count_documents({"stage_key": "design"}) == 0


async def test_stage_module_changes_are_recorded_in_the_activity(api, mongo_db):
    await seed(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    await api.patch(f"{_modules_url()}/g{glob}", json={"status": "in_progress", "deadline": "2031-02-03"})
    await api.patch(f"{_modules_url()}/g{glob}", json={"status": "in_progress"})        # no change, no event
    await api.delete(f"{_modules_url()}/g{glob}")
    await api.post(_modules_url(), json={"global_module_id": glob})

    events = (await api.get(f"{BOARD}/activity")).json()
    actions = [event["action"] for event in events]
    assert actions.count("stage_module_updated") == 2
    assert "stage_module_removed" in actions and "stage_module_added" in actions
    status_event = next(e for e in events if e["action"] == "stage_module_updated" and e["field"] == "status")
    assert (status_event["old_value"], status_event["new_value"], status_event["note"]) == ("not_started", "in_progress", "Layout page")


# ---------- tickets linked to a module in a stage ----------

async def _seed_tickets(db):
    await db.ticket_statuses.insert_many([
        {"status_number": 1, "project_id": PROJECT, "name": "In Progress", "position": 2},
        {"status_number": 2, "project_id": PROJECT, "name": "Done", "position": 5},
    ])
    await db.tickets.insert_many([
        {"ticket_number": 501, "project_id": PROJECT, "key": "DEMO-1", "title": "CSV import parser", "status_id": 1},
        {"ticket_number": 502, "project_id": PROJECT, "key": "DEMO-2", "title": "CSV rate mapping", "status_id": 2},
        {"ticket_number": 503, "project_id": PROJECT, "key": "DEMO-3", "title": "Archived work", "status_id": 1, "archived": True},
        {"ticket_number": 601, "project_id": OTHER_PROJECT, "key": "SCR-1", "title": "Elsewhere", "status_id": 1},
    ])


async def test_tickets_are_linked_to_a_module_in_one_stage(api, mongo_db):
    await seed(mongo_db)
    await _seed_tickets(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    url = f"{_modules_url('design')}/g{glob}/tickets"

    listing = (await api.post(url, json={"ticket_id": 501})).json()
    await api.post(url, json={"ticket_id": 502})
    await api.post(url, json={"ticket_id": 501})                       # twice does nothing
    module = (await api.get(_modules_url("design"))).json()["modules"][0]
    assert [(t["key"], t["status"], t["done"]) for t in module["tickets"]] == [("DEMO-1", "In Progress", False), ("DEMO-2", "Done", True)]
    # the same module in another stage has its own list, and linking never changes the module's status
    assert (await api.get(_modules_url("prd_received"))).json()["modules"][0]["tickets"] == []
    assert module["status"] == "not_started"

    # only this project's live tickets can be linked
    assert (await api.post(url, json={"ticket_id": 601})).status_code == 404
    assert (await api.post(url, json={"ticket_id": 503})).status_code == 404
    assert (await api.post(url, json={"ticket_id": 99999})).status_code == 404

    listing = (await api.delete(f"{url}/501")).json()
    assert [t["key"] for t in listing["modules"][0]["tickets"]] == ["DEMO-2"]
    assert (await api.delete(f"{url}/501")).status_code == 200          # already gone: nothing to do

    # a ticket archived after it was linked stops showing, without error
    await mongo_db.tickets.update_one({"ticket_number": 502}, {"$set": {"archived": True}})
    assert (await api.get(_modules_url("design"))).json()["modules"][0]["tickets"] == []

    events = [e["action"] for e in (await api.get(f"{BOARD}/activity")).json()]
    assert "stage_module_ticket_added" in events and "stage_module_ticket_removed" in events


async def test_a_stage_only_module_can_have_tickets_and_they_go_with_it(api, mongo_db):
    await seed(mongo_db)
    await _seed_tickets(mongo_db)
    as_admin(api)
    local = (await api.post(_modules_url(), json={"name": "Client info"})).json()["modules"][0]
    await api.post(f"{_modules_url()}/{local['ref']}/tickets", json={"ticket_id": 501})
    assert (await api.get(_modules_url())).json()["modules"][0]["tickets"][0]["key"] == "DEMO-1"
    await api.delete(f"{_modules_url()}/{local['ref']}")
    assert await mongo_db.project_stage_modules.count_documents({"stage_module_number": local["id"]}) == 0
    assert await mongo_db.tickets.count_documents({"ticket_number": 501}) == 1      # the ticket survives


async def test_taking_a_global_module_out_of_a_stage_drops_its_links(api, mongo_db):
    await seed(mongo_db)
    await _seed_tickets(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    await api.post(f"{_modules_url('design')}/g{glob}/tickets", json={"ticket_id": 501})
    await api.delete(f"{_modules_url('design')}/g{glob}")
    await api.post(_modules_url("design"), json={"global_module_id": glob})        # put back
    assert (await api.get(_modules_url("design"))).json()["modules"][0]["tickets"] == []
    # and a stage that never carried it cannot take a link
    await api.delete(f"{_modules_url('design')}/g{glob}")
    assert (await api.post(f"{_modules_url('design')}/g{glob}/tickets", json={"ticket_id": 501})).status_code == 404


async def test_only_the_stages_team_can_link_tickets_but_anyone_can_search(api, mongo_db):
    await seed(mongo_db)
    await _seed_tickets(mongo_db)
    as_admin(api)
    glob = await _global(api, "Layout page")
    url = f"{_modules_url('design')}/g{glob}/tickets"

    as_member(api)
    denied = await api.post(url, json={"ticket_id": 501})
    assert denied.status_code == 403 and "Design" in denied.json()["detail"]
    assert (await api.delete(f"{url}/501")).status_code == 403

    found = (await api.get(f"{BOARD}/tickets", params={"q": "csv"})).json()
    assert [t["key"] for t in found] == ["DEMO-2", "DEMO-1"]               # newest first, this project, not archived
    assert [t["key"] for t in (await api.get(f"{BOARD}/tickets", params={"q": "demo-1"})).json()] == ["DEMO-1"]
    assert (await api.get(f"{BOARD}/tickets", params={"q": ".*"})).json() == []     # not a regular expression

    await _join_team(api, "design")
    assert (await api.post(url, json={"ticket_id": 501})).status_code == 201
