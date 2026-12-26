"""
library_csv.py
==============
The library import's front door: works out WHICH site a CSV came from by its
header row, and turns it into the same staging rows either way.

  * Goodreads  -> goodreads_import.parse_goodreads_csv, untouched.
  * StoryGraph -> parse_storygraph_csv, below.
  * anything else -> UnrecognisedExport, with a message fit to show the reader.

Pure like goodreads_import: stdlib only, no database, no project imports beyond
that module's own helpers.

THE STORYGRAPH EXPORT (Manage Account -> Export StoryGraph Library) has no
official column reference. The names and value shapes here were checked against a
real published 478-row export, BookWyrm's import fixture and several independent
importers, which all agree (2026-12-25):

  Title             -> title   (no series column, and titles carry no series tag)
  Authors           -> author  ("A, B, C"; the first is kept, as Goodreads'
                                Author column does with its primary author)
  Read Status       -> shelf   read / to-read / currently-reading / paused /
                                did-not-finish. BLANK on an extra edition of a
                                book, which carries no reading data at all.
  Last Date Read    -> year_read + read_month. YYYY/MM/DD, but also YYYY/MM and
                                a bare YYYY when that is all the reader gave.
  Dates Read        -> the same, for every read: "start-finish" ranges or lone
                                finish dates, comma-separated.
  Star Rating       -> goodreads_rating (quarter stars: "4.75"; blank = unrated)
  Review            -> goodreads_review (capped)

The staging columns keep their goodreads_* names: the schema is fixed, and
`source` says where a row really came from. There is no page count, so `words`
stays empty until the classify pass estimates it.
"""

import csv
import io
import re

from goodreads_import import (_REVIEW_CAP, _norm_header, parse_goodreads_csv,
                              split_series)

GOODREADS = "goodreads"
STORYGRAPH = "storygraph"

_UNRECOGNISED = (
    "This doesn't look like a Goodreads or StoryGraph library export. Upload the "
    "CSV file exactly as the site gave it to you, without editing its first row.")

# StoryGraph's Read Status -> our shelf. A paused book was never finished and
# never abandoned, so it goes back to the to-read list.
_STORYGRAPH_SHELF = {
    "read": "read",
    "to-read": "to-read",
    "currently-reading": "currently-reading",
    "paused": "to-read",
    "did-not-finish": "did-not-finish",
}

# One date, however much of it the reader gave: 2024/03/10, 2024/03 or 2024.
_DATE_RE = re.compile(r"(?<!\d)(\d{4})(?:/(\d{1,2})(?:/(\d{1,2}))?)?(?!\d)")


class UnrecognisedExport(ValueError):
    """The header row belongs to neither site. The message is for the reader."""


def _decode(data):
    if isinstance(data, bytes):
        return data.decode("utf-8-sig", errors="replace")
    return (data or "").lstrip("\ufeff")


def detect_format(data):
    """'goodreads' or 'storygraph' from the header row, else UnrecognisedExport."""
    header = next(csv.reader(io.StringIO(_decode(data))), [])
    names = {_norm_header(h) for h in header}
    if "title" in names:
        # Bookshelves alone is a very old Goodreads export (see parse_goodreads_csv).
        if "exclusive shelf" in names or "bookshelves" in names:
            return GOODREADS
        if "read status" in names:
            return STORYGRAPH
    raise UnrecognisedExport(_UNRECOGNISED)


def parse_library_csv(data):
    """(source, rows, summary) for either site's export. Raises UnrecognisedExport."""
    source = detect_format(data)
    parse = parse_goodreads_csv if source == GOODREADS else parse_storygraph_csv
    return (source, *parse(data))


def _dates(text):
    """Every valid date in `text` as (year, month or 0, day or 0)."""
    out = []
    for y, m, d in _DATE_RE.findall(text or ""):
        y, m, d = int(y), int(m or 0), int(d or 0)
        if 1900 <= y <= 2100 and m <= 12:
            out.append((y, m, d))
    return out


def _finish_dates(dates_read):
    """The finish date of every completed read in a "Dates Read" cell. A read still
    open ("2026/11/01-") has only a start, so it is not one."""
    out = []
    for part in (dates_read or "").split(","):
        part = part.strip()
        found = _dates(part)
        if found and not part.endswith("-"):
            out.append(found[-1])
    return out


def _star_rating(text):
    """Quarter stars kept exactly ("4.75" -> 4.75). Blank, 0 or nonsense -> None."""
    try:
        v = float(text)
    except (TypeError, ValueError):
        return None
    return v if 0 < v <= 5 else None


def parse_storygraph_csv(data):
    """Parse a StoryGraph export (str or bytes) -> (rows, summary), in the shape
    parse_goodreads_csv returns.

    A book read several times takes its LATEST read, which is what a library book's
    own date means here; `summary["rereads"]` counts them, because the earlier dates
    have nowhere to go until the book is rated.

    A did-not-finish book needs a year (db_write.mark_dnf), but StoryGraph often has
    no date for one. Those take the year the book was ADDED, with no month, and
    `summary["dnf_year_guessed"]` counts them so the reader is told to check."""
    reader = csv.DictReader(io.StringIO(_decode(data)))
    field_map = {_norm_header(h): h for h in (reader.fieldnames or [])}

    def cell(raw, name):
        return str(raw.get(field_map.get(_norm_header(name))) or "").strip()

    rows, seen, by_shelf = [], set(), {}
    total = no_title = bad_shelf = dupe = rereads = guessed = 0

    for raw in reader:
        total += 1
        status = re.sub(r"\s+", "-", cell(raw, "Read Status").lower())
        shelf = _STORYGRAPH_SHELF.get(status)
        if shelf is None:
            bad_shelf += 1
            continue

        title, series, series_number = split_series(cell(raw, "Title"))
        if not title:
            no_title += 1
            continue

        author = cell(raw, "Authors").split(",")[0].strip() or None
        key = (title.lower(), (author or "").lower())
        if key in seen:
            dupe += 1
            continue
        seen.add(key)

        finishes = _finish_dates(cell(raw, "Dates Read"))
        latest = max(finishes + _dates(cell(raw, "Last Date Read")), default=None)
        if shelf == "read" and len(finishes) > 1:
            rereads += 1
        if shelf == "did-not-finish" and latest is None:
            added = _dates(cell(raw, "Date Added"))
            if added:
                latest = (added[0][0], 0, 0)
                guessed += 1

        rows.append({
            "shelf": shelf,
            "title": title,
            "author": author,
            "series": series,
            "series_number": series_number,
            "words": None,
            "year_read": latest[0] if latest else None,
            "read_month": (latest[1] or None) if latest else None,
            "goodreads_rating": _star_rating(cell(raw, "Star Rating")),
            "goodreads_review": cell(raw, "Review")[:_REVIEW_CAP] or None,
        })
        by_shelf[shelf] = by_shelf.get(shelf, 0) + 1

    return rows, {
        "total_data_rows": total,
        "kept": len(rows),
        "dropped_no_title": no_title,
        "dropped_bad_shelf": bad_shelf,
        "dropped_dupe_in_csv": dupe,
        "by_shelf": by_shelf,
        "rereads": rereads,
        "dnf_year_guessed": guessed,
    }
