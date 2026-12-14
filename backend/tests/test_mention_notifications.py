"""@mentions in descriptions and comments notify the people tagged.

Only mentions new to a change notify (an edit does not re-notify everyone tagged
before), mentioned users get a "mentioned you" message, and their "mentions"
preference decides whether they get it.
"""

import pytest

from app.routes.tickets._notifications import create_ticket_notifications, extract_mentions

pytestmark = pytest.mark.anyio

PROJECT = 7
TICKET = {"ticket_number": 15, "project_id": PROJECT, "key": "MTDC-15", "title": "Fix login api"}


async def seed(db):
    await db.users.insert_many([
        {"user_number": 10, "email": "actor@example.com", "name": "Actor"},
        {"user_number": 11, "email": "john.doe@example.com", "name": "John"},
        {"user_number": 12, "email": "jane@example.com", "name": "Jane"},
    ])
    await db.projects.insert_one({"project_number": PROJECT, "key": "MTDC", "owner_id": None})


async def notify(db, **kwargs):
    await create_ticket_notifications(
        db, PROJECT, TICKET, event_type="ticket_updated", message="Ticket updated: MTDC-15",
        actor_user_id=10, **kwargs,
    )
    return await db.notifications.find({}, {"_id": 0}).to_list(length=None)


@pytest.mark.parametrize("text, expected", [
    ("<p>hey&nbsp;@john.doe&nbsp;</p>", {"john.doe"}),
    ("<p>@john.doe </p>", {"john.doe"}),
    ("<p>thanks @john.doe.</p>", {"john.doe"}),
    ("<p>mail a@b.com</p>", set()),
])
def test_mentions_are_found_in_editor_html(text, expected):
    assert extract_mentions(text) == expected


async def test_a_mentioned_user_is_told_they_were_mentioned(mongo_db):
    await seed(mongo_db)

    notes = await notify(mongo_db, mention_text="<p>cc @john.doe</p>")

    assert [(n["user_id"], n["type"], n["message"]) for n in notes] == [
        (11, "mention", "Actor mentioned you on MTDC-15"),
    ]


async def test_an_edit_notifies_only_people_newly_mentioned(mongo_db):
    await seed(mongo_db)

    notes = await notify(
        mongo_db,
        mention_text="<p>@john.doe and @jane</p>",
        previous_mention_text="<p>@john.doe</p>",
    )

    assert [n["user_id"] for n in notes] == [12]


async def test_the_actor_is_not_notified_of_their_own_mention(mongo_db):
    await seed(mongo_db)

    assert await notify(mongo_db, mention_text="@actor") == []


async def test_the_mentions_preference_turns_them_off(mongo_db):
    await seed(mongo_db)
    await mongo_db.notification_preferences.insert_one({"user_id": 11, "mentions": False})

    assert await notify(mongo_db, mention_text="@john.doe @jane") and \
        [n["user_id"] for n in await mongo_db.notifications.find().to_list(length=None)] == [12]


async def test_mentions_only_skips_assignee_and_watchers(mongo_db):
    await seed(mongo_db)
    ticket = {**TICKET, "assignee_email": "jane@example.com"}

    await create_ticket_notifications(
        mongo_db, PROJECT, ticket, event_type="ticket_commented", message="Comment edited on MTDC-15",
        actor_user_id=10, mention_text="@john.doe", mentions_only=True,
    )

    notes = await mongo_db.notifications.find().to_list(length=None)
    assert [(n["user_id"], n["type"]) for n in notes] == [(11, "mention")]


async def test_editing_a_comment_to_add_a_mention_notifies_them(api, mongo_db):
    await mongo_db.users.insert_one({"user_number": 11, "email": "john.doe@example.com", "name": "John"})
    await mongo_db.projects.insert_one({"project_number": PROJECT, "key": "MTDC", "name": "MTDC"})
    await mongo_db.tickets.insert_one(dict(TICKET))
    created = await api.post(f"/projects/{PROJECT}/tickets/15/comments", json={"content": "first"})
    assert created.status_code == 201
    await mongo_db.notifications.delete_many({})

    edited = await api.put(
        f"/projects/{PROJECT}/tickets/15/comments/{created.json()['id']}",
        json={"content": "first, cc @john.doe"},
    )

    assert edited.status_code == 200
    notes = await mongo_db.notifications.find().to_list(length=None)
    assert [(n["user_id"], n["type"]) for n in notes] == [(11, "mention")]
