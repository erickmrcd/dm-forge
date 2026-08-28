from __future__ import annotations

import re
import unicodedata
from typing import Any


SIZE_MAP = {
    "tiny": "Tiny",
    "small": "Small",
    "medium": "Medium",
    "large": "Large",
    "huge": "Huge",
    "gargantuan": "Gargantuan",
    "diminuto": "Tiny",
    "diminuta": "Tiny",
    "pequeno": "Small",
    "pequena": "Small",
    "mediano": "Medium",
    "mediana": "Medium",
    "grande": "Large",
    "enorme": "Huge",
    "gigantesco": "Gargantuan",
    "gigantesca": "Gargantuan",
}

SECTION_NAMES = {
    "actions": ("actions", "acciones"),
    "bonusActions": ("bonus actions", "acciones adicionales", "acciones bonus"),
    "reactions": ("reactions", "reacciones"),
    "legendaryActions": ("legendary actions", "acciones legendarias"),
    "lairActions": ("lair actions", "acciones de guarida"),
    "regionalEffects": ("regional effects", "efectos regionales"),
}


def _plain(value: str) -> str:
    return "".join(
        character
        for character in unicodedata.normalize("NFKD", value.lower())
        if not unicodedata.combining(character)
    )


def _integer(pattern: str, text: str) -> int | None:
    match = re.search(pattern, text, re.IGNORECASE)
    return int(match.group(1)) if match else None


def _string_map(value: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for part in re.split(r"[,;]", value):
        match = re.match(r"\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]+?)\s*([+-]\s*\d+)\s*$", part)
        if match:
            result[match.group(1).strip()] = match.group(2).replace(" ", "")
    return result


def _list(value: str) -> list[str]:
    return [part.strip() for part in re.split(r"[,;]", value) if part.strip() and part.strip() not in ("—", "-")]


def _line_value(lines: list[str], labels: tuple[str, ...]) -> str:
    normalized_labels = tuple(_plain(label) for label in labels)
    for line in lines:
        value = _plain(line)
        for label in normalized_labels:
            if value.startswith(label):
                return line[len(line) - len(value) + len(label) :].lstrip(" :")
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
    def _identity(self, line: str) -> dict[str, str | None]:
        first, _, alignment = line.partition(",")
        match = re.match(r"^([^\s]+)\s+(.+)$", first.strip())
        if not match:
            return {"size": "", "type": "", "subtype": None, "alignment": alignment.strip()}
        size_key = _plain(match.group(1))
        creature = match.group(2).strip()
        subtype_match = re.search(r"\(([^)]+)\)", creature)
        creature_type = re.sub(r"\s*\([^)]+\)", "", creature).strip()
        return {
            "size": SIZE_MAP.get(size_key, match.group(1).title()),
            "type": creature_type.lower(),
            "subtype": subtype_match.group(1).strip() if subtype_match else None,
            "alignment": alignment.strip().lower(),
        }

    def _abilities(self, lines: list[str], text: str) -> dict[str, int | None]:
        aliases = {
            "strength": ("STR", "FUE"),
            "dexterity": ("DEX", "DES"),
            "constitution": ("CON",),
            "intelligence": ("INT",),
            "wisdom": ("WIS", "SAB"),
            "charisma": ("CHA", "CAR"),
        }
        result: dict[str, int | None] = {key: None for key in aliases}
        for field, labels in aliases.items():
            label_pattern = "|".join(labels)
            # Tesseract can collapse the visual gap in compact ability rows (for
            # example ``CHA7``). The score still has a trailing numeric boundary,
            # so accepting zero whitespace here does not guess or alter a value.
            match = re.search(rf"\b(?:{label_pattern})\s*(\d{{1,2}})\b", text, re.IGNORECASE)
            if match:
                result[field] = int(match.group(1))

        if all(value is None for value in result.values()):
            for index, line in enumerate(lines[:-1]):
                labels = re.findall(r"\b(?:STR|FUE|DEX|DES|CON|INT|WIS|SAB|CHA|CAR)\b", line, re.IGNORECASE)
                if len(labels) >= 6:
                    scores = [int(value) for value in re.findall(r"(?<![+\-])\b\d{1,2}\b", lines[index + 1])]
                    if len(scores) >= 6:
                        for field, score in zip(result, scores):
                            result[field] = score
                    break
        return result

    def _speeds(self, value: str) -> dict[str, Any]:
        def speed_for(labels: str) -> int | None:
            match = re.search(rf"(?:{labels})\s*(\d+)\s*(?:ft\.?|feet|pies?)", value, re.IGNORECASE)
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
            plain = _plain(line).strip(" :")
            for field, names in SECTION_NAMES.items():
                if plain in names:
                    headings.append((index, field))
        result = {field: [] for field in SECTION_NAMES}
        for position, (start, field) in enumerate(headings):
            end = headings[position + 1][0] if position + 1 < len(headings) else len(lines)
            result[field] = _entries(lines[start + 1 : end])
        return result

    def parse(self, raw_text: str) -> dict[str, Any]:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        identity = self._identity(lines[1] if len(lines) > 1 else "")

        ac_line = next(
            (line for line in lines if re.match(r"^(Armor Class|Clase de Armadura)\b", line, re.I)),
            "",
        )
        ac_match = re.search(r"\b(\d{1,2})\b(?:\s*\(([^)]+)\))?", ac_line)
        hp_line = next(
            (line for line in lines if re.match(r"^(Hit Points|Puntos de Golpe)\b", line, re.I)),
            "",
        )
        hp_match = re.search(r"\b(\d+)\b(?:\s*\(([^)]+)\))?", hp_line)
        speed_line = next(
            (line for line in lines if re.match(r"^(Speed|Velocidad)\b", line, re.I)),
            "",
        )
        speed_value = re.sub(r"^(Speed|Velocidad)\s*", "", speed_line, flags=re.I).strip()
        challenge_line = next(
            (line for line in lines if re.match(r"^(Challenge|Desaf[ií]o)\b", line, re.I)),
            "",
        )
        challenge_match = re.search(r"\b(0|1/8|1/4|1/2|[1-9]|[12]\d|30)\b", challenge_line)
        xp_match = re.search(r"\(([\d,.]+)\s*(?:XP|PX)\)", challenge_line, re.I)
        proficiency_line = _line_value(lines, ("Proficiency Bonus", "Bonificador por Competencia"))

        abilities = self._abilities(lines, raw_text)
        sections = self._sections(lines)
        challenge_label = challenge_match.group(1) if challenge_match else ""
        challenge_values = {"1/8": 0.125, "1/4": 0.25, "1/2": 0.5}

        parsed: dict[str, Any] = {
            "name": lines[0] if lines else "",
            **identity,
            "armorClass": int(ac_match.group(1)) if ac_match else None,
            "armorClassDescription": ac_match.group(2).strip() if ac_match and ac_match.group(2) else None,
            "hitPoints": int(hp_match.group(1)) if hp_match else None,
            "hitDice": hp_match.group(2).strip() if hp_match and hp_match.group(2) else "",
            "speed": speed_value,
            **self._speeds(speed_value),
            **abilities,
            "savingThrows": _string_map(_line_value(lines, ("Saving Throws", "Tiradas de Salvación"))),
            "skills": _string_map(_line_value(lines, ("Skills", "Habilidades"))),
            "damageVulnerabilities": _list(
                _line_value(lines, ("Damage Vulnerabilities", "Vulnerabilidades al Daño"))
            ),
            "damageResistances": _list(
                _line_value(lines, ("Damage Resistances", "Resistencias al Daño"))
            ),
            "damageImmunities": _list(_line_value(lines, ("Damage Immunities", "Inmunidades al Daño"))),
            "conditionImmunities": _list(
                _line_value(lines, ("Condition Immunities", "Inmunidades a Estados"))
            ),
            "senses": _line_value(lines, ("Senses", "Sentidos")),
            "passivePerception": _integer(
                r"(?:passive Perception|Percepci[oó]n pasiva)\s*(\d+)", raw_text
            ),
            "languages": _line_value(lines, ("Languages", "Idiomas")),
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
                if any(_plain(line).strip(" :") in names for names in SECTION_NAMES.values())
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
            if "spellcasting" in _plain(entry["name"]) or "conjuros" in _plain(entry["name"])
        ]
        return parsed
