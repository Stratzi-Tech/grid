"""A subtask's assignee defaults to its reporter unless the caller says otherwise."""

import pytest

pytestmark = pytest.mark.anyio

PROJECT, PARENT = 7, 15
URL = f"/projects/{PROJECT}/issues/{PARENT}/subtasks"


async def seed(db):
    await db.projects.insert_one({"project_number": PROJECT, "key": "MTDC", "name": "MTDC Sites"})
    await db.ticket_statuses.insert_one({"status_number": 1, "project_id": PROJECT, "name": "To Do"})
    await db.tickets.insert_one(
        {"ticket_number": PARENT, "project_id": PROJECT, "key": "MTDC-15", "title": "Parent", "type": "story", "status_id": 1}
    )


async def test_omitted_assignee_defaults_to_the_reporter(api, mongo_db):
    await seed(mongo_db)

    response = await api.post(URL, json={"title": "Write tests"})

    assert response.status_code == 201
    stored = await mongo_db.tickets.find_one({"title": "Write tests"})
    assert stored["reporter_email"] == stored["assignee_email"] == "admin@example.com"


async def test_explicit_null_keeps_the_subtask_unassigned(api, mongo_db):
    await seed(mongo_db)

    response = await api.post(URL, json={"title": "Nobody owns this", "assignee_email": None})

    assert response.status_code == 201
    stored = await mongo_db.tickets.find_one({"title": "Nobody owns this"})
    assert stored["assignee_email"] is None


async def test_explicit_assignee_is_respected(api, mongo_db):
    await seed(mongo_db)

    response = await api.post(URL, json={"title": "Delegated", "assignee_email": "other@example.com"})

    assert response.status_code == 201
    stored = await mongo_db.tickets.find_one({"title": "Delegated"})
    assert stored["assignee_email"] == "other@example.com"
