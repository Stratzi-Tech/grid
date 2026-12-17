"""The webhook is the only project integration, and the project report is admin-only."""

import pytest

from app.core.security import CurrentUser

pytestmark = pytest.mark.anyio


async def test_only_the_webhook_is_offered(api, mongo_db):
    await mongo_db.projects.insert_one({"project_number": 7, "key": "MTDC", "owner_id": 1})

    providers = (await api.get("/integrations/providers")).json()["providers"]

    assert [p["key"] for p in providers] == ["webhook"]
    assert (await api.get("/projects/7/integrations")).json() == {"integrations": {"webhook": {"connected": False}}}
    assert (await api.get("/projects/7/integrations/slack")).status_code == 404


async def test_the_project_report_is_for_project_admins(api, mongo_db):
    await mongo_db.projects.insert_one({"project_number": 7, "key": "MTDC", "owner_id": 1})

    assert (await api.get("/projects/7/reports")).status_code == 200
    api.state["user"] = CurrentUser(user_id=2, email="m@example.com", name="M", role="user")
    assert (await api.get("/projects/7/reports")).status_code == 403


async def test_the_inbound_slack_routes_are_gone(api):
    assert (await api.post("/slack/commands")).status_code == 404
    assert (await api.post("/slack/actions")).status_code == 404
    assert (await api.get("/slack/oauth/callback", params={"code": "c", "state": "s"})).status_code == 404
