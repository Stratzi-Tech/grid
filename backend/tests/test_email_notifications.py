"""Ticket emails over SMTP: off unless configured, one per recipient, never in the way."""

import asyncio
import smtplib
import threading
from datetime import datetime
from types import SimpleNamespace

import pytest
from pydantic import SecretStr

from app.integrations.events import (
    EVENT_TICKET_COMMENTED,
    KIND_ASSIGNEE,
    KIND_MENTION,
    KIND_WATCHER,
    NotificationEvent,
    Recipient,
)
from app.routes.tickets._notifications import create_ticket_notifications
from app.services import email_notifications

pytestmark = pytest.mark.anyio

PROJECT = 7
TICKET = {"ticket_number": 15, "project_id": PROJECT, "key": "MTDC-15", "title": "Fix login api"}


class FakeSMTP:
    """Stands in for smtplib.SMTP and records what was done with it."""

    instances: list = []

    def __init__(self, host, port, timeout=None):
        self.address, self.timeout = (host, port), timeout
        self.tls = False
        self.credentials = None
        self.sent = []
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def starttls(self, context=None):
        assert context is not None and context.check_hostname  # the certificate is verified
        self.tls = True

    def login(self, username, password):
        assert self.tls  # never before encryption
        self.credentials = (username, password)

    def send_message(self, message):
        self.sent.append(message)


class FakeDb:
    """Every lookup the sender makes finds nothing."""

    def __getitem__(self, name):
        return self

    def find(self, *args):
        return self

    async def to_list(self, length=None):
        return []

    async def find_one(self, *args):
        return None


def configure(monkeypatch, smtp=FakeSMTP, **changes):
    values = {
        "smtp_host": "mail.example.com", "smtp_port": 587, "smtp_username": "grid",
        "smtp_password": SecretStr("s3cret-pass"), "smtp_from": "Grid <grid@example.com>", "smtp_starttls": True,
        **changes,
    }
    monkeypatch.setattr(email_notifications, "get_settings", lambda: SimpleNamespace(**values))
    monkeypatch.setattr(smtplib, "SMTP", smtp)
    FakeSMTP.instances = []


def text_of(message):
    return message.get_body(("plain",)).get_content()


def html_of(message):
    return message.get_body(("html",)).get_content()


async def finish():
    """Wait for the background sends."""
    await asyncio.gather(*email_notifications._tasks)


def event(**changes):
    return NotificationEvent(**{
        "project_id": PROJECT, "type": EVENT_TICKET_COMMENTED, "message": "m", "ticket_key": "MTDC-15",
        "ticket_title": "Fix login api", "ticket_url": "http://app/projects/7/board", "actor_name": "Zed", **changes,
    })


WATCHERS = [Recipient("ann@example.com", KIND_WATCHER), Recipient("bob@example.com", KIND_WATCHER)]


@pytest.mark.parametrize("missing", ["smtp_host", "smtp_from"])
async def test_nothing_happens_unless_host_and_from_are_set(monkeypatch, caplog, missing):
    configure(monkeypatch, **{missing: ""})

    email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS, TICKET)

    assert not email_notifications._tasks
    assert FakeSMTP.instances == [] and caplog.records == []


async def test_each_recipient_gets_their_own_email(monkeypatch):
    configure(monkeypatch)

    email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS, TICKET)
    await finish()

    [server] = FakeSMTP.instances
    assert server.address == ("mail.example.com", 587) and server.timeout == 10
    assert server.credentials == ("grid", "s3cret-pass")
    assert [m["To"] for m in server.sent] == ["ann@example.com", "bob@example.com"]
    message = server.sent[0]
    assert message["From"] == "Grid <grid@example.com>"
    assert message["Subject"] == "New comment - MTDC-15: Fix login api"
    assert message.get_content_type() == "multipart/alternative"
    assert text_of(message) == (
        "Zed commented\n\nMTDC-15: Fix login api\n\nhttp://app/projects/7/board\n\n"
        "You are getting this because you watch this ticket.\n"
    )


async def test_login_and_starttls_are_optional(monkeypatch):
    configure(monkeypatch, smtp_username="", smtp_starttls=False)

    email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS[:1], TICKET)
    await finish()

    [server] = FakeSMTP.instances
    assert not server.tls and server.credentials is None and len(server.sent) == 1


@pytest.mark.parametrize("kind, happened, headline", [
    (KIND_MENTION, "You were mentioned", "Zed mentioned you"),
    (KIND_ASSIGNEE, "Assigned to you", "Zed assigned this ticket to you"),
    (KIND_WATCHER, "New comment", "Zed commented"),
])
def test_the_email_says_why_it_was_sent(kind, happened, headline):
    message = email_notifications.build_email(event(), Recipient("ann@example.com", kind), "grid@example.com")
    assert message["Subject"].startswith(happened) and text_of(message).startswith(headline)
    assert f">Zed</span><br>{headline.removeprefix('Zed ')}<" in html_of(message)


@pytest.mark.parametrize("due", [datetime(2026, 12, 5), "2026-12-05"])  # subtasks store a string
def test_both_versions_show_the_details(due):
    message = email_notifications.build_email(
        event(type="ticket_status_changed", old_value="To Do", new_value="Done"), WATCHERS[0], "grid@example.com",
        {"priority": "high", "due_date": due}, "Billing",
    )
    assert "Status: To Do → Done\nProject: Billing\nPriority: High\nDue date: 5 Dec 2026\n" in text_of(message)
    for shown in (">To Do<", ">Done<", "MTDC-15 in Billing", "High", "Due 5 Dec 2026", 'href="http://app/projects/7/board"'):
        assert shown in html_of(message)
    assert message.as_bytes().isascii()


@pytest.mark.parametrize("old, new, pills", [
    ("To Do", "Dev → QA", [">To Do<", ">Dev → QA<"]),  # an arrow inside a name is not a change
    (None, "Dev → QA", [">Dev → QA<"]),
    ("<b>", "Done", [">&lt;b&gt;<", ">Done<"]),
])
def test_status_pills_show_old_then_new(old, new, pills):
    shown = html_of(email_notifications.build_email(
        event(type="ticket_status_changed", old_value=old, new_value=new), WATCHERS[0], "grid@example.com"
    ))
    places = [shown.index(pill) for pill in pills]
    assert places == sorted(places) and shown.count("border-radius:12px;padding:3px") == len(pills)
    assert "Status:" not in shown  # the line above already says "changed the status"


def test_a_mentioned_person_is_told_what_the_change_is():
    message = email_notifications.build_email(
        event(type="ticket_assigned", new_value="Ann"), Recipient("bob@example.com", KIND_MENTION), "grid@example.com"
    )
    assert "Assignee:" in html_of(message) and ">Ann<" in html_of(message)


@pytest.mark.parametrize("actor, shown", [("  ", "Someone"), ("李 雷", "李 雷"), ("<x>", "&lt;x&gt;")])
def test_odd_names_and_blank_details_are_fine(actor, shown):
    message = email_notifications.build_email(
        event(actor_name=actor), WATCHERS[0], "grid@example.com", {"priority": " ", "due_date": "junk"}, " "
    )
    assert f">{shown}</span>" in html_of(message)
    assert "MTDC-15 in" not in html_of(message) and "●" not in html_of(message) and "Due " not in html_of(message)


def test_watchers_see_the_new_assignee():
    message = email_notifications.build_email(
        event(type="ticket_assigned", new_value="Ann <Lee>"), WATCHERS[0], "grid@example.com"
    )
    assert "Assignee: Ann <Lee>" in text_of(message) and ">Ann &lt;Lee&gt;<" in html_of(message)


def test_an_event_without_the_change_fields_still_works():
    """The public repo's events may not carry old_value, new_value and excerpt."""
    old = SimpleNamespace(**{k: v for k, v in vars(event()).items() if k not in ("old_value", "new_value", "excerpt")})
    old.label = lambda: "Status changed"
    old.type = "ticket_status_changed"
    message = email_notifications.build_email(old, WATCHERS[0], "grid@example.com", show_comment=True)
    assert text_of(message).startswith("Zed changed the status")


def test_a_plain_text_comment_keeps_its_angle_brackets():
    message = email_notifications.build_email(
        event(excerpt="if a < b and c > d then"), WATCHERS[0], "grid@example.com", show_comment=True
    )
    assert "> if a < b and c > d then" in text_of(message)


def test_ticket_and_comment_text_cannot_add_markup():
    message = email_notifications.build_email(
        event(ticket_title="<img src=x>", actor_name="<b>Zed</b>", excerpt="<p>a &lt;script&gt; &amp; b</p><p>second</p>"),
        WATCHERS[0], "grid@example.com", show_comment=True,
    )
    assert "> a <script> & b\n> second\n" in text_of(message)
    assert "a &lt;script&gt; &amp; b<br>second" in html_of(message)
    assert "<img" not in html_of(message) and "<script>" not in html_of(message) and "<b>Zed" not in html_of(message)


def test_a_long_comment_is_cut_short():
    message = email_notifications.build_email(
        event(excerpt="word " * 500), WATCHERS[0], "grid@example.com", show_comment=True
    )
    assert "…" in text_of(message) and len(text_of(message)) < 900


def test_a_line_break_in_a_title_cannot_add_a_header():
    message = email_notifications.build_email(
        event(ticket_title="Fix\r\nBcc: evil@example.com"), WATCHERS[0], "grid@example.com"
    )
    assert message["Bcc"] is None and "\n" not in message["Subject"]


async def test_one_refused_address_does_not_stop_the_rest_or_get_logged(monkeypatch, caplog):
    class Refusing(FakeSMTP):
        def send_message(self, message):
            if message["To"] == "ann@example.com":
                raise smtplib.SMTPRecipientsRefused({"ann@example.com": (550, b"no such user ann@example.com")})
            super().send_message(message)

    configure(monkeypatch, smtp=Refusing)
    email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS, TICKET)
    await finish()

    assert [m["To"] for m in FakeSMTP.instances[0].sent] == ["bob@example.com"]
    assert "SMTPRecipientsRefused" in caplog.text
    assert "ann@example.com" not in caplog.text


@pytest.mark.parametrize("error", [
    OSError("connection refused"),
    TimeoutError("timed out"),
    smtplib.SMTPAuthenticationError(535, b"bad login grid s3cret-pass"),
])
async def test_a_failing_server_is_logged_once_and_never_raises(monkeypatch, caplog, error):
    def broken(*args, **kwargs):
        raise error

    configure(monkeypatch, smtp=broken)
    email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS, TICKET)
    await finish()

    assert len(caplog.records) == 1 and type(error).__name__ in caplog.text
    assert "s3cret-pass" not in caplog.text and "example.com" not in caplog.text


# ---- from a ticket change ---------------------------------------------------------------


async def seed(db):
    await db.users.insert_many([
        {"user_number": 10, "email": "actor@example.com", "name": "Actor"},
        {"user_number": 11, "email": "assignee@example.com", "name": "Assignee"},
        {"user_number": 12, "email": "mentioned@example.com", "name": "Mentioned"},
        {"user_number": 13, "email": "watcher@example.com", "name": "Watcher"},
    ])
    await db.projects.insert_one({"project_number": PROJECT, "key": "MTDC", "owner_id": None})
    await db.issue_watchers.insert_many([
        {"issue_id": 15, "user_email": email}
        for email in ("actor@example.com", "assignee@example.com", "watcher@example.com")
    ])


async def act(db, event_type, **kwargs):
    ticket = {**TICKET, "assignee_email": "assignee@example.com"}
    await create_ticket_notifications(db, PROJECT, ticket, event_type=event_type, message="m", actor_user_id=10, **kwargs)


async def test_assignee_mentioned_and_watchers_get_one_each_and_the_actor_none(mongo_db, monkeypatch):
    await seed(mongo_db)
    configure(monkeypatch)

    await act(mongo_db, "ticket_assigned", mention_text="<p>cc @mentioned</p>")
    await finish()

    sent = {m["To"]: m["Subject"].split(" - ")[0] for s in FakeSMTP.instances for m in s.sent}
    assert sent == {
        "assignee@example.com": "Assigned to you",
        "mentioned@example.com": "You were mentioned",
        "watcher@example.com": "Ticket assigned",
    }
    assert sum(len(s.sent) for s in FakeSMTP.instances) == 3


async def test_a_new_ticket_emails_its_assignee_with_a_link_to_the_ticket(mongo_db, monkeypatch):
    await seed(mongo_db)
    configure(monkeypatch)

    await act(mongo_db, "ticket_created")
    await finish()

    sent = [m for s in FakeSMTP.instances for m in s.sent]
    assert [m["To"] for m in sent] == ["assignee@example.com"]
    assert "/projects/7/board?ticketId=15" in html_of(sent[0])


async def test_watchers_are_emailed_about_a_comment(mongo_db, monkeypatch):
    await seed(mongo_db)
    configure(monkeypatch)

    await act(mongo_db, "ticket_commented")
    await finish()

    assert sorted(m["To"] for s in FakeSMTP.instances for m in s.sent) == [
        "assignee@example.com", "watcher@example.com",
    ]


async def test_only_people_who_can_open_the_project_are_shown_the_comment(mongo_db, monkeypatch):
    await seed(mongo_db)
    await mongo_db.users.update_one({"user_number": 12}, {"$set": {"role": "admin"}})
    await mongo_db.project_members.insert_many([
        {"project_id": PROJECT, "user_email": "assignee@example.com", "active": True},
        {"project_id": PROJECT, "user_email": "watcher@example.com", "active": False},  # removed
        {"project_id": 99, "user_email": "watcher@example.com", "active": True},  # another project
        {"project_id": PROJECT, "user_id": 14},  # an old row: no email, no active field
    ])
    await mongo_db.users.insert_one({"user_number": 14, "email": "legacy@example.com", "name": "Legacy"})
    await mongo_db.issue_watchers.insert_one({"issue_id": 15, "user_email": "legacy@example.com"})
    await mongo_db.projects.update_one({"project_number": PROJECT}, {"$set": {"name": "Billing"}})
    configure(monkeypatch)

    await act(mongo_db, "ticket_commented", excerpt="secret plan", mention_text="@mentioned")
    await finish()

    shown = {m["To"]: "secret plan" in text_of(m) for s in FakeSMTP.instances for m in s.sent}
    assert shown == {
        "assignee@example.com": True, "mentioned@example.com": True, "legacy@example.com": True,
        "watcher@example.com": False,
    }
    assert all("Project: Billing" in text_of(m) for s in FakeSMTP.instances for m in s.sent)
    assert all(("secret plan" in html_of(m)) == shown[m["To"]] for s in FakeSMTP.instances for m in s.sent)


async def test_a_deactivated_watcher_is_not_emailed(mongo_db, monkeypatch):
    await seed(mongo_db)
    await mongo_db.users.update_one({"user_number": 13}, {"$set": {"is_active": False}})
    configure(monkeypatch)

    await act(mongo_db, "ticket_commented")
    await finish()

    assert [m["To"] for s in FakeSMTP.instances for m in s.sent] == ["assignee@example.com"]


async def test_an_outage_ties_up_two_threads_and_a_bounded_queue(monkeypatch, caplog):
    release, started = threading.Event(), []

    def hang(*args, **kwargs):
        started.append(1)
        release.wait(30)
        raise TimeoutError

    configure(monkeypatch, smtp=hang)
    monkeypatch.setattr(email_notifications, "MAX_WAITING", 4)
    monkeypatch.setattr(email_notifications, "_slots", asyncio.Semaphore(2))
    try:
        for _ in range(5):
            email_notifications.queue_ticket_emails(FakeDb(), event(), WATCHERS, TICKET)
        await asyncio.sleep(0.3)
        assert len(started) == 2 and len(email_notifications._tasks) == 4
        assert "dropped" in caplog.text
    finally:
        release.set()
        await finish()


async def test_a_hanging_mail_server_does_not_hold_up_the_ticket_action(mongo_db, monkeypatch):
    await seed(mongo_db)
    release = threading.Event()

    def hang(*args, **kwargs):
        release.wait(30)
        raise TimeoutError

    configure(monkeypatch, smtp=hang)
    try:
        await act(mongo_db, "ticket_commented")
        assert email_notifications._tasks  # the action is done while the send still waits
    finally:
        release.set()
        await finish()
