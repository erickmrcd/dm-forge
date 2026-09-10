from __future__ import annotations

import re

from tools.pdf_import.anchors import (
    BACKGROUND_ENTITY_ANCHORS,
    BACKGROUND_FIELD_ANCHORS,
    BACKGROUND_TABLE_ANCHORS,
    plain,
)
from tools.pdf_import.tables import rows_by_geometry


ABILITY_NAMES = {
    "strength": "STRENGTH",
    "fuerza": "STRENGTH",
    "dexterity": "DEXTERITY",
    "destreza": "DEXTERITY",
    "constitution": "CONSTITUTION",
    "constitucion": "CONSTITUTION",
    "intelligence": "INTELLIGENCE",
    "inteligencia": "INTELLIGENCE",
    "wisdom": "WISDOM",
    "sabiduria": "WISDOM",
    "charisma": "CHARISMA",
    "carisma": "CHARISMA",
}


def _value(line: str, anchors: tuple[str, ...]) -> str:
    normalized = plain(line).strip()
    for anchor in sorted(anchors, key=len, reverse=True):
        if normalized.startswith(anchor):
            if ":" in line:
                return line.split(":", 1)[1].strip()
            return line[len(anchor) :].strip(" .-")
    return ""


def _field(lines: list[str], key: str) -> str:
    return next((_value(line, BACKGROUND_FIELD_ANCHORS[key]) for line in lines if _value(line, BACKGROUND_FIELD_ANCHORS[key])), "")


def _heading(value: str) -> bool:
    words = value.strip(" .:").split()
    return 1 <= len(words) <= 9 and (
        value.isupper()
        or all(
            word.lower() in {"of", "the", "de", "del", "la", "el", "and", "y"}
            or bool(re.match(r"^[A-Z]", word))
            for word in words
        )
    )


def _name(lines: list[str]) -> tuple[str, int]:
    for index, line in enumerate(lines[:18]):
        normalized = plain(line).strip()
        for term in BACKGROUND_ENTITY_ANCHORS:
            if normalized == term and index + 1 < len(lines):
                return lines[index + 1].strip(), index + 1
            if normalized.startswith(term + ":"):
                return line.split(":", 1)[1].strip(), index
    first_anchor = next(
        (
            index
            for index, line in enumerate(lines[:18])
            if any(anchor in plain(line) for values in BACKGROUND_FIELD_ANCHORS.values() for anchor in values)
        ),
        min(len(lines), 1),
    )
    for index in range(first_anchor - 1, -1, -1):
        if _heading(lines[index]):
            return lines[index].strip(), index
    return (lines[0].strip() if lines else ""), 0


def _list(value: str) -> list[str]:
    return [part.strip(" .") for part in re.split(r"[,;/]", value) if part.strip(" .")]


def _languages(value: str) -> tuple[list[str], int | None, str | None]:
    if not value:
        return [], None, None
    normalized = plain(value)
    choice_match = re.search(r"\b(one|two|three|un|una|uno|dos|tres|1|2|3)\b[^.;]*(?:choice|choose|eleccion|elegir)", normalized)
    counts = {"one": 1, "un": 1, "una": 1, "uno": 1, "1": 1, "two": 2, "dos": 2, "2": 2, "three": 3, "tres": 3, "3": 3}
    count = counts.get(choice_match.group(1)) if choice_match else None
    concrete = re.split(r"\band\b|\by\b|;", value, maxsplit=1, flags=re.IGNORECASE)[0]
    languages = _list(concrete)
    if languages and any(term in plain(languages[-1]) for term in ("choice", "choose", "eleccion", "elegir")):
        languages.pop()
    return languages, count, value if count else None


def _ability_options(value: str) -> list[str]:
    normalized = plain(value)
    return list(dict.fromkeys(enum for name, enum in ABILITY_NAMES.items() if re.search(rf"\b{name}\b", normalized)))


def _table_type(value: str) -> tuple[str, str] | None:
    normalized = plain(value)
    for kind, anchors in BACKGROUND_TABLE_ANCHORS.items():
        if any(anchor in normalized for anchor in anchors):
            return kind, value.strip()
    return None


def _tables(fragments: list[dict]) -> list[dict]:
    tables: list[dict] = []
    current: dict | None = None
    for _page, row in rows_by_geometry(fragments):
        text = " ".join(item.get("text", "").strip() for item in row if item.get("text", "").strip()).strip()
        if not text:
            continue
        heading = _table_type(text)
        if heading:
            die = re.search(r"\bd\s*(\d+)\b", plain(text))
            current = {
                "type": heading[0],
                "title": re.sub(r"\bd\s*\d+\b", "", heading[1], flags=re.IGNORECASE).strip(" -") or heading[1],
                "dieExpression": f"d{die.group(1)}" if die else None,
                "entries": [],
                "order": len(tables),
            }
            tables.append(current)
            continue
        if not current:
            continue
        entry = re.match(r"^(?:d\s*\d+\s+)?((?:\d+)(?:\s*[-\u2013]\s*\d+)?)\s+(.+)$", text, re.IGNORECASE)
        if entry:
            roll_text = entry.group(1).replace(" ", "")
            roll: int | str = int(roll_text) if roll_text.isdigit() else roll_text
            current["entries"].append({"roll": roll, "text": entry.group(2).strip()})
        elif current["entries"] and not _heading(text):
            current["entries"][-1]["text"] += " " + text
    return tables


def _features(fragments: list[dict]) -> list[dict]:
    result: list[dict] = []
    current: dict | None = None
    for item in fragments:
        text = item["text"].strip()
        normalized = plain(text)
        feature_value = _value(text, BACKGROUND_FIELD_ANCHORS["feature"])
        stop = any(anchor in normalized for anchor in BACKGROUND_FIELD_ANCHORS["suggestedCharacteristics"]) or bool(_table_type(text))
        if stop:
            if current and current["description"]:
                result.append(current)
            current = None
            continue
        is_label = any(normalized.startswith(anchor) for anchor in BACKGROUND_FIELD_ANCHORS["feature"])
        if is_label and feature_value:
            if current and current["description"]:
                result.append(current)
            current = {
                "name": feature_value,
                "description": "",
                "order": len(result),
                "pageStart": int(item["pageNumber"]),
                "pageEnd": int(item["pageNumber"]),
            }
        elif current:
            if any(normalized.startswith(anchor) for key, anchors in BACKGROUND_FIELD_ANCHORS.items() if key != "feature" for anchor in anchors):
                if current["description"]:
                    result.append(current)
                current = None
                continue
            current["description"] = (current["description"] + " " + text).strip()
            current["pageEnd"] = int(item["pageNumber"])
    if current and current["description"]:
        result.append(current)
    for order, feature in enumerate(result):
        feature["order"] = order
    return result


def _description(lines: list[str], name_index: int) -> str | None:
    parts: list[str] = []
    for line in lines[name_index + 1 :]:
        normalized = plain(line)
        if any(normalized.startswith(anchor) for values in BACKGROUND_FIELD_ANCHORS.values() for anchor in values):
            break
        parts.append(line)
    return " ".join(parts).strip() or None


class BackgroundSectionParser:
    def parse_candidate(self, candidate: dict) -> dict:
        fragments = sorted(candidate.get("sourceFragments", []), key=lambda item: (item["pageNumber"], item["readingOrder"], item.get("x", 0)))
        lines = [item["text"].strip() for item in fragments if item.get("text", "").strip()]
        name, name_index = _name(lines)
        language_text = _field(lines, "languages")
        languages, language_count, language_description = _languages(language_text)
        ability_text = _field(lines, "abilityScores")
        return {
            "name": name,
            "description": _description(lines, name_index),
            "skillProficiencies": _list(_field(lines, "skills")),
            "toolProficiencies": _list(_field(lines, "tools")),
            "languages": languages,
            "languageChoiceCount": language_count,
            "languageChoiceDescription": language_description,
            "equipmentDescription": _field(lines, "equipment") or None,
            "equipmentEntries": [],
            "startingGold": None,
            "abilityScoreOptions": _ability_options(ability_text),
            "originFeatText": _field(lines, "originFeat") or None,
            "features": _features(fragments),
            "characteristicTables": _tables(fragments),
        }

    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        fragments = [
            {"text": line, "pageNumber": 1, "readingOrder": index, "x": 0, "y": index * 12, "height": 10}
            for index, line in enumerate(lines)
        ]
        return self.parse_candidate({"sourceFragments": fragments})
