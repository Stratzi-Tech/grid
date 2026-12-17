"""Direct messages about ticket activity, sent by the grid bot.

These use the workspace-wide bot token, so a person is reached whatever their project has
connected. Who gets a message is decided by the caller (it arrives as
``event.recipients``); this module only honours each person's own mute choices and delivers.
"""

from __future__ import annotations

import asyncio
import html
import logging
import re
from typing import Optional

from motor.motor_asyncio import AsyncIOMotorDatabase

from ....core.settings import get_settings
from ...events import (
    EVENT_TICKET_ASSIGNED,
    EVENT_TICKET_COMMENTED,
    EVENT_TICKET_CREATED,
    EVENT_TICKET_STATUS_CHANGED,
    KIND_ASSIGNEE,
    KIND_MENTION,
    NotificationEvent,
)
from . import client

logger = logging.getLogger(__name__)

# The per-user switch (in notification_preferences) that mutes each kind of event.
# Everything is on until the person turns it off.
MUTE_PREFERENCE_BY_EVENT = {
    EVENT_TICKET_CREATED: "slack_assigned",
    EVENT_TICKET_ASSIGNED: "slack_assigned",
    EVENT_TICKET_STATUS_CHANGED: "slack_status_changes",
    EVENT_TICKET_COMMENTED: "slack_comments",
}


def _escape(text: str) -> str:
    """Escape the three characters Slack treats as markup, so ticket text cannot break a message."""
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _excerpt(text: Optional[str], limit: int = 280) -> str:
    """Plain, single-paragraph preview of a comment (comments may hold rich-text HTML)."""
    plain = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(text or ""))).strip()
    return plain if len(plain) <= limit else plain[: limit - 1].rstrip() + "…"


def _headline(kind: str, event: NotificationEvent) -> str:
    """The one line that says what happened. It goes in the large header and in the
    notification popup, so the actual change is the first thing seen."""
    key = event.ticket_key
    if kind == KIND_MENTION:
        return f"You were mentioned on {key}"
    if kind == KIND_ASSIGNEE:
        return f"New ticket for you: {key}" if event.type == EVENT_TICKET_CREATED else f"Assigned to you: {key}"
    if event.type == EVENT_TICKET_STATUS_CHANGED and event.new_value:
        change = f"{event.old_value} → {event.new_value}" if event.old_value else event.new_value
        return f"{key}: {change}"
    if event.type == EVENT_TICKET_ASSIGNED and event.new_value:
        return f"{key} assigned to {event.new_value}"
    if event.type == EVENT_TICKET_COMMENTED:
        return f"New comment on {key}"
    return f"{event.label()}: {key}"


def render_dm(kind: str, event: NotificationEvent) -> tuple[str, list]:
    """Build the (fallback text, blocks) of a DM: a bold headline, the ticket, any quoted
    comment, who did it, and a button that opens the ticket."""
    headline = _headline(kind, event)
    blocks: list = [{"type": "header", "text": {"type": "plain_text", "text": headline[:150], "emoji": True}}]

    ticket_line = f"<{event.ticket_url}|*{_escape(event.ticket_key)}*>  {_escape(event.ticket_title)}"
    if event.type == EVENT_TICKET_STATUS_CHANGED and event.new_value and kind != KIND_MENTION:
        old = f"{_escape(event.old_value)}  →  " if event.old_value else ""
        ticket_line += f"\n\n*Status:*  {old}*{_escape(event.new_value)}*"
    blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": ticket_line}})

    quote = _excerpt(event.excerpt)
    if quote and event.type == EVENT_TICKET_COMMENTED:
        blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": "> " + _escape(quote)}})

    blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": f"by *{_escape(event.actor_name)}*"}]})
    blocks.append(
        {
            "type": "actions",
            "elements": [
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "View ticket"},
                    "url": event.ticket_url,
                    "style": "primary",
                }
            ],
        }
    )
    return f"{headline} · {event.ticket_title} (by {event.actor_name})", blocks


async def _is_muted(db: AsyncIOMotorDatabase, email: str, kind: str, event_type: str) -> bool:
    """True when this person switched off DMs for this kind of event.

    Mentions are never muted: someone addressed you directly.
    """
    key = MUTE_PREFERENCE_BY_EVENT.get(event_type)
    if kind == KIND_MENTION or not key:
        return False
    user = await db["users"].find_one({"email": email}, {"user_number": 1})
    if not user:
        return False
    prefs = await db["notification_preferences"].find_one({"user_id": user.get("user_number")}) or {}
    return prefs.get(key, True) is False


def _deliver(bot_token: str, email: str, text: str, blocks: list) -> Optional[str]:
    """Blocking Slack calls for one DM; run in a thread. Returns the reason it was skipped, if any."""
    slack_user_id = client.find_slack_user_by_email(bot_token, email)
    if not slack_user_id:
        return "no Slack user with this email"
    web = client._client(bot_token)
    channel = web.conversations_open(users=slack_user_id)["channel"]["id"]
    # No link preview: the ticket link would otherwise unfurl into a large card of the Grid site.
    web.chat_postMessage(channel=channel, text=text, blocks=blocks, unfurl_links=False, unfurl_media=False)
    return None


async def send_ticket_dms(db: AsyncIOMotorDatabase, event: NotificationEvent) -> None:
    """DM every recipient of `event` who has not muted it. Failures are logged, never raised."""
    bot_token = get_settings().slack_bot_token.get_secret_value()
    if not bot_token or not event.recipients:
        return

    for recipient in event.recipients:
        try:
            if await _is_muted(db, recipient.email, recipient.kind, event.type):
                continue
            text, blocks = render_dm(recipient.kind, event)
            skipped = await asyncio.to_thread(_deliver, bot_token, recipient.email, text, blocks)
            if skipped:
                logger.warning("Slack DM skipped for a %s recipient: %s", recipient.kind, skipped)
        except Exception as err:  # one person failing must not stop the rest
            logger.warning("Slack DM failed for a %s recipient: %s", recipient.kind, err)
