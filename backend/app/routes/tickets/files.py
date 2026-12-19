"""Ticket API endpoints for Kanban board and ticket management."""

import asyncio
import base64
import binascii
import hashlib
import logging
import re
from typing import Annotated, List, Optional, Set, Union
from datetime import datetime, timedelta, timezone
import os
import shutil
from pathlib import Path

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Depends, HTTPException, Query, status, UploadFile, File as FastAPIFile
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument

from ...core.file_security import signature_mismatch
from ...core.settings import get_settings
from ...core.storage import get_storage, serve_stored_file
from ...db.mongo import get_mongo_db
from ...db.queries import NOT_ARCHIVED
from ...core.security import get_current_user, CurrentUser, require_admin
from ...schemas.tickets import (
    TicketPage,
    TicketPromote,
    TicketCreate,
    TicketUpdate,
    TicketOut,
    TicketMoveRequest,
    TicketBulkUpdateRequest,
    TicketBulkUpdateResult,
    TicketBulkDeleteRequest,
    TicketBulkDeleteResult,
    TicketDeleteImpact,
    TicketCommentCreate,
    TicketCommentOut,
    TicketFileOut,
    TicketHistoryOut,
)
from ..watchers import ensure_watcher
from ...services.status_category import categorize_status
from ...utils.date_rules import (
    due_before_start_error,
    not_in_past_error,
    same_date,
    MSG_DUE_REQUIRED,
)


from ._shared import *  # noqa: F401,F403
from ._notifications import *  # noqa: F401,F403

# Ticket attachments live under the "tickets" category of the shared storage
# backend (see app/core/storage.py), which owns the location and the path guard.
STORAGE_CATEGORY = "tickets"


def _storage_key(stored_path: str) -> str:
    """The storage key for a stored ticket file.

    We persist only a relative key (the unique filename) in the DB so it stays
    valid on any machine / backend. Reducing to ``.name`` also tolerates legacy
    rows that still hold an absolute path, so this works before and after
    migration.
    """
    return Path(str(stored_path or "").replace("\\", "/")).name

# Curated allowlist of attachment extensions. We validate by extension rather than
# the browser-supplied content_type (which is trivially spoofable). Downloads default
# to attachments; the inline/preview path (see download_ticket_file) renders in-browser
# but ships a sandbox CSP + nosniff so an uploaded SVG/HTML can't run script on our
# origin, which is what keeps this list safe to broaden beyond images/PDF.
ALLOWED_FILE_EXTENSIONS = {
    # Images
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg",
    # Documents
    ".pdf", ".md", ".markdown", ".txt", ".log", ".rtf",
    ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    # Data / archives
    ".csv", ".json", ".zip",
    # Web pages: stored as-is, only ever served as a download or sandboxed inline.
    ".html", ".htm",
}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB


async def _store_ticket_file(
    db: AsyncIOMotorDatabase,
    project_id: int,
    ticket_id: int,
    filename: str,
    content: bytes,
    content_type: str,
    uploader_email: str,
    for_comment: bool = False,
) -> dict:
    """Save already-validated bytes as a ticket file and return its document.

    ``for_comment`` marks a file put into a comment, which goes when the comment does.
    """
    counter = await db["counters"].find_one_and_update(
        {"_id": f"files_{ticket_id}"},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    file_number = int(counter.get("seq", 1))
    # Unique key we persist and serve by; saved via the shared storage backend.
    unique_filename = f"{ticket_id}_{file_number}_{filename}"
    get_storage().save(STORAGE_CATEGORY, unique_filename, content)
    file_doc = {
        "file_number": file_number,
        "ticket_id": ticket_id,
        "project_id": project_id,  # CRITICAL: Include project_id to prevent cross-project contamination
        "filename": filename,
        # Store only the relative key, not the absolute path, so it stays
        # valid on any machine / backend. Resolved via the storage backend.
        "file_path": unique_filename,
        "file_type": content_type,
        "file_size": len(content),
        "content_sha256": hashlib.sha256(content).hexdigest(),
        "uploader_email": uploader_email,
        "created_at": datetime.now(timezone.utc),
    }
    if for_comment:
        file_doc["for_comment"] = True
    await db["ticket_files"].insert_one(file_doc)
    return file_doc


def _linked_files(project_id: int, ticket_id: int, html: Optional[str]) -> Set[int]:
    """The numbers of this ticket's files that ``html`` shows or links to."""
    pattern = rf"/projects/{project_id}/tickets/{ticket_id}/files/(\d+)/download"
    return {int(number) for number in re.findall(pattern, html or "")}


async def _delete_unused_comment_files(
    db: AsyncIOMotorDatabase, project_id: int, ticket_id: int, uploader_email: Optional[str], which: dict,
) -> None:
    """Delete ``uploader_email``'s comment files matching ``which`` that nothing in the project links to.

    Only files uploaded into a comment are considered, never the ticket's own attachments, and
    only that person's: nobody can remove someone else's upload by linking to it and unlinking it.
    Never raises: it runs after the change it tidies up after is already saved.
    """
    if not uploader_email:
        return
    try:
        candidates = await db["ticket_files"].find({
            "project_id": project_id, "ticket_id": ticket_id, "for_comment": True,
            "uploader_email": uploader_email, **which,
        }).to_list(None)
        if not candidates:
            return
        # Any description or comment in the project may link to this ticket's files.
        mentions = {"$regex": re.escape(f"/projects/{project_id}/tickets/{ticket_id}/files/")}
        used: Set[int] = set()
        async for ticket in db["tickets"].find({"project_id": project_id, "description": mentions}, {"description": 1}):
            used |= _linked_files(project_id, ticket_id, ticket.get("description"))
        async for comment in db["ticket_comments"].find({"project_id": project_id, "content": mentions}, {"content": 1}):
            used |= _linked_files(project_id, ticket_id, comment.get("content"))
    except Exception:  # noqa: BLE001 - see the docstring
        logger.exception("Could not look for unused comment files of ticket %s/%s", project_id, ticket_id)
        return
    for file_doc in candidates:
        if file_doc["file_number"] in used:
            continue
        try:
            get_storage().delete(STORAGE_CATEGORY, _storage_key(file_doc.get("file_path")))
            await db["ticket_files"].delete_one({"_id": file_doc["_id"]})
        except Exception:  # noqa: BLE001 - see the docstring
            logger.exception("Could not delete comment file %s of ticket %s/%s", file_doc["file_number"], project_id, ticket_id)


async def delete_dropped_comment_files(
    db: AsyncIOMotorDatabase,
    project_id: int,
    ticket_id: int,
    comment: dict,
    after: Optional[str],
) -> None:
    """Delete the files ``comment`` stopped showing: it was edited, or deleted (``after`` empty).

    Call once the comment itself is saved or gone. Only its author's uploads go.
    """
    dropped = _linked_files(project_id, ticket_id, comment.get("content")) - _linked_files(project_id, ticket_id, after)
    if dropped:
        await _delete_unused_comment_files(
            db, project_id, ticket_id, comment.get("author_email"), {"file_number": {"$in": list(dropped)}},
        )


# The editor deletes what an abandoned comment uploaded, unless the browser was closed on it.
# Those files are swept up by the next upload into a comment, once no draft can still need them.
ABANDONED_AFTER = timedelta(days=1)


# A base64 image written straight into a description (by an API client, an import, or an
# older editor) made every open of the ticket download it again, and every saved edit copy
# it. These are moved into ticket files and the description points at the file instead.
_IMG_TAG = re.compile(r"<img\b[^>]*>", re.IGNORECASE)
_DATA_SRC = re.compile(
    r"""\bsrc\s*=\s*(["'])data:(image/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)\1""",
    re.IGNORECASE,
)
_IMAGE_EXT = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}


def ticket_file_url(project_id: int, ticket_id: int, file_number: int) -> str:
    """The address the editor uses for an image stored on a ticket (as a pasted screenshot gets)."""
    base = str(get_settings().backend_base_url).rstrip("/")
    return f"{base}/projects/{project_id}/tickets/{ticket_id}/files/{file_number}/download?inline=1"


async def store_inline_images(
    db: AsyncIOMotorDatabase,
    project_id: int,
    ticket_id: int,
    html: Optional[str],
    uploader_email: str,
) -> Optional[str]:
    """Move base64 ``<img>`` sources in ``html`` into ticket files; return the rewritten HTML.

    The same picture is stored once per ticket (matched by content hash), so saving an
    unchanged description again reuses the file. An image that can't be stored as an
    attachment (over the size limit, or bytes that aren't the image they claim) is left
    inline exactly as it was, so nothing is lost.
    """
    if not html or "data:image" not in html:
        return html
    parts: List[str] = []
    last = 0
    for tag_match in _IMG_TAG.finditer(html):
        tag = tag_match.group(0)
        src = _DATA_SRC.search(tag)
        if not src:
            continue
        mime = src.group(2).lower()
        try:
            content = base64.b64decode(re.sub(r"\s+", "", src.group(3)), validate=True)
        except (binascii.Error, ValueError):
            logger.warning("Ticket %s/%s: inline image is not valid base64; left inline", project_id, ticket_id)
            continue
        filename = f"pasted-image{_IMAGE_EXT[mime]}"
        if len(content) > MAX_FILE_SIZE or signature_mismatch(filename, content):
            logger.warning("Ticket %s/%s: inline image too large or not a real %s; left inline", project_id, ticket_id, mime)
            continue
        digest = hashlib.sha256(content).hexdigest()
        file_doc = await db["ticket_files"].find_one(
            {"project_id": project_id, "ticket_id": ticket_id, "content_sha256": digest}
        ) or await _store_ticket_file(db, project_id, ticket_id, filename, content, mime, uploader_email)
        file_number = file_doc["file_number"]
        new_tag = f'{tag[:src.start()]}src="{ticket_file_url(project_id, ticket_id, file_number)}"{tag[src.end():]}'
        if "data-attachment-id" not in new_tag.lower():
            new_tag = f'<img data-attachment-id="{file_number}"{new_tag[4:]}'
        parts.append(html[last:tag_match.start()])
        parts.append(new_tag)
        last = tag_match.end()
    if not parts:
        return html
    parts.append(html[last:])
    return "".join(parts)

@router.get("/{project_id}/tickets/{ticket_id}/files", response_model=List[TicketFileOut])
async def get_ticket_files(
    project_id: int,
    ticket_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Get all files for a ticket."""
    await verify_project_access(project_id, current_user.email, db, current_user.role, user_id=current_user.id)
    files_collection = db["ticket_files"]
    tickets_collection = db["tickets"]

    # Verify ticket exists
    ticket = await tickets_collection.find_one({
        "ticket_number": ticket_id,
        "project_id": project_id
    })
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    # Fetch files
    # IMPORTANT: Query by both ticket_id AND project_id to avoid cross-project contamination
    files = await files_collection.find({
        "ticket_id": ticket_id,
        "project_id": project_id
    }).sort("created_at", -1).to_list(length=None)

    # Enrich with uploader info (prefer uploader_email; for legacy rows, resolve uploaded_by -> email)
    result = []
    for file_doc in files:
        uploader_email = file_doc.get("uploader_email")
        if not uploader_email and file_doc.get("uploaded_by"):
            legacy_user = await db["users"].find_one({"user_number": file_doc.get("uploaded_by")})
            if legacy_user:
                uploader_email = legacy_user.get("email")
        result.append({
            "id": file_doc.get("file_number"),
            "ticket_id": ticket_id,
            "filename": file_doc.get("filename"),
            # Only the stored filename, never the absolute server path.
            "file_path": Path(file_doc.get("file_path") or "").name,
            "file_type": file_doc.get("file_type"),
            "file_size": file_doc.get("file_size"),
            "uploader_email": uploader_email,
            "created_at": file_doc.get("created_at").isoformat() if file_doc.get("created_at") else None,
            "for_comment": bool(file_doc.get("for_comment")),
        })

    return result


@router.post("/{project_id}/tickets/{ticket_id}/files")
async def upload_ticket_files(
    project_id: int,
    ticket_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    files: List[UploadFile] = FastAPIFile(...),
    for_comment: bool = False,
):
    """Upload files to a ticket, or into a comment on it (``for_comment``)."""
    await verify_project_access(project_id, current_user.email, db, current_user.role, user_id=current_user.id)
    tickets_collection = db["tickets"]

    # Verify ticket exists
    ticket = await tickets_collection.find_one({
        "ticket_number": ticket_id,
        "project_id": project_id
    })
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    if for_comment:
        await _delete_unused_comment_files(
            db, project_id, ticket_id, current_user.email, {"created_at": {"$lt": datetime.now(timezone.utc) - ABANDONED_AFTER}},
        )

    uploaded_files = []

    for file in files:
        # Strip any directory components a client may have smuggled into the name
        # so it can never escape the tickets storage folder (path traversal).
        safe_filename = Path(file.filename or "").name
        if not safe_filename:
            raise HTTPException(status_code=400, detail="File is missing a name.")

        # Validate by extension against the curated allowlist.
        file_ext = Path(safe_filename).suffix.lower()
        if file_ext not in ALLOWED_FILE_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"File {safe_filename} has an unsupported type "
                    f"({file_ext or 'no extension'})."
                ),
            )

        # Check file size (10MB limit)
        file_content = await file.read()
        file_size = len(file_content)
        if file_size > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=400,
                detail=f"File {safe_filename} exceeds 10MB size limit."
            )

        # The extension check above trusts the (client-chosen) name. Verify the
        # real content signature so a file renamed to dodge the allowlist — e.g.
        # an .exe saved as report.pdf — is rejected before it lands on disk.
        mismatch = signature_mismatch(safe_filename, file_content)
        if mismatch:
            raise HTTPException(status_code=400, detail=mismatch)

        file_doc = await _store_ticket_file(
            db, project_id, ticket_id, safe_filename, file_content,
            file.content_type or "application/octet-stream", current_user.email,
            for_comment=for_comment,
        )
        file_number = file_doc["file_number"]
        unique_filename = file_doc["file_path"]

        uploaded_files.append({
            "id": file_number,
            "ticket_id": ticket_id,
            "filename": safe_filename,
            # Return the relative key only, never the absolute server path.
            "file_path": unique_filename,
            "file_type": file_doc["file_type"],
            "file_size": file_size,
            "uploader_email": current_user.email,
            "created_at": file_doc["created_at"].isoformat(),
            "for_comment": for_comment,
        })
    
    # Create notifications for file uploads
    if uploaded_files:
        await create_ticket_notifications(
            db,
            project_id,
            ticket,
            event_type="ticket_file_uploaded",
            message=f"{len(uploaded_files)} file(s) uploaded to {ticket.get('key')}",
            actor_user_id=current_user.id,
        )

    return {"files": uploaded_files}


@router.get("/{project_id}/tickets/{ticket_id}/files/{file_id}/download")
async def download_ticket_file(
    project_id: int,
    ticket_id: int,
    file_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    inline: bool = False,
):
    """Download a file from a ticket.

    ``inline=1`` serves the file with ``Content-Disposition: inline`` so the
    browser renders it in a tab (the "open/preview" action) instead of forcing a
    save. Inline responses are hardened against the XSS vector that attachments
    sidestep (an uploaded SVG/HTML running script on our origin): we send
    ``X-Content-Type-Options: nosniff`` and a ``sandbox`` CSP with no
    ``allow-scripts``, which neutralises any embedded script while still letting
    images, PDFs and text display natively. Without ``inline`` the response is an
    attachment, exactly as before.
    """
    await verify_project_access(project_id, current_user.email, db, current_user.role, user_id=current_user.id)
    files_collection = db["ticket_files"]
    tickets_collection = db["tickets"]

    # Verify ticket exists
    ticket = await tickets_collection.find_one({
        "ticket_number": ticket_id,
        "project_id": project_id
    })
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    # Get file document (scoped to this project so a file can't be fetched cross-project by id)
    file_doc = await files_collection.find_one({
        "file_number": file_id,
        "ticket_id": ticket_id,
        "project_id": project_id
    })
    if not file_doc:
        raise HTTPException(status_code=404, detail="File not found")

    key = _storage_key(file_doc.get("file_path"))
    media_type = file_doc.get("file_type", "application/octet-stream")
    try:
        if inline:
            # Render in-browser, but strip any ability for the file to execute as
            # a document on our origin (SVG/HTML can carry script). The sandbox
            # CSP without allow-scripts blocks that even for types the browser
            # renders.
            return serve_stored_file(
                STORAGE_CATEGORY,
                key,
                filename=file_doc.get("filename"),
                media_type=media_type,
                disposition="inline",
                extra_headers={
                    "X-Content-Type-Options": "nosniff",
                    "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'self'",
                },
            )
        return serve_stored_file(
            STORAGE_CATEGORY,
            key,
            filename=file_doc.get("filename"),
            media_type=media_type,
        )
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="File not found on disk")


@router.delete("/{project_id}/tickets/{ticket_id}/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ticket_file(
    project_id: int,
    ticket_id: int,
    file_id: int,
    db: Annotated[AsyncIOMotorDatabase, Depends(get_mongo_db)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
):
    """Delete a file from a ticket."""
    # Verify user has access to this project
    await verify_project_access(project_id, current_user.email, db, current_user.role, user_id=current_user.id)

    files_collection = db["ticket_files"]
    tickets_collection = db["tickets"]

    # Verify ticket exists
    ticket = await tickets_collection.find_one({
        "ticket_number": ticket_id,
        "project_id": project_id
    })
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    # Get file document
    file_doc = await files_collection.find_one({
        "file_number": file_id,
        "ticket_id": ticket_id,
        "project_id": project_id  # CRITICAL: Filter by project_id
    })
    if not file_doc:
        raise HTTPException(status_code=404, detail="File not found")

    # Verify the user is the uploader or an admin (prefer uploader_email, fall back to legacy uploaded_by)
    uploader_email = file_doc.get("uploader_email")
    is_uploader = (
        uploader_email == current_user.email
        if uploader_email
        else file_doc.get("uploaded_by") == current_user.id
    )
    is_admin = current_user.role == "admin"

    if not (is_uploader or is_admin):
        raise HTTPException(status_code=403, detail="You can only delete files you uploaded or be an admin")

    # Delete the stored file (a missing file is not an error).
    get_storage().delete(STORAGE_CATEGORY, _storage_key(file_doc.get("file_path")))

    # Delete file document from database
    await files_collection.delete_one({
        "file_number": file_id,
        "ticket_id": ticket_id,
        "project_id": project_id  # CRITICAL: Filter by project_id
    })

    return None


# ========== Ticket History Endpoints ==========

