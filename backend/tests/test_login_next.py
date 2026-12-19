"""Sign-in returns to the page that was opened (e.g. a ticket link from an email), never to another site."""

import pytest

from app.routes.auth import _safe_next


@pytest.mark.parametrize("raw, expected", [
    ("/projects/7/board?ticketId=15", "/projects/7/board?ticketId=15"),
    (None, "/dashboard"),
    ("", "/dashboard"),
    ("https://evil.com", "/dashboard"),
    ("//evil.com", "/dashboard"),
    ("/\\evil.com", "/dashboard"),
    ("/\t/evil.com", "/dashboard"),
    ("/login?next=/x", "/dashboard"),
])
def test_safe_next(raw, expected):
    assert _safe_next(raw) == expected
