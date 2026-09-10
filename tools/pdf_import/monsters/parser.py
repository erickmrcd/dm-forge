from __future__ import annotations

import re
from typing import Any

from tools.pdf_import.anchors import plain
from tools.pdf_import.monsters.ability_grid import AbilityScoreGridParser
from tools.pdf_import.monsters.anchors import (
    MONSTER_FIELD_ANCHORS,
    MONSTER_SECTION_ANCHORS,
    SIZE_MAP,
    canonical_size_key,
    matching_field_anchor,
    normalized_equals,
    starts_with_field,
)
from tools.pdf_import.monsters.name_detector import MonsterNameDetector


def _integer(pattern: str, text: str) -> int | None:
    match = re.search(pattern, text, re.IGNORECASE)
    return int(match.group(1)) if match else None


def _string_map(value: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for part in re.split(r"[,;]", value):
        match = re.match(r"\s*([^\d,+-]+?)\s*([+-]\s*\d+)\s*$", part, re.UNICODE)
        if match:
            result[match.group(1).strip()] = match.group(2).replace(" ", "")
    return result


def _list(value: str) -> list[str]:
    empty_markers = ("—", "–", "-", "\ufffd")
    return [
        part.strip()
        for part in re.split(r"[,;]", value)
        if part.strip() and part.strip() not in empty_markers
    ]


def _value_after_anchor(line: str, anchor: str) -> str:
    # Match normalized text, but slice original words so display accents survive.
    words = line.strip().split()
    anchor_words = anchor.split()
    if len(words) < len(anchor_words):
        return ""
    return " ".join(words[len(anchor_words) :]).lstrip(" :")


def _line_value(lines: list[str], field: str) -> str:
    for line in lines:
        matching = matching_field_anchor(line, field)
        if matching is not None:
            return _value_after_anchor(line, matching)
    return ""


def _entries(lines: list[str]) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    current: dict[str, str] | None = None
    for line in lines:
        clean = line.strip()
        if not clean:
            continue
        match = re.match(r"^([^.!?]{2,100})\.\s+(.+)$", clean)
        if match:
            if current:
                entries.append(current)
            current = {"name": match.group(1).strip(), "description": match.group(2).strip()}
        elif current:
            current["description"] += " " + clean
    if current:
        entries.append(current)
    return entries


class MonsterStatBlockParser:
    def __init__(
        self,
        ability_parser: AbilityScoreGridParser | None = None,
        name_detector: MonsterNameDetector | None = None,
    ):
        self.ability_parser = ability_parser or AbilityScoreGridParser()
        self.name_detector = name_detector or MonsterNameDetector()

    def _identity(self, line: str) -> dict[str, str | None]:
        first, _, alignment = line.partition(",")
        original_words = first.strip().split()
        normalized_words = [canonical_size_key(word) for word in original_words]
        size_index = next(
            (index for index, word in enumerate(normalized_words) if word is not None),
            None,
        )
        if size_index is None:
            return {"size": "", "type": "", "subtype": None, "alignment": alignment.strip()}
        size = SIZE_MAP[str(normalized_words[size_index])]
        creature_words = original_words[:size_index] + original_words[size_index + 1 :]
        creature = " ".join(creature_words).strip()
        subtype_match = re.search(r"\(([^)]+)\)", creature)
        creature_type = re.sub(r"\s*\([^)]+\)", "", creature).strip()
        return {
            "size": size,
            "type": creature_type.lower(),
            "subtype": subtype_match.group(1).strip() if subtype_match else None,
            "alignment": alignment.strip().lower(),
        }

    def _speeds(self, value: str) -> dict[str, Any]:
        def speed_for(labels: str) -> int | None:
            match = re.search(
                rf"(?:{labels})\s*(\d+)\s*(?:ft\.?|feet|pies?)", value, re.IGNORECASE
            )
            return int(match.group(1)) if match else None

        prefixed = bool(re.search(r"\b(?:walk|caminar)\b", value, re.IGNORECASE))
        walk_match = re.search(r"(\d+)\s*(?:ft\.?|feet|pies?)", value, re.IGNORECASE)
        return {
            "walkSpeed": speed_for(r"walk|caminar")
            if prefixed
            else (int(walk_match.group(1)) if walk_match else None),
            "flySpeed": speed_for(r"fly|flying|vuelo|volar"),
            "swimSpeed": speed_for(r"swim|swimming|nadar"),
            "climbSpeed": speed_for(r"climb|climbing|trepar"),
            "burrowSpeed": speed_for(r"burrow|burrowing|excavar"),
            "hover": bool(re.search(r"\b(?:hover|flotar)\b", value, re.IGNORECASE)),
        }

    def _sections(self, lines: list[str]) -> dict[str, list[dict[str, str]]]:
        headings: list[tuple[int, str]] = []
        for index, line in enumerate(lines):
            for field, names in MONSTER_SECTION_ANCHORS.items():
                if any(normalized_equals(line, name) for name in names):
                    headings.append((index, field))
        result = {field: [] for field in MONSTER_SECTION_ANCHORS}
        for position, (start, field) in enumerate(headings):
            end = headings[position + 1][0] if position + 1 < len(headings) else len(lines)
            result[field] = _entries(lines[start + 1 : end])
        return result

    def _parse(self, raw_text: str, source_fragments: list[dict]) -> tuple[dict[str, Any], Any]:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        identity_line = next((line for line in lines if self._identity(line)["size"]), "")
        identity = self._identity(identity_line)

        ac_line = next((line for line in lines if starts_with_field(line, "armorClass")), "")
        ac_match = re.search(r"\b(\d{1,2})\b(?:\s*\(([^)]+)\))?", ac_line)
        hp_line = next((line for line in lines if starts_with_field(line, "hitPoints")), "")
        hp_match = re.search(r"\b(\d+)\b(?:\s*\(([^)]+)\))?", hp_line)
        speed_line = next((line for line in lines if starts_with_field(line, "speed")), "")
        speed_value = _line_value([speed_line], "speed") if speed_line else ""
        challenge_line = next(
            (line for line in lines if starts_with_field(line, "challengeRating")), ""
        )
        challenge_match = re.search(r"\b(0|1/8|1/4|1/2|[1-9]|[12]\d|30)\b", challenge_line)
        xp_match = re.search(r"\(([\d,.]+)\s*(?:XP|PX)\)", challenge_line, re.IGNORECASE)
        proficiency_line = _line_value(lines, "proficiencyBonus")

        ability_grid = self.ability_parser.parse(source_fragments, raw_text)
        sections = self._sections(lines)
        challenge_label = challenge_match.group(1) if challenge_match else ""
        challenge_values = {"1/8": 0.125, "1/4": 0.25, "1/2": 0.5}

        parsed: dict[str, Any] = {
            "name": lines[0] if lines else "",
            **identity,
            "armorClass": int(ac_match.group(1)) if ac_match else None,
            "armorClassDescription": ac_match.group(2).strip()
            if ac_match and ac_match.group(2)
            else None,
            "hitPoints": int(hp_match.group(1)) if hp_match else None,
            "hitDice": hp_match.group(2).strip() if hp_match and hp_match.group(2) else "",
            "speed": speed_value,
            **self._speeds(speed_value),
            **ability_grid.scores,
            "savingThrows": _string_map(_line_value(lines, "savingThrows")),
            "skills": _string_map(_line_value(lines, "skills")),
            "damageVulnerabilities": _list(_line_value(lines, "damageVulnerabilities")),
            "damageResistances": _list(_line_value(lines, "damageResistances")),
            "damageImmunities": _list(_line_value(lines, "damageImmunities")),
            "conditionImmunities": _list(_line_value(lines, "conditionImmunities")),
            "senses": _line_value(lines, "senses"),
            "passivePerception": _integer(
                r"(?:passive perception|percepci.n pasiva)\s*:?[ ]*(\d+)", plain(raw_text)
            ),
            "languages": _line_value(lines, "languages"),
            "challengeRating": challenge_label,
            "challengeRatingValue": challenge_values.get(challenge_label)
            if challenge_label in challenge_values
            else (float(challenge_label) if challenge_label else None),
            "experiencePoints": int(re.sub(r"\D", "", xp_match.group(1))) if xp_match else None,
            "proficiencyBonus": _integer(r"([+]?\d+)", proficiency_line),
            "traits": [],
            **sections,
            "spellcasting": [],
        }

        first_section = min(
            (
                index
                for index, line in enumerate(lines)
                if any(
                    any(normalized_equals(line, name) for name in names)
                    for names in MONSTER_SECTION_ANCHORS.values()
                )
            ),
            default=len(lines),
        )
        challenge_index = next(
            (index for index, line in enumerate(lines) if line == challenge_line), first_section
        )
        parsed["traits"] = _entries(lines[challenge_index + 1 : first_section])
        parsed["spellcasting"] = [
            entry
            for entry in parsed["traits"]
            if "spellcasting" in plain(entry["name"]) or "conjuros" in plain(entry["name"])
        ]
        return parsed, ability_grid

    def parse(self, raw_text: str) -> dict[str, Any]:
        parsed, _ability_grid = self._parse(raw_text, [])
        return parsed

    def parse_candidate(self, candidate: dict) -> dict[str, Any]:
        source_fragments = candidate.get("sourceFragments", [])
        parsed, ability_grid = self._parse(candidate.get("rawText", ""), source_fragments)
        name = self.name_detector.detect(source_fragments, candidate.get("rawText", ""))
        parsed["name"] = name.name
        parsed["_parserIssues"] = ability_grid.warnings
        parsed["_parserDiagnostics"] = {
            "monsterRegion": candidate.get("region", {}),
            "name": name.diagnostics,
            "abilityGrid": ability_grid.diagnostics,
        }
        return parsed
