"""GRID-149: Slack DMs about ticket activity, sent by the grid bot, honouring per-user mutes."""

import pytest
from pydantic import SecretStr

from app.integrations.events import (
    EVENT_TICKET_ASSIGNED,
    EVENT_TICKET_COMMENTED,
    EVENT_TICKET_CREATED,
    EVENT_TICKET_STATUS_CHANGED,
    KIND_ASSIGNEE,
    KIND_MENTION,
    KIND_WATCHER,
    NotificationEvent,
    Recipient,
)
from app.integrations.providers.slack import dm

pytestmark = pytest.mark.anyio


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs

    async def find_one(self, query, projection=None):
        for doc in self.docs:
            if all(doc.get(k) == v for k, v in query.items()):
                return doc
        return None


class FakeDb:
    def __init__(self, users, prefs):
        self.collections = {"users": FakeCollection(users), "notification_preferences": FakeCollection(prefs)}

    def __getitem__(self, name):
        return self.collections[name]


USERS = [{"email": "ann@x.com", "user_number": 1}, {"email": "bob@x.com", "user_number": 2}]


def event(event_type, *recipients):
    return NotificationEvent(
        project_id=1, type=event_type, message="m", ticket_key="MTDC-1", ticket_title="Fix",
        ticket_url="http://app/projects/1/board?ticketId=1", actor_name="Zed", recipients=list(recipients),
    )


@pytest.fixture
def sent(monkeypatch):
    log = []
    monkeypatch.setattr(dm, "_deliver", lambda token, email, text, blocks: log.append((email, text, blocks)))
    settings = type("S", (), {"slack_bot_token": SecretStr("xoxb-test")})()
    monkeypatch.setattr(dm, "get_settings", lambda: settings)
    return log


async def test_assignee_is_told_a_ticket_was_created_for_them(sent):
    await dm.send_ticket_dms(FakeDb(USERS, []), event(EVENT_TICKET_CREATED, Recipient("ann@x.com", KIND_ASSIGNEE)))
    assert len(sent) == 1
    assert sent[0][1].startswith("New ticket for you: MTDC-1")
    assert sent[0][2][-1]["elements"][0]["url"].endswith("ticketId=1")


@pytest.mark.parametrize(
    "event_type,pref",
    [
        (EVENT_TICKET_ASSIGNED, "slack_assigned"),
        (EVENT_TICKET_CREATED, "slack_assigned"),
        (EVENT_TICKET_STATUS_CHANGED, "slack_status_changes"),
        (EVENT_TICKET_COMMENTED, "slack_comments"),
    ],
)
async def test_each_mute_stops_only_its_own_events(sent, event_type, pref):
    kind = KIND_ASSIGNEE if event_type in (EVENT_TICKET_ASSIGNED, EVENT_TICKET_CREATED) else KIND_WATCHER
    db = FakeDb(USERS, [{"user_id": 1, pref: False}])
    await dm.send_ticket_dms(db, event(event_type, Recipient("ann@x.com", kind), Recipient("bob@x.com", kind)))
    assert [e for e, *_ in sent] == ["bob@x.com"]


async def test_other_mutes_do_not_block(sent):
    db = FakeDb(USERS, [{"user_id": 1, "slack_comments": False}])
    await dm.send_ticket_dms(db, event(EVENT_TICKET_STATUS_CHANGED, Recipient("ann@x.com", KIND_WATCHER)))
    assert len(sent) == 1


async def test_mentions_are_never_muted(sent):
    db = FakeDb(USERS, [{"user_id": 1, "slack_comments": False}])
    await dm.send_ticket_dms(db, event(EVENT_TICKET_COMMENTED, Recipient("ann@x.com", KIND_MENTION)))
    assert len(sent) == 1


async def test_nothing_is_sent_without_a_bot_token(monkeypatch):
    called = []
    monkeypatch.setattr(dm, "_deliver", lambda *a: called.append(a))
    settings = type("S", (), {"slack_bot_token": SecretStr("")})()
    monkeypatch.setattr(dm, "get_settings", lambda: settings)
    await dm.send_ticket_dms(FakeDb(USERS, []), event(EVENT_TICKET_CREATED, Recipient("ann@x.com", KIND_ASSIGNEE)))
    assert called == []


async def test_one_failure_does_not_stop_the_rest(monkeypatch):
    log = []

    def deliver(token, email, text, blocks):
        if email == "ann@x.com":
            raise RuntimeError("slack down")
        log.append(email)

    monkeypatch.setattr(dm, "_deliver", deliver)
    settings = type("S", (), {"slack_bot_token": SecretStr("xoxb-test")})()
    monkeypatch.setattr(dm, "get_settings", lambda: settings)
    await dm.send_ticket_dms(
        FakeDb(USERS, []),
        event(EVENT_TICKET_COMMENTED, Recipient("ann@x.com", KIND_WATCHER), Recipient("bob@x.com", KIND_WATCHER)),
    )
    assert log == ["bob@x.com"]


def test_a_status_change_leads_with_the_new_status():
    ev = event(EVENT_TICKET_STATUS_CHANGED, Recipient("ann@x.com", KIND_WATCHER))
    ev.old_value, ev.new_value = "To Do", "In Progress"
    text, blocks = dm.render_dm(KIND_WATCHER, ev)
    assert text.startswith("MTDC-1: To Do → In Progress")
    assert blocks[0]["text"]["text"] == "MTDC-1: To Do → In Progress"
    assert "*Status:*  To Do  →  *In Progress*" in blocks[1]["text"]["text"]


def test_a_comment_is_quoted_and_stripped_of_markup():
    ev = event(EVENT_TICKET_COMMENTED, Recipient("ann@x.com", KIND_WATCHER))
    ev.excerpt = "<p>Looks <b>good</b> &amp; ready</p>"
    _, blocks = dm.render_dm(KIND_WATCHER, ev)
    assert blocks[0]["text"]["text"] == "New comment on MTDC-1"
    assert blocks[2]["text"]["text"] == "> Looks good &amp; ready"


def test_ticket_text_cannot_inject_slack_markup():
    ev = event(EVENT_TICKET_COMMENTED, Recipient("ann@x.com", KIND_WATCHER))
    ev.ticket_title = "<!channel> a & b"
    _, blocks = dm.render_dm(KIND_WATCHER, ev)
    assert "<!channel>" not in blocks[1]["text"]["text"]
    assert "&lt;!channel&gt; a &amp; b" in blocks[1]["text"]["text"]


def test_a_long_comment_is_cut_short():
    ev = event(EVENT_TICKET_COMMENTED, Recipient("ann@x.com", KIND_WATCHER))
    ev.excerpt = "word " * 200
    _, blocks = dm.render_dm(KIND_WATCHER, ev)
    assert len(blocks[2]["text"]["text"]) <= 284 and blocks[2]["text"]["text"].endswith("…")


def test_a_dm_is_sent_without_a_link_preview(monkeypatch):
    posted = {}

    class FakeWeb:
        def conversations_open(self, users):
            return {"channel": {"id": "D1"}}

        def chat_postMessage(self, **kwargs):
            posted.update(kwargs)

    monkeypatch.setattr(dm.client, "find_slack_user_by_email", lambda token, email: "U1")
    monkeypatch.setattr(dm.client, "_client", lambda token: FakeWeb())

    assert dm._deliver("xoxb-test", "ann@x.com", "hi", []) is None
    assert posted["unfurl_links"] is False and posted["unfurl_media"] is False
