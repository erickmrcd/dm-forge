from __future__ import annotations

import re

from tools.pdf_import.anchors import (
    SPECIES_ENTITY_ANCHORS,
    SPECIES_FIELD_ANCHORS,
    SPECIES_VARIANT_ANCHORS,
    plain,
)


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
SIZE_NAMES = {
    "tiny": "TINY",
    "diminuto": "TINY",
    "small": "SMALL",
    "pequeno": "SMALL",
    "medium": "MEDIUM",
    "mediano": "MEDIUM",
    "large": "LARGE",
    "grande": "LARGE",
    "huge": "HUGE",
    "enorme": "HUGE",
    "gargantuan": "GARGANTUAN",
    "gargantuesco": "GARGANTUAN",
}


def _value(line: str, anchors: tuple[str, ...]) -> str:
    normalized = plain(line).strip()
    for anchor in sorted(anchors, key=len, reverse=True):
        if normalized.startswith(anchor):
            if ":" in line:
                return line.split(":", 1)[1].strip()
            return line[len(anchor) :].strip(" .-")
    return ""


def _heading(value: str) -> bool:
    words = value.strip(" .:").split()
    if not 1 <= len(words) <= 8:
        return False
    return value.isupper() or all(
        word.lower() in {"of", "the", "de", "del", "la", "el", "and", "y"}
        or bool(re.match(r"^[A-Z]", word))
        for word in words
    )


def _entity_name(lines: list[str]) -> tuple[str, str | None, int]:
    for index, line in enumerate(lines[:20]):
        normalized = plain(line).strip()
        for term in SPECIES_ENTITY_ANCHORS:
            if normalized == term and index + 1 < len(lines):
                return lines[index + 1].strip(), line.strip(), index + 1
            if normalized.startswith(term + ":"):
                return line.split(":", 1)[1].strip(), line.split(":", 1)[0].strip(), index
    first_anchor = next(
        (
            index
            for index, line in enumerate(lines[:20])
            if any(anchor in plain(line) for values in SPECIES_FIELD_ANCHORS.values() for anchor in values)
        ),
        min(len(lines), 1),
    )
    for index in range(first_anchor - 1, -1, -1):
        if _heading(lines[index]):
            return lines[index].strip(), None, index
    return (lines[0].strip() if lines else ""), None, 0


def _field(lines: list[str], key: str) -> str:
    return next((_value(line, SPECIES_FIELD_ANCHORS[key]) for line in lines if _value(line, SPECIES_FIELD_ANCHORS[key])), "")


def _sizes(value: str) -> tuple[str | None, list[str]]:
    normalized = plain(value)
    found = [enum for name, enum in SIZE_NAMES.items() if re.search(rf"\b{name}\b", normalized)]
    unique = list(dict.fromkeys(found))
    return (unique[0] if len(unique) == 1 else None), unique


def _speed(value: str) -> tuple[int | None, int | None, int | None, int | None]:
    normalized = plain(value)
    mode = lambda names: next(
        (
            int(match.group(1))
            for name in names
            if (match := re.search(rf"\b{name}\b[^0-9]{{0,12}}(\d{{1,3}})", normalized))
        ),
        None,
    )
    walk = mode(("walk", "walking", "caminar", "terrestre"))
    fly = mode(("fly", "flying", "vuelo", "volar"))
    swim = mode(("swim", "swimming", "nado", "nadar"))
    climb = mode(("climb", "climbing", "trepar", "escalada"))
    if walk is None:
        first = re.search(r"\b(\d{1,3})\s*(?:ft\.?|feet|pies)\b", normalized)
        walk = int(first.group(1)) if first else None
    return walk, fly, swim, climb


def _bonuses(value: str) -> list[dict]:
    normalized = plain(value)
    result: list[dict] = []
    for name, ability in ABILITY_NAMES.items():
        patterns = (
            rf"\+\s*(\d+)\s*{name}\b",
            rf"\b{name}\b[^.;\n]{{0,30}}(?:increase|increases|aumenta)[^0-9]{{0,8}}(\d+)",
            rf"\b{name}\b\s*\+\s*(\d+)",
        )
        match = next((match for pattern in patterns if (match := re.search(pattern, normalized))), None)
        if match and not any(item["ability"] == ability for item in result):
            result.append({"ability": ability, "bonus": int(match.group(1))})
    return result


def _languages(value: str) -> tuple[list[str], int | None, str | None]:
    if not value:
        return [], None, None
    choice_match = re.search(r"\b(one|two|three|un|una|uno|dos|tres|1|2|3)\b[^.;]*(?:choice|choose|eleccion|elegir)", plain(value))
    count_names = {"one": 1, "un": 1, "una": 1, "uno": 1, "1": 1, "two": 2, "dos": 2, "2": 2, "three": 3, "tres": 3, "3": 3}
    count = count_names.get(choice_match.group(1)) if choice_match else None
    concrete = re.split(r"\band\b|\by\b|;", value, flags=re.IGNORECASE)[0]
    languages = [part.strip(" .") for part in concrete.split(",") if part.strip(" .")]
    if languages and any(word in plain(languages[-1]) for word in ("choice", "choose", "eleccion", "elegir")):
        languages.pop()
    return languages, count, value if count else None


def _variant_marker(line: str) -> tuple[str, str, str] | None:
    normalized = plain(line).strip()
    for kind, anchors in SPECIES_VARIANT_ANCHORS.items():
        for anchor in anchors:
            if normalized == anchor:
                return kind, line.strip(), ""
            if normalized.startswith(anchor + ":"):
                return kind, line.split(":", 1)[0].strip(), line.split(":", 1)[1].strip()
    return None


def _generic(value: str) -> bool:
    normalized = plain(value).strip(" .:")
    return any(normalized == anchor for values in SPECIES_FIELD_ANCHORS.values() for anchor in values) or normalized in {
        "variant traits",
        "subrace traits",
        "rasgos de variante",
        "rasgos de subraza",
    }


def _traits(fragments: list[dict]) -> list[dict]:
    start = next(
        (
            index + 1
            for index, item in enumerate(fragments)
            if plain(item["text"]).strip(" .:") in {
                *SPECIES_FIELD_ANCHORS["traits"],
                "variant traits",
                "subrace traits",
                "rasgos de variante",
                "rasgos de subraza",
            }
        ),
        0,
    )
    result: list[dict] = []
    current: dict | None = None
    for item in fragments[start:]:
        text = item["text"].strip()
        if not text or _generic(text) or _variant_marker(text):
            continue
        inline = re.match(r"^([^.!?]{2,60})\.\s+(.+)$", text)
        inline_name = inline.group(1).strip() if inline and len(inline.group(1).split()) <= 8 else ""
        is_heading = _heading(text) and not inline and not any(
            plain(text).startswith(anchor) for values in SPECIES_FIELD_ANCHORS.values() for anchor in values
        )
        if inline_name or is_heading:
            if current and current["description"].strip():
                current["description"] = current["description"].strip()
                result.append(current)
            current = {
                "name": inline_name or text.strip(" .:"),
                "description": inline.group(2).strip() if inline_name else "",
                "order": len(result),
                "pageStart": int(item["pageNumber"]),
                "pageEnd": int(item["pageNumber"]),
            }
        elif current:
            current["description"] = (current["description"] + " " + text).strip()
            current["pageEnd"] = int(item["pageNumber"])
    if current and current["description"].strip():
        current["description"] = current["description"].strip()
        result.append(current)
    for order, trait in enumerate(result):
        trait["order"] = order
    return result


def _description(lines: list[str], name_index: int) -> str | None:
    parts: list[str] = []
    for line in lines[name_index + 1 :]:
        normalized = plain(line)
        if (
            _variant_marker(line)
            or _generic(line)
            or any(
                normalized.startswith(anchor)
                for values in SPECIES_FIELD_ANCHORS.values()
                for anchor in values
            )
        ):
            break
        parts.append(line)
    return " ".join(parts).strip() or None


def _variant_section(fragments: list[dict], kind: str, term: str, heading_name: str) -> dict:
    lines = [item["text"].strip() for item in fragments if item.get("text", "").strip()]
    name = heading_name or (lines[1] if len(lines) > 1 and _heading(lines[1]) else lines[0] if lines else "")
    ability_text = _field(lines, "abilityScores")
    return {
        "name": name,
        "variantType": kind,
        "sourceEntityTerm": term,
        "description": _description(lines, 0),
        "abilityScoreBonuses": _bonuses(ability_text),
        "abilityScoreSourceText": ability_text or None,
        "traits": _traits(fragments),
        "pageStart": int(fragments[0]["pageNumber"]),
        "pageEnd": int(fragments[-1]["pageNumber"]),
    }


class SpeciesSectionParser:
    def parse_candidate(self, candidate: dict) -> dict:
        fragments = sorted(candidate.get("sourceFragments", []), key=lambda item: (item["pageNumber"], item["readingOrder"], item.get("x", 0)))
        lines = [item["text"].strip() for item in fragments if item.get("text", "").strip()]
        if candidate.get("candidateKind") == "VARIANT":
            parent = next(
                (
                    value
                    for line in lines[:20]
                    if (value := _value(line, ("parent species", "base species", "especie padre")))
                ),
                None,
            )
            marker_index = next((i for i, line in enumerate(lines) if _variant_marker(line)), 0)
            marker = _variant_marker(lines[marker_index]) if lines else None
            next_name = next((line for line in lines[marker_index + 1 :] if _heading(line) and not _generic(line)), "")
            variant = _variant_section(fragments, marker[0] if marker else "VARIANT", marker[1] if marker else "Variant", next_name)
            return {"candidateKind": "VARIANT", "parentSpeciesName": parent, "variant": variant}

        name, source_term, name_index = _entity_name(lines)
        variant_starts = [(index, marker) for index, item in enumerate(fragments) if (marker := _variant_marker(item["text"]))]
        first_variant = variant_starts[0][0] if variant_starts else len(fragments)
        species_fragments = fragments[:first_variant]
        variants: list[dict] = []
        for position, (start, marker) in enumerate(variant_starts):
            end = variant_starts[position + 1][0] if position + 1 < len(variant_starts) else len(fragments)
            variants.append(_variant_section(fragments[start:end], marker[0], marker[1], marker[2]))
        size_text = _field(lines, "size")
        size, size_options = _sizes(size_text)
        speed_text = _field(lines, "speed")
        walk, fly, swim, climb = _speed(speed_text)
        language_text = _field(lines, "languages")
        languages, choice_count, choice_description = _languages(language_text)
        ability_text = _field(lines, "abilityScores")
        return {
            "candidateKind": "SPECIES",
            "name": name,
            "description": _description(lines, name_index),
            "sourceEntityTerm": source_term,
            "size": size,
            "sizeOptions": size_options,
            "sizeSourceText": size_text or None,
            "speed": speed_text or None,
            "walkSpeed": walk,
            "flySpeed": fly,
            "swimSpeed": swim,
            "climbSpeed": climb,
            "creatureType": _field(lines, "creatureType") or None,
            "typicalAlignment": _field(lines, "alignment") or None,
            "ageDescription": _field(lines, "age") or None,
            "languages": languages,
            "languageChoiceCount": choice_count,
            "languageChoiceDescription": choice_description,
            "abilityScoreBonuses": _bonuses(ability_text),
            "abilityScoreSourceText": ability_text or None,
            "traits": _traits(species_fragments),
            "variants": variants,
        }

    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        fragments = [
            {"text": line, "pageNumber": 1, "readingOrder": index, "x": 0, "y": index * 12, "height": 10}
            for index, line in enumerate(lines)
        ]
        return self.parse_candidate({"candidateKind": "SPECIES", "sourceFragments": fragments})
