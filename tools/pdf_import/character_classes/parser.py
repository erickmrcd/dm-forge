from __future__ import annotations

import re
from tools.pdf_import.anchors import CLASS_SECTION_ANCHORS, CLASS_TABLE_ANCHORS, SUBCLASS_ANCHORS, plain
from tools.pdf_import.tables import rows_by_geometry


LEVEL_RE = re.compile(r"\b(?:level|lvl\.?|nivel)\s*(1[0-9]|20|[1-9])\b", re.IGNORECASE)
LEADING_LEVEL_RE = re.compile(r"^\s*(1[0-9]|20|[1-9])(?:st|nd|rd|th|\.?o|\.?er)?\b", re.IGNORECASE)
PB_RE = re.compile(r"(?:\+\s*)?([2-9])\b")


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


def _value(line: str, anchors: tuple[str, ...]) -> str:
    normalized = plain(line)
    for anchor in sorted(anchors, key=len, reverse=True):
        if normalized.startswith(anchor):
            separator = re.search(r"[:\-]", line)
            return line[separator.end() :].strip() if separator else line[len(anchor) :].strip()
    return ""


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


def _parse_progression(fragments: list[dict], raw_lines: list[str]) -> list[dict]:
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
    if progression:
        return progression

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


def _feature_entries(
    fragments: list[dict],
    subclass_mode: bool = False,
    progression: list[dict] | None = None,
) -> list[dict]:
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
        matches = [
            level
            for name, level in progression_levels.items()
            if len(normalized) >= 4
            and (
                normalized in name
                or (
                    len(name.split()) >= 2
                    and set(name.split()).issubset(normalized_tokens)
                )
            )
        ]
        return min(matches) if matches else None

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
            text = ordered[index]["text"].strip()
            level = _level(text)
            if level is not None and len(text.split()) <= 4:
                current_level = level
                index += 1
                continue
            normalized = plain(text).strip(" .:_-")
            table_level = progression_level(normalized)
            is_heading = _heading(text) and (
                text.isupper() or current_level is not None or table_level is not None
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
            ):
                index += 1
                continue
            if any(anchor in normalized for anchor in SUBCLASS_ANCHORS) and not subclass_mode:
                index += 1
                continue
            description_parts: list[str] = []
            page_start = int(ordered[index]["pageNumber"])
            page_end = page_start
            cursor = index + 1
            while cursor < len(ordered):
                next_text = ordered[cursor]["text"].strip()
                if _level(next_text) is not None and len(next_text.split()) <= 4:
                    break
                if _heading(next_text) and next_text.isupper() and description_parts:
                    break
                description_parts.append(next_text)
                page_end = int(ordered[cursor]["pageNumber"])
                cursor += 1
            description = " ".join(description_parts).strip()
            detected_level = (
                _level(" ".join(description_parts[:6]))
                or table_level
                or current_level
            )
            if description and detected_level is not None:
                features.append({
                    "name": text,
                    "level": detected_level,
                    "description": description,
                    "order": len(features),
                    "pageStart": page_start,
                    "pageEnd": page_end,
                })
                index = cursor
                continue
            index += 1
    return sorted(features, key=lambda item: (item["pageStart"], item["order"]))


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


def _subclasses(fragments: list[dict], class_name: str) -> list[dict]:
    ordered = sorted(fragments, key=lambda item: (item["pageNumber"], item["readingOrder"]))
    starts = [
        index for index, item in enumerate(ordered)
        if any(anchor in plain(item["text"]) for anchor in SUBCLASS_ANCHORS) and _heading(item["text"])
    ]
    result: list[dict] = []
    for position, start in enumerate(starts):
        start_fragment = ordered[start]
        next_start = starts[position + 1] if position + 1 < len(starts) else None
        next_fragment = ordered[next_start] if next_start is not None else None
        section: list[dict] = []
        for index in range(start, next_start if next_start is not None else len(ordered)):
            fragment = ordered[index]
            if int(fragment["pageNumber"]) == int(start_fragment["pageNumber"]):
                if next_fragment and int(next_fragment["pageNumber"]) > int(start_fragment["pageNumber"]):
                    if fragment.get("regionRole") != start_fragment.get("regionRole"):
                        continue
            elif next_fragment and int(fragment["pageNumber"]) == int(next_fragment["pageNumber"]):
                if fragment.get("regionRole") != next_fragment.get("regionRole"):
                    continue
            section.append(fragment)
        if not section:
            continue
        lines = [item["text"] for item in section]
        name = _subclass_name(lines)
        features = _feature_entries(section, subclass_mode=True)
        if not name or not features:
            continue
        first_feature = next((index for index, line in enumerate(lines) if _level(line) is not None), len(lines))
        result.append({
            "name": name,
            "description": " ".join(lines[1:first_feature]).strip() or None,
            "parentClassName": class_name,
            "features": features,
            "pageStart": int(section[0]["pageNumber"]),
            "pageEnd": int(section[-1]["pageNumber"]),
        })
    return result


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


class ClassSectionParser:
    def parse_candidate(self, candidate: dict) -> dict:
        fragments = candidate.get("sourceFragments", [])
        lines = [fragment["text"].strip() for fragment in fragments if fragment.get("text", "").strip()]
        if candidate.get("candidateKind") == "SUBCLASS":
            name = _subclass_name(lines)
            return {
                "candidateKind": "SUBCLASS",
                "parentClassName": _parent_name(lines),
                "subclass": {
                    "name": name,
                    "description": None,
                    "parentClassName": _parent_name(lines),
                    "features": _feature_entries(fragments, subclass_mode=True),
                    "pageStart": candidate["sourcePageStart"],
                    "pageEnd": candidate["sourcePageEnd"],
                },
            }

        name = _class_name(lines)
        hit_line = next((line for line in lines if any(anchor in plain(line) for anchor in CLASS_SECTION_ANCHORS["hitDice"])), "")
        field = lambda key: next((_value(line, CLASS_SECTION_ANCHORS[key]) for line in lines if _value(line, CLASS_SECTION_ANCHORS[key])), "")
        progression = _parse_progression(fragments, lines)
        progression_bounds = _progression_table_bounds(fragments)
        content_fragments = [
            fragment
            for fragment in fragments
            if _outside_progression_tables(fragment, progression_bounds)
        ]
        subclasses = _subclasses(content_fragments, name)
        class_features = _feature_entries(content_fragments, progression=progression)
        _reconcile_progression_features(progression, class_features)
        return {
            "candidateKind": "CLASS",
            "name": name,
            "description": None,
            "hitDie": _hit_die(hit_line),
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
