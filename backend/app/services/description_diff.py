"""A short, readable diff of a ticket description for its History tab.

History used to keep the whole old and new description on every save. Descriptions
autosave as people type, so a long ticket piled up dozens of full copies, and the
ticket's open fetched all of them. Now history keeps only the lines that changed, as
plain text: a paragraph, list item or heading is one line, and an image is ``[Image]``.
"""

import difflib
from html.parser import HTMLParser
from typing import List, TypedDict

# Tags that end a line of text in the editor's HTML.
_BLOCK_TAGS = {
    "p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6",
    "blockquote", "pre", "tr", "br", "hr",
}


class DiffLine(TypedDict):
    op: str  # "removed" | "added"
    text: str


class _Lines(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.lines: List[str] = []
        self._current: List[str] = []

    def _end_line(self) -> None:
        text = " ".join("".join(self._current).split())
        if text:
            self.lines.append(text)
        self._current = []

    def handle_starttag(self, tag, attrs):
        if tag in _BLOCK_TAGS:
            self._end_line()
        elif tag == "img":
            alt = (dict(attrs).get("alt") or "").strip()
            self._current.append(f" [Image: {alt}] " if alt else " [Image] ")

    def handle_endtag(self, tag):
        if tag in _BLOCK_TAGS:
            self._end_line()

    def handle_data(self, data):
        # Plain-text descriptions (from before the rich editor) keep their line breaks.
        parts = data.split("\n")
        for i, part in enumerate(parts):
            if i:
                self._end_line()
            self._current.append(part)


def description_lines(value: str) -> List[str]:
    """The description as plain-text lines, one per paragraph / list item / heading."""
    parser = _Lines()
    parser.feed(value or "")
    parser.close()
    parser._end_line()
    return parser.lines


def description_diff(old: str, new: str) -> List[DiffLine]:
    """Lines removed from ``old`` and added in ``new``, in document order.

    Formatting-only edits (bold, a colour, resizing an image) change no text and give [].
    """
    before, after = description_lines(old), description_lines(new)
    out: List[DiffLine] = []
    matcher = difflib.SequenceMatcher(None, before, after, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue
        out.extend({"op": "removed", "text": line} for line in before[i1:i2])
        out.extend({"op": "added", "text": line} for line in after[j1:j2])
    return out
