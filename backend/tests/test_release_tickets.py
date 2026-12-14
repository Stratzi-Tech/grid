"""Adding tickets to, and removing them from, a release that already exists."""

from datetime import datetime, timezone

import pytest

pytestmark = pytest.mark.anyio

PROJECT = 1
OTHER = 2


async def seed(db):
    await db.projects.insert_many([
        {"project_number": PROJECT, "key": "DEMO", "name": "Demo"},
        {"project_number": OTHER, "key": "OTH", "name": "Other"},
    ])
    await db.tickets.insert_many([
        {"project_id": PROJECT, "ticket_number": n, "title": f"Ticket {n}"} for n in (1, 2, 3)
    ] + [{"project_id": OTHER, "ticket_number": 9, "title": "Elsewhere"}])
    await db.releases.insert_one(
        {"release_number": 5, "project_id": PROJECT, "name": "R", "version": "1.0", "status": "planned",
         "created_at": datetime.now(timezone.utc)}
    )


def url(suffix=""):
    return f"/projects/{PROJECT}/releases/5/tickets{suffix}"


async def test_add_tickets_after_creation(api, mongo_db):
    await seed(mongo_db)

    res = await api.post(url(), json={"ticket_ids": [1, 2]})
    assert res.status_code == 200
    assert res.json()["ticket_count"] == 2

    listed = await api.get(url())
    assert {t["id"] for t in listed.json()} == {1, 2}


async def test_adding_is_additive_and_ignores_repeats(api, mongo_db):
    await seed(mongo_db)

    await api.post(url(), json={"ticket_ids": [1, 2]})
    res = await api.post(url(), json={"ticket_ids": [2, 3, 3]})

    assert res.json()["ticket_count"] == 3
    assert await mongo_db.release_tickets.count_documents({"release_id": 5, "project_id": PROJECT}) == 3


async def test_unknown_or_foreign_tickets_are_refused(api, mongo_db):
    await seed(mongo_db)

    # 404 for a ticket that does not exist, and for one that belongs to another project.
    assert (await api.post(url(), json={"ticket_ids": [1, 404]})).status_code == 404
    assert (await api.post(url(), json={"ticket_ids": [9]})).status_code == 404
    assert await mongo_db.release_tickets.count_documents({}) == 0


async def test_remove_a_ticket(api, mongo_db):
    await seed(mongo_db)
    await api.post(url(), json={"ticket_ids": [1, 2]})

    res = await api.delete(url("/1"))
    assert res.status_code == 200
    assert res.json()["ticket_count"] == 1
    # Only the link goes; the ticket itself stays.
    assert await mongo_db.tickets.count_documents({"project_id": PROJECT, "ticket_number": 1}) == 1


async def test_unknown_release_is_404(api, mongo_db):
    await seed(mongo_db)

    assert (await api.post(f"/projects/{PROJECT}/releases/99/tickets", json={"ticket_ids": [1]})).status_code == 404
    assert (await api.delete(f"/projects/{PROJECT}/releases/99/tickets/1")).status_code == 404


async def history(db, ticket_id):
    rows = await db.ticket_history.find({"project_id": PROJECT, "ticket_id": ticket_id, "field_name": "release"}).sort("history_number", 1).to_list(None)
    return [(row["old_value"], row["new_value"]) for row in rows]


async def test_adding_and_removing_is_recorded_in_ticket_history(api, mongo_db):
    await seed(mongo_db)

    await api.post(url(), json={"ticket_ids": [1]})
    await api.post(url(), json={"ticket_ids": [1]})  # already in: nothing new to record
    assert await history(mongo_db, 1) == [(None, "R (v1.0)")]

    await api.delete(url("/1"))
    await api.delete(url("/1"))  # already out: nothing new to record
    assert await history(mongo_db, 1) == [(None, "R (v1.0)"), ("R (v1.0)", None)]
    assert await history(mongo_db, 2) == []
