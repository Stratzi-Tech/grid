"""Move base64 images out of existing ticket descriptions into ticket files.

Operational script, like the other scripts here — not part of the app. Run it from
backend/ with the app's environment (APP_MONGODB_URI, APP_MONGODB_DB_NAME, and the same
storage settings as the API, APP_STORAGE_URL / APP_DATA_DIR, so files land where the API
serves them from) and APP_BACKEND_BASE_URL set to the address browsers reach the API at.

A description with pasted screenshots written as ``data:image/...;base64,...`` carries
every image inside the ticket itself, so each open downloads all of them again. New saves
already store such images as files (see ``store_inline_images``); this does the same for
tickets saved before that.

    python scripts/migrate_inline_images.py            # dry run: report, change nothing
    python scripts/migrate_inline_images.py --apply    # migrate

With --apply, each ticket's original description is first copied to the
``ticket_description_backups`` collection, so it can be restored. A ticket edited while the
script runs is skipped and reported. Images that can't be stored as an attachment (over
10 MB, or not the image they claim) stay inline. Safe to re-run: the same picture is stored
once per ticket.
"""

import argparse
import asyncio
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from motor.motor_asyncio import AsyncIOMotorClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.settings import get_settings  # noqa: E402
from app.routes.tickets.files import store_inline_images  # noqa: E402

INLINE = re.compile(r"""src\s*=\s*["']data:image/""", re.IGNORECASE)


async def main(apply: bool) -> None:
    settings = get_settings()
    db = AsyncIOMotorClient(settings.mongodb_uri)[settings.mongodb_db_name]
    query = {"description": {"$regex": "data:image/"}}
    found = migrated = skipped = 0
    async for ticket in db["tickets"].find(query, {"_id": 1, "project_id": 1, "ticket_number": 1, "key": 1, "description": 1, "reporter_email": 1}):
        original = ticket["description"]
        images = len(INLINE.findall(original))
        if not images:
            continue
        found += 1
        label = ticket.get("key") or f"{ticket['project_id']}/{ticket['ticket_number']}"
        if not apply:
            print(f"{label}: {images} inline image(s), {len(original) / 1024:.0f} KB")
            continue
        await db["ticket_description_backups"].update_one(
            {"ticket_id": ticket["_id"]},
            {"$setOnInsert": {
                "ticket_id": ticket["_id"], "project_id": ticket["project_id"],
                "ticket_number": ticket["ticket_number"], "description": original,
                "backed_up_at": datetime.now(timezone.utc),
            }},
            upsert=True,
        )
        rewritten = await store_inline_images(
            db, ticket["project_id"], ticket["ticket_number"], original,
            ticket.get("reporter_email") or "system",
        )
        left = len(INLINE.findall(rewritten))
        if rewritten == original:
            print(f"{label}: nothing could be moved ({left} image(s) left inline)")
            skipped += 1
            continue
        # Only if nobody saved the ticket meanwhile; otherwise their edit wins.
        result = await db["tickets"].update_one(
            {"_id": ticket["_id"], "description": original}, {"$set": {"description": rewritten}}
        )
        if result.modified_count:
            migrated += 1
            print(f"{label}: {len(original) / 1024:.0f} KB -> {len(rewritten) / 1024:.0f} KB, {images - left} image(s) moved, {left} left inline")
        else:
            skipped += 1
            print(f"{label}: edited while migrating, skipped (re-run to retry)")
    if apply:
        print(f"{found} ticket(s) with inline images: {migrated} migrated, {skipped} skipped")
    else:
        print(f"{found} ticket(s) with inline images. Dry run: nothing changed; pass --apply to migrate.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="migrate (default is a dry run)")
    asyncio.run(main(parser.parse_args().apply))
