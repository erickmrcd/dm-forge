from __future__ import annotations

import re

from tools.pdf_import.anchors import (
    BACKGROUND_ENTITY_ANCHORS,
    BACKGROUND_FIELD_ANCHORS,
    SPECIES_ENTITY_ANCHORS,
    SPECIES_FIELD_ANCHORS,
    SPECIES_VARIANT_ANCHORS,
    plain,
)
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.contracts import DocumentPageLayout


CORE_SIGNAL_KEYS = ("size", "speed", "languages", "traits")
PROFILE_SIGNAL_KEYS = ("size", "speed", "languages", "creatureType", "abilityScores")
SPECIFIC_TRAIT_HEADINGS = (
    "species traits",
    "racial traits",
    "race traits",
    "rasgos de especie",
    "rasgos raciales",
)
CHAPTER_RE = re.compile(r"^(?:chapter|capitulo)\s+[0-9ivxlcdm]+\b")
MONSTER_LABELS = (
    "armor class",
    "hit points",
    "challenge",
    "acciones",
    "actions",
    "clase de armadura",
    "puntos de golpe",
    "desafio",
)


def _regions(page: DocumentPageLayout) -> list[dict]:
    return [
        region
        for region in page.regions
        if region.get("relevance") != "LOW" and region.get("role") != "SIDEBAR"
    ]


def _lines(page: DocumentPageLayout) -> list[dict]:
    value = [
        line
        for region in _regions(page)
        for line in region.get("lines", [])
        if line.get("relevance") != "LOW" and line.get("text", "").strip()
    ]
    return sorted(
        value,
        key=lambda line: (
            line.get("readingOrder", 10_000),
            line.get("y", 0),
            line.get("x", 0),
        ),
    )


def _page_fragments(page: DocumentPageLayout) -> list[dict]:
    value: list[dict] = []
    for region in _regions(page):
        useful = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        value.extend(fragments(page.page_number, useful, region))
    return sorted(value, key=lambda item: (item["readingOrder"], item["y"], item["x"]))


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
    return _starts_with_label(line.get("text", ""), anchors) or any(
        plain(cell).strip(" .:") in anchors for cell in line.get("cells", [])
    )


def _entity_line(value: str) -> bool:
    normalized = plain(value).strip()
    return bool(re.match(r"^(?:species|especie|race|raza)(?:\s*:|\s*$)", normalized))


def _variant_heading(value: str) -> bool:
    normalized = plain(value).strip(" .:")
    words = set(normalized.split())
    return any(
        anchor in words or normalized.startswith(anchor + ":")
        for anchors in SPECIES_VARIANT_ANCHORS.values()
        for anchor in anchors
    )


def _specific_traits(value: str, candidate_name: str = "") -> bool:
    normalized = plain(value).strip(" .:")
    if normalized in SPECIFIC_TRAIT_HEADINGS:
        return True
    normalized_name = plain(candidate_name).strip(" .:")
    return bool(normalized_name and normalized == f"{normalized_name} traits")


def _monster_signal(lines: list[dict]) -> bool:
    values = [plain(line.get("text", "")).strip() for line in lines]
    labels = sum(
        any(
            value == label
            or value.startswith(label + ":")
            or value.startswith(label + ". ")
            for value in values
        )
        for label in MONSTER_LABELS
    )
    classification = any(
        re.match(
            r"^(?:tiny|small|medium|large|huge|gargantuan|diminuto|pequeno|mediano|grande|enorme)\s+"
            r"(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead|bestia|constructo|feérico|infernal|gigante|humanoide|monstruosidad|cieno|planta|muerto viviente)\b",
            value,
        )
        for value in values[:12]
    )
    ability_grid = any(
        re.search(r"\bstr\b.*\bdex\b.*\bcon\b.*\bint\b.*\bwis\b.*\bcha\b", value)
        for value in values
    )
    return labels >= 2 or (classification and labels >= 1) or ability_grid


def _npc_signal(lines: list[dict]) -> bool:
    return any(
        re.search(
            r"\b(?:npc|pnj|nonplayer character|non-player character|personaje no jugador)\b",
            plain(line.get("text", "")),
        )
        for line in lines[:8]
    )


def _variant_parent(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:20])
    return bool(
        re.search(
            r"\b(?:parent species|base species|especie padre|for|para)\s*:?\s*[a-z]",
            text,
        )
    )


def _signals(
    lines: list[dict],
    candidate_name: str = "",
    candidate_heading: bool = False,
) -> dict[str, bool]:
    signals = {
        key: any(_line_has_label(line, anchors) for line in lines)
        for key, anchors in SPECIES_FIELD_ANCHORS.items()
    }
    values = [line.get("text", "") for line in lines]
    signals["entityTerm"] = any(_entity_line(value) for value in values[:12])
    signals["candidateHeading"] = candidate_heading
    signals["specificTraitsHeading"] = any(
        _specific_traits(value, candidate_name) for value in values
    )
    signals["headingSemantics"] = any(
        isinstance(line.get("headingLevel"), int) for line in lines
    )
    signals["standaloneVariant"] = False
    signals["variantParent"] = _variant_parent(lines)
    signals["monsterBlock"] = _monster_signal(lines)
    signals["npcBlock"] = _npc_signal(lines)
    signals["chapterHeading"] = any(
        CHAPTER_RE.match(plain(value).strip()) for value in values[:5]
    )
    field_lines = [
        line
        for line in lines
        if any(
            _line_has_label(line, anchors)
            for anchors in SPECIES_FIELD_ANCHORS.values()
        )
    ]
    signals["tableOnly"] = bool(field_lines) and all(
        line.get("cells") for line in field_lines
    )
    return signals


def _assessment(signals: dict[str, bool]) -> tuple[bool, list[str], list[str]]:
    core_count = sum(signals.get(key, False) for key in CORE_SIGNAL_KEYS)
    profile_count = sum(signals.get(key, False) for key in PROFILE_SIGNAL_KEYS)
    missing: list[str] = []
    reasons: list[str] = []
    if signals["monsterBlock"]:
        return False, ["playableSpeciesEvidence"], ["SPECIES_MONSTER_BLOCK_REJECTED"]
    if signals["npcBlock"]:
        return False, ["playableSpeciesEvidence"], ["SPECIES_NPC_BLOCK_REJECTED"]
    if signals["chapterHeading"]:
        reasons.append("SPECIES_CHAPTER_HEADING_REJECTED")
    if signals["tableOnly"] and not signals["entityTerm"]:
        reasons.append("SPECIES_UNASSOCIATED_TABLE_REJECTED")

    if signals["entityTerm"]:
        if core_count < 2:
            missing.append("atLeastTwoCoreSignals")
    elif signals["candidateHeading"] and signals["headingSemantics"]:
        if not signals["specificTraitsHeading"]:
            missing.append("speciesTraitsHeading")
        if profile_count < 2:
            missing.append("atLeastTwoProfileSignals")
    else:
        missing.append("entityTermOrPlayableHeading")
        if core_count < 4:
            missing.append("fourCoreSignals")

    if missing:
        if "entityTermOrPlayableHeading" in missing:
            reasons.append("SPECIES_ENTITY_SIGNAL_MISSING")
        reasons.append("SPECIES_CORE_SIGNALS_INSUFFICIENT")
    return not missing and not reasons, missing, reasons


def _standalone_variant(lines: list[dict]) -> bool:
    values = [plain(line.get("text", "")).strip(" .:") for line in lines[:30]]
    variant_title = any(
        _variant_heading(line.get("text", ""))
        and (
            isinstance(line.get("headingLevel"), int)
            or len(line.get("text", "").split()) <= 6
            or ":" in line.get("text", "")
        )
        for line in lines[:12]
    )
    trait_section = any(
        value
        in {
            "variant traits",
            "subrace traits",
            "lineage traits",
            "rasgos de variante",
            "rasgos de subraza",
            "rasgos de linaje",
        }
        for value in values
    )
    return variant_title and trait_section


def _foreign_start(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:18])
    background_term = any(
        re.match(rf"^{anchor}(?:\s*:|\s*$)", line)
        for anchor in BACKGROUND_ENTITY_ANCHORS
        for line in text.splitlines()
    )
    fields = sum(
        any(anchor in text for anchor in anchors)
        for anchors in BACKGROUND_FIELD_ANCHORS.values()
    )
    return (background_term and fields >= 2) or _monster_signal(lines)


def _plausible_name_heading(line: dict) -> bool:
    level = line.get("headingLevel")
    value = line.get("text", "").strip(" .:")
    normalized = plain(value)
    if not isinstance(level, int) or not 1 <= len(value.split()) <= 8:
        return False
    if not normalized or CHAPTER_RE.match(normalized):
        return False
    if normalized in {
        "contents",
        "table of contents",
        "index",
        "indice",
        "contenido",
        *SPECIES_ENTITY_ANCHORS,
    }:
        return False
    if _variant_heading(value) or normalized.endswith(" traits") or normalized.endswith(" rasgos"):
        return False
    return not any(
        _starts_with_label(value, anchors)
        for anchors in SPECIES_FIELD_ANCHORS.values()
    )


def _scope_end(values: list[dict], start: int) -> int:
    level = values[start].get("headingLevel")
    if not isinstance(level, int):
        return len(values)
    return next(
        (
            index
            for index in range(start + 1, len(values))
            if isinstance(values[index].get("headingLevel"), int)
            and values[index]["headingLevel"] <= level
        ),
        len(values),
    )


def _candidate_starts(values: list[dict]) -> list[dict]:
    starts: list[dict] = []
    explicit_ranges: list[tuple[int, int]] = []
    explicit_indices = [
        index
        for index, item in enumerate(values)
        if _entity_line(item.get("text", ""))
    ]
    for index in explicit_indices:
        next_explicit = next(
            (item for item in explicit_indices if item > index), len(values)
        )
        end = min(_scope_end(values, index), next_explicit)
        candidate_name = values[index].get("text", "").split(":", 1)[-1].strip()
        signals = _signals(
            values[index:end], candidate_name, candidate_heading=False
        )
        accepted, missing, reasons = _assessment(signals)
        if accepted:
            explicit_ranges.append((index, end))
            starts.append(
                {
                    "index": index,
                    "signals": signals,
                    "missing": missing,
                    "reasons": reasons,
                    "rootLevel": values[index].get("headingLevel"),
                }
            )

    for index, item in enumerate(values):
        if any(left < index < right for left, right in explicit_ranges):
            continue
        if not _plausible_name_heading(item):
            continue
        end = _scope_end(values, index)
        signals = _signals(
            values[index:end], item.get("text", ""), candidate_heading=True
        )
        accepted, missing, reasons = _assessment(signals)
        if accepted and not any(start["index"] == index for start in starts):
            starts.append(
                {
                    "index": index,
                    "signals": signals,
                    "missing": missing,
                    "reasons": reasons,
                    "rootLevel": item.get("headingLevel"),
                }
            )

    if not starts and values:
        signals = _signals(values)
        accepted, missing, reasons = _assessment(signals)
        if accepted:
            first_field = next(
                (
                    index
                    for index, item in enumerate(values)
                    if any(
                        _line_has_label(item, anchors)
                        for anchors in SPECIES_FIELD_ANCHORS.values()
                    )
                ),
                0,
            )
            starts.append(
                {
                    "index": max(0, first_field - 1),
                    "signals": signals,
                    "missing": missing,
                    "reasons": reasons,
                    "rootLevel": None,
                }
            )
    return sorted(starts, key=lambda item: item["index"])


def _diagnostic_signals(values: list[dict]) -> dict[str, bool]:
    baseline = _signals(values)
    alternatives = [
        _signals(values[index : _scope_end(values, index)], item.get("text", ""), True)
        for index, item in enumerate(values)
        if _plausible_name_heading(item)
    ]
    if not alternatives:
        return baseline
    return max(
        [baseline, *alternatives],
        key=lambda signals: sum(
            signals.get(key, False)
            for key in (
                "entityTerm",
                "candidateHeading",
                "specificTraitsHeading",
                *CORE_SIGNAL_KEYS,
                "creatureType",
                "abilityScores",
            )
        ),
    )


def _boundary(item: dict) -> dict:
    return {
        "pageNumber": item["pageNumber"],
        "readingOrder": item["readingOrder"],
        **(
            {"headingLevel": item["headingLevel"]}
            if "headingLevel" in item
            else {}
        ),
        **(
            {"markdownStart": item["markdownStart"]}
            if "markdownStart" in item
            else {}
        ),
        **(
            {"markdownEnd": item["markdownEnd"]}
            if "markdownEnd" in item
            else {}
        ),
    }


def _region(source_fragments: list[dict]) -> dict[str, float]:
    left = min(float(item.get("x", 0)) for item in source_fragments)
    top = min(float(item.get("y", 0)) for item in source_fragments)
    right = max(
        float(item.get("x", 0)) + float(item.get("width", 0))
        for item in source_fragments
    )
    bottom = max(
        float(item.get("y", 0)) + float(item.get("height", 0))
        for item in source_fragments
    )
    return {
        "x": left,
        "y": top,
        "width": max(0.0, right - left),
        "height": max(0.0, bottom - top),
    }


def _candidate(
    page: DocumentPageLayout,
    source_fragments: list[dict],
    signals: dict[str, bool],
    kind: str,
    root_level: int | None,
) -> dict:
    confidences = [
        line.get("confidence")
        for line in _lines(page)
        if isinstance(line.get("confidence"), (int, float))
    ]
    evidence_keys = (
        "entityTerm",
        "candidateHeading",
        "specificTraitsHeading",
        *CORE_SIGNAL_KEYS,
        "creatureType",
        "abilityScores",
    )
    return {
        "candidateKind": kind,
        "sourcePageStart": source_fragments[0]["pageNumber"],
        "sourcePageEnd": source_fragments[-1]["pageNumber"],
        "extractionMethod": page.extraction_method,
        "rawText": "\n".join(item["text"] for item in source_fragments),
        "sourceFragments": list(source_fragments),
        "detectionConfidence": round(
            sum(signals.get(key, False) for key in evidence_keys)
            / len(evidence_keys),
            4,
        ),
        "ocrConfidence": (
            round(sum(confidences) / len(confidences), 4)
            if confidences
            else None
        ),
        "signals": signals,
        "region": _region(source_fragments),
        "layoutAmbiguous": any(
            region.get("ambiguous") for region in _regions(page)
        ),
        "forceReview": any(region.get("ambiguous") for region in _regions(page)),
        "continuationConfidence": None,
        "possibleContinuation": None,
        "_rootHeadingLevel": root_level,
    }


def _append(
    candidate: dict,
    page: DocumentPageLayout,
    source_fragments: list[dict],
    confidence: float = 0.9,
) -> None:
    if not source_fragments:
        return
    candidate["sourceFragments"].extend(source_fragments)
    candidate["rawText"] += "\n" + "\n".join(
        item["text"] for item in source_fragments
    )
    candidate["sourcePageEnd"] = source_fragments[-1]["pageNumber"]
    if candidate["extractionMethod"] != page.extraction_method:
        candidate["extractionMethod"] = "HYBRID"
    previous = candidate.get("continuationConfidence")
    candidate["continuationConfidence"] = (
        min(previous, confidence) if previous is not None else confidence
    )


def _continuation_signal(values: list[dict], candidate: dict) -> bool:
    if not values:
        return False
    signals = _signals(values)
    if any(
        signals.get(key, False)
        for key in (*CORE_SIGNAL_KEYS, "creatureType", "abilityScores")
    ):
        return True
    if _standalone_variant(values) and not _variant_parent(values):
        return True
    first = values[0]
    root_level = candidate.get("_rootHeadingLevel")
    if isinstance(first.get("headingLevel"), int) and isinstance(root_level, int):
        return first["headingLevel"] > root_level and not CHAPTER_RE.match(
            plain(first.get("text", "")).strip()
        )
    first_text = first.get("text", "").strip()
    return bool(
        candidate.get("signals", {}).get("traits")
        and 1 <= len(first_text.rstrip(".:").split()) <= 8
        and (first_text.endswith(".") or bool(first.get("entryHeading")))
    )


class SpeciesSectionDetector:
    """Stateful, heading-aware Species/Race and Variant detector."""

    def __init__(self) -> None:
        self._diagnostics: list[dict] = []

    @property
    def diagnostics(self) -> list[dict]:
        return [
            {
                **diagnostic,
                "signals": dict(diagnostic["signals"]),
                "reasonCodes": list(diagnostic["reasonCodes"]),
                "missingRequiredSignals": list(
                    diagnostic["missingRequiredSignals"]
                ),
                **(
                    {"regionStart": dict(diagnostic["regionStart"])}
                    if diagnostic.get("regionStart")
                    else {}
                ),
                **(
                    {"regionEnd": dict(diagnostic["regionEnd"])}
                    if diagnostic.get("regionEnd")
                    else {}
                ),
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
                "contentType": "SPECIES",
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

        for page in sorted(pages, key=lambda value: value.page_number):
            values = _page_fragments(page)
            lines = _lines(page)
            if not values:
                signals = _signals(lines)
                self._record(
                    page,
                    False,
                    signals,
                    [
                        "SPECIES_ENTITY_SIGNAL_MISSING",
                        "SPECIES_CORE_SIGNALS_INSUFFICIENT",
                    ],
                    ["entityTermOrPlayableHeading", "fourCoreSignals"],
                    values,
                )
                current = None
                continue

            starts = _candidate_starts(values)
            if starts:
                for position, start in enumerate(starts):
                    start_index = start["index"]
                    if position == 0 and current and start_index > 0:
                        prefix = values[:start_index]
                        if (
                            page.page_number == current["sourcePageEnd"] + 1
                            and _continuation_signal(prefix, current)
                        ):
                            _append(current, page, prefix)
                            diagnostic_index = current.get("_diagnosticIndex")
                            if isinstance(diagnostic_index, int):
                                self._diagnostics[diagnostic_index]["regionEnd"] = (
                                    _boundary(prefix[-1])
                                )
                    end_index = (
                        starts[position + 1]["index"]
                        if position + 1 < len(starts)
                        else len(values)
                    )
                    segment = values[start_index:end_index]
                    current = _candidate(
                        page,
                        segment,
                        start["signals"],
                        "SPECIES",
                        start["rootLevel"],
                    )
                    candidates.append(current)
                    diagnostic_index = self._record(
                        page,
                        True,
                        start["signals"],
                        ["SPECIES_CANDIDATE_ACCEPTED"],
                        [],
                        segment,
                    )
                    current["_diagnosticIndex"] = diagnostic_index
                continue

            standalone = _standalone_variant(values)
            page_signals = _diagnostic_signals(values)
            page_signals["standaloneVariant"] = standalone
            if standalone:
                if (
                    current
                    and page.page_number == current["sourcePageEnd"] + 1
                    and not _variant_parent(lines)
                ):
                    _append(current, page, values)
                    diagnostic_index = current.get("_diagnosticIndex")
                    if isinstance(diagnostic_index, int):
                        self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(
                            values[-1]
                        )
                    self._record(
                        page,
                        True,
                        page_signals,
                        ["SPECIES_VARIANT_ATTACHED"],
                        [],
                        values,
                    )
                    continue
                variant_signals = {**page_signals, "standaloneVariant": True}
                current = _candidate(
                    page,
                    values,
                    variant_signals,
                    "VARIANT",
                    values[0].get("headingLevel"),
                )
                candidates.append(current)
                diagnostic_index = self._record(
                    page,
                    True,
                    variant_signals,
                    ["SPECIES_VARIANT_CANDIDATE_ACCEPTED"],
                    [],
                    values,
                )
                current["_diagnosticIndex"] = diagnostic_index
                continue

            adjacent = bool(
                current and page.page_number == current["sourcePageEnd"] + 1
            )
            within_page_limit = bool(
                current
                and current["sourcePageEnd"] - current["sourcePageStart"] < 7
            )
            foreign = _foreign_start(lines)
            if (
                adjacent
                and within_page_limit
                and not foreign
                and _continuation_signal(values, current)
            ):
                _append(current, page, values)
                diagnostic_index = current.get("_diagnosticIndex")
                if isinstance(diagnostic_index, int):
                    self._diagnostics[diagnostic_index]["regionEnd"] = _boundary(
                        values[-1]
                    )
                self._record(
                    page,
                    True,
                    page_signals,
                    ["SPECIES_CONTINUATION_ACCEPTED"],
                    [],
                    values,
                )
                continue

            _accepted, missing, reasons = _assessment(page_signals)
            if adjacent and foreign:
                reasons = ["FOREIGN_CONTENT_BOUNDARY", *reasons]
            elif adjacent and within_page_limit:
                current["forceReview"] = True
                current["possibleContinuation"] = {
                    "pageNumber": page.page_number,
                    "confidence": 0.5,
                    "signals": {
                        "adjacentPage": True,
                        "domainAnchor": False,
                        "foreignEntity": False,
                    },
                }
                reasons = ["AMBIGUOUS_CONTINUATION", *reasons]
            if not reasons:
                reasons = ["SPECIES_CORE_SIGNALS_INSUFFICIENT"]
            self._record(
                page,
                False,
                page_signals,
                list(dict.fromkeys(reasons)),
                missing,
                values,
            )
            current = None

        for candidate in candidates:
            candidate.pop("_rootHeadingLevel", None)
            candidate.pop("_diagnosticIndex", None)
        return candidates
