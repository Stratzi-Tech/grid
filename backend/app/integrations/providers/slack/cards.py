"""The grouped Slack card: one message that sums up a burst of changes on one ticket.

A lone change keeps its own single-change layout (see dm.render_dm); this card is for
two or more.
"""

from __future__ import annotations

from typing import Optional

from ...events import EVENT_TICKET_COMMENTED, EVENT_TICKET_STATUS_CHANGED, EVENT_TICKET_UPDATED
from .dm import _escape, _excerpt

# Comments quoted on the card; any older ones are only counted.
MAX_QUOTED_COMMENTS = 3
QUOTE_LENGTH = 160


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def _names(items: list[dict]) -> str:
    """Who made the changes, each once, in order: "Ann", "Ann and Bob", "Ann, Bob and Cy"."""
    seen: list[str] = []
    for item in items:
        name = item.get("actor_name") or "Someone"
        if name not in seen:
            seen.append(name)
    names = [f"*{_escape(n)}*" for n in seen]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def _status_line(items: list[dict]) -> Optional[str]:
    """One line for the whole status journey: first old value to last new value.

    A status that went somewhere and came back (To Do -> Done -> To Do) changed nothing, so it
    is left out rather than shown as news.
    """
    moves = [i for i in items if i["type"] == EVENT_TICKET_STATUS_CHANGED and i.get("new_value")]
    if not moves:
        return None
    start, end = moves[0].get("old_value"), moves[-1]["new_value"]
    if start == end:
        return None
    before = f"{_escape(start)}  →  " if start else ""
    return f":arrows_counterclockwise:  *Status*   {before}*{_escape(end)}*"


def _comment_blocks(items: list[dict]) -> tuple[Optional[str], Optional[str]]:
    """The "N new comments" line and the quoted newest comments under it."""
    comments = [i for i in items if i["type"] == EVENT_TICKET_COMMENTED]
    if not comments:
        return None, None
    line = f":speech_balloon:  *{_plural(len(comments), 'new comment')}*"
    quotes: list[str] = []
    hidden = len(comments) - MAX_QUOTED_COMMENTS
    if hidden > 0:
        quotes.append(f"_{_plural(hidden, 'earlier comment')} not shown_")
    for c in comments[-MAX_QUOTED_COMMENTS:]:
        text = _excerpt(c.get("excerpt"), QUOTE_LENGTH)
        if text:
            quotes.append(f"> *{_escape(c.get('actor_name') or 'Someone')}:* {_escape(text)}")
    return line, "\n".join(quotes) or None


def _edit_line(items: list[dict]) -> Optional[str]:
    edits = sum(1 for i in items if i["type"] == EVENT_TICKET_UPDATED)
    if not edits:
        return None
    return f":pencil2:  *Ticket details edited*{f'  ×{edits}' if edits > 1 else ''}"


def group_card(
    *, ticket_key: str, ticket_title: str, ticket_url: str, items: list[dict]
) -> Optional[tuple[str, list]]:
    """Build (fallback text, blocks) for a burst of changes, or None when they cancel out."""
    status = _status_line(items)
    comment_line, quotes = _comment_blocks(items)
    edit = _edit_line(items)
    lines = [line for line in (status, comment_line, edit) if line]
    if not lines:
        return None

    count = (
        (1 if status else 0)
        + sum(1 for i in items if i["type"] == EVENT_TICKET_COMMENTED)
        + sum(1 for i in items if i["type"] == EVENT_TICKET_UPDATED)
    )
    headline = f"{ticket_key}  ·  {_plural(count, 'update')}"
    by = _names(items)

    blocks: list = [
        {"type": "header", "text": {"type": "plain_text", "text": headline[:150], "emoji": True}},
        {
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"<{ticket_url}|*{_escape(ticket_key)}*>  {_escape(ticket_title)}"},
        },
        {"type": "section", "text": {"type": "mrkdwn", "text": "\n".join(lines)}},
    ]
    if quotes:
        blocks.append({"type": "section", "text": {"type": "mrkdwn", "text": quotes}})
    blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": f"by {by}"}]})
    blocks.append(
        {
            "type": "actions",
            "elements": [
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "View ticket"},
                    "url": ticket_url,
                    "style": "primary",
                }
            ],
        }
    )
    plain_names = ", ".join(dict.fromkeys(i.get("actor_name") or "Someone" for i in items))
    return f"{ticket_key}: {_plural(count, 'update')} by {plain_names} · {ticket_title}", blocks
