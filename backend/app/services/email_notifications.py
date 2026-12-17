"""Emails about ticket activity, sent over SMTP.

On only when APP_SMTP_HOST and APP_SMTP_FROM are both set. The caller decides who gets an
email; this module words it and sends it in the background, so a slow or broken mail server
never delays or fails the ticket action. Failures are logged without the recipient's
address or the server's reply, which can repeat it.
"""

from __future__ import annotations

import asyncio
import html
import logging
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import localtime, make_msgid, parseaddr
from typing import TYPE_CHECKING, Optional

from motor.motor_asyncio import AsyncIOMotorDatabase

from ..core.settings import Settings, get_settings
from ..utils.date_rules import to_date

if TYPE_CHECKING:
    from ..integrations.events import NotificationEvent, Recipient

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 10
MAX_COMMENT = 600  # characters of a comment quoted in an email
# Same dots as the app (frontend/src/lib/priority.ts).
PRIORITY_COLORS = {"urgent": "#E34935", "high": "#D99A00", "medium": "#0052CC", "low": "#22A06B"}
# Worker threads are shared with the rest of the app, so an unreachable mail server may
# only ever tie up this many of them.
_slots = asyncio.Semaphore(2)
# While the mail server is down, waiting sends pile up; past this many, new ones are dropped.
MAX_WAITING = 1000
# The event loop keeps only weak references to tasks; this stops one being dropped mid-send.
_tasks: set[asyncio.Task] = set()


def _one_line(text: str) -> str:
    """Collapse line breaks, which are not allowed in a header."""
    return " ".join((text or "").split())


def _comment_text(comment: str) -> str:
    """A comment as plain text (it may be rich-text HTML), cut to a readable length."""
    text = re.sub(r"(?i)<br\s*/?>|</(p|div|li|h[1-6]|tr|blockquote)>", "\n", comment or "")
    text = html.unescape(re.sub(r"</?[a-zA-Z][^<>]*>", " ", text))  # real tags only: "a < b" stays
    text = "\n".join(line for line in (" ".join(raw.split()) for raw in text.splitlines()) if line)
    return text if len(text) <= MAX_COMMENT else text[: MAX_COMMENT - 1].rstrip() + "…"


def _action(event: NotificationEvent, kind: str) -> str:
    """What the actor did, worded to follow their name."""
    if kind == "mention":
        return "mentioned you"
    if kind == "assignee":
        return "assigned this ticket to you"
    return {
        "ticket_assigned": "changed the assignee",
        "ticket_status_changed": "changed the status",
        "ticket_commented": "commented",
    }.get(event.type, "updated this ticket")


def _details(event: NotificationEvent, ticket: dict, project: str) -> list[tuple[str, str]]:
    """The labelled lines under the title; whatever is not known is left out."""
    # getattr: the public repo's events may not carry these two yet.
    old, new = getattr(event, "old_value", None), getattr(event, "new_value", None)
    due = to_date(ticket.get("due_date"))  # a string on subtasks
    rows = [
        ("Status", (f"{old} → {new}" if old else new) if event.type == "ticket_status_changed" else None),
        ("Assignee", new if event.type == "ticket_assigned" else None),
        ("Project", project),
        ("Priority", str(ticket.get("priority") or "").capitalize()),
        ("Due date", f"{due.day} {due:%b %Y}" if due else None),
    ]
    return [(label, text) for label, value in rows if (text := _one_line(value))]


def _pill(text: str, style: str) -> str:
    return f'<span style="display:inline-block;border-radius:12px;padding:3px 12px;{style}">{html.escape(text)}</span>'


def _html(
    actor: str, action: str, key: str, title: str, details: dict[str, str], old_status: str,
    comment: str, url: str, why: str,
) -> str:
    """The formatted version: the person, what they said or changed, then the ticket as a card.

    Tables and inline styles, because mail apps ignore most other CSS.
    """
    esc = html.escape
    table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0"'
    grey, blue = "background:#EBECF0;color:#42526E", "background:#DEEBFF;color:#0747A6;font-weight:600"

    change = ""
    if "Status" in details:
        change = _pill(details["Status"].removeprefix(f"{old_status} → "), blue)
        if old_status:
            change = _pill(old_status, grey) + '<span style="color:#5E6C84">&nbsp; → &nbsp;</span>' + change
    elif "Assignee" in details:
        change = _pill(details["Assignee"], blue)
    if change:
        if not action.startswith("changed"):  # "mentioned you" does not say what the pills are
            change = f'<span style="color:#5E6C84">{"Status" if "Status" in details else "Assignee"}:</span>&nbsp; {change}'
        change = f'<tr><td></td><td style="padding:14px 0 0;font-size:13px;line-height:20px">{change}</td></tr>'
    bubble = (
        f'<tr><td></td><td style="padding:10px 0 0"><table {table}><tr><td style="padding:14px 18px;background:#F0F5FF;'
        'border-radius:4px 14px 14px 14px;color:#172B4D;font-size:15px;line-height:23px;word-break:break-word">'
        f'{esc(comment).replace(chr(10), "<br>")}</td></tr></table></td></tr>'
    ) if comment else ""

    place = esc(key) + (f' in {esc(details["Project"])}' if "Project" in details else "")
    facts = []
    if "Priority" in details:
        dot = PRIORITY_COLORS.get(details["Priority"].lower(), "#5E6C84")
        facts.append(f'<span style="color:{dot}">●</span> {esc(details["Priority"])}')
    if "Due date" in details:
        facts.append(f'Due {esc(details["Due date"])}')
    facts_line = (
        f'<tr><td style="padding:8px 20px 0;color:#5E6C84;font-size:13px;line-height:20px">{" &nbsp;&nbsp; ".join(facts)}</td></tr>'
    ) if facts else ""
    initials = "".join(word[0] for word in actor.split()[:2]).upper()

    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#F4F5F7">
<table {table} style="background:#F4F5F7;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"><tr><td align="left" style="padding:24px 16px">
<table {table} style="max-width:560px;text-align:left">
<tr><td style="padding:28px;background:#FFFFFF;border-radius:12px">
<table {table}>
<tr><td width="52" valign="top"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="40" height="40" align="center" style="background:#0052CC;border-radius:20px;color:#FFFFFF;font-size:14px;font-weight:600">{esc(initials)}</td></tr></table></td>
<td style="color:#42526E;font-size:15px;line-height:22px"><span style="color:#172B4D;font-weight:600">{esc(actor)}</span><br>{esc(action)}</td></tr>
{change}{bubble}</table>
<table {table}><tr><td height="24" style="font-size:0;line-height:24px">&nbsp;</td></tr></table>
<table {table} style="border:1px solid #DFE1E6;border-radius:10px">
<tr><td style="padding:18px 20px 0;color:#5E6C84;font-size:12px;line-height:18px">{place}</td></tr>
<tr><td style="padding:2px 20px 0;color:#172B4D;font-size:17px;line-height:24px;font-weight:600;word-break:break-word">{esc(title)}</td></tr>
{facts_line}<tr><td height="18" style="font-size:0;line-height:18px">&nbsp;</td></tr>
<tr><td style="padding:13px 20px;border-top:1px solid #DFE1E6"><a href="{esc(url)}" style="color:#0052CC;font-size:14px;font-weight:600;text-decoration:none">View ticket</a></td></tr>
</table>
</td></tr>
<tr><td style="padding:16px 28px 0;color:#5E6C84;font-size:12px;line-height:18px">{esc(why)}</td></tr>
</table></td></tr></table></body></html>
"""


def build_email(
    event: NotificationEvent, recipient: Recipient, sender: str,
    ticket: Optional[dict] = None, project: str = "", show_comment: bool = False,
) -> EmailMessage:
    """One recipient's email, as plain text and as formatted HTML with the same content."""
    if recipient.kind == "mention":
        happened, why = "You were mentioned", "You are getting this because you were mentioned."
    elif recipient.kind == "assignee":
        happened, why = "Assigned to you", "You are getting this because the ticket is assigned to you."
    else:
        happened = event.label().removesuffix(" on")  # "New comment on" -> "New comment"
        why = "You are getting this because you watch this ticket."
    key, title = _one_line(event.ticket_key), _one_line(event.ticket_title)
    actor, action = _one_line(event.actor_name) or "Someone", _action(event, recipient.kind)
    rows = _details(event, ticket or {}, project)
    comment = _comment_text(getattr(event, "excerpt", None) or "") if show_comment else ""

    message = EmailMessage()
    message["Subject"] = f"{happened} - {key}: {title}"
    message["From"] = sender
    message["To"] = recipient.email
    message["Date"] = localtime()
    message["Message-ID"] = make_msgid(domain=parseaddr(sender)[1].rpartition("@")[2] or "localhost")
    message["Auto-Submitted"] = "auto-generated"  # no out-of-office replies
    blocks = [
        f"{actor} {action}",
        "\n".join([f"{key}: {title}", *(f"{label}: {value}" for label, value in rows)]),
        "\n".join(f"> {line}" for line in comment.splitlines()),
        event.ticket_url,
        why,
    ]
    # Quoted-printable: plain ASCII on the wire, so an old relay cannot garble it.
    message.set_content("\n\n".join(block for block in blocks if block) + "\n", cte="quoted-printable")
    message.add_alternative(
        _html(
            actor, action, key, title, dict(rows), _one_line(getattr(event, "old_value", None) or ""),
            comment, event.ticket_url, why,
        ),
        subtype="html", cte="quoted-printable",
    )
    return message


def _reason(err: Exception) -> str:
    """Why a send failed, without the error's own text: SMTP errors quote the recipient."""
    code = getattr(err, "smtp_code", None)
    return f"{type(err).__name__} {code}" if code else type(err).__name__


def _send(
    settings: Settings, event: NotificationEvent, recipients: list[Recipient],
    ticket: dict, project: str, can_read: set[str],
) -> None:
    """Blocking: run in a thread. One connection, one separate email per recipient."""
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=TIMEOUT_SECONDS) as server:
        if settings.smtp_starttls:
            server.starttls(context=ssl.create_default_context())
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password.get_secret_value())
        for recipient in recipients:
            try:
                server.send_message(build_email(
                    event, recipient, settings.smtp_from, ticket, project, show_comment=recipient.email in can_read,
                ))
            except smtplib.SMTPServerDisconnected:
                raise  # the connection is gone, so the rest would fail too
            except Exception as err:  # one bad address must not stop the rest
                logger.warning("Ticket email failed for a %s recipient: %s", recipient.kind, _reason(err))


async def _members(db: AsyncIOMotorDatabase, project_id: int, users: list[dict]) -> set[str]:
    """The emails, among `users`, of people who can open the project."""
    rows = await db["project_members"].find({
        "project_id": project_id,
        "$or": [
            {"user_email": {"$in": [u["email"] for u in users]}},
            {"user_id": {"$in": [u["user_number"] for u in users if u.get("user_number")]}},
        ],
        "$and": [{"$or": [{"active": True}, {"active": {"$exists": False}}]}],
    }).to_list(length=None)
    emails, ids = {r.get("user_email") for r in rows}, {r.get("user_id") for r in rows} - {None}
    return {
        u["email"] for u in users
        if u.get("role") == "admin" or u["email"] in emails or u.get("user_number") in ids
    }


async def _send_in_background(
    db: AsyncIOMotorDatabase, settings: Settings, event: NotificationEvent, recipients: list[Recipient], ticket: dict
) -> None:
    try:
        # Someone who has left may still be a watcher, and unlike a chat account their
        # mailbox may still receive mail.
        users = await db["users"].find(
            {"email": {"$in": [r.email for r in recipients]}},
            {"email": 1, "user_number": 1, "role": 1, "is_active": 1},
        ).to_list(length=None)
        left = {u["email"] for u in users if u.get("is_active") is False}
        recipients = [r for r in recipients if r.email not in left]
        if not recipients:
            return
        # A watcher may have been removed from the project, and anyone can be mentioned:
        # they hear that something happened, but only members are shown the comment.
        can_read = await _members(db, event.project_id, users)
        project = await db["projects"].find_one({"project_number": event.project_id}, {"name": 1}) or {}
        async with _slots:
            await asyncio.to_thread(_send, settings, event, recipients, ticket, project.get("name") or "", can_read)
    except Exception as err:
        logger.warning("Ticket emails failed: %s", _reason(err))


def queue_ticket_emails(
    db: AsyncIOMotorDatabase, event: NotificationEvent, recipients: list[Recipient], ticket: dict
) -> None:
    """Email each recipient about `event`, in the background. Does nothing when SMTP is not set up."""
    settings = get_settings()
    if not settings.smtp_host or not settings.smtp_from or not recipients:
        return
    if len(_tasks) >= MAX_WAITING:
        logger.warning("Ticket emails dropped: %d sends are already waiting", len(_tasks))
        return
    task = asyncio.create_task(_send_in_background(db, settings, event, list(recipients), ticket))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
