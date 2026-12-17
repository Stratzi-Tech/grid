"""Hold-and-group delivery of ticket notifications to Slack.

Status changes and comments are not sent the moment they happen. Each one is written to
`pending_ticket_events`, one waiting group per ticket, which is due `notify_batch_seconds`
after the first change. A loop run by the app (see main.py) sends every group whose time is
up as ONE card, a direct message from the grid bot to each watcher.

The waiting groups live in MongoDB, not in memory, so a restart does not lose them and
several backend replicas can run the loop: a group is claimed with an atomic
find-and-delete, so only one replica ever sends it.

Not held, because they are for one person and need quick eyes: assignment, creation and
@mentions. The webhook provider is also unchanged and still gets every event at once.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo.errors import DuplicateKeyError

from ..core.settings import get_settings
from .events import (
    EVENT_TICKET_COMMENTED,
    EVENT_TICKET_STATUS_CHANGED,
    KIND_WATCHER,
    NotificationEvent,
)
from .providers.slack import cards, dm

logger = logging.getLogger(__name__)

COLLECTION = "pending_ticket_events"
# How often the loop looks for groups that are due. The wait is therefore the setting
# plus up to this many seconds.
POLL_SECONDS = 5
# Watchers are DM'd only about these.
DM_EVENT_TYPES = (EVENT_TICKET_STATUS_CHANGED, EVENT_TICKET_COMMENTED)


def batching_enabled() -> bool:
    """False when there is no bot token (nothing would be sent) or the wait is set to 0
    (every event is then sent at once)."""
    settings = get_settings()
    return bool(settings.slack_bot_token.get_secret_value()) and settings.notify_batch_seconds > 0


async def queue_change(
    db: AsyncIOMotorDatabase,
    *,
    project_id: int,
    ticket_doc: dict,
    ticket_url: str,
    event: NotificationEvent,
    watcher_emails: list[str],
) -> None:
    """Add one change to the ticket's waiting group, opening the group if there is none.

    `watcher_emails` are the people to DM about this change; the actor is already left out.
    """
    item = {
        "type": event.type,
        "actor_name": event.actor_name,
        "old_value": event.old_value,
        "new_value": event.new_value,
        "excerpt": event.excerpt,
        "recipients": watcher_emails,
        "at": datetime.now(timezone.utc),
    }
    due_at = datetime.now(timezone.utc) + timedelta(seconds=get_settings().notify_batch_seconds)
    update = {
        "$push": {"items": item},
        "$set": {
            "project_id": project_id,
            "ticket_key": ticket_doc.get("key", ""),
            "ticket_title": ticket_doc.get("title", ""),
            "ticket_url": ticket_url,
        },
        # Fixed window: the clock starts at the first change and later ones do not push it back.
        "$setOnInsert": {"due_at": due_at},
    }
    query = {"ticket_id": ticket_doc.get("ticket_number")}
    try:
        await db[COLLECTION].update_one(query, update, upsert=True)
    except DuplicateKeyError:
        # Two changes opened the group at the same instant; the other won, so join its group.
        await db[COLLECTION].update_one(query, update, upsert=True)


def _single_event(group: dict, item: dict) -> NotificationEvent:
    """A lone change is told with its normal single-change layout, not a group card."""
    return NotificationEvent(
        project_id=group["project_id"],
        type=item["type"],
        message="",
        ticket_key=group["ticket_key"],
        ticket_title=group["ticket_title"],
        ticket_url=group["ticket_url"],
        actor_name=item["actor_name"],
        old_value=item.get("old_value"),
        new_value=item.get("new_value"),
        excerpt=item.get("excerpt"),
    )


def _dm_card(group: dict, items: list[dict]) -> Optional[tuple[str, list]]:
    if len(items) == 1:
        return dm.render_dm(KIND_WATCHER, _single_event(group, items[0]))
    return cards.group_card(
        ticket_key=group["ticket_key"], ticket_title=group["ticket_title"], ticket_url=group["ticket_url"], items=items
    )


async def _send_dms(db: AsyncIOMotorDatabase, group: dict) -> None:
    """Each watcher gets one card with the changes meant for them that they have not muted."""
    bot_token = get_settings().slack_bot_token.get_secret_value()
    if not bot_token:
        return
    per_person: dict[str, list[dict]] = {}
    for item in group["items"]:
        if item["type"] in DM_EVENT_TYPES:
            for email in item.get("recipients") or []:
                per_person.setdefault(email, []).append(item)

    for email, items in per_person.items():
        try:
            items = [i for i in items if not await dm._is_muted(db, email, KIND_WATCHER, i["type"])]
            card = _dm_card(group, items) if items else None
            if not card:
                continue
            skipped = await asyncio.to_thread(dm._deliver, bot_token, email, card[0], card[1])
            if skipped:
                logger.warning("Slack grouped DM skipped for a watcher: %s", skipped)
        except Exception as err:  # one person failing must not stop the rest
            logger.warning("Slack grouped DM failed for a watcher: %s", err)


async def flush_due(db: AsyncIOMotorDatabase, now: Optional[datetime] = None) -> int:
    """Send every group whose time is up. Returns how many groups were claimed."""
    claimed = 0
    while True:
        # Claim by deleting: atomic, so with several replicas exactly one sends each group.
        group = await db[COLLECTION].find_one_and_delete(
            {"due_at": {"$lte": now or datetime.now(timezone.utc)}}, sort=[("due_at", 1)]
        )
        if not group:
            return claimed
        claimed += 1
        try:
            await _send_dms(db, group)
        except Exception as err:  # a failed card is logged, never retried, like a single event
            logger.warning("Grouped notification failed: %s", err, exc_info=True)


async def run_loop(db: AsyncIOMotorDatabase) -> None:
    """Background loop started with the app; stopped by cancelling the task."""
    while True:
        try:
            await flush_due(db)
        except Exception:
            logger.warning("Notification batch sender temporarily unavailable", exc_info=True)
        await asyncio.sleep(POLL_SECONDS)
