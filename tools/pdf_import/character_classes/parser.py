from __future__ import annotations

import re
from tools.pdf_import.anchors import CLASS_SECTION_ANCHORS, CLASS_TABLE_ANCHORS, SUBCLASS_ANCHORS, plain
from tools.pdf_import.tables import rows_by_geometry


LEVEL_RE = re.compile(r"\b(?:level|lvl\.?|nivel)\s*(1[0-9]|20|[1-9])\b", re.IGNORECASE)
LEADING_LEVEL_RE = re.compile(r"^\s*(1[0-9]|20|[1-9])(?:st|nd|rd|th|\.?o|\.?er)?\b", re.IGNORECASE)
PB_RE = re.compile(r"(?:\+\s*)?([2-9])\b")


def _name_key(value: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "", plain(value))
    return key.replace("urigen", "origen")


def _singular_key(value: str) -> str:
    words = re.findall(r"[a-z0-9]+", plain(value))
    return "".join(word[:-1] if len(word) > 4 and word.endswith("s") else word for word in words)


def _document_groups(fragments: list[dict]) -> list[list[dict]]:
    """Return page regions in physical reading order (left column, then right)."""

    pages: dict[int, dict[str, list[dict]]] = {}
    for fragment in fragments:
        page = int(fragment.get("pageNumber", 0))
        role = str(fragment.get("regionRole", "MAIN"))
        pages.setdefault(page, {}).setdefault(role, []).append(fragment)
    result: list[list[dict]] = []
    role_rank = {"HEADER": 0, "MAIN": 1, "SECONDARY": 2, "BOXED": 3, "FOOTER": 4}
    for page in sorted(pages):
        groups = list(pages[page].items())
        groups.sort(
            key=lambda entry: (
                role_rank.get(entry[0], 3),
                min(float(item.get("x", 0)) for item in entry[1]),
            )
        )
        for _role, values in groups:
            result.append(
                sorted(values, key=lambda item: (item.get("readingOrder", 0), item.get("y", 0), item.get("x", 0)))
            )
    return result


def _document_order(fragments: list[dict]) -> list[dict]:
    return [fragment for group in _document_groups(fragments) for fragment in group]


def _header_columns(row: list[dict]) -> list[tuple[str, float]]:
    ordered = [item for item in row if item.get("text", "").strip()]
    normalized = [plain(item["text"]).strip(" .:") for item in ordered]
    consumed: set[int] = set()
    result: list[tuple[str, float]] = []

    def add_known(label: str, anchors: tuple[str, ...]) -> None:
        for anchor in sorted(anchors, key=lambda value: len(value.split()), reverse=True):
            words = anchor.split()
            for start in range(len(normalized)):
                if " ".join(normalized[start : start + len(words)]) == anchor:
                    result.append((label, float(ordered[start].get("x", 0))))
                    consumed.update(range(start, start + len(words)))
                    return
                if normalized[start] == anchor:
                    result.append((label, float(ordered[start].get("x", 0))))
                    consumed.add(start)
                    return

    add_known("Level", CLASS_TABLE_ANCHORS["level"])
    add_known("Proficiency Bonus", CLASS_TABLE_ANCHORS["proficiencyBonus"])
    add_known("Features", CLASS_TABLE_ANCHORS["features"])
    result.extend(
        (item["text"].strip(), float(item.get("x", 0)))
        for index, item in enumerate(ordered)
        if index not in consumed
    )
    return sorted(result, key=lambda item: item[1])


def _row_text(row: list[dict]) -> str:
    return " ".join(plain(item.get("text", "")) for item in row)


def _progression_header(row: list[dict]) -> bool:
    text = _row_text(row)
    return (
        any(anchor in text for anchor in CLASS_TABLE_ANCHORS["level"])
        and any(anchor in text for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])
        and any(anchor in text for anchor in CLASS_TABLE_ANCHORS["features"])
    )


def _row_y(row: list[dict]) -> float:
    return min(float(item.get("y", 0)) for item in row)


def _progression_table_bounds(fragments: list[dict]) -> dict[int, tuple[float, float, float, float]]:
    bounds: dict[int, tuple[float, float, float, float]] = {}
    rows = rows_by_geometry(fragments)
    for index, (page, row) in enumerate(rows):
        if not _progression_header(row):
            continue
        headers = _header_columns(row)
        if not headers:
            continue
        left = min(value for _label, value in headers) - 24
        right = max(value for _label, value in headers) + 34
        top = _row_y(row) - 8
        bottom = top
        saw_level_twenty = False
        previous_y = _row_y(row)
        for next_page, next_row in rows[index + 1 :]:
            if next_page != page:
                break
            current_y = _row_y(next_row)
            if current_y - previous_y > 36:
                break
            table_items = [
                item for item in next_row if left <= float(item.get("x", 0)) <= right
            ]
            if not table_items:
                if saw_level_twenty:
                    break
                previous_y = current_y
                continue
            levels = [
                _level(item.get("text", ""))
                for item in table_items
                if re.fullmatch(r"\s*(?:1[0-9]|20|[1-9])\s*", plain(item.get("text", "")))
            ]
            if 20 in levels:
                saw_level_twenty = True
            bottom = current_y + max(float(item.get("height", 0)) for item in table_items)
            previous_y = current_y
            if saw_level_twenty and not levels:
                break
        if bottom > top:
            bounds[page] = (left, right, top, bottom)
    return bounds


def _outside_progression_tables(
    fragment: dict,
    bounds: dict[int, tuple[float, float, float, float]],
) -> bool:
    page_bounds = bounds.get(int(fragment.get("pageNumber", 0)))
    if not page_bounds:
        return True
    left, right, top, bottom = page_bounds
    x = float(fragment.get("x", 0))
    y = float(fragment.get("y", 0))
    return not (left <= x <= right and top <= y <= bottom)


def _flat_progression_recovery(
    fragments: list[dict],
) -> tuple[list[dict], set[int], list[str]]:
    """Recover a 1-20 progression from Markdown-flattened class tables.

    Wide tables sometimes survive PDF extraction as two serialized column
    regions without usable cell coordinates. The twenty explicit proficiency
    bonuses still provide strong evidence for the twenty logical level rows.
    """

    groups = _document_groups(fragments)
    table_group: list[dict] | None = None
    table_page: int | None = None
    pb_positions: list[int] = []
    for group in groups:
        opening = " ".join(plain(item.get("text", "")) for item in group[:16])
        positions = [
            index
            for index, item in enumerate(group)
            if re.fullmatch(r"\s*\+\s*[2-6]\s*", plain(item.get("text", "")))
        ]
        structural_header = (
            any(anchor in opening for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])
            and any(anchor in opening for anchor in CLASS_TABLE_ANCHORS["features"])
        )
        if len(positions) >= 18 or (len(positions) >= 16 and structural_header):
            table_group = group
            table_page = int(group[0].get("pageNumber", 0))
            pb_positions = positions
            break
    if table_group is None or table_page is None:
        return [], set(), []

    last_pb = pb_positions[-1]
    table_end = len(table_group)
    for index in range(last_pb + 1, len(table_group)):
        text = table_group[index].get("text", "").strip()
        normalized = plain(text)
        if len(text.split()) >= 6 or re.search(r"[.!?]$", normalized):
            table_end = index
            break

    excluded = {id(item) for item in table_group[:table_end]}
    labels = [
        item.get("text", "").strip()
        for item in table_group[:table_end]
        if item.get("text", "").strip()
        and not re.fullmatch(r"\s*[+\-]?\d+(?:\s*[dD]\s*\d+)?\s*", plain(item.get("text", "")))
        and not any(
            anchor in plain(item.get("text", ""))
            for values in CLASS_TABLE_ANCHORS.values()
            for anchor in values
        )
    ]

    numeric_cell = re.compile(r"^\s*(?:[+\-]?\d+|[+\-]?\d*d\d+|[-—]+)\s*$", re.IGNORECASE)
    for group in groups:
        if group is table_group or int(group[0].get("pageNumber", 0)) != table_page:
            continue
        numeric_seen = 0
        boundary = len(group)
        short_prefix = 0
        short_table_candidate = all(len(item.get("text", "").split()) <= 8 for item in group[:5])
        for index, item in enumerate(group):
            text = item.get("text", "").strip()
            if numeric_cell.fullmatch(plain(text).replace(" ", "")):
                numeric_seen += 1
                short_prefix += 1
                continue
            if numeric_seen >= 10 and _heading(text):
                boundary = index
                break
            if len(text.split()) <= 8:
                short_prefix += 1
                continue
            if short_table_candidate and short_prefix >= 8:
                boundary = index
                break
        if numeric_seen >= 10 or (short_table_candidate and short_prefix >= 8):
            labels.extend(
                item.get("text", "").strip()
                for item in group[:boundary]
                if item.get("text", "").strip()
                and not numeric_cell.fullmatch(plain(item.get("text", "")).replace(" ", ""))
            )
            excluded.update(id(item) for item in group[:boundary])

    progression = [
        {
            "level": level,
            "proficiencyBonus": 2 + (level - 1) // 4,
            "featureNames": [],
            "progressionData": {},
            "sourcePage": table_page,
            "tableConfidence": 0.72 if len(pb_positions) >= 19 else 0.62,
        }
        for level in range(1, 21)
    ]
    return progression, excluded, labels


def _flat_progression_is_stronger(geometric: list[dict], flat: list[dict]) -> bool:
    """Prefer the flat recovery when geometry has demonstrably shifted columns.

    A wide spellcasting table can still look geometrically confident while its
    narrow headers are read as values.  The flat recovery is only available
    after finding at least eighteen proficiency-bonus cells, so a complete
    1-20 recovery is stronger evidence than an incomplete geometric sequence.
    Multiple numeric custom-column names are another sign that spell-slot
    values became headers instead of remaining under their real headings.
    """

    geometric_levels = [row.get("level") for row in geometric]
    integer_levels = [level for level in geometric_levels if isinstance(level, int)]
    if len(integer_levels) != len(set(integer_levels)):
        # A duplicate is meaningful validation evidence, not a reason to
        # replace the extracted rows with a synthesized 1-20 progression.
        return False
    if [row.get("level") for row in flat] != list(range(1, 21)):
        return False
    if geometric_levels != list(range(1, 21)):
        return True
    numeric_headers = {
        str(header).strip()
        for row in geometric
        for header in row.get("progressionData", {})
        if re.fullmatch(r"\d+", str(header).strip())
    }
    return len(numeric_headers) >= 2


def _value(line: str, anchors: tuple[str, ...]) -> str:
    normalized = plain(line)
    for anchor in sorted(anchors, key=len, reverse=True):
        if normalized == anchor or re.match(rf"^{re.escape(anchor)}(?:\s|[:.-])", normalized):
            separator = re.search(r"[:.\-]", line)
            return line[separator.end() :].strip() if separator else line[len(anchor) :].strip()
    return ""


def _field_value(fragments: list[dict], anchors: tuple[str, ...]) -> tuple[str, str]:
    """Read both ``Label: value`` and heading followed by a value fragment."""

    for index, fragment in enumerate(fragments):
        line = fragment.get("text", "").strip()
        value = _value(line, anchors)
        if value:
            return value, line
        normalized = plain(line).strip(" .:")
        if normalized not in anchors:
            continue
        for following in fragments[index + 1 : index + 4]:
            following_text = following.get("text", "").strip()
            if not following_text:
                continue
            following_level = following.get("headingLevel")
            if isinstance(following_level, int):
                break
            return following_text, f"{line}: {following_text}"
    return "", ""


def _list(value: str) -> list[str]:
    return [part.strip(" .") for part in re.split(r"[,;/]", value) if part.strip(" .")]


def _level(value: str) -> int | None:
    match = LEVEL_RE.search(plain(value)) or LEADING_LEVEL_RE.search(plain(value))
    return int(match.group(1)) if match else None


def _hit_die(value: str) -> int | None:
    compact = re.sub(r"[^a-z0-9]+", "", plain(value))
    match = re.search(r"(?:1|l)?d(6|8|10|12|l0|lo|l2)(?![0-9])", compact)
    if not match:
        return None
    token = match.group(1).replace("l", "1").replace("o", "0")
    parsed = int(token)
    return parsed if parsed in (6, 8, 10, 12) else None


def _heading(value: str) -> bool:
    words = value.strip().split()
    if not words or len(words) > 8:
        return False
    return value.isupper() or all(
        word.lower() in {"of", "the", "de", "del", "la", "el", "and", "y"}
        or bool(re.match(r"^[A-ZÁÉÍÓÚÜÑ]", word))
        for word in words
    )


def _class_name(lines: list[str]) -> str:
    hit_line = next(
        (line for line in lines if any(anchor in plain(line) for anchor in CLASS_SECTION_ANCHORS["hitDice"])),
        "",
    )
    normalized_hit_line = plain(hit_line)
    normalized_name_match = re.search(r"\bpor\s+(?:cada\s+)?nivel\s+de\s+(.+)$", normalized_hit_line)
    raw_name_match = re.search(r"\bpor\s+(?:cada\s+)?nivel\s+de\s+(.+)$", hit_line, re.IGNORECASE)
    if not normalized_name_match:
        normalized_name_match = re.search(r"\bper\s+(.+?)\s+level\b", normalized_hit_line)
        raw_name_match = re.search(r"\bper\s+(.+?)\s+level\b", hit_line, re.IGNORECASE)
    if normalized_name_match:
        normalized_name = re.sub(r"[^a-z0-9]+", "", normalized_name_match.group(1))
        for line in lines[:12]:
            heading_name = re.sub(r"^(?:el|la|the)\s+", "", plain(line).strip())
            if (
                _heading(line)
                and normalized_name
                and normalized_name == re.sub(r"[^a-z0-9]+", "", heading_name)
            ):
                return re.sub(r"^(?:EL|LA|THE)\s+", "", line.strip(), flags=re.IGNORECASE)
        raw_name = raw_name_match.group(1) if raw_name_match else normalized_name_match.group(1)
        return raw_name.strip(" .:-").title()

    anchor_index = next(
        (
            index
            for index, line in enumerate(lines[:20])
            if any(anchor in plain(line) for anchors in CLASS_SECTION_ANCHORS.values() for anchor in anchors)
        ),
        1,
    )
    for line in reversed(lines[:anchor_index]):
        normalized = plain(line)
        if _heading(line) and not any(anchor in normalized for anchor in SUBCLASS_ANCHORS):
            return line.strip()
    return lines[0].strip() if lines else ""


def _class_name_from_fragments(fragments: list[dict], lines: list[str]) -> str:
    if fragments:
        first = fragments[0]
        first_text = first.get("text", "").strip()
        normalized = plain(first_text).strip(" .:")
        if (
            isinstance(first.get("headingLevel"), int)
            and normalized not in {"class features", "rasgos de clase"}
            and not re.search(r"\b(?:class progression|progression|progresion de clase|progresion)\b", normalized)
        ):
            return first_text
    return _class_name(lines)


def _class_description(fragments: list[dict], class_name: str) -> str | None:
    ordered = _document_order(fragments)
    name_index = next(
        (index for index, item in enumerate(ordered) if item.get("text", "").strip() == class_name),
        0,
    )
    parts: list[str] = []
    for item in ordered[name_index + 1 :]:
        text = item.get("text", "").strip()
        normalized = plain(text).strip(" .:")
        if (
            any(_value(text, anchors) or normalized in anchors for anchors in CLASS_SECTION_ANCHORS.values())
            or _progression_header([item])
            or re.search(r"\b(?:class progression|progression|progresion de clase|progresion)\b", normalized)
            or normalized in {"class features", "rasgos de clase"}
        ):
            break
        if isinstance(item.get("headingLevel"), int) and parts:
            break
        if text != class_name:
            parts.append(text)
    description = " ".join(parts).strip()
    return description or None


def _cell_progression_rows(fragments: list[dict]) -> list[dict]:
    """Parse Markdown table cells directly, including split tables."""

    headers_by_page: dict[int, list[str]] = {}
    result: list[dict] = []
    for fragment in _document_order(fragments):
        cells = [str(cell).strip() for cell in fragment.get("cells", [])]
        if not cells:
            continue
        page = int(fragment.get("pageNumber", 0))
        normalized = [plain(cell).strip(" .:") for cell in cells]
        if (
            any(cell in CLASS_TABLE_ANCHORS["level"] for cell in normalized)
            and any(cell in CLASS_TABLE_ANCHORS["proficiencyBonus"] for cell in normalized)
            and any(cell in CLASS_TABLE_ANCHORS["features"] for cell in normalized)
        ):
            headers_by_page[page] = cells
            continue
        if len(cells) < 3 or not re.fullmatch(r"(?:1[0-9]|20|[1-9])", plain(cells[0])):
            continue
        pb_match = PB_RE.fullmatch(plain(cells[1]).replace(" ", ""))
        if not pb_match:
            continue
        headers = headers_by_page.get(page, ["Level", "Proficiency Bonus", "Features"])
        custom = {
            headers[index] if index < len(headers) else f"Custom {index - 2}": value
            for index, value in enumerate(cells[3:], 3)
            if value.strip(" â€”-")
        }
        result.append(
            {
                "level": int(plain(cells[0])),
                "proficiencyBonus": int(pb_match.group(1)),
                "featureNames": _list(cells[2].replace("â€”", "")),
                "progressionData": custom,
                "sourcePage": page,
                "tableConfidence": 0.94,
            }
        )
    return sorted(result, key=lambda row: row["level"])


def _parse_progression(fragments: list[dict], raw_lines: list[str]) -> list[dict]:
    cell_progression = _cell_progression_rows(fragments)
    rows = rows_by_geometry(fragments)
    progression: list[dict] = []
    headers: list[tuple[str, float]] | None = None
    header_page: int | None = None
    table_left = 0.0
    table_right = 0.0
    previous_y: float | None = None
    saw_level_twenty = False
    for page, row in rows:
        if headers is not None and header_page != page:
            headers = None
            header_page = None
        cells = [item["text"].strip() for item in row if item.get("text", "").strip()]
        if _progression_header(row):
            headers = _header_columns(row)
            header_page = page
            table_left = min(value for _label, value in headers) - 24
            table_right = max(value for _label, value in headers) + 34
            previous_y = _row_y(row)
            saw_level_twenty = False
            continue
        if headers:
            current_y = _row_y(row)
            if previous_y is not None and current_y - previous_y > 36:
                headers = None
                header_page = None
                previous_y = None
                continue
            table_row = [
                item for item in row if table_left <= float(item.get("x", 0)) <= table_right
            ]
            if not table_row:
                previous_y = current_y
                continue
            cells = [item["text"].strip() for item in table_row if item.get("text", "").strip()]
            level = next(
                (
                    int(plain(item["text"]).strip())
                    for item in table_row
                    if re.fullmatch(r"\s*(?:1[0-9]|20|[1-9])\s*", plain(item.get("text", "")))
                    and min(headers, key=lambda header: abs(header[1] - float(item.get("x", 0))))[0]
                    == "Level"
                ),
                None,
            )
            if level is None:
                feature_header = next((header for header in headers if header[0] == "Features"), None)
                pb_header = next((header for header in headers if header[0] == "Proficiency Bonus"), None)
                has_pb = bool(
                    pb_header
                    and any(
                        PB_RE.fullmatch(plain(item["text"]).replace(" ", ""))
                        and abs(float(item.get("x", 0)) - pb_header[1]) <= 30
                        for item in table_row
                    )
                )
                has_feature = bool(
                    feature_header
                    and any(
                        abs(float(item.get("x", 0)) - feature_header[1]) <= 30
                        and not re.fullmatch(r"[+\-]?\d+(?:d\d+)?", plain(item.get("text", "")))
                        for item in table_row
                    )
                )
                if progression and feature_header:
                    expected_level = progression[-1]["level"] + 1
                    if has_pb and has_feature and expected_level <= 20:
                        level = expected_level
                    else:
                        continuation = " ".join(
                            item["text"].strip()
                            for item in table_row
                            if abs(float(item.get("x", 0)) - feature_header[1]) <= 30
                        ).strip()
                        if continuation:
                            names = progression[-1]["featureNames"]
                            if names:
                                names[-1] = f"{names[-1]} {continuation}".strip()
                            else:
                                names.extend(_list(continuation))
                        if saw_level_twenty:
                            headers = None
                            header_page = None
                elif not progression:
                    if has_pb and has_feature:
                        level = 1
                previous_y = current_y
            if level is None:
                continue
            mapped: dict[str, str] = {}
            for item in table_row:
                nearest = min(headers, key=lambda header: abs(header[1] - float(item.get("x", 0))))
                mapped[nearest[0]] = (mapped.get(nearest[0], "") + " " + item["text"]).strip()
            level_key = next((key for key in mapped if any(anchor in plain(key) for anchor in CLASS_TABLE_ANCHORS["level"])), headers[0][0])
            pb_key = next((key for key in mapped if any(anchor in plain(key) for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])), "")
            feature_key = next((key for key in mapped if any(anchor in plain(key) for anchor in CLASS_TABLE_ANCHORS["features"])), "")
            pb_match = PB_RE.search(mapped.get(pb_key, ""))
            custom = {
                key: value
                for key, value in mapped.items()
                if key not in (level_key, pb_key, feature_key) and value.strip(" —-")
            }
            progression.append({
                "level": level,
                "proficiencyBonus": int(pb_match.group(1)) if pb_match else None,
                "featureNames": _list(mapped.get(feature_key, "").replace("—", "")),
                "progressionData": custom,
                "sourcePage": page,
                "tableConfidence": round(min(0.99, 0.68 + 0.06 * len(table_row)), 4),
            })
            if level == 20:
                saw_level_twenty = True
            previous_y = current_y
    if progression or cell_progression:
        # Cell rows are the higher-confidence representation of a physical
        # table row. Keep every row from that representation—including
        # duplicate levels—while filling levels absent from it with geometry.
        cell_levels = {row["level"] for row in cell_progression}
        merged = [row for row in progression if row["level"] not in cell_levels]
        merged.extend(cell_progression)
        return sorted(merged, key=lambda row: row["level"])

    # Coordinate extraction can collapse a complete row into one text line. Keep a
    # conservative fallback, still retaining page geometry on the candidate.
    for line in raw_lines:
        match = re.match(r"^\s*(1[0-9]|20|[1-9])\s+\+?([2-9])\s+(.+)$", line)
        if match:
            tail = [part.strip() for part in re.split(r"\s{2,}|\t", match.group(3)) if part.strip()]
            progression.append({
                "level": int(match.group(1)),
                "proficiencyBonus": int(match.group(2)),
                "featureNames": _list(tail[0]) if tail else [],
                "progressionData": {f"Custom {index}": value for index, value in enumerate(tail[1:], 1)},
                "sourcePage": None,
                "tableConfidence": 0.62,
            })
    return progression


def _acquisition_level(description_parts: list[str]) -> int | None:
    opening = plain(" ".join(description_parts[:8]))
    # Native PDF text occasionally splits letters and reads digit one as a
    # lowercase L. Repair only the small phrases used to announce feature
    # acquisition so prose elsewhere remains untouched.
    opening = re.sub(r"\bpa\s+rtir\b", "partir", opening)
    opening = re.sub(r"\b(nivel|level)\s+l\s+l\b", r"\1 11", opening)
    opening = re.sub(r"\b(nivel|level)\s+l(?=\d\b)", r"\1 1", opening)
    opening = re.sub(r"\b(nivel|level)\s+l\b", r"\1 1", opening)
    patterns = (
        r"\b(?:at|starting at|from)\s+(?:class\s+)?level\s*(1[0-9]|20|[1-9])\b",
        r"\b(?:a partir de|a partir del|desde|a|en|al llegar a|cuando llegas a|para cuando llegas a)\s+(?:el\s+)?nivel\s*(1[0-9]|20|[1-9])\b",
        r"\bcuando\s+(?:alcanzas|alcances|asciendes|asciendas)\s+(?:a\s+)?(?:(?:el|los)\s+)?nivel(?:es)?\s*(1[0-9]|20|[1-9])\b",
        r"\buna vez\s+(?:que\s+)?(?:alcanzas|alcances)\s+(?:a\s+)?(?:el\s+)?nivel\s*(1[0-9]|20|[1-9])\b",
        r"\b(?:upon reaching|when you reach)\s+level\s*(1[0-9]|20|[1-9])\b",
    )
    for pattern in patterns:
        match = re.search(pattern, opening)
        if match:
            return int(match.group(1))
    return None


def _clean_heading(value: str) -> str:
    return re.sub(r"(?:\s*[-_—]+\s*)+$", "", value).strip()


def _feature_entries(
    fragments: list[dict],
    subclass_mode: bool = False,
    progression: list[dict] | None = None,
    allowed_feature_labels: list[str] | None = None,
    default_level: int | None = None,
) -> list[dict]:
    document_order = _document_order(fragments)
    semantic_feature_ids: set[int] = set()
    feature_section_level: int | None = None
    for item in document_order:
        normalized_item = plain(item.get("text", "")).strip(" .:_-")
        heading_level = item.get("headingLevel")
        if not isinstance(heading_level, int):
            continue
        if normalized_item in {"class features", "rasgos de clase"}:
            feature_section_level = heading_level
            continue
        if subclass_mode:
            semantic_feature_ids.add(id(item))
            continue
        if feature_section_level is not None:
            if heading_level <= feature_section_level:
                feature_section_level = None
            else:
                semantic_feature_ids.add(id(item))

    def semantic_parts(fragment: dict) -> tuple[str, str]:
        text = fragment.get("text", "").strip()
        if id(fragment) not in semantic_feature_ids or ". " not in text:
            return text, ""
        heading, inline_description = text.split(". ", 1)
        return heading.strip(), inline_description.strip()

    progression_levels: dict[str, int] = {}
    for row in progression or []:
        for name in row.get("featureNames", []):
            normalized_name = plain(name).strip(" .:_-")
            if normalized_name:
                progression_levels[normalized_name] = min(
                    row["level"], progression_levels.get(normalized_name, row["level"])
                )

    def progression_level(normalized: str) -> int | None:
        normalized_tokens = set(normalized.split())
        normalized_key = _name_key(normalized)
        matches = [
            level
            for name, level in progression_levels.items()
            if len(normalized) >= 4
            and (
                normalized_key == _name_key(name)
                or normalized in name
                or (
                    len(name.split()) >= 2
                    and set(name.split()).issubset(normalized_tokens)
                )
            )
        ]
        return min(matches) if matches else None

    allowed_values = [
        part
        for value in allowed_feature_labels or []
        for part in [value, *_list(value)]
    ]
    allowed_keys = [_name_key(value) for value in allowed_values if _name_key(value)]

    def allowed_by_flat_table(normalized: str) -> bool:
        key = _name_key(normalized)
        singular = _singular_key(normalized)
        words = [word for word in plain(normalized).split() if len(word) > 2]
        return bool(
            key
            and any(
                key == allowed
                or singular == _singular_key(allowed)
                or (
                    len(words) >= 2
                    and min(len(key), len(allowed)) >= 10
                    and (key in allowed or allowed in key)
                )
                for allowed in allowed_keys
            )
        )

    ignored_headings = {
        "class features",
        "rasgos de clase",
        "hit points",
        "puntos de golpe",
        "proficiencies",
        "competencias",
        "equipment",
        "equipo",
        "quick build",
        "creacion rapida",
    }
    grouped: dict[tuple[int, str], list[dict]] = {}
    for fragment in fragments:
        grouped.setdefault(
            (int(fragment["pageNumber"]), str(fragment.get("regionRole", "MAIN"))),
            [],
        ).append(fragment)
    features: list[dict] = []
    for (_page, _region), values in sorted(grouped.items()):
        ordered = sorted(values, key=lambda item: (item.get("readingOrder", 0), item.get("y", 0)))
        current_level: int | None = None
        index = 0
        while index < len(ordered):
            text, inline_description = semantic_parts(ordered[index])
            level = _level(text)
            if (
                level is not None
                and len(text.split()) <= 4
                and re.search(r"\b(?:level|lvl|nivel)\b", plain(text))
            ):
                current_level = level
                index += 1
                continue
            normalized = plain(text).strip(" .:_-")
            table_level = progression_level(normalized)
            flat_table_match = allowed_by_flat_table(normalized)
            spellcasting_alias = (
                "preparar" in _name_key(normalized)
                and "lanzarconjuros" in _name_key(normalized)
                and any("lanzamientodeconjuros" in allowed for allowed in allowed_keys)
            )
            flat_table_match = flat_table_match or spellcasting_alias
            next_level_hint = _acquisition_level(
                [item["text"].strip() for item in ordered[index + 1 : index + 2]]
            )
            is_heading = _heading(text) and (
                text.isupper()
                or current_level is not None
                or table_level is not None
                or flat_table_match
                or (subclass_mode and next_level_hint is not None)
                or id(ordered[index]) in semantic_feature_ids
            )
            if not is_heading or normalized in ignored_headings or re.match(
                r"^(?:chapter|cap(?:i|[^a-z0-9])tulo)\b", normalized
            ):
                index += 1
                continue
            if (
                progression_levels
                and not subclass_mode
                and table_level is None
                and current_level is None
                and not flat_table_match
            ):
                index += 1
                continue
            key = _name_key(text)
            if not subclass_mode and key in {
                "trucos",
                "cantrips",
                "espaciosdeconjuro",
                "spellslots",
                "puntosdehechiceria",
                "sorcerypoints",
                "ysuperiores",
            }:
                index += 1
                continue
            if subclass_mode and key.startswith(("conjurosdeljuramento", "oathspellsofthe")):
                index += 1
                continue
            if ("pitulo" in key and "clases" in key) or key.startswith(
                ("principiosde", "tenetsof", "rompertujuramento", "ordenesmonasticas")
            ):
                index += 1
                continue
            description_parts: list[str] = [inline_description] if inline_description else []
            page_start = int(ordered[index]["pageNumber"])
            page_end = page_start
            cursor = index + 1
            while cursor < len(ordered):
                next_text, _next_inline_description = semantic_parts(ordered[cursor])
                if _level(next_text) is not None and len(next_text.split()) <= 4:
                    break
                next_normalized = plain(next_text).strip(" .:_-")
                next_acquisition = _acquisition_level(
                    [item["text"].strip() for item in ordered[cursor + 1 : cursor + 2]]
                )
                if _heading(next_text) and (
                    next_text.isupper()
                    or progression_level(next_normalized) is not None
                    or allowed_by_flat_table(next_normalized)
                    or (subclass_mode and next_acquisition is not None)
                    or id(ordered[cursor]) in semantic_feature_ids
                ):
                    break
                description_parts.append(next_text)
                page_end = int(ordered[cursor]["pageNumber"])
                cursor += 1
            description = " ".join(description_parts).strip()
            acquisition_level = _acquisition_level(description_parts)
            if (
                allowed_keys
                and not subclass_mode
                and table_level is None
                and not flat_table_match
                and acquisition_level is None
            ):
                index += 1
                continue
            detected_level = acquisition_level or table_level or current_level
            has_prose = any(len(part.split()) >= 7 for part in description_parts[:6])
            if (
                detected_level is None
                and (flat_table_match or subclass_mode)
                and len(key) >= 4
                and (not subclass_mode or has_prose)
            ):
                detected_level = default_level or 1
            if description and detected_level is not None:
                features.append({
                    "name": "LANZAMIENTO DE CONJUROS" if spellcasting_alias else _clean_heading(text),
                    "level": detected_level,
                    "description": description,
                    "order": len(features),
                    "pageStart": page_start,
                    "pageEnd": page_end,
                })
                index = cursor
                continue
            index += 1
    unique: dict[str, dict] = {}
    for feature in features:
        unique.setdefault(_name_key(feature["name"]), feature)
    return sorted(unique.values(), key=lambda item: (item["pageStart"], item["order"]))


def _subclass_name(lines: list[str]) -> str:
    for index, line in enumerate(lines):
        normalized = plain(line)
        if normalized in ("new subclass option", "opcion de subclase", "subclass", "subclase") and index + 1 < len(lines):
            return lines[index + 1].strip()
        if any(anchor in normalized for anchor in SUBCLASS_ANCHORS) and _heading(line) and "option" not in normalized and "opcion" not in normalized:
            return line.strip()
    return lines[0].strip() if lines else ""


def _parent_name(lines: list[str]) -> str | None:
    for line in lines[:20]:
        match = re.search(r"\b(?:for(?: the)?|para (?:el|la)?)\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ '\-]{1,40})", line, re.IGNORECASE)
        if match:
            return match.group(1).strip(" .:-")
    return None


def _subclass_family(value: str) -> str | None:
    key = _name_key(value)
    normalized = plain(value)
    checks = (
        ("path", "sendas" in key and "primord" in key),
        ("college", "colegios" in key and "rdic" in key),
        ("patron", "patrones" in key and "sobrenatur" in key),
        ("domain", "dominios" in key and "divin" in key),
        ("circle", ("rculos" in key or "circulos" in key) and ("drud" in key or "druid" in key)),
        ("ranger", "arquetipos" in key and "explorador" in key),
        ("martial", "arquetipos" in key and "marcial" in key),
        ("origin", ("rgenes" in key or "rigenes" in key or "origenes" in key) and ("gicos" in key or "magicos" in key)),
        ("arcane", "tradiciones" in key and "arcan" in key),
        ("monastic", "tradiciones" in key and "mon" in key),
        ("oath", bool(re.search(r"\bjuramentos\b", normalized)) and "sagrad" in key),
        ("roguish", "arquetipos" in key and ("caro" in key or "rogue" in key)),
        ("path", "primalpaths" in key),
        ("college", "bardcolleges" in key),
        ("patron", "otherworldlypatrons" in key),
        ("domain", "divinedomains" in key),
        ("circle", "druidcircles" in key),
        ("ranger", "rangerarchetypes" in key),
        ("martial", "martialarchetypes" in key),
        ("origin", "sorcerousorigins" in key),
        ("arcane", "arcanetraditions" in key),
        ("monastic", "monastictraditions" in key),
        ("oath", "sacredoaths" in key),
        ("roguish", "roguisharchetypes" in key),
    )
    return next((family for family, matched in checks if matched), None)


def _subclass_container(ordered: list[dict]) -> tuple[int, str, bool] | None:
    for index, item in enumerate(ordered):
        text = item.get("text", "").strip()
        if not _heading(text):
            continue
        values = [text]
        next_text = ordered[index + 1].get("text", "").strip() if index + 1 < len(ordered) else ""
        if (
            next_text
            and _heading(next_text)
            and (len(text.split()) == 1 or re.match(r"^(?:de|del|of)\b", plain(next_text)))
        ):
            values.append(f"{text} {next_text}")
        for value in values:
            family = _subclass_family(value)
            if family:
                return index, family, False
    direct_prefixes = (
        ("path", ("pathof", "sendadel", "sendadela", "sendadelos", "sendadelas")),
        ("college", ("collegeof", "colegiodel", "colegiodela")),
        ("domain", ("domainof", "dominiodel", "dominiodela")),
        ("circle", ("circleof", "crculodel", "crculodela")),
        ("arcane", ("schoolof", "escuelade")),
        ("monastic", ("wayof", "caminode")),
        ("oath", ("oathof", "juramentode")),
    )
    for index, item in enumerate(ordered):
        text = item.get("text", "").strip()
        key = _name_key(text)
        if not _heading(text) or not text.isupper():
            continue
        for family, prefixes in direct_prefixes:
            if key.startswith(prefixes):
                return index, family, True
    return None


def _specific_subclass_title(value: str, family: str, prior_text_key: str) -> bool:
    if not _heading(value):
        return False
    key = _name_key(value)
    if not key:
        return False
    prefixes = {
        "path": ("sendadel", "sendadela", "sendadelos", "sendadelas", "pathof"),
        "college": ("colegiodel", "colegiodela", "collegeof"),
        "domain": ("dominiodel", "dominiodela", "domainof"),
        "circle": ("crculodel", "crculodela", "circulodel", "circulodela", "circleof"),
        "arcane": ("escuelade", "schoolof"),
        "monastic": ("caminode", "wayof"),
        "oath": ("juramentode", "oathof"),
    }
    if family in prefixes:
        return key.startswith(prefixes[family])
    if not value.strip().isupper():
        return False
    if len(key) < 5 or key not in prior_text_key:
        return False
    ignored = (
        "rasgo",
        "feature",
        "arquetipo",
        "archetype",
        "origenmgico",
        "sorcerousorigin",
        "sobrenaturales",
        "invocaciones",
    )
    return not any(key.startswith(value) for value in ignored)


SEMANTIC_SUBCLASS_CONTAINERS = {
    "subclasses",
    "subclass options",
    "subclases",
    "opciones de subclase",
    "specialists",
    "specializations",
    "especialistas",
    "especializaciones",
}

SEMANTIC_SUBCLASS_TERMINALS = (
    "infusiones",
    "infusions",
    "invocaciones sobrenaturales",
    "eldritch invocations",
)


def _announced_subclass_owner(value: str) -> str | None:
    normalized = plain(value).replace("nive/", "nivel").replace("de/", "del ")
    match = re.search(
        r"\brasgo\s+(?:del|de)\s+(?:la\s+|el\s+)?(.+?)\s+(?:de\s+)?nivel\s*(?:1[0-9]|20|[1-9]|l)\b",
        normalized,
    )
    if match:
        return match.group(1).strip(" .:-")
    match = re.search(
        r"\b(?:1st|2nd|3rd|[4-9]th|1[0-9]th|20th)-level\s+(.+?)\s+feature\b",
        normalized,
    )
    return match.group(1).strip(" .:-") if match else None


def _same_level_semantic_subclasses(
    ordered: list[dict],
    container_index: int,
    scope_end: int,
    class_name: str,
    default_level: int | None,
) -> tuple[list[dict], set[int]]:
    starts: list[int] = []
    for index in range(container_index + 1, scope_end):
        item = ordered[index]
        title = item.get("text", "").strip()
        if not isinstance(item.get("headingLevel"), int) or not _heading(title):
            continue
        title_key = _name_key(title)
        announced = {
            _name_key(owner)
            for owner in (
                _announced_subclass_owner(value.get("text", ""))
                for value in ordered[index + 1 : min(scope_end, index + 45)]
            )
            if owner
        }
        if title_key and title_key in announced:
            starts.append(index)
    if starts:
        scope_end = next(
            (
                index
                for index in range(starts[-1] + 1, scope_end)
                if isinstance(ordered[index].get("headingLevel"), int)
                and plain(ordered[index].get("text", "")).startswith(SEMANTIC_SUBCLASS_TERMINALS)
            ),
            scope_end,
        )
    result: list[dict] = []
    for position, start in enumerate(starts):
        end = starts[position + 1] if position + 1 < len(starts) else scope_end
        section = ordered[start:end]
        features = _feature_entries(section[1:], subclass_mode=True, default_level=default_level)
        if not features:
            continue
        first_feature_key = _name_key(features[0]["name"])
        first_feature_index = next(
            (
                index
                for index, item in enumerate(section[1:], 1)
                if _name_key(item.get("text", "").split(". ", 1)[0]) == first_feature_key
            ),
            len(section),
        )
        result.append(
            {
                "name": _clean_heading(section[0].get("text", "")),
                "description": " ".join(
                    item.get("text", "").strip() for item in section[1:first_feature_index]
                ).strip()
                or None,
                "parentClassName": class_name,
                "features": features,
                "pageStart": int(section[0]["pageNumber"]),
                "pageEnd": int(section[-1]["pageNumber"]),
            }
        )
    if result:
        return result, {id(item) for item in ordered[container_index:scope_end]}
    return [], set()


def _semantic_subclasses(
    fragments: list[dict],
    class_name: str,
    default_level: int | None,
) -> tuple[list[dict], set[int]]:
    ordered = _document_order(fragments)
    for container_index, container in enumerate(ordered):
        container_level = container.get("headingLevel")
        normalized = plain(container.get("text", "")).strip(" .:")
        if not isinstance(container_level, int):
            continue
        if not (
            normalized in SEMANTIC_SUBCLASS_CONTAINERS
            or any(normalized.endswith(" " + marker) for marker in SEMANTIC_SUBCLASS_CONTAINERS)
            or any(normalized.startswith(marker + " ") for marker in SEMANTIC_SUBCLASS_CONTAINERS)
        ):
            continue
        scope_end = next(
            (
                index
                for index in range(container_index + 1, len(ordered))
                if isinstance(ordered[index].get("headingLevel"), int)
                and ordered[index]["headingLevel"] <= container_level
            ),
            len(ordered),
        )
        headings = [
            (index, int(item["headingLevel"]))
            for index, item in enumerate(ordered[container_index + 1 : scope_end], container_index + 1)
            if isinstance(item.get("headingLevel"), int) and item["headingLevel"] > container_level
        ]
        if not headings:
            same_level, consumed = _same_level_semantic_subclasses(
                ordered, container_index, len(ordered), class_name, default_level
            )
            if same_level:
                return same_level, consumed
            continue
        title_level = min(level for _index, level in headings)
        starts = [index for index, level in headings if level == title_level]
        result: list[dict] = []
        for position, start in enumerate(starts):
            end = starts[position + 1] if position + 1 < len(starts) else scope_end
            section = ordered[start:end]
            features = _feature_entries(section[1:], subclass_mode=True, default_level=default_level)
            if not features:
                continue
            first_feature_key = _name_key(features[0]["name"])
            first_feature_index = next(
                (
                    index
                    for index, item in enumerate(section[1:], 1)
                    if _name_key(item.get("text", "").split(". ", 1)[0]) == first_feature_key
                ),
                len(section),
            )
            result.append(
                {
                    "name": _clean_heading(section[0].get("text", "")),
                    "description": " ".join(
                        item.get("text", "").strip() for item in section[1:first_feature_index]
                    ).strip()
                    or None,
                    "parentClassName": class_name,
                    "features": features,
                    "pageStart": int(section[0]["pageNumber"]),
                    "pageEnd": int(section[-1]["pageNumber"]),
                }
            )
        if result:
            return result, {id(item) for item in ordered[container_index:scope_end]}
    return [], set()


def _subclasses(
    fragments: list[dict],
    class_name: str,
    default_level: int | None = None,
) -> tuple[list[dict], set[int]]:
    semantic, semantic_fragments = _semantic_subclasses(fragments, class_name, default_level)
    if semantic:
        return semantic, semantic_fragments
    ordered = _document_order(fragments)
    container = _subclass_container(ordered)
    if container is None:
        return [], set()
    container_start, family, direct = container
    prior_text_key = _name_key(" ".join(item.get("text", "") for item in ordered[:container_start]))
    starts: list[int] = []
    seen_titles: set[str] = set()
    for index in range(container_start if direct else container_start + 1, len(ordered)):
        title = ordered[index].get("text", "")
        title_key = _name_key(title)
        if _specific_subclass_title(title, family, prior_text_key) and title_key not in seen_titles:
            starts.append(index)
            seen_titles.add(title_key)
    terminal = next(
        (
            index
            for index in range((starts[-1] + 1) if starts else container_start + 1, len(ordered))
            if "invocacionessobrenaturales"
            in _name_key(
                ordered[index].get("text", "")
                + (ordered[index + 1].get("text", "") if index + 1 < len(ordered) else "")
            )
        ),
        len(ordered),
    )
    result: list[dict] = []
    for position, start in enumerate(starts):
        next_start = starts[position + 1] if position + 1 < len(starts) else terminal
        section = ordered[start:next_start]
        if len(section) < 2:
            continue
        lines = [item["text"] for item in section]
        name = _clean_heading(lines[0])
        features = _feature_entries(section[1:], subclass_mode=True, default_level=default_level)
        if not name or not features:
            continue
        first_feature_name = _name_key(features[0]["name"])
        first_feature = next(
            (index for index, line in enumerate(lines[1:], 1) if _name_key(line) == first_feature_name),
            len(lines),
        )
        result.append({
            "name": name,
            "description": " ".join(lines[1:first_feature]).strip() or None,
            "parentClassName": class_name,
            "features": features,
            "pageStart": int(section[0]["pageNumber"]),
            "pageEnd": int(section[-1]["pageNumber"]),
        })
    return result, {id(item) for item in ordered[container_start:]}


def _reconcile_progression_features(progression: list[dict], features: list[dict]) -> None:
    """Use described feature headings to repair OCR-joined progression cells."""

    described = [
        (plain(feature.get("name", "")).strip(" .:_-"), feature)
        for feature in features
        if feature.get("name") and isinstance(feature.get("level"), int)
    ]
    for row in progression:
        original_names = [str(name).strip() for name in row.get("featureNames", []) if str(name).strip()]
        retained = [
            name
            for name in original_names
            if not re.fullmatch(r"\(?\d+\s+dados?\)?", plain(name).strip())
            and not any(
                normalized
                and (
                    _name_key(normalized) == _name_key(name)
                    or
                    normalized in plain(name).strip(" .:_-")
                    or (
                        len(plain(name).split()) >= 2
                        and set(plain(name).split()).issubset(set(normalized.split()))
                    )
                )
                for normalized, _feature in described
            )
        ]
        exact = [
            str(feature["name"]).strip(" -")
            for _normalized, feature in described
            if feature["level"] == row.get("level")
        ]
        row["featureNames"] = list(dict.fromkeys([*retained, *exact]))


def _subclass_default_level(features: list[dict]) -> int:
    family_markers = (
        "senda",
        "path",
        "colegio",
        "college",
        "patron",
        "dominio",
        "domain",
        "crculo",
        "circle",
        "arquetipo",
        "archetype",
        "rigen",
        "origin",
        "tradicion",
        "tradition",
        "juramento",
        "oath",
    )
    levels = [
        feature["level"]
        for feature in features
        if isinstance(feature.get("level"), int)
        and any(marker in _name_key(feature.get("name", "")) for marker in family_markers)
    ]
    return min(levels) if levels else 1


def _add_subclass_progression(progression: list[dict], subclasses: list[dict]) -> None:
    subclass_levels = {
        feature["level"]
        for subclass in subclasses
        for feature in subclass.get("features", [])
        if isinstance(feature.get("level"), int)
    }
    for row in progression:
        if row.get("level") in subclass_levels and not row.get("featureNames"):
            row["featureNames"] = ["Rasgo de subclase"]


class ClassSectionParser:
    def parse_candidate(self, candidate: dict) -> dict:
        fragments = candidate.get("sourceFragments", [])
        lines = [fragment["text"].strip() for fragment in fragments if fragment.get("text", "").strip()]
        if candidate.get("candidateKind") == "SUBCLASS":
            name = candidate.get("_subclassNameHint") or _clean_heading(_subclass_name(lines))
            name_index = 0 if candidate.get("_subclassNameHint") else next(
                (index for index, fragment in enumerate(fragments) if fragment.get("text", "").strip() == name),
                -1,
            )
            subclass_features = _feature_entries(fragments[name_index + 1 :], subclass_mode=True)
            first_feature = _name_key(subclass_features[0]["name"]) if subclass_features else ""
            description_parts: list[str] = []
            for fragment in fragments[name_index + 1 :]:
                text = fragment.get("text", "").strip()
                if first_feature and _name_key(text.split(". ", 1)[0]) == first_feature:
                    break
                if not re.search(r"^\s*(?:for(?: the)?|para(?: el| la)?)\b", plain(text)):
                    description_parts.append(text)
            parent_name = candidate.get("_parentClassNameHint") or _parent_name(lines)
            return {
                "candidateKind": "SUBCLASS",
                "parentClassName": parent_name,
                "subclass": {
                    "name": name,
                    "description": " ".join(description_parts).strip() or None,
                    "parentClassName": parent_name,
                    "features": subclass_features,
                    "pageStart": candidate["sourcePageStart"],
                    "pageEnd": candidate["sourcePageEnd"],
                },
            }

        name = _class_name_from_fragments(fragments, lines)
        hit_value, hit_line = _field_value(fragments, CLASS_SECTION_ANCHORS["hitDice"])
        field = lambda key: _field_value(fragments, CLASS_SECTION_ANCHORS[key])[0]
        geometric_progression = _parse_progression(fragments, lines)
        progression_bounds = _progression_table_bounds(fragments)
        flat_progression, flat_excluded, flat_feature_labels = _flat_progression_recovery(fragments)
        use_flat_progression = _flat_progression_is_stronger(
            geometric_progression,
            flat_progression,
        )
        progression = flat_progression if use_flat_progression else geometric_progression
        if use_flat_progression:
            # Geometry that shifted the table columns also produces an unsafe
            # bottom bound, often swallowing real feature prose below it.
            content_fragments = [
                fragment for fragment in fragments if id(fragment) not in flat_excluded
            ]
        else:
            content_fragments = [
                fragment
                for fragment in fragments
                if _outside_progression_tables(fragment, progression_bounds)
                and id(fragment) not in flat_excluded
            ]
        _initial_subclasses, subclass_fragments = _subclasses(content_fragments, name)
        class_content_fragments = [
            fragment
            for fragment in content_fragments
            if id(fragment) not in subclass_fragments
            and not (
                fragment is fragments[0]
                and isinstance(fragment.get("headingLevel"), int)
                and fragment.get("text", "").strip() == name
            )
        ]
        class_features = _feature_entries(
            class_content_fragments,
            progression=progression,
            allowed_feature_labels=flat_feature_labels,
            default_level=1,
        )
        subclasses, _subclass_fragments = _subclasses(
            content_fragments,
            name,
            default_level=_subclass_default_level(class_features),
        )
        _reconcile_progression_features(progression, class_features)
        _add_subclass_progression(progression, subclasses)
        return {
            "candidateKind": "CLASS",
            "name": name,
            "description": _class_description(fragments, name),
            "hitDie": _hit_die(hit_value or hit_line),
            "hitDieSourceText": hit_line or None,
            "primaryAbilities": _list(field("primaryAbility")),
            "savingThrowProficiencies": _list(field("savingThrows")),
            "armorProficiencies": _list(field("armor")),
            "weaponProficiencies": _list(field("weapons")),
            "toolProficiencies": _list(field("tools")),
            "skillChoices": {"sourceText": field("skills")} if field("skills") else {},
            "startingEquipment": [field("equipment")] if field("equipment") else [],
            "startingGold": None,
            "progression": progression,
            "features": class_features,
            "subclasses": subclasses,
        }

    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        fragments = [
            {"text": line, "pageNumber": 1, "readingOrder": index, "x": 0, "y": index * 12, "height": 10}
            for index, line in enumerate(lines)
        ]
        return self.parse_candidate({"candidateKind": "CLASS", "sourceFragments": fragments, "sourcePageStart": 1, "sourcePageEnd": 1})
