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
        if normalized == anchor:
            return ""
        if normalized.startswith(anchor + ":") or normalized.startswith(anchor + ". ") or normalized.startswith(anchor + " - "):
            if ":" in line:
                return line.split(":", 1)[1].strip()
            if "." in line:
                return line.split(".", 1)[1].strip()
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
    return next(
        (
            _value(line, SPECIES_FIELD_ANCHORS[key])
            for line in lines
            if _value(line, SPECIES_FIELD_ANCHORS[key])
        ),
        "",
    )


def _field_from_fragments(fragments: list[dict], key: str) -> str:
    anchors = SPECIES_FIELD_ANCHORS[key]
    for index, item in enumerate(fragments):
        text = item.get("text", "").strip()
        value = _value(text, anchors)
        if value:
            return value
        normalized = plain(text).strip(" .:")
        if normalized not in anchors or index + 1 >= len(fragments):
            continue
        following = fragments[index + 1]
        following_text = following.get("text", "").strip()
        if not following_text or any(
            plain(following_text).strip(" .:") in values
            for values in SPECIES_FIELD_ANCHORS.values()
        ):
            continue
        if isinstance(following.get("headingLevel"), int):
            continue
        return following_text
    return ""


def _field_fragment_indexes(fragments: list[dict]) -> set[int]:
    result: set[int] = set()
    for index, item in enumerate(fragments):
        text = item.get("text", "").strip()
        normalized = plain(text).strip(" .:")
        matching = next(
            (
                (key, anchors)
                for key, anchors in SPECIES_FIELD_ANCHORS.items()
                if normalized in anchors or _value(text, anchors)
            ),
            None,
        )
        if matching is None:
            continue
        key, anchors = matching
        result.add(index)
        if (
            key != "traits"
            and normalized in anchors
            and index + 1 < len(fragments)
            and not isinstance(fragments[index + 1].get("headingLevel"), int)
        ):
            result.add(index + 1)
    return result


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
    field_indexes = _field_fragment_indexes(fragments)
    result: list[dict] = []
    current: dict | None = None
    for index, item in enumerate(fragments[start:], start):
        text = item["text"].strip()
        if index in field_indexes or not text or _generic(text) or _variant_marker(text):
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
    structural_heading = bool(
        fragments
        and heading_name
        and plain(fragments[0].get("text", "")).strip(" .:")
        == plain(heading_name).strip(" .:")
        and isinstance(fragments[0].get("headingLevel"), int)
    )
    content_fragments = fragments[1:] if structural_heading else fragments
    ability_text = _field_from_fragments(content_fragments, "abilityScores")
    if structural_heading:
        heading_level = fragments[0]["headingLevel"]
        description_parts: list[str] = []
        for item in fragments[1:]:
            if isinstance(item.get("headingLevel"), int) and item["headingLevel"] > heading_level:
                break
            description_parts.append(item.get("text", "").strip())
        description = " ".join(part for part in description_parts if part).strip() or None
    else:
        description = _description(lines, 0)
    return {
        "name": name,
        "variantType": kind,
        "sourceEntityTerm": term,
        "description": description,
        "abilityScoreBonuses": _bonuses(ability_text),
        "abilityScoreSourceText": ability_text or None,
        "traits": _traits(content_fragments),
        "pageStart": int(fragments[0]["pageNumber"]),
        "pageEnd": int(fragments[-1]["pageNumber"]),
    }


def _structural_variant_sections(fragments: list[dict]) -> tuple[int | None, list[dict]]:
    group_words = {
        "SUBRACE": ("subrace", "subraces", "subraza", "subrazas"),
        "VARIANT": ("variant", "variants", "variante", "variantes"),
        "LINEAGE": ("lineage", "lineages", "linaje", "linajes"),
        "OTHER": ("heritage", "heritages", "herencia", "herencias"),
    }
    groups: list[tuple[int, int, str]] = []
    for index, item in enumerate(fragments):
        level = item.get("headingLevel")
        text = item.get("text", "")
        normalized = plain(text).strip(" .:")
        if not isinstance(level, int):
            continue
        if _variant_marker(text) or normalized.endswith(" traits") or normalized.endswith(" rasgos"):
            continue
        kind = next(
            (
                value
                for value, anchors in group_words.items()
                if any(re.search(rf"\b{anchor}\b", normalized) for anchor in anchors)
            ),
            None,
        )
        if kind:
            groups.append((index, level, kind))

    sections: list[dict] = []
    for group_index, group_level, kind in groups:
        group_end = next(
            (
                index
                for index in range(group_index + 1, len(fragments))
                if isinstance(fragments[index].get("headingLevel"), int)
                and fragments[index]["headingLevel"] <= group_level
            ),
            len(fragments),
        )
        child_levels = [
            item["headingLevel"]
            for item in fragments[group_index + 1 : group_end]
            if isinstance(item.get("headingLevel"), int)
            and item["headingLevel"] > group_level
        ]
        if not child_levels:
            continue
        child_level = min(child_levels)
        child_starts = [
            index
            for index in range(group_index + 1, group_end)
            if fragments[index].get("headingLevel") == child_level
        ]
        for position, start in enumerate(child_starts):
            end = child_starts[position + 1] if position + 1 < len(child_starts) else group_end
            sections.append(
                {
                    "start": start,
                    "end": end,
                    "kind": kind,
                    "term": fragments[group_index].get("text", "").strip(),
                    "name": fragments[start].get("text", "").strip(" .:"),
                }
            )
    return (groups[0][0] if groups else None), sections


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
        structural_start, structural_sections = _structural_variant_sections(fragments)
        variant_boundaries = [index for index, _marker in variant_starts]
        if structural_start is not None:
            variant_boundaries.append(structural_start)
        first_variant = min(variant_boundaries, default=len(fragments))
        species_fragments = fragments[:first_variant]
        variants: list[dict] = []
        for position, (start, marker) in enumerate(variant_starts):
            end = variant_starts[position + 1][0] if position + 1 < len(variant_starts) else len(fragments)
            if structural_start is not None and start < structural_start:
                end = min(end, structural_start)
            variants.append(_variant_section(fragments[start:end], marker[0], marker[1], marker[2]))
        variants.extend(
            _variant_section(
                fragments[section["start"] : section["end"]],
                section["kind"],
                section["term"],
                section["name"],
            )
            for section in structural_sections
        )
        species_lines = [
            item["text"].strip()
            for item in species_fragments
            if item.get("text", "").strip()
        ]
        name, source_term, name_index = _entity_name(species_lines)
        if source_term is None:
            normalized_headings = {
                plain(item.get("text", "")).strip(" .:")
                for item in species_fragments
                if isinstance(item.get("headingLevel"), int)
            }
            if normalized_headings.intersection({"racial traits", "race traits"}):
                source_term = "Race"
            elif "rasgos raciales" in normalized_headings:
                source_term = "Raza"
            elif normalized_headings.intersection({"species traits", "rasgos de especie"}):
                source_term = "Species" if "species traits" in normalized_headings else "Especie"
        size_text = _field_from_fragments(species_fragments, "size")
        size, size_options = _sizes(size_text)
        speed_text = _field_from_fragments(species_fragments, "speed")
        walk, fly, swim, climb = _speed(speed_text)
        language_text = _field_from_fragments(species_fragments, "languages")
        languages, choice_count, choice_description = _languages(language_text)
        ability_text = _field_from_fragments(species_fragments, "abilityScores")
        return {
            "candidateKind": "SPECIES",
            "name": name,
            "description": _description(species_lines, name_index),
            "sourceEntityTerm": source_term,
            "size": size,
            "sizeOptions": size_options,
            "sizeSourceText": size_text or None,
            "speed": speed_text or None,
            "walkSpeed": walk,
            "flySpeed": fly,
            "swimSpeed": swim,
            "climbSpeed": climb,
            "creatureType": _field_from_fragments(species_fragments, "creatureType") or None,
            "typicalAlignment": _field_from_fragments(species_fragments, "alignment") or None,
            "ageDescription": _field_from_fragments(species_fragments, "age") or None,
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
