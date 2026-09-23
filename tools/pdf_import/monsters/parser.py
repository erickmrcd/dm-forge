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
    matching_section,
    split_identity_line,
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
    empty_markers = ("—", "–", "-", "â€”", "â€“", "\ufffd")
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
    return " ".join(words[len(anchor_words) :]).lstrip(" :.-")


def _record_text(record: dict) -> str:
    return re.sub(r"^(?:[-*+]\s+|\d+[.)]\s+)", "", str(record.get("text", ""))).strip()


def _trim_at_next_field(value: str) -> str:
    normalized = plain(value)
    boundaries = [
        position
        for anchors in MONSTER_FIELD_ANCHORS.values()
        for anchor in anchors
        if (position := normalized.find(anchor)) > 0
    ]
    return (
        value[: min(boundaries)].strip(" :.;")
        if boundaries
        else value.strip(" :.;")
    )


def _field_value(records: list[dict], field: str) -> str:
    for index, record in enumerate(records):
        line = _record_text(record)
        matching = matching_field_anchor(line, field)
        if matching is None:
            continue
        inline = _value_after_anchor(line, matching)
        if inline:
            return _trim_at_next_field(inline)
        # Markdown often represents a label as a heading followed by its value.
        for following in records[index + 1 : index + 3]:
            value = _record_text(following)
            if not value:
                continue
            if matching_section(value) is not None or any(
                starts_with_field(value, candidate) for candidate in MONSTER_FIELD_ANCHORS
            ):
                break
            return value
    # Flattened PDF rows can place several labels on one visual line. This
    # fallback matches normalized text, but slices the original display value.
    for record in records:
        original = _record_text(record)
        normalized = plain(original)
        for anchor in MONSTER_FIELD_ANCHORS[field]:
            start = normalized.find(anchor)
            if start < 0:
                continue
            value_start = start + len(anchor)
            following = original[value_start:].lstrip(" :.-")
            following = _trim_at_next_field(following)
            if following.strip():
                return following.strip(" :.;")
    return ""


def _entry_heading(record: dict, clean: str) -> bool:
    if not clean or len(clean) > 100 or len(clean.split()) > 14:
        return False
    if matching_section(clean) is not None:
        return False
    return bool(record.get("entryHeading")) or (
        isinstance(record.get("headingLevel"), int)
        and not clean.endswith((".", ":", ";", "!", "?"))
    )


def _entries(records: list[dict]) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    current: dict[str, str] | None = None
    for record in records:
        clean = _record_text(record)
        if not clean:
            continue
        match = re.match(r"^([^.!?]{2,100})\.\s+(.+)$", clean)
        if match is not None:
            entry_name = match.group(1).strip()
            normalized_name = plain(entry_name)
            if (
                "," in entry_name
                or ";" in entry_name
                or len(entry_name.split()) > 12
                or not entry_name[0].isupper()
                or normalized_name.startswith(
                    ("the ", "a ", "an ", "el ", "la ", "los ", "las ", "un ", "una ")
                )
            ):
                match = None
        colon_match = re.match(r"^([^.!?]{2,80}):\s+(.+)$", clean)
        if (
            match is None
            and colon_match is not None
            and (
                current is None
                or _entry_heading(record, colon_match.group(1))
            )
            and plain(colon_match.group(1))
            not in ("hit", "impacto", "miss", "failure", "fallo", "success", "exito")
        ):
            match = colon_match
        if match:
            if current:
                entries.append(current)
            current = {
                "name": match.group(1).strip(),
                "description": match.group(2).strip(),
            }
        elif _entry_heading(record, clean):
            if current:
                entries.append(current)
            current = {"name": clean.rstrip(". :"), "description": ""}
        elif current:
            current["description"] = f"{current['description']} {clean}".strip()
    if current:
        entries.append(current)
    return [entry for entry in entries if entry["name"] and entry["description"]]


class MonsterStatBlockParser:
    def __init__(
        self,
        ability_parser: AbilityScoreGridParser | None = None,
        name_detector: MonsterNameDetector | None = None,
    ):
        self.ability_parser = ability_parser or AbilityScoreGridParser()
        self.name_detector = name_detector or MonsterNameDetector()

    def _identity(self, line: str) -> dict[str, str | None]:
        identity_parts = split_identity_line(line)
        if identity_parts is not None:
            line = identity_parts[1]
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

    def _sections(
        self, records: list[dict]
    ) -> tuple[dict[str, list[dict[str, str]]], list[dict[str, str]], list[tuple[int, str, bool]]]:
        headings: list[tuple[int, str, bool]] = []
        for index, record in enumerate(records):
            section = matching_section(_record_text(record))
            if section is not None:
                headings.append((index, section[0], section[1]))
        result = {field: [] for field in MONSTER_SECTION_ANCHORS}
        issues: list[dict[str, str]] = []
        for position, (start, field, modeled) in enumerate(headings):
            end = headings[position + 1][0] if position + 1 < len(headings) else len(records)
            section_records = records[start + 1 : end]
            if not modeled:
                issues.append(
                    {
                        "severity": "WARNING",
                        "field": "entries",
                        "code": "UNMODELED_MONSTER_SECTION",
                        "message": (
                            f"{_record_text(records[start])} is preserved in the source text and "
                            "fragments for Review because the current Monster contract has no dedicated field."
                        ),
                    }
                )
                continue
            entries = _entries(section_records)
            if field == "spellcasting" and not entries:
                description = " ".join(
                    _record_text(record) for record in section_records if _record_text(record)
                )
                if description:
                    entries = [
                        {
                            "name": _record_text(records[start]),
                            "description": description,
                        }
                    ]
            result[field].extend(entries)
        return result, issues, headings

    def _parse(self, raw_text: str, source_fragments: list[dict]) -> tuple[dict[str, Any], Any, list[dict[str, str]]]:
        if source_fragments:
            records = [
                {
                    key: value
                    for key, value in fragment.items()
                    if key in ("text", "headingLevel", "entryHeading", "cells")
                }
                for fragment in source_fragments
                if str(fragment.get("text", "")).strip()
            ]
        else:
            records = [
                {"text": line.strip()}
                for line in raw_text.splitlines()
                if line.strip()
            ]
        lines = [_record_text(record) for record in records]
        identity_line = next((line for line in lines if self._identity(line)["size"]), "")
        identity = self._identity(identity_line)

        ac_value = _field_value(records, "armorClass")
        ac_match = re.search(
            r"\b(\d{1,2})\b(?:\s*\(([^)]+)\)|\s+(.+))?", ac_value
        )
        hp_value = _field_value(records, "hitPoints")
        hp_match = re.search(r"\b(\d+)\b(?:\s*\(([^)]+)\))?", hp_value)
        speed_value = _field_value(records, "speed")
        challenge_value = _field_value(records, "challengeRating")
        challenge_match = re.search(r"\b(0|1/8|1/4|1/2|[1-9]|[12]\d|30)\b", challenge_value)
        xp_match = re.search(r"(?:\(|\b)([\d,.]+)\s*(?:XP|PX)\)?", challenge_value, re.IGNORECASE)
        proficiency_value = _field_value(records, "proficiencyBonus")

        ability_grid = self.ability_parser.parse(source_fragments, raw_text)
        sections, section_issues, section_headings = self._sections(records)
        challenge_label = challenge_match.group(1) if challenge_match else ""
        challenge_values = {"1/8": 0.125, "1/4": 0.25, "1/2": 0.5}

        parsed: dict[str, Any] = {
            "name": lines[0] if lines else "",
            **identity,
            "armorClass": int(ac_match.group(1)) if ac_match else None,
            "armorClassDescription": (ac_match.group(2) or ac_match.group(3)).strip()
            if ac_match and (ac_match.group(2) or ac_match.group(3))
            else None,
            "hitPoints": int(hp_match.group(1)) if hp_match else None,
            "hitDice": hp_match.group(2).strip() if hp_match and hp_match.group(2) else "",
            "speed": speed_value,
            **self._speeds(speed_value),
            **ability_grid.scores,
            "savingThrows": _string_map(_field_value(records, "savingThrows")),
            "skills": _string_map(_field_value(records, "skills")),
            "damageVulnerabilities": _list(_field_value(records, "damageVulnerabilities")),
            "damageResistances": _list(_field_value(records, "damageResistances")),
            "damageImmunities": _list(_field_value(records, "damageImmunities")),
            "conditionImmunities": _list(_field_value(records, "conditionImmunities")),
            "senses": _field_value(records, "senses"),
            "passivePerception": _integer(
                r"(?:passive perception|percepci.n pasiva)\s*:?[ ]*(\d+)", plain(raw_text)
            ),
            "languages": _field_value(records, "languages"),
            "challengeRating": challenge_label,
            "challengeRatingValue": challenge_values.get(challenge_label)
            if challenge_label in challenge_values
            else (float(challenge_label) if challenge_label else None),
            "experiencePoints": int(re.sub(r"\D", "", xp_match.group(1))) if xp_match else None,
            "proficiencyBonus": _integer(r"[+]?\s*(\d+)", proficiency_value),
            **sections,
        }

        challenge_index = next(
            (
                index
                for index, record in enumerate(records)
                if starts_with_field(_record_text(record), "challengeRating")
            ),
            len(records),
        )
        first_section = section_headings[0][0] if section_headings else len(records)
        explicit_traits = any(field == "traits" for _, field, modeled in section_headings if modeled)
        if not explicit_traits and challenge_index < first_section:
            parsed["traits"] = _entries(records[challenge_index + 1 : first_section])

        spellcasting_names = (
            "spellcasting",
            "conjuros",
            "lanzamiento de conjuros",
            "magia innata",
        )
        for entry in parsed["traits"]:
            if any(marker in plain(entry["name"]) for marker in spellcasting_names):
                if entry not in parsed["spellcasting"]:
                    parsed["spellcasting"].append(entry)
        return parsed, ability_grid, section_issues

    def parse(self, raw_text: str) -> dict[str, Any]:
        parsed, _ability_grid, _section_issues = self._parse(raw_text, [])
        return parsed

    def parse_candidate(self, candidate: dict) -> dict[str, Any]:
        source_fragments = candidate.get("sourceFragments", [])
        parsed, ability_grid, section_issues = self._parse(
            candidate.get("rawText", ""), source_fragments
        )
        name = self.name_detector.detect(source_fragments, candidate.get("rawText", ""))
        parsed["name"] = name.name
        parsed["_parserIssues"] = [*ability_grid.warnings, *section_issues]
        parsed["_parserDiagnostics"] = {
            "monsterRegion": candidate.get("region", {}),
            "name": name.diagnostics,
            "abilityGrid": ability_grid.diagnostics,
        }
        return parsed
