"""Opening a ticket with a big, image-heavy description stays fast.

* Base64 images written into a description are stored as ticket files and referenced by
  URL, so the ticket itself stays small. One that can't be stored stays inline, untouched.
* History keeps only the lines of the description that changed, not two full copies per
  save, and never sends the full bodies of older entries.
"""

import base64
from datetime import datetime
import struct
import zlib

import pytest

from app.core import settings as settings_mod
from app.core import storage as storage_mod
from app.services.description_diff import description_diff, description_lines

pytestmark = pytest.mark.anyio

PROJECT = 9101
TICKET = 7101
URL = f"/projects/{PROJECT}/tickets/{TICKET}"


def png(seed: int) -> bytes:
    """A real (tiny) PNG, so the content-signature check accepts it."""
    raw = zlib.compress(b"\x00" + bytes([seed % 256, 0, 0]) * 2)
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")


def data_uri(content: bytes, mime: str = "image/png") -> str:
    return f"data:{mime};base64,{base64.b64encode(content).decode()}"


@pytest.fixture(autouse=True)
def storage_tmp(tmp_path, monkeypatch):
    monkeypatch.setenv("APP_STORAGE_URL", "")
    monkeypatch.setenv("APP_DATA_DIR", str(tmp_path / "uploads"))
    monkeypatch.setenv("APP_BACKEND_BASE_URL", "https://api.example.com")
    storage_mod.get_storage.cache_clear()
    settings_mod.get_settings.cache_clear()
    yield
    storage_mod.get_storage.cache_clear()
    settings_mod.get_settings.cache_clear()


@pytest.fixture
async def seeded(mongo_db):
    await mongo_db.projects.insert_one({"project_number": PROJECT, "name": "Images", "key": "IMG"})
    await mongo_db.ticket_statuses.insert_one({"status_number": 1, "project_id": PROJECT, "name": "To Do"})
    await mongo_db.tickets.insert_one({
        "ticket_number": TICKET, "project_id": PROJECT, "key": "IMG-1", "title": "Big one",
        "type": "task", "status_id": 1, "description": "<p>Intro</p>", "created_at": datetime(2026, 1, 1),
    })
    yield mongo_db


# --- description diff ---------------------------------------------------------------------

def test_lines_are_paragraphs_items_and_images():
    html = '<p>Hello <strong>wor</strong>ld</p><ul><li>a</li><li>b &amp; c</li></ul><p><img src="x" alt="login"><img src="y"></p>'
    assert description_lines(html) == ["Hello world", "a", "b & c", "[Image: login] [Image]"]
    assert description_lines("plain\ntext") == ["plain", "text"]


def test_diff_lists_removed_then_added_lines():
    assert description_diff("<p>one</p><p>two</p><p>three</p>", "<p>one</p><p>2</p><p>three</p><p>four</p>") == [
        {"op": "removed", "text": "two"},
        {"op": "added", "text": "2"},
        {"op": "added", "text": "four"},
    ]


def test_formatting_only_change_has_an_empty_diff():
    assert description_diff("<p>x <b>y</b></p>", "<p>x y</p>") == []


# --- inline images ------------------------------------------------------------------------

async def test_inline_image_is_stored_as_a_file_and_referenced_by_url(api, seeded):
    shot = png(1)
    resp = await api.put(URL, json={"description": f'<p>See</p><p><img src="{data_uri(shot)}" alt="shot"></p>'})
    assert resp.status_code == 200, resp.text

    stored = await seeded.ticket_files.find_one({"ticket_id": TICKET, "project_id": PROJECT})
    assert stored is not None and stored["file_type"] == "image/png"
    with storage_mod.get_storage().open("tickets", stored["file_path"]) as handle:
        assert handle.read() == shot  # the very same bytes: nothing lost

    description = (await seeded.tickets.find_one({"ticket_number": TICKET}))["description"]
    n = stored["file_number"]
    assert "data:image" not in description
    assert f'src="https://api.example.com/projects/{PROJECT}/tickets/{TICKET}/files/{n}/download?inline=1"' in description
    assert f'data-attachment-id="{n}"' in description and 'alt="shot"' in description
    assert resp.json()["description"] == description


async def test_saving_the_same_image_again_reuses_its_file(api, seeded):
    body = f'<p><img src="{data_uri(png(2))}"></p>'
    await api.put(URL, json={"description": body})
    await api.put(URL, json={"description": body + "<p>more text</p>"})
    assert await seeded.ticket_files.count_documents({"ticket_id": TICKET}) == 1


async def test_image_that_cannot_be_stored_stays_inline(api, seeded):
    fake = data_uri(b"not really a png")
    resp = await api.put(URL, json={"description": f'<p><img src="{fake}"></p>'})
    assert resp.status_code == 200, resp.text
    assert fake in (await seeded.tickets.find_one({"ticket_number": TICKET}))["description"]
    assert await seeded.ticket_files.count_documents({"ticket_id": TICKET}) == 0


async def test_new_ticket_with_inline_image_gets_a_file(api, seeded):
    resp = await api.post(f"/projects/{PROJECT}/tickets", json={
        "title": "Pasted", "type": "epic", "status_id": 1,
        "description": f'<p><img src="{data_uri(png(3))}"></p>',
    })
    assert resp.status_code == 201, resp.text
    number = resp.json()["id"]
    description = (await seeded.tickets.find_one({"project_id": PROJECT, "ticket_number": number}))["description"]
    assert "data:image" not in description and "/download?inline=1" in description
    assert await seeded.ticket_files.count_documents({"project_id": PROJECT, "ticket_id": number}) == 1


# --- history ------------------------------------------------------------------------------

async def test_description_history_keeps_only_the_changed_lines(api, seeded):
    await api.put(URL, json={"description": "<p>Intro</p><p>Steps</p>"})

    entry = await seeded.ticket_history.find_one({"ticket_id": TICKET, "field_name": "description"})
    assert entry["old_value"] is None and entry["new_value"] is None
    assert entry["diff"] == [{"op": "added", "text": "Steps"}]

    history = (await api.get(f"{URL}/history")).json()
    described = [h for h in history if h["field"] == "description"]
    assert described[0]["diff"] == [{"op": "added", "text": "Steps"}]


async def test_history_does_not_send_old_full_description_bodies(api, seeded):
    huge = "<p>" + "x" * 200_000 + "</p>"
    await seeded.ticket_history.insert_many([
        {"history_number": 1, "ticket_id": TICKET, "project_id": PROJECT, "field_name": "description",
         "old_value": huge, "new_value": huge + "<p>y</p>", "changed_by": None, "changed_at": datetime(2026, 1, 1)},
        {"history_number": 2, "ticket_id": TICKET, "project_id": PROJECT, "field_name": "status",
         "old_value": "To Do", "new_value": "Done", "changed_by": None, "changed_at": datetime(2026, 1, 2)},
    ])
    resp = await api.get(f"{URL}/history")
    assert resp.status_code == 200, resp.text
    assert len(resp.content) < 5_000
    by_field = {h["field"]: h for h in resp.json()}
    assert by_field["description"]["old_value"] is None and by_field["description"]["diff"] is None
    assert (by_field["status"]["old_value"], by_field["status"]["new_value"]) == ("To Do", "Done")
