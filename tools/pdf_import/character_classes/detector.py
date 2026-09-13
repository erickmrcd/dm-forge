from __future__ import annotations

import re

from tools.pdf_import.anchors import (
    CLASS_SECTION_ANCHORS,
    FEAT_FIELD_ANCHORS,
    MAGIC_ITEM_CATEGORIES,
    MAGIC_ITEM_RARITIES,
    SPELL_FIELD_ANCHORS,
    SUBCLASS_ANCHORS,
    plain,
)
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.contracts import DocumentPageLayout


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
    """Return every line, including repeating headers used as chapter boundaries."""

    lines = [line for region in page.regions for line in region.get("lines", []) if line.get("text", "").strip()]
    return sorted(lines, key=lambda line: (line.get("readingOrder", 10_000), line.get("y", 0), line.get("x", 0)))


CHAPTER_HEADING_RE = re.compile(
    r"^\s*(?:chapter|cap(?:i|[^a-z0-9])tulo)\s+([0-9ivxlcdm]+)\b(.*)$",
    re.IGNORECASE,
)
CLASS_CHAPTER_RE = re.compile(r"\b(?:classes|clases|subclasses|subclases)\b", re.IGNORECASE)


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
    """Find an explicit classes chapter and stop at the next chapter.

    Contents pages are ignored because they contain more than one chapter heading.
    If no explicit chapter exists, callers retain the detector's standalone behavior
    for supplements and homebrew documents.
    """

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
    for region in _useful_regions(page):
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        result.extend(fragments(page.page_number, lines, region, include_items=True))
    return sorted(result, key=lambda item: (item["readingOrder"], item["y"], item["x"]))


def _structural_signals(lines: list[dict]) -> dict[str, bool]:
    text = "\n".join(plain(line.get("text", "")) for line in lines)
    signals = {
        key: any(anchor in text for anchor in values)
        for key, values in CLASS_SECTION_ANCHORS.items()
        if key in ("hitPoints", "hitDice", "proficiencies", "equipment", "features", "savingThrows")
    }
    signals["levelTable"] = bool(
        re.search(r"\b(level|lvl|nivel)\b", text)
        and re.search(r"\b(proficiency bonus|prof\.? bonus|bonificador de competencia|pb|bc)\b", text)
    )
    return signals


def _heading_index(lines: list[dict], first_anchor: int) -> int:
    for index in range(min(first_anchor - 1, 5), -1, -1):
        value = lines[index].get("text", "").strip()
        normalized = plain(value)
        if 1 <= len(value.split()) <= 5 and not any(
            anchor in normalized for values in CLASS_SECTION_ANCHORS.values() for anchor in values
        ):
            return index
    return 0


def _class_start(lines: list[dict]) -> tuple[int, dict[str, bool]] | None:
    signals = _structural_signals(lines)
    score = sum(signals.values())
    hit_die_definition = _hit_die_definition(lines)
    if hit_die_definition is None or score < 3:
        return None
    first_anchor = next(
        (
            index
            for index, line in enumerate(lines[:18])
            if any(anchor in plain(line.get("text", "")) for values in CLASS_SECTION_ANCHORS.values() for anchor in values)
        ),
        1,
    )
    return _heading_index(lines, first_anchor), signals


def _hit_die_definition(lines: list[dict]) -> int | None:
    return next(
        (
            index
            for index, line in enumerate(lines)
            if re.match(r"^\s*(?:hit dice|hit die|dados? de golpe)\s*[:.-]", plain(line.get("text", "")))
            and (
                re.search(r"\bper\s+.+?\s+level\b", plain(line.get("text", "")))
                or re.search(r"\bpor\s+(?:cada\s+)?nivel\s+de\b", plain(line.get("text", "")))
            )
        ),
        None,
    )


def _standalone_subclass(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:25])
    subclass_signal = any(anchor in text for anchor in SUBCLASS_ANCHORS)
    parent_signal = bool(re.search(r"\b(?:for|for the|para|para el|para la)\s+[a-z][a-z '\-]+", text))
    feature_signal = bool(re.search(r"\b(?:level|nivel)\s*(?:1[0-9]|20|[1-9])\b", text))
    return subclass_signal and parent_signal and feature_signal


def _section_state(lines: list[dict]) -> str:
    text = "\n".join(plain(line.get("text", "")) for line in lines)
    if any(anchor in text for anchor in SUBCLASS_ANCHORS):
        return "IN_SUBCLASS"
    if re.search(r"\b(level|nivel)\b", text) and re.search(
        r"\b(proficiency bonus|bonificador de competencia|pb|bc)\b", text
    ):
        return "IN_CLASS_PROGRESSION"
    if re.search(r"\b(?:level|nivel)\s*(?:1[0-9]|20|[1-9])\b", text) or any(
        anchor in text for anchor in CLASS_SECTION_ANCHORS["features"]
    ):
        return "IN_CLASS_FEATURES"
    return "IN_CLASS_HEADER"


def _foreign_entry_start(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:15])
    spell_fields = sum(any(anchor in text for anchor in anchors) for anchors in SPELL_FIELD_ANCHORS.values())
    feat = any(anchor in text for anchor in FEAT_FIELD_ANCHORS["prerequisite"])
    magic_item = any(label in text for label in MAGIC_ITEM_CATEGORIES) and any(
        label in text for label in MAGIC_ITEM_RARITIES
    )
    return spell_fields >= 3 or feat or magic_item


def _class_intro_pages(pages: list[DocumentPageLayout]) -> set[int]:
    """Find title pages immediately followed by a complete class header."""

    ordered = sorted(pages, key=lambda value: value.page_number)
    result: set[int] = set()
    for page, following in zip(ordered, ordered[1:]):
        if following.page_number != page.page_number + 1 or not _class_start(_page_lines(following)):
            continue
        lines = _page_lines(page)
        if not lines:
            continue
        title = lines[0].get("text", "").strip()
        normalized = plain(title)
        if (
            title.isupper()
            and 1 <= len(title.split()) <= 3
            and normalized
            and not CHAPTER_HEADING_RE.match(normalized)
            and not any(
                anchor in normalized
                for values in CLASS_SECTION_ANCHORS.values()
                for anchor in values
            )
        ):
            result.add(page.page_number)
    return result


def _new_candidate(page: DocumentPageLayout, lines: list[dict], signals: dict[str, bool], kind: str) -> dict:
    source_fragments = _page_fragments(page)
    confidences = [line.get("confidence") for line in lines if isinstance(line.get("confidence"), (int, float))]
    return {
        "candidateKind": kind,
        "sourcePageStart": page.page_number,
        "sourcePageEnd": page.page_number,
        "extractionMethod": page.extraction_method,
        "rawText": "\n".join(fragment["text"] for fragment in source_fragments),
        "sourceFragments": source_fragments,
        "detectionConfidence": round(sum(signals.values()) / max(1, len(signals)), 4),
        "ocrConfidence": round(sum(confidences) / len(confidences), 4) if confidences else None,
        "signals": signals,
        "region": {"x": 0, "y": 0, "width": page.width, "height": page.height},
        "layoutAmbiguous": any(region.get("ambiguous") for region in _useful_regions(page)),
        "forceReview": any(region.get("ambiguous") for region in _useful_regions(page)),
        "continuationConfidence": None,
        "possibleContinuation": None,
    }


def _append_page(candidate: dict, page: DocumentPageLayout) -> None:
    source_fragments = _page_fragments(page)
    if not source_fragments:
        return
    candidate["sourceFragments"].extend(source_fragments)
    candidate["rawText"] += "\n" + "\n".join(fragment["text"] for fragment in source_fragments)
    candidate["sourcePageEnd"] = page.page_number
    if candidate["extractionMethod"] != page.extraction_method:
        candidate["extractionMethod"] = "HYBRID"
    candidate["continuationConfidence"] = 0.9


class ClassSectionDetector:
    """Stateful detector for long class chapters and standalone subclass sections."""

    def __init__(self) -> None:
        self._diagnostics: list[dict] = []

    @property
    def diagnostics(self) -> list[dict]:
        return [
            {
                **diagnostic,
                "signals": dict(diagnostic["signals"]),
                "reasonCodes": list(diagnostic["reasonCodes"]),
            }
            for diagnostic in self._diagnostics
        ]

    def _record(self, page: DocumentPageLayout, matched: bool, signals: dict[str, bool], reasons: list[str]) -> None:
        self._diagnostics.append(
            {
                "pageNumber": page.page_number,
                "contentType": "CHARACTER_CLASSES",
                "matched": matched,
                "signals": signals,
                "reasonCodes": reasons,
            }
        )

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        self._diagnostics = []
        candidates: list[dict] = []
        current: dict | None = None
        state = "OUTSIDE_CLASS"
        chapter_pages = _class_chapter_pages(pages)
        scoped_pages = (
            [page for page in pages if page.page_number in chapter_pages]
            if chapter_pages is not None
            else pages
        )
        scoped_numbers = {page.page_number for page in scoped_pages}
        for page in pages:
            if page.page_number not in scoped_numbers:
                signals = _structural_signals(_page_lines(page))
                self._record(page, False, signals, ["FOREIGN_CONTENT_BOUNDARY"])
        intro_pages = _class_intro_pages(scoped_pages)
        for page in sorted(scoped_pages, key=lambda value: value.page_number):
            lines = _page_lines(page)
            signals = _structural_signals(lines)
            diagnostic_signals = {
                **signals,
                "hitDieDefinition": _hit_die_definition(lines) is not None,
                "standaloneSubclass": _standalone_subclass(lines),
            }
            if not lines:
                self._record(
                    page,
                    False,
                    diagnostic_signals,
                    ["CLASS_HIT_DIE_DEFINITION_MISSING", "CLASS_SIGNALS_INSUFFICIENT"],
                )
                continue
            start = _class_start(lines)
            if start:
                _heading, signals = start
                current = _new_candidate(page, lines, signals, "CLASS")
                candidates.append(current)
                state = _section_state(lines)
                self._record(page, True, diagnostic_signals, [])
                continue
            if current and page.page_number == current["sourcePageEnd"] + 1:
                if chapter_pages is None and _foreign_entry_start(lines):
                    self._record(page, False, diagnostic_signals, ["FOREIGN_CONTENT_BOUNDARY"])
                    current = None
                    state = "OUTSIDE_CLASS"
                    continue
                if page.page_number in intro_pages:
                    self._record(page, False, diagnostic_signals, ["FOREIGN_CONTENT_BOUNDARY"])
                    current = None
                    state = "OUTSIDE_CLASS"
                    continue
                next_state = _section_state(lines)
                if next_state == "IN_CLASS_HEADER" and state in (
                    "IN_CLASS_PROGRESSION",
                    "IN_CLASS_FEATURES",
                    "IN_SUBCLASS",
                ):
                    if chapter_pages is not None:
                        _append_page(current, page)
                        state = next_state
                        self._record(page, True, diagnostic_signals, [])
                        continue
                    current["forceReview"] = True
                    current["possibleContinuation"] = {
                        "pageNumber": page.page_number,
                        "confidence": 0.55,
                        "signals": {
                            "adjacentPage": True,
                            "domainAnchor": False,
                            "newClass": False,
                        },
                    }
                    self._record(page, False, diagnostic_signals, ["AMBIGUOUS_CONTINUATION"])
                    current = None
                    state = "OUTSIDE_CLASS"
                    continue
                else:
                    _append_page(current, page)
                    state = next_state
                    self._record(page, True, diagnostic_signals, [])
                continue
            if _standalone_subclass(lines):
                signals = {"subclass": True, "parentClass": True, "levelHeading": True}
                candidates.append(_new_candidate(page, lines, signals, "SUBCLASS"))
                current = candidates[-1]
                state = "IN_SUBCLASS"
                self._record(page, True, diagnostic_signals, [])
            else:
                reasons = []
                if not diagnostic_signals["hitDieDefinition"]:
                    reasons.append("CLASS_HIT_DIE_DEFINITION_MISSING")
                if sum(signals.values()) < 3:
                    reasons.append("CLASS_SIGNALS_INSUFFICIENT")
                self._record(page, False, diagnostic_signals, reasons)
                current = None
                state = "OUTSIDE_CLASS"
        self._diagnostics.sort(key=lambda item: item["pageNumber"])
        return candidates
