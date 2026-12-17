"""
Slack SDK wrapper: outbound Slack calls and user lookup.

The forms and cards the bot shows when people reply to it are in forms.py.
"""

from typing import Any, Optional

from slack_sdk import WebClient


def _client(bot_token: str) -> WebClient:
    return WebClient(token=bot_token)


# ---------------------------------------------------------------------------
# Messaging
# ---------------------------------------------------------------------------


async def send_message(bot_token: str, channel_id: str, text: str, blocks: Optional[list] = None) -> dict:
    """Post a message to a Slack channel."""
    client = _client(bot_token)
    kwargs: dict[str, Any] = {"channel": channel_id, "text": text}
    if blocks:
        kwargs["blocks"] = blocks
    resp = client.chat_postMessage(**kwargs, unfurl_links=False, unfurl_media=False)  # no link-preview cards
    return resp.data


# ---------------------------------------------------------------------------
# User lookup (for DM routing)
# ---------------------------------------------------------------------------


def find_slack_user_by_email(bot_token: str, email: str) -> Optional[str]:
    """Look up a Slack user ID by email. Returns None if not found."""
    client = _client(bot_token)
    try:
        resp = client.users_lookupByEmail(email=email)
        return resp["user"]["id"]
    except Exception:
        return None


def users_info_email(bot_token: str, slack_user_id: str) -> Optional[str]:
    """Return a Slack user's email, or None."""
    client = _client(bot_token)
    try:
        resp = client.users_info(user=slack_user_id)
        return resp["user"].get("profile", {}).get("email", "") or None
    except Exception:
        return None
