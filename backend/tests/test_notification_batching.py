"""GRID-162: status changes and comments reach watchers on Slack as one grouped card.

Covers the card itself, the waiting group in MongoDB, and the sender that claims groups
whose time is up. Mentions and assignments are not held and are checked too.
"""

from datetime import datetime, timedelta, timezone

import pytest
from pydantic import SecretStr

from app.integrations import batching
from app.integrations.providers.slack import cards, dm
from app.routes.tickets._notifications import create_ticket_notifications

pytestmark = pytest.mark.anyio

PROJECT = 7
TICKET = {"ticket_number": 15, "project_id": PROJECT, "key": "MTDC-15", "title": "Fix login api"}
URL = "http://app/projects/7/board?ticketId=15"
LATER = datetime.now(timezone.utc) + timedelta(hours=1)


def change(kind, actor="Zed", **extra):
    return {"type": kind, "actor_name": actor, "old_value": None, "new_value": None, "excerpt": None, **extra}


def card(items):
    return cards.group_card(ticket_key="MTDC-15", ticket_title="Fix login api", ticket_url=URL, items=items)


# ---- the card ---------------------------------------------------------------------------


def test_a_burst_is_one_card_with_status_comments_and_edits():
    text, blocks = card([
        change("ticket_status_changed", old_value="To Do", new_value="In Progress"),
        change("ticket_commented", actor="Ann", excerpt="<p>On it</p>"),
        change("ticket_commented", excerpt="Done &amp; tested"),
        change("ticket_updated"),
    ])
    assert blocks[0]["text"]["text"] == "MTDC-15  ·  4 updates"
    summary = blocks[2]["text"]["text"]
    assert "*Status*   To Do  →  *In Progress*" in summary
    assert "*2 new comments*" in summary
    assert "Ticket details edited" in summary
    assert "> *Ann:* On it" in blocks[3]["text"]["text"]
    assert "> *Zed:* Done &amp; tested" in blocks[3]["text"]["text"]
    assert "by *Zed* and *Ann*" == blocks[4]["elements"][0]["text"]
    assert blocks[-1]["elements"][0]["url"] == URL
    assert text.startswith("MTDC-15: 4 updates by Zed, Ann")


def test_a_status_that_went_through_several_steps_shows_start_to_end():
    _, blocks = card([
        change("ticket_status_changed", old_value="To Do", new_value="In Progress"),
        change("ticket_status_changed", old_value="In Progress", new_value="Done"),
        change("ticket_updated"),
    ])
    assert "To Do  →  *Done*" in blocks[2]["text"]["text"]
    assert blocks[0]["text"]["text"] == "MTDC-15  ·  2 updates"


def test_a_status_that_came_back_is_not_news():
    items = [
        change("ticket_status_changed", old_value="To Do", new_value="Done"),
        change("ticket_status_changed", old_value="Done", new_value="To Do"),
    ]
    assert card(items) is None


def test_only_the_newest_comments_are_quoted():
    items = [change("ticket_commented", excerpt=f"note {n}") for n in range(5)]
    _, blocks = card(items)
    quotes = blocks[3]["text"]["text"]
    assert "*5 new comments*" in blocks[2]["text"]["text"]
    assert "2 earlier comments not shown" in quotes
    assert "note 4" in quotes and "note 2" in quotes and "note 1" not in quotes


def test_ticket_text_cannot_inject_markup_into_the_card():
    _, blocks = cards.group_card(
        ticket_key="MTDC-15", ticket_title="<!channel> a & b", ticket_url=URL,
        items=[change("ticket_updated"), change("ticket_updated")],
    )
    assert "<!channel>" not in blocks[1]["text"]["text"]
    assert "×2" in blocks[2]["text"]["text"]


# ---- the waiting group and the sender ---------------------------------------------------


@pytest.fixture
def slack(monkeypatch):
    """Records every DM instead of calling Slack."""
    sent = {"dms": []}
    settings = type("S", (), {"slack_bot_token": SecretStr("xoxb-test"), "notify_batch_seconds": 30})()
    monkeypatch.setattr(batching, "get_settings", lambda: settings)
    monkeypatch.setattr(dm, "get_settings", lambda: settings)
    monkeypatch.setattr(dm, "_deliver", lambda token, email, text, blocks: sent["dms"].append((email, text, blocks)))
    return sent


async def seed(db):
    await db.users.insert_many([
        {"user_number": 10, "email": "actor@example.com", "name": "Actor"},
        {"user_number": 11, "email": "watcher@example.com", "name": "Watcher"},
        {"user_number": 12, "email": "mentioned@example.com", "name": "Mentioned"},
    ])
    await db.projects.insert_one({"project_number": PROJECT, "key": "MTDC", "owner_id": None})
    await db.issue_watchers.insert_one({"issue_id": 15, "user_email": "watcher@example.com"})


async def act(db, event_type, **kwargs):
    await create_ticket_notifications(
        db, PROJECT, TICKET, event_type=event_type, message="m", actor_user_id=10, **kwargs
    )


async def test_a_burst_waits_and_then_goes_out_as_one_card_each(mongo_db, slack):
    await seed(mongo_db)

    await act(mongo_db, "ticket_status_changed", old_value="To Do", new_value="In Progress")
    await act(mongo_db, "ticket_commented", excerpt="first")
    await act(mongo_db, "ticket_commented", excerpt="second")

    # Nothing has been sent yet, and the three changes share one waiting group.
    assert slack == {"dms": []}
    groups = await mongo_db.pending_ticket_events.find().to_list(length=None)
    assert len(groups) == 1 and len(groups[0]["items"]) == 3

    # Not due yet: the sender leaves it alone.
    assert await batching.flush_due(mongo_db) == 0
    assert slack == {"dms": []}

    # Due: one claim, one DM to the watcher (not the actor).
    assert await batching.flush_due(mongo_db, now=LATER) == 1
    assert [email for email, *_ in slack["dms"]] == ["watcher@example.com"]
    assert slack["dms"][0][2][0]["text"]["text"] == "MTDC-15  ·  3 updates"

    # The group is gone, so a second sweep (or another replica) sends nothing more.
    assert await batching.flush_due(mongo_db, now=LATER) == 0
    assert len(slack["dms"]) == 1


async def test_a_lone_change_keeps_its_single_change_layout(mongo_db, slack):
    await seed(mongo_db)

    await act(mongo_db, "ticket_status_changed", old_value="To Do", new_value="In Progress")
    await batching.flush_due(mongo_db, now=LATER)

    assert slack["dms"][0][2][0]["text"]["text"] == "MTDC-15: To Do → In Progress"


async def test_the_actor_of_one_change_still_hears_about_the_others(mongo_db, slack):
    await seed(mongo_db)
    await mongo_db.issue_watchers.insert_one({"issue_id": 15, "user_email": "actor@example.com"})

    await act(mongo_db, "ticket_commented", excerpt="mine")  # made by actor (10)
    await create_ticket_notifications(  # made by the watcher (11)
        mongo_db, PROJECT, TICKET, event_type="ticket_commented", message="m", actor_user_id=11, excerpt="theirs"
    )
    await batching.flush_due(mongo_db, now=LATER)

    by_person = {email: blocks[0]["text"]["text"] for email, _, blocks in slack["dms"]}
    # Each is told only about the other person's comment, so each sees a single-change card.
    assert by_person == {
        "watcher@example.com": "New comment on MTDC-15",
        "actor@example.com": "New comment on MTDC-15",
    }


async def test_a_mention_is_sent_at_once_and_not_held(mongo_db, slack):
    await seed(mongo_db)

    await act(mongo_db, "ticket_commented", excerpt="cc", mention_text="<p>cc @mentioned</p>")

    assert [email for email, *_ in slack["dms"]] == ["mentioned@example.com"]
    group = await mongo_db.pending_ticket_events.find_one()
    # The watcher waits for the group card; the mentioned person is not queued a second time.
    assert group["items"][0]["recipients"] == ["watcher@example.com"]


async def test_an_assignment_is_not_held(mongo_db, slack):
    await seed(mongo_db)
    ticket = {**TICKET, "assignee_email": "mentioned@example.com"}

    await create_ticket_notifications(
        mongo_db, PROJECT, ticket, event_type="ticket_assigned", message="m", actor_user_id=10,
        new_value="Mentioned",
    )

    assert "mentioned@example.com" in [email for email, *_ in slack["dms"]]
    assert await mongo_db.pending_ticket_events.count_documents({}) == 0


async def test_a_muted_kind_is_left_out_of_the_card(mongo_db, slack):
    await seed(mongo_db)
    await mongo_db.notification_preferences.insert_one({"user_id": 11, "slack_comments": False})

    await act(mongo_db, "ticket_status_changed", old_value="To Do", new_value="Done")
    await act(mongo_db, "ticket_commented", excerpt="muted")
    await batching.flush_due(mongo_db, now=LATER)

    # The watcher muted comments, so their DM is the lone status change, not a group card.
    assert slack["dms"][0][2][0]["text"]["text"] == "MTDC-15: To Do → Done"


async def test_an_edit_is_not_held_since_watchers_are_never_messaged_about_it(mongo_db, slack):
    await seed(mongo_db)

    await act(mongo_db, "ticket_updated")

    assert slack == {"dms": []}
    assert await mongo_db.pending_ticket_events.count_documents({}) == 0


async def test_a_wait_of_zero_sends_everything_at_once(mongo_db, slack, monkeypatch):
    await seed(mongo_db)
    settings = type("S", (), {"slack_bot_token": SecretStr("xoxb-test"), "notify_batch_seconds": 0})()
    monkeypatch.setattr(batching, "get_settings", lambda: settings)
    monkeypatch.setattr(dm, "get_settings", lambda: settings)

    await act(mongo_db, "ticket_commented", excerpt="now")

    assert [email for email, *_ in slack["dms"]] == ["watcher@example.com"]
    assert await mongo_db.pending_ticket_events.count_documents({}) == 0


async def test_without_a_bot_token_nothing_is_held_or_sent(mongo_db, monkeypatch):
    settings = type("S", (), {"slack_bot_token": SecretStr(""), "notify_batch_seconds": 30})()
    monkeypatch.setattr(batching, "get_settings", lambda: settings)
    monkeypatch.setattr(dm, "get_settings", lambda: settings)
    monkeypatch.setattr(dm, "_deliver", lambda *args: pytest.fail("no DM may be sent without a token"))
    await seed(mongo_db)

    await act(mongo_db, "ticket_status_changed", old_value="To Do", new_value="In Progress")

    assert not batching.batching_enabled()
    assert await mongo_db.pending_ticket_events.count_documents({}) == 0
