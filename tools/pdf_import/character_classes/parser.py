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
    for page, row in rows:
        if headers is not None and header_page != page:
            headers = None
            header_page = None
        cells = [item["text"].strip() for item in row if item.get("text", "").strip()]
        normalized = " ".join(plain(cell) for cell in cells)
        has_level = any(anchor in normalized for anchor in CLASS_TABLE_ANCHORS["level"])
        has_pb = any(anchor in normalized for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])
        if has_level and has_pb:
            headers = _header_columns(row)
            header_page = page
            continue
        if headers:
            level = next((_level(cell) for cell in cells if _level(cell)), None)
            if level is None:
                continue
            mapped: dict[str, str] = {}
            for item in row:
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
                "tableConfidence": round(min(0.99, 0.68 + 0.06 * len(row)), 4),
            })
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


def _feature_entries(fragments: list[dict], subclass_mode: bool = False) -> list[dict]:
    ordered = sorted(fragments, key=lambda item: (item["pageNumber"], item["readingOrder"], item.get("y", 0)))
    features: list[dict] = []
    current_level: int | None = None
    index = 0
    while index < len(ordered):
        text = ordered[index]["text"].strip()
        level = _level(text)
        if level is not None and len(text.split()) <= 4:
            current_level = level
            index += 1
            continue
        if current_level and _heading(text) and not any(anchor in plain(text) for anchors in CLASS_SECTION_ANCHORS.values() for anchor in anchors):
            if any(anchor in plain(text) for anchor in SUBCLASS_ANCHORS) and not subclass_mode:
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
                if _heading(next_text) and description_parts:
                    break
                description_parts.append(next_text)
                page_end = int(ordered[cursor]["pageNumber"])
                cursor += 1
            description = " ".join(description_parts).strip()
            if description:
                features.append({
                    "name": text,
                    "level": current_level,
                    "description": description,
                    "order": len(features),
                    "pageStart": page_start,
                    "pageEnd": page_end,
                })
                index = cursor
                continue
        index += 1
    return features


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
        end = starts[position + 1] if position + 1 < len(starts) else len(ordered)
        section = ordered[start:end]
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
        hit_match = re.search(r"\bd\s*(6|8|10|12)\b", plain(hit_line))
        field = lambda key: next((_value(line, CLASS_SECTION_ANCHORS[key]) for line in lines if _value(line, CLASS_SECTION_ANCHORS[key])), "")
        subclasses = _subclasses(fragments, name)
        subclass_pages = {page for subclass in subclasses for page in range(subclass["pageStart"], subclass["pageEnd"] + 1)}
        class_fragments = [fragment for fragment in fragments if int(fragment["pageNumber"]) not in subclass_pages]
        return {
            "candidateKind": "CLASS",
            "name": name,
            "description": None,
            "hitDie": int(hit_match.group(1)) if hit_match else None,
            "hitDieSourceText": hit_line or None,
            "primaryAbilities": _list(field("primaryAbility")),
            "savingThrowProficiencies": _list(field("savingThrows")),
            "armorProficiencies": _list(field("armor")),
            "weaponProficiencies": _list(field("weapons")),
            "toolProficiencies": _list(field("tools")),
            "skillChoices": {"sourceText": field("skills")} if field("skills") else {},
            "startingEquipment": [field("equipment")] if field("equipment") else [],
            "startingGold": None,
            "progression": _parse_progression(fragments, lines),
            "features": _feature_entries(class_fragments),
            "subclasses": subclasses,
        }

    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        fragments = [
            {"text": line, "pageNumber": 1, "readingOrder": index, "x": 0, "y": index * 12, "height": 10}
            for index, line in enumerate(lines)
        ]
        return self.parse_candidate({"candidateKind": "CLASS", "sourceFragments": fragments, "sourcePageStart": 1, "sourcePageEnd": 1})
