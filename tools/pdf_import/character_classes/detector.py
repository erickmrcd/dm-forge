from __future__ import annotations

import re
from difflib import SequenceMatcher

from tools.pdf_import.anchors import (
    CLASS_SECTION_ANCHORS,
    CLASS_TABLE_ANCHORS,
    FEAT_FIELD_ANCHORS,
    MAGIC_ITEM_CATEGORIES,
    MAGIC_ITEM_RARITIES,
    SPELL_FIELD_ANCHORS,
    SUBCLASS_ANCHORS,
    plain,
)
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.contracts import DocumentPageLayout


PROFILE_SIGNAL_KEYS = ("hitPoints", "proficiencies", "equipment", "features", "savingThrows")
CHAPTER_HEADING_RE = re.compile(
    r"^\s*(?:chapter|cap(?:i|[^a-z0-9])tulo)\s+([0-9ivxlcdm]+)\b(.*)$",
    re.IGNORECASE,
)
CHAPTER_BOUNDARY_RE = re.compile(r"^\s*(?:chapter|capitulo)\s+(?:[0-9ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b")
APPENDIX_BOUNDARY_RE = re.compile(
    r"^\s*(?:appendix|apendice|anexo)(?:\s+[a-z0-9ivxlcdm]+)?\b"
)
CLASS_CHAPTER_RE = re.compile(r"\b(?:classes|clases|subclasses|subclases)\b", re.IGNORECASE)
LEVEL_REFERENCE_RE = re.compile(r"\b(?:level|lvl\.?|nivel)\s*(?:1[0-9]|20|[1-9])\b")
MONSTER_LABELS = (
    "armor class",
    "clase de armadura",
    "challenge",
    "desafio",
    "actions",
    "acciones",
)
SECTION_HEADINGS = {
    "class features",
    "features",
    "rasgos de clase",
    "rasgos",
    "hit points",
    "puntos de golpe",
    "proficiencies",
    "competencias",
    "equipment",
    "starting equipment",
    "equipo",
    "equipo inicial",
    "spellcasting",
    "lanzamiento de conjuros",
    "multiclassing",
    "multiclase",
    "optional class features",
    "rasgos de clase opcionales",
}


def _useful_regions(page: DocumentPageLayout) -> list[dict]:
    result: list[dict] = []
    for region in page.regions:
        if region.get("relevance") == "LOW":
            continue
        if region.get("role") == "SIDEBAR":
            values = [line.get("text", "").strip() for line in region.get("lines", [])]
            numeric_cells = sum(bool(re.fullmatch(r"[+\-]?\d+(?:d\d+)?", value)) for value in values[1:])
            if len(values) < 3 or numeric_cells < 2:
                continue
        result.append(region)
    return result


def _page_lines(page: DocumentPageLayout) -> list[dict]:
    lines = [
        line
        for region in _useful_regions(page)
        for line in region.get("lines", [])
        if line.get("relevance") != "LOW" and line.get("text", "").strip()
    ]
    return sorted(lines, key=lambda line: (line.get("readingOrder", 10_000), line.get("y", 0), line.get("x", 0)))


def _all_page_lines(page: DocumentPageLayout) -> list[dict]:
    lines = [line for region in page.regions for line in region.get("lines", []) if line.get("text", "").strip()]
    return sorted(lines, key=lambda line: (line.get("readingOrder", 10_000), line.get("y", 0), line.get("x", 0)))


def _chapter_headings(page: DocumentPageLayout) -> list[tuple[str, str]]:
    headings: list[tuple[str, str]] = []
    for line in _all_page_lines(page):
        if line.get("role") == "BODY":
            continue
        match = CHAPTER_HEADING_RE.match(plain(line.get("text", "")))
        if match:
            headings.append((match.group(1).lower(), match.group(2).strip()))
    return headings


def _class_chapter_pages(pages: list[DocumentPageLayout]) -> set[int] | None:
    ordered = sorted(pages, key=lambda value: value.page_number)
    start_index: int | None = None
    chapter_number: str | None = None
    for index, page in enumerate(ordered):
        headings = _chapter_headings(page)
        if len(headings) != 1:
            continue
        number, title = headings[0]
        if CLASS_CHAPTER_RE.search(title):
            start_index = index
            chapter_number = number
            break
    if start_index is None or chapter_number is None:
        return None
    end_index = len(ordered)
    for index in range(start_index + 1, len(ordered)):
        headings = _chapter_headings(ordered[index])
        if any(number != chapter_number for number, _title in headings):
            end_index = index
            break
    return {page.page_number for page in ordered[start_index:end_index]}


def _page_fragments(page: DocumentPageLayout) -> list[dict]:
    result: list[dict] = []
    role_rank = {"HEADER": 0, "MAIN": 1, "SECONDARY": 2, "BOXED": 3, "FOOTER": 4}
    ordered_regions = sorted(
        enumerate(_useful_regions(page)),
        key=lambda entry: (role_rank.get(entry[1].get("role", "MAIN"), 3), entry[0]),
    )
    for _index, region in ordered_regions:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        values = fragments(page.page_number, lines, region, include_items=True)
        result.extend(sorted(values, key=lambda item: (item["readingOrder"], item["y"], item["x"])))
    return result


def _starts_with_label(value: str, anchors: tuple[str, ...]) -> bool:
    normalized = plain(value).strip(" *")
    return any(
        normalized == anchor
        or normalized.startswith(anchor + ":")
        or normalized.startswith(anchor + ". ")
        or normalized.startswith(anchor + " - ")
        for anchor in anchors
    )


def _line_has_label(line: dict, anchors: tuple[str, ...]) -> bool:
    if _starts_with_label(line.get("text", ""), anchors):
        return True
    return any(plain(str(cell)).strip(" .:") in anchors for cell in line.get("cells", []))


def _level_table(values: list[dict]) -> bool:
    for item in values:
        cells = [plain(str(cell)).strip(" .:") for cell in item.get("cells", [])]
        text = plain(item.get("text", ""))
        if (
            any(anchor in cells for anchor in CLASS_TABLE_ANCHORS["level"])
            and any(anchor in cells for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])
            and any(anchor in cells for anchor in CLASS_TABLE_ANCHORS["features"])
        ):
            return True
        if (
            any(re.search(rf"\b{re.escape(anchor)}\b", text) for anchor in CLASS_TABLE_ANCHORS["level"])
            and any(anchor in text for anchor in CLASS_TABLE_ANCHORS["proficiencyBonus"])
            and any(anchor in text for anchor in CLASS_TABLE_ANCHORS["features"])
        ):
            return True
    text = "\n".join(plain(item.get("text", "")) for item in values)
    return bool(
        re.search(r"\b(?:level|lvl|nivel)\b", text)
        and re.search(r"\b(?:proficiency bonus|prof\.? bonus|bonificador de competencia|pb|bc)\b", text)
        and re.search(r"\b(?:features|class features|rasgos|rasgos de clase)\b", text)
    )


def _hit_die_definition(values: list[dict]) -> bool:
    for index, item in enumerate(values):
        if not _line_has_label(item, CLASS_SECTION_ANCHORS["hitDice"]):
            continue
        window = " ".join(plain(value.get("text", "")) for value in values[index : index + 4])
        if not re.search(r"\b(?:1|l)?d(?:6|8|10|12|l0|lo|l2)\b", window):
            continue
        if re.search(r"\bper\s+.+?\s+level\b", window) or re.search(
            r"\bpor\s+(?:cada\s+)?nivel\s+de\b", window
        ):
            return True
    return False


def _monster_signal(values: list[dict]) -> bool:
    normalized = [plain(item.get("text", "")).strip(" .:") for item in values]
    labels = sum(
        any(value == label or value.startswith(label + ":") for value in normalized)
        for label in MONSTER_LABELS
    )
    classification = any(
        re.match(
            r"^(?:tiny|small|medium|large|huge|gargantuan|diminuto|pequeno|mediano|grande|enorme)\s+"
            r"(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead|bestia|constructo|feerico|infernal|gigante|humanoide|monstruosidad|cieno|planta|muerto viviente)\b",
            value,
        )
        for value in normalized[:12]
    )
    return labels >= 2 or (classification and labels >= 1)


def _foreign_entry(values: list[dict]) -> str | None:
    text = "\n".join(plain(item.get("text", "")) for item in values[:25])
    spell_fields = sum(any(_line_has_label(item, anchors) for item in values) for anchors in SPELL_FIELD_ANCHORS.values())
    feat = any(_line_has_label(item, FEAT_FIELD_ANCHORS["prerequisite"]) for item in values)
    magic_item = any(label in text for label in MAGIC_ITEM_CATEGORIES) and any(
        label in text for label in MAGIC_ITEM_RARITIES
    )
    if _monster_signal(values):
        return "CLASS_MONSTER_OR_NPC_REJECTED"
    if re.search(r"\b(?:npc|pnj|non-player character|nonplayer character|personaje no jugador)\b", text):
        return "CLASS_MONSTER_OR_NPC_REJECTED"
    if spell_fields >= 3:
        return "CLASS_SPELL_BLOCK_REJECTED"
    if feat:
        return "CLASS_FEAT_BLOCK_REJECTED"
    if magic_item:
        return "CLASS_MAGIC_ITEM_REJECTED"
    return None


def _optional_features(values: list[dict]) -> bool:
    return any(
        plain(item.get("text", "")).strip(" .:")
        in {"optional class features", "rasgos de clase opcionales", "optional features", "rasgos opcionales"}
        for item in values[:10]
    )


def _spell_list(values: list[dict]) -> bool:
    headings = [plain(item.get("text", "")).strip(" .:") for item in values[:15]]
    spell_list_heading = any(
        re.search(r"\b(?:spell list|spells|lista de conjuros|conjuros)\b", value) for value in headings
    )
    spell_names = sum(
        bool(item.get("cells")) or (isinstance(item.get("headingLevel"), int) and len(item.get("text", "").split()) <= 5)
        for item in values[1:]
    )
    return spell_list_heading and spell_names >= 3 and not _hit_die_definition(values)


def _subclass_marker(value: str) -> bool:
    normalized = plain(value).strip(" .:")
    return any(
        normalized == anchor
        or normalized.startswith(anchor + ":")
        or normalized.startswith(anchor + " ")
        or normalized.endswith(" " + anchor)
        for anchor in SUBCLASS_ANCHORS
    )


def _standalone_subclass(values: list[dict]) -> bool:
    normalized = [plain(item.get("text", "")).strip(" .:") for item in values[:35]]
    explicit = any(
        _subclass_marker(item.get("text", ""))
        and (
            isinstance(item.get("headingLevel"), int)
            or bool(item.get("entryHeading"))
            or plain(item.get("text", "")).strip(" .:")
            in {"new subclass option", "opcion de subclase"}
        )
        for item in values[:12]
    )
    parent = any(
        re.search(r"\b(?:for(?: the)?|para(?: el| la)?)\s+[a-z][a-z '\-]+", value)
        for value in normalized[:20]
    )
    levelled_feature = any(LEVEL_REFERENCE_RE.search(value) for value in normalized)
    feature_headings = sum(
        isinstance(item.get("headingLevel"), int) and index > 0
        for index, item in enumerate(values)
    )
    return explicit and levelled_feature and (parent or feature_headings >= 2)


def _class_options_parent(values: list[dict]) -> str | None:
    text = " ".join(plain(item.get("text", "")) for item in values[:20])
    match = re.search(r"\bla clase\s+([a-z][a-z '\-]{1,30}?)\s+recibe nuevos rasgos y subclases\b", text)
    return match.group(1).strip() if match else None


def _class_option_parent(item: dict) -> str | None:
    """Return the contextual parent announced by a class-options chapter."""

    value = item.get("text", "").strip()
    normalized = plain(value)
    if re.search(
        r"\bla clase\s+[a-z][a-z '\-]{1,30}?\s+recibe nuevos rasgos y subclases\b",
        normalized,
    ):
        match = re.search(
            r"\bla clase\s+(.+?)\s+recibe nuevos rasgos y subclases\b",
            value,
            re.IGNORECASE,
        )
        return match.group(1).strip(" .:-").title() if match else None
    if re.search(
        r"\bthe\s+[a-z][a-z '\-]{1,30}?\s+class\s+receives new (?:class )?features and subclasses\b",
        normalized,
    ):
        match = re.search(
            r"\bthe\s+(.+?)\s+class\s+receives new (?:class )?features and subclasses\b",
            value,
            re.IGNORECASE,
        )
        return match.group(1).strip(" .:-").title() if match else None
    return None


def _subclass_owner(value: str) -> str | None:
    repaired = re.sub(r"\bnive/", "nivel", value, flags=re.IGNORECASE)
    repaired = re.sub(r"\bde/", "del ", repaired, flags=re.IGNORECASE)
    match = re.search(
        r"\brasgo\s+(?:del|de)\s+(?:la\s+|el\s+)?(.+?)\s+(?:de\s+)?nivel\s*",
        repaired,
        re.IGNORECASE,
    )
    if match:
        return match.group(1).strip(" .:-")
    match = re.search(
        r"\b(?:1st|2nd|3rd|[4-9]th|1[0-9]th|20th)-level\s+(.+?)\s+feature\b",
        repaired,
        re.IGNORECASE,
    )
    return match.group(1).strip(" .:-") if match else None


def _semantic_name_key(value: str) -> str:
    normalized = re.sub(r"^(?:el|la|los|las|the)\s+", "", plain(value).strip(" .:-"))
    return re.sub(r"[^a-z0-9]+", "", normalized)


def _same_semantic_name(left: str, right: str) -> bool:
    if not left or not right:
        return False
    if left == right:
        return True
    shorter, longer = sorted((left, right), key=len)
    if len(shorter) >= 12 and longer.startswith(shorter) and len(shorter) / len(longer) >= 0.72:
        return True
    return len(shorter) >= 8 and SequenceMatcher(None, left, right).ratio() >= 0.86


def _canonical_subclass_name(source: str, owner: str) -> str:
    cleaned_source = re.sub(r"(?:\s*[-_—]+\s*)+$", "", source).strip()
    source_without_article = re.sub(
        r"^(?:el|la|los|las|the)\s+", "", plain(cleaned_source), flags=re.IGNORECASE
    )
    if source_without_article == plain(owner).strip(" .:-"):
        return cleaned_source.upper()
    article = re.match(r"^\s*(el|la|los|las|the)\b", source, re.IGNORECASE)
    return (f"{article.group(1)} {owner}" if article else owner).upper()


def _class_option_boundaries(values: list[dict]) -> list[tuple[int, str]]:
    boundaries: list[tuple[int, str]] = []
    for index, item in enumerate(values):
        parent = _class_option_parent(item)
        if parent:
            page_number = int(item["pageNumber"])
            parent_key = _semantic_name_key(parent)
            section_start = next(
                (
                    prior
                    for prior in range(index, -1, -1)
                    if int(values[prior]["pageNumber"]) == page_number
                    and isinstance(values[prior].get("headingLevel"), int)
                    and _same_semantic_name(
                        _semantic_name_key(values[prior].get("text", "")), parent_key
                    )
                ),
                index,
            )
            boundaries.append((section_start, parent))
            continue
        normalized = plain(item.get("text", "")).strip(" .:")
        # Some converted supplements lose the bard introduction entirely, but
        # retain this unambiguous subclass-family heading.
        if isinstance(item.get("headingLevel"), int) and re.fullmatch(
            r"(?:colegios? bardicos?|bard colleges?)", normalized
        ):
            page_number = int(item["pageNumber"])
            section_start = index
            while (
                section_start > 0
                and int(values[section_start - 1]["pageNumber"]) == page_number
            ):
                section_start -= 1
            boundaries.append((section_start, "Bardo" if "bardic" in normalized else "Bard"))
    return sorted(dict.fromkeys(boundaries))


def _subclass_section_end(
    values: list[dict],
    start: int,
    proposed_end: int,
    subclass_name: str,
    parent_name: str,
) -> int:
    subclass_key = _semantic_name_key(subclass_name)
    parent_key = _semantic_name_key(parent_name)
    saw_own_feature = False
    for index in range(start + 1, proposed_end):
        item = values[index]
        owner = _subclass_owner(item.get("text", ""))
        if owner:
            owner_key = _semantic_name_key(owner)
            if _same_semantic_name(owner_key, subclass_key):
                saw_own_feature = True
                continue
            if not _same_semantic_name(owner_key, parent_key):
                headings = [
                    prior
                    for prior in range(max(start + 1, index - 30), index)
                    if isinstance(values[prior].get("headingLevel"), int)
                ]
                if headings:
                    boundary = headings[-1]
                    while boundary - 1 in headings:
                        boundary -= 1
                    return boundary
                return index
        normalized = plain(item.get("text", "")).strip(" .:")
        if (
            saw_own_feature
            and isinstance(item.get("headingLevel"), int)
            and re.match(r"^(?:creacion de un|creating a|building a)\b", normalized)
        ):
            return index
    return proposed_end


def _class_options_end(values: list[dict], start: int) -> int:
    """Find the first ordinary document section after a class-options block."""

    heading_boundaries: list[int] = []
    for index in range(start + 1, len(values)):
        item = values[index]
        if not isinstance(item.get("headingLevel"), int):
            continue
        normalized = plain(item.get("text", "")).strip(" .:")
        if (
            normalized in {"feats", "dotes"}
            or CHAPTER_BOUNDARY_RE.match(normalized)
            or APPENDIX_BOUNDARY_RE.match(normalized)
        ):
            heading_boundaries.append(index)
            continue
        section_end = _scope_end(values, index)
        if _foreign_entry(values[index:section_end]):
            heading_boundaries.append(index)

    page_ranges: list[tuple[int, int]] = []
    page_start = start + 1
    while page_start < len(values):
        page_number = int(values[page_start]["pageNumber"])
        page_end = page_start + 1
        while page_end < len(values) and int(values[page_end]["pageNumber"]) == page_number:
            page_end += 1
        page_ranges.append((page_start, page_end))
        page_start = page_end

    class_boundaries: list[int] = []
    for position, (page_start, page_end) in enumerate(page_ranges):
        page_values = values[page_start:page_end]
        starts = _candidate_starts(page_values, [])
        if starts:
            class_boundaries.append(page_start + starts[0]["index"])
            continue

        # A class title can occupy its own page. In that case the regular
        # detector needs lookahead to see the profile on the following page.
        if position + 1 < len(page_ranges) and page_values:
            next_start, next_end = page_ranges[position + 1]
            first = page_values[0]
            has_option_feature = any(
                _subclass_owner(item.get("text", "")) or LEVEL_REFERENCE_RE.search(plain(item.get("text", "")))
                for item in page_values
            )
            if first.get("headingLevel") == 1 and not has_option_feature:
                starts = _candidate_starts(page_values, values[next_start:next_end])
                if starts:
                    class_boundaries.append(page_start + starts[0]["index"])

    return min([*heading_boundaries, *class_boundaries], default=len(values))


def _class_option_candidates(
    pages: list[DocumentPageLayout],
) -> tuple[list[dict], set[int]]:
    values = [item for page in pages for item in _page_fragments(page)]
    boundaries = _class_option_boundaries(values)
    if not boundaries:
        return [], set()
    options_end = _class_options_end(values, boundaries[-1][0])
    pages_by_number = {page.page_number: page for page in pages}
    result: list[dict] = []
    option_pages = {
        int(item["pageNumber"])
        for item in values[boundaries[0][0] : options_end]
    }
    if options_end < len(values):
        # Detection below operates on whole pages. Let it inspect the page
        # containing the boundary so a following class/foreign section is not
        # hidden merely because options ended earlier on that same page.
        option_pages.discard(int(values[options_end]["pageNumber"]))
    for boundary_position, (section_start, parent_name) in enumerate(boundaries):
        section_end = (
            boundaries[boundary_position + 1][0]
            if boundary_position + 1 < len(boundaries)
            else options_end
        )
        parent_key = _semantic_name_key(parent_name)
        starts: list[tuple[int, str]] = []
        seen: list[str] = []
        for index in range(section_start, section_end):
            item = values[index]
            if not isinstance(item.get("headingLevel"), int):
                continue
            title_key = _semantic_name_key(item.get("text", ""))
            owners = [
                owner
                for owner in (
                    _subclass_owner(following.get("text", ""))
                    for following in values[index + 1 : min(section_end, index + 100)]
                )
                if owner
            ]
            matching_owner = next(
                (
                    owner
                    for owner in owners
                    if _same_semantic_name(title_key, _semantic_name_key(owner))
                ),
                None,
            )
            if (
                title_key
                and matching_owner
                and not _same_semantic_name(title_key, parent_key)
                and not any(_same_semantic_name(title_key, prior) for prior in seen)
            ):
                canonical_name = _canonical_subclass_name(
                    item.get("text", ""), matching_owner
                )
                starts.append((index, canonical_name))
                seen.append(title_key)
        for position, (start, subclass_name) in enumerate(starts):
            proposed_end = starts[position + 1][0] if position + 1 < len(starts) else section_end
            end = _subclass_section_end(
                values, start, proposed_end, subclass_name, parent_name
            )
            source = values[start:end]
            if not source:
                continue
            page = pages_by_number[int(source[0]["pageNumber"])]
            signals = {**_signals(source, candidate_heading=True), "standaloneSubclass": True}
            candidate = _new_candidate(page, source, signals, "SUBCLASS", source[0].get("headingLevel"))
            candidate["_parentClassNameHint"] = parent_name
            candidate["_subclassNameHint"] = subclass_name
            if any(
                pages_by_number[int(item["pageNumber"])].extraction_method != page.extraction_method
                for item in source
            ):
                candidate["extractionMethod"] = "HYBRID"
            result.append(candidate)
    return result, option_pages


def _signals(values: list[dict], candidate_heading: bool = False) -> dict[str, bool]:
    signals = {
        key: any(_line_has_label(item, anchors) for item in values)
        for key, anchors in CLASS_SECTION_ANCHORS.items()
        if key in PROFILE_SIGNAL_KEYS
    }
    signals["hitDice"] = any(_line_has_label(item, CLASS_SECTION_ANCHORS["hitDice"]) for item in values)
    signals["hitDieDefinition"] = _hit_die_definition(values)
    signals["levelTable"] = _level_table(values)
    signals["levelReference"] = any(LEVEL_REFERENCE_RE.search(plain(item.get("text", ""))) for item in values)
    signals["spellcasting"] = any(
        plain(item.get("text", "")).strip(" .:") in {"spellcasting", "lanzamiento de conjuros"}
        for item in values
    )
    signals["candidateHeading"] = candidate_heading
    signals["headingSemantics"] = any(isinstance(item.get("headingLevel"), int) for item in values)
    signals["standaloneSubclass"] = _standalone_subclass(values)
    signals["optionalFeatures"] = _optional_features(values)
    signals["spellList"] = _spell_list(values)
    signals["monsterOrNpc"] = _monster_signal(values)
    signals["tableOnly"] = bool(signals["levelTable"]) and all(
        item.get("cells") or not item.get("text", "").strip() for item in values
    )
    return signals


def _assessment(signals: dict[str, bool]) -> tuple[bool, list[str], list[str]]:
    missing: list[str] = []
    reasons: list[str] = []
    if signals["monsterOrNpc"]:
        return False, ["playableClassEvidence"], ["CLASS_MONSTER_OR_NPC_REJECTED"]
    if signals["spellList"]:
        return False, ["playableClassEvidence"], ["CLASS_SPELL_LIST_REJECTED"]
    if signals["optionalFeatures"] and not signals["hitDieDefinition"]:
        return False, ["classProfile"], ["CLASS_OPTIONAL_FEATURES_REJECTED"]
    if signals["tableOnly"]:
        return False, ["classProfile"], ["CLASS_UNASSOCIATED_TABLE_REJECTED"]
    if not signals["hitDieDefinition"]:
        missing.append("hitDieDefinition")
        reasons.append("CLASS_HIT_DIE_DEFINITION_MISSING")
    profile_count = sum(signals.get(key, False) for key in PROFILE_SIGNAL_KEYS)
    if not (signals["levelTable"] and profile_count >= 2 or profile_count >= 4):
        missing.append("progressionAndTwoProfileSignalsOrFourProfileSignals")
        reasons.append("CLASS_SIGNALS_INSUFFICIENT")
    return not missing and not reasons, missing, reasons


def _plausible_name_heading(item: dict) -> bool:
    level = item.get("headingLevel")
    value = item.get("text", "").strip(" .:")
    normalized = plain(value)
    if not isinstance(level, int) or not 1 <= len(value.split()) <= 8:
        return False
    if not normalized or CHAPTER_HEADING_RE.match(normalized) or normalized in SECTION_HEADINGS:
        return False
    if normalized in {"contents", "table of contents", "index", "indice", "contenido", "classes", "clases"}:
        return False
    if re.search(r"\b(?:class progression|progression|progresion de clase|progresion)\b", normalized):
        return False
    if _subclass_marker(value):
        return False
    return not any(_starts_with_label(value, anchors) for anchors in CLASS_SECTION_ANCHORS.values())


def _scope_end(values: list[dict], start: int) -> int:
    level = values[start].get("headingLevel")
    if not isinstance(level, int):
        return len(values)
    return next(
        (
            index
            for index in range(start + 1, len(values))
            if isinstance(values[index].get("headingLevel"), int) and values[index]["headingLevel"] <= level
        ),
        len(values),
    )


def _legacy_heading_index(values: list[dict], first_anchor: int) -> int:
    for index in range(min(first_anchor - 1, 5), -1, -1):
        value = values[index].get("text", "").strip()
        normalized = plain(value)
        if 1 <= len(value.split()) <= 5 and normalized not in SECTION_HEADINGS and not any(
            _starts_with_label(value, anchors) for anchors in CLASS_SECTION_ANCHORS.values()
        ):
            return index
    return 0


def _candidate_starts(values: list[dict], lookahead: list[dict]) -> list[dict]:
    if values and lookahead and _plausible_name_heading(values[0]):
        local_signals = _signals(values, candidate_heading=True)
        combined_signals = _signals([*values, *lookahead], candidate_heading=True)
        local_accepted, _local_missing, _local_reasons = _assessment(local_signals)
        combined_accepted, combined_missing, combined_reasons = _assessment(combined_signals)
        prose_lines = sum(
            not isinstance(item.get("headingLevel"), int) and len(item.get("text", "").split()) >= 5
            for item in values
        )
        if not local_accepted and combined_accepted and prose_lines >= 3:
            return [
                {
                    "index": 0,
                    "signals": local_signals,
                    "combinedSignals": combined_signals,
                    "missing": combined_missing,
                    "reasons": combined_reasons,
                    "rootLevel": values[0].get("headingLevel"),
                }
            ]
    starts: list[dict] = []
    for index, item in enumerate(values):
        if not _plausible_name_heading(item):
            continue
        end = _scope_end(values, index)
        local = values[index:end]
        combined = [*local, *lookahead] if end == len(values) else local
        combined_signals = _signals(combined, candidate_heading=True)
        accepted, missing, reasons = _assessment(combined_signals)
        if accepted:
            starts.append(
                {
                    "index": index,
                    "signals": _signals(local, candidate_heading=True),
                    "combinedSignals": combined_signals,
                    "missing": missing,
                    "reasons": reasons,
                    "rootLevel": item.get("headingLevel"),
                }
            )
    filtered: list[dict] = []
    for start in starts:
        if any(
            other["index"] > start["index"]
            and other["index"] < _scope_end(values, start["index"])
            and int(other["rootLevel"]) > int(start["rootLevel"])
            for other in starts
        ):
            continue
        filtered.append(start)
    if filtered:
        return filtered

    combined_signals = _signals([*values, *lookahead])
    combined_accepted, combined_missing, combined_reasons = _assessment(combined_signals)
    title = values[0].get("text", "").strip() if values else ""
    if (
        combined_accepted
        and lookahead
        and len(values) <= 3
        and title.isupper()
        and 1 <= len(title.split()) <= 5
        and not CHAPTER_HEADING_RE.match(plain(title))
    ):
        return [
            {
                "index": 0,
                "signals": _signals(values),
                "combinedSignals": combined_signals,
                "missing": combined_missing,
                "reasons": combined_reasons,
                "rootLevel": None,
            }
        ]

    signals = _signals(values)
    accepted, missing, reasons = _assessment(signals)
    if accepted and values:
        first_anchor = next(
            (
                index
                for index, item in enumerate(values[:20])
                if any(_line_has_label(item, anchors) for anchors in CLASS_SECTION_ANCHORS.values())
                or _level_table([item])
            ),
            1,
        )
        return [
            {
                "index": _legacy_heading_index(values, first_anchor),
                "signals": signals,
                "combinedSignals": signals,
                "missing": missing,
                "reasons": reasons,
                "rootLevel": None,
            }
        ]
    return []


def _boundary(item: dict) -> dict:
    return {
        "pageNumber": item["pageNumber"],
        "readingOrder": item["readingOrder"],
        **({"headingLevel": item["headingLevel"]} if "headingLevel" in item else {}),
        **({"markdownStart": item["markdownStart"]} if "markdownStart" in item else {}),
        **({"markdownEnd": item["markdownEnd"]} if "markdownEnd" in item else {}),
    }


def _region(source_fragments: list[dict]) -> dict[str, float]:
    left = min(float(item.get("x", 0)) for item in source_fragments)
    top = min(float(item.get("y", 0)) for item in source_fragments)
    right = max(float(item.get("x", 0)) + float(item.get("width", 0)) for item in source_fragments)
    bottom = max(float(item.get("y", 0)) + float(item.get("height", 0)) for item in source_fragments)
    return {"x": left, "y": top, "width": max(0.0, right - left), "height": max(0.0, bottom - top)}


def _new_candidate(
    page: DocumentPageLayout,
    source_fragments: list[dict],
    signals: dict[str, bool],
    kind: str,
    root_level: int | None,
) -> dict:
    confidences = [line.get("confidence") for line in _page_lines(page) if isinstance(line.get("confidence"), (int, float))]
    evidence = ("hitDieDefinition", "levelTable", *PROFILE_SIGNAL_KEYS, "spellcasting", "levelReference")
    return {
        "candidateKind": kind,
        "sourcePageStart": source_fragments[0]["pageNumber"],
        "sourcePageEnd": source_fragments[-1]["pageNumber"],
        "extractionMethod": page.extraction_method,
        "rawText": "\n".join(item["text"] for item in source_fragments),
        "sourceFragments": list(source_fragments),
        "detectionConfidence": round(sum(signals.get(key, False) for key in evidence) / len(evidence), 4),
        "ocrConfidence": round(sum(confidences) / len(confidences), 4) if confidences else None,
        "signals": signals,
        "region": _region(source_fragments),
        "layoutAmbiguous": any(region.get("ambiguous") for region in _useful_regions(page)),
        "forceReview": any(region.get("ambiguous") for region in _useful_regions(page)),
        "continuationConfidence": None,
        "possibleContinuation": None,
        "_rootHeadingLevel": root_level,
    }


def _append(candidate: dict, page: DocumentPageLayout, values: list[dict], confidence: float = 0.9) -> None:
    if not values:
        return
    candidate["sourceFragments"].extend(values)
    candidate["rawText"] += "\n" + "\n".join(item["text"] for item in values)
    candidate["sourcePageEnd"] = values[-1]["pageNumber"]
    if candidate["extractionMethod"] != page.extraction_method:
        candidate["extractionMethod"] = "HYBRID"
    previous = candidate.get("continuationConfidence")
    candidate["continuationConfidence"] = min(previous, confidence) if previous is not None else confidence
    if any(
        _subclass_marker(item.get("text", "")) and isinstance(item.get("headingLevel"), int)
        for item in values
    ):
        candidate["_inSubclassSection"] = True


def _continuation_signal(values: list[dict], candidate: dict) -> bool:
    if not values or _optional_features(values) or _class_options_parent(values):
        return False
    if _foreign_entry(values) and not candidate.get("_inSubclassSection"):
        return False
    if any(CHAPTER_BOUNDARY_RE.match(plain(item.get("text", ""))) for item in values[:5]):
        return False
    signals = _signals(values)
    if signals["levelReference"] and any(_subclass_marker(item.get("text", "")) for item in values[:12]):
        return True
    if signals["hitDieDefinition"] or signals["levelTable"] or signals["features"] or signals["standaloneSubclass"]:
        return True
    if signals["levelReference"] and any(
        isinstance(item.get("headingLevel"), int) or bool(item.get("entryHeading")) for item in values
    ):
        return True
    if signals["levelReference"] and len(values) >= 2 and len(values[0].get("text", "").split()) <= 8:
        return True
    first = values[0]
    root_level = candidate.get("_rootHeadingLevel")
    if isinstance(first.get("headingLevel"), int) and isinstance(root_level, int):
        return first["headingLevel"] > root_level and not CHAPTER_HEADING_RE.match(plain(first.get("text", "")))
    return bool(
        any(signals.get(key, False) for key in PROFILE_SIGNAL_KEYS)
        or (candidate.get("signals", {}).get("features") and len(first.get("text", "").split()) <= 8)
    )


class ClassSectionDetector:
    """Heading-aware detector for complete classes and standalone subclasses."""

    def __init__(self) -> None:
        self._diagnostics: list[dict] = []

    @property
    def diagnostics(self) -> list[dict]:
        return [
            {
                **diagnostic,
                "signals": dict(diagnostic["signals"]),
                "reasonCodes": list(diagnostic["reasonCodes"]),
                "missingRequiredSignals": list(diagnostic["missingRequiredSignals"]),
                **({"regionStart": dict(diagnostic["regionStart"])} if diagnostic.get("regionStart") else {}),
                **({"regionEnd": dict(diagnostic["regionEnd"])} if diagnostic.get("regionEnd") else {}),
            }
            for diagnostic in self._diagnostics
        ]

    def _record(
        self,
        page: DocumentPageLayout,
        matched: bool,
        signals: dict[str, bool],
        reasons: list[str],
        missing: list[str],
        values: list[dict],
    ) -> int:
        self._diagnostics.append(
            {
                "pageNumber": page.page_number,
                "contentType": "CHARACTER_CLASSES",
                "matched": matched,
                "signals": signals,
                "reasonCodes": reasons,
                "missingRequiredSignals": missing,
                "regionStart": _boundary(values[0]) if values else None,
                "regionEnd": _boundary(values[-1]) if values else None,
            }
        )
        return len(self._diagnostics) - 1

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        self._diagnostics = []
        candidates: list[dict] = []
        current: dict | None = None
        chapter_pages = _class_chapter_pages(pages)
        ordered = sorted(pages, key=lambda value: value.page_number)
        scoped = [page for page in ordered if chapter_pages is None or page.page_number in chapter_pages]
        scoped_numbers = {page.page_number for page in scoped}
        option_candidates, option_pages = _class_option_candidates(scoped)
        candidates.extend(option_candidates)
        for page in ordered:
            if page.page_number not in scoped_numbers:
                values = _page_fragments(page)
                self._record(page, False, _signals(values), ["FOREIGN_CONTENT_BOUNDARY"], [], values)

        for page_index, page in enumerate(scoped):
            values = _page_fragments(page)
            if page.page_number in option_pages:
                current = None
                matched = any(
                    any(
                        int(fragment["pageNumber"]) == page.page_number
                        for fragment in candidate.get("sourceFragments", [])
                    )
                    for candidate in option_candidates
                )
                self._record(
                    page,
                    matched,
                    _signals(values),
                    ["SUBCLASS_CANDIDATE_ACCEPTED" if matched else "CLASS_OPTIONS_CONTEXT_SKIPPED"],
                    [],
                    values,
                )
                continue
            if not values:
                self._record(
                    page,
                    False,
                    _signals(values),
                    ["CLASS_HIT_DIE_DEFINITION_MISSING", "CLASS_SIGNALS_INSUFFICIENT"],
                    ["hitDieDefinition", "progressionAndTwoProfileSignalsOrFourProfileSignals"],
                    values,
                )
                current = None
                continue

            lookahead: list[dict] = []
            expected_page = page.page_number + 1
            for following in scoped[page_index + 1 : page_index + 3]:
                if following.page_number != expected_page:
                    break
                following_values = _page_fragments(following)
                if following_values and _plausible_name_heading(following_values[0]):
                    break
                lookahead.extend(following_values)
                expected_page += 1
            starts = _candidate_starts(values, lookahead)
            if (
                current
                and current.get("_awaitingProfile")
                and page.page_number == current["sourcePageEnd"] + 1
                and starts
            ):
                _append(current, page, values)
                current["signals"] = starts[0]["combinedSignals"]
                current["_awaitingProfile"] = False
                diagnostic_index = current.get("_diagnosticIndex")
                if isinstance(diagnostic_index, int):
                    self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(values[-1])
                self._record(page, True, _signals(values), ["CLASS_CONTINUATION_ACCEPTED"], [], values)
                continue
            if starts:
                for position, start in enumerate(starts):
                    start_index = start["index"]
                    if position == 0 and current and start_index > 0:
                        prefix = values[:start_index]
                        if page.page_number == current["sourcePageEnd"] + 1 and _continuation_signal(prefix, current):
                            _append(current, page, prefix)
                            diagnostic_index = current.get("_diagnosticIndex")
                            if isinstance(diagnostic_index, int):
                                self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(prefix[-1])
                    end_index = starts[position + 1]["index"] if position + 1 < len(starts) else len(values)
                    segment = values[start_index:end_index]
                    combined_signals = start["combinedSignals"]
                    current = _new_candidate(page, segment, combined_signals, "CLASS", start["rootLevel"])
                    current["_awaitingProfile"] = not start["signals"].get("hitDieDefinition", False)
                    candidates.append(current)
                    diagnostic_index = self._record(
                        page,
                        True,
                        combined_signals,
                        ["CLASS_CANDIDATE_ACCEPTED"],
                        [],
                        segment,
                    )
                    current["_diagnosticIndex"] = diagnostic_index
                continue

            standalone = _standalone_subclass(values)
            page_signals = _signals(values)
            if standalone:
                explicit_parent = any(
                    re.search(
                        r"\b(?:for(?: the)?|para(?: el| la)?)\s+[a-z]",
                        plain(item.get("text", "")),
                    )
                    for item in values[:20]
                )
                if (
                    current
                    and not explicit_parent
                    and page.page_number == current["sourcePageEnd"] + 1
                ):
                    _append(current, page, values)
                    diagnostic_index = current.get("_diagnosticIndex")
                    if isinstance(diagnostic_index, int):
                        self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(values[-1])
                    self._record(page, True, page_signals, ["SUBCLASS_ATTACHED_TO_CLASS"], [], values)
                    continue
                standalone_signals = {**page_signals, "standaloneSubclass": True}
                current = _new_candidate(
                    page,
                    values,
                    standalone_signals,
                    "SUBCLASS",
                    values[0].get("headingLevel"),
                )
                candidates.append(current)
                diagnostic_index = self._record(
                    page,
                    True,
                    standalone_signals,
                    ["SUBCLASS_CANDIDATE_ACCEPTED", *([] if explicit_parent else ["SUBCLASS_PARENT_UNRESOLVED"])],
                    [] if explicit_parent else ["parentClass"],
                    values,
                )
                current["_diagnosticIndex"] = diagnostic_index
                continue

            adjacent = bool(current and page.page_number == current["sourcePageEnd"] + 1)
            foreign_reason = _foreign_entry(values)
            if adjacent and _continuation_signal(values, current):
                _append(current, page, values)
                diagnostic_index = current.get("_diagnosticIndex")
                if isinstance(diagnostic_index, int):
                    self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(values[-1])
                self._record(page, True, page_signals, ["CLASS_CONTINUATION_ACCEPTED"], [], values)
                continue

            _accepted, missing, reasons = _assessment(page_signals)
            if adjacent and foreign_reason:
                reasons = [foreign_reason, "FOREIGN_CONTENT_BOUNDARY", *reasons]
            elif adjacent:
                current["forceReview"] = True
                current["possibleContinuation"] = {
                    "pageNumber": page.page_number,
                    "confidence": 0.5,
                    "signals": {"adjacentPage": True, "domainAnchor": False, "foreignEntity": False},
                }
                reasons = ["CLASS_CONTINUATION_CUT", "AMBIGUOUS_CONTINUATION", *reasons]
            if not reasons:
                reasons = ["CLASS_SIGNALS_INSUFFICIENT"]
            self._record(page, False, page_signals, list(dict.fromkeys(reasons)), missing, values)
            current = None

        for candidate in candidates:
            candidate.pop("_rootHeadingLevel", None)
            candidate.pop("_diagnosticIndex", None)
            candidate.pop("_awaitingProfile", None)
            candidate.pop("_inSubclassSection", None)
        candidates.sort(
            key=lambda item: (
                item["sourcePageStart"],
                item.get("sourceFragments", [{}])[0].get("markdownStart", 0),
            )
        )
        self._diagnostics.sort(key=lambda item: item["pageNumber"])
        return candidates
