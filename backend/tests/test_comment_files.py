"""Pictures and documents put into a comment are ticket files that live as long as the comment shows them."""

from datetime import datetime, timedelta, timezone

import pytest

from app.core.security import CurrentUser


pytestmark = pytest.mark.anyio

PROJECT, OTHER_PROJECT = 7, 8


async def seed(db):
    await db.users.insert_many([
        {"user_number": 10, "email": "member@example.com", "name": "Member", "role": "user"},
        {"user_number": 11, "email": "outsider@example.com", "name": "Outsider", "role": "user"},
        {"user_number": 12, "email": "admin@example.com", "name": "Admin", "role": "admin"},
    ])
    await db.projects.insert_many([
        {"project_number": PROJECT, "key": "MTDC", "name": "MTDC Sites"},
        {"project_number": OTHER_PROJECT, "key": "OTH", "name": "Other"},
    ])
    await db.tickets.insert_many([
        {"ticket_number": 15, "project_id": PROJECT, "key": "MTDC-15", "title": "Fix login api"},
        {"ticket_number": 16, "project_id": OTHER_PROJECT, "key": "OTH-16", "title": "Elsewhere"},
    ])
    await db.project_members.insert_one({"project_id": PROJECT, "user_email": "member@example.com", "user_id": 10, "active": True})


FILES = f"/projects/{PROJECT}/tickets/15/files"
COMMENTS = f"/projects/{PROJECT}/tickets/15/comments"


async def upload(api, name="notes.txt", for_comment=True):
    response = await api.post(
        FILES, params={"for_comment": for_comment}, files={"files": (name, b"hello", "text/plain")},
    )
    assert response.status_code == 200, response.text
    return response.json()["files"][0]["id"]


def link(file_id):
    return f'<p><a href="http://testserver{FILES}/{file_id}/download">notes.txt</a></p>'


async def file_ids(api):
    return sorted(f["id"] for f in (await api.get(FILES)).json())


async def post(api, html):
    response = await api.post(COMMENTS, json={"content": html})
    assert response.status_code == 201
    return response.json()["id"]


async def test_deleting_a_comment_deletes_its_files(api, mongo_db):
    await seed(mongo_db)
    file_id = await upload(api)
    comment = await post(api, link(file_id))

    assert (await api.delete(f"{COMMENTS}/{comment}")).status_code == 204

    assert await file_ids(api) == []


async def test_editing_a_file_out_of_a_comment_deletes_it_and_keeps_the_rest(api, mongo_db):
    await seed(mongo_db)
    kept, dropped = await upload(api), await upload(api)
    comment = await post(api, link(kept) + link(dropped))

    assert (await api.put(f"{COMMENTS}/{comment}", json={"content": link(kept)})).status_code == 200

    assert await file_ids(api) == [kept]


async def test_a_file_still_used_elsewhere_or_attached_to_the_ticket_is_kept(api, mongo_db):
    await seed(mongo_db)
    shared, in_description, attached = await upload(api), await upload(api), await upload(api, for_comment=False)
    await mongo_db.tickets.update_one({"ticket_number": 15}, {"$set": {"description": link(in_description)}})
    await post(api, link(shared))
    comment = await post(api, link(shared) + link(in_description) + link(attached))

    assert (await api.delete(f"{COMMENTS}/{comment}")).status_code == 204

    assert await file_ids(api) == [shared, in_description, attached]


async def test_files_of_an_abandoned_comment_are_swept_up_a_day_later(api, mongo_db):
    await seed(mongo_db)
    abandoned, posted, recent = await upload(api), await upload(api), await upload(api)
    await post(api, link(posted))
    await mongo_db.ticket_files.update_many(
        {"file_number": {"$in": [abandoned, posted]}},
        {"$set": {"created_at": datetime.now(timezone.utc) - timedelta(days=2)}},
    )

    new = await upload(api)

    assert await file_ids(api) == [posted, recent, new]


async def test_unlinking_someone_elses_upload_does_not_delete_it(api, mongo_db):
    await seed(mongo_db)
    theirs = await upload(api)  # the admin's draft
    api.state["user"] = CurrentUser(user_id=10, email="member@example.com", name="Member", role="user")
    comment = await post(api, link(theirs))

    assert (await api.delete(f"{COMMENTS}/{comment}")).status_code == 204

    assert await file_ids(api) == [theirs]


async def test_a_file_linked_from_another_ticket_is_kept(api, mongo_db):
    await seed(mongo_db)
    file_id = await upload(api)
    await mongo_db.tickets.insert_one({"ticket_number": 17, "project_id": PROJECT, "key": "MTDC-17", "description": link(file_id)})
    comment = await post(api, link(file_id))

    assert (await api.delete(f"{COMMENTS}/{comment}")).status_code == 204

    assert await file_ids(api) == [file_id]
