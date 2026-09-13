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


def _entity_line(value: str) -> bool:
    normalized = plain(value).strip()
    return bool(re.match(r"^(?:species|especie|race|raza)(?:\s*:|\s*$)", normalized))


def _signals(lines: list[dict]) -> dict[str, bool]:
    values = [plain(line.get("text", "")) for line in lines]
    signals = {
        key: any(any(anchor in value for anchor in anchors) for value in values)
        for key, anchors in SPECIES_FIELD_ANCHORS.items()
    }
    signals["entityTerm"] = any(_entity_line(line.get("text", "")) for line in lines[:12])
    return signals


def _start(lines: list[dict]) -> dict[str, bool] | None:
    signals = _signals(lines)
    core = sum(signals.get(key, False) for key in ("size", "speed", "languages", "traits"))
    if (signals["entityTerm"] and core >= 2) or core >= 4:
        return signals
    return None


def _standalone_variant(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:20])
    variant = any(anchor in text for anchors in SPECIES_VARIANT_ANCHORS.values() for anchor in anchors)
    traits = any(anchor in text for anchor in SPECIES_FIELD_ANCHORS["traits"])
    return variant and traits


def _variant_parent(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:20])
    return bool(
        re.search(
            r"\b(?:parent species|base species|especie padre|for|para)\s*:?\s*[a-z]",
            text,
        )
    )


def _foreign_start(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:18])
    background_term = any(re.match(rf"^{anchor}(?:\s*:|\s*$)", line) for anchor in BACKGROUND_ENTITY_ANCHORS for line in text.splitlines())
    fields = sum(any(anchor in text for anchor in anchors) for anchors in BACKGROUND_FIELD_ANCHORS.values())
    return background_term and fields >= 2


def _continuation_signal(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines)
    return any(
        anchor in text
        for anchors in (*SPECIES_FIELD_ANCHORS.values(), *SPECIES_VARIANT_ANCHORS.values())
        for anchor in anchors
    )


def _candidate(page: DocumentPageLayout, lines: list[dict], signals: dict[str, bool], kind: str) -> dict:
    source_fragments = _page_fragments(page)
    confidences = [line.get("confidence") for line in lines if isinstance(line.get("confidence"), (int, float))]
    return {
        "candidateKind": kind,
        "sourcePageStart": page.page_number,
        "sourcePageEnd": page.page_number,
        "extractionMethod": page.extraction_method,
        "rawText": "\n".join(item["text"] for item in source_fragments),
        "sourceFragments": source_fragments,
        "detectionConfidence": round(sum(signals.values()) / max(1, len(signals)), 4),
        "ocrConfidence": round(sum(confidences) / len(confidences), 4) if confidences else None,
        "signals": signals,
        "region": {"x": 0, "y": 0, "width": page.width, "height": page.height},
        "layoutAmbiguous": any(region.get("ambiguous") for region in _regions(page)),
        "forceReview": any(region.get("ambiguous") for region in _regions(page)),
        "continuationConfidence": None,
        "possibleContinuation": None,
    }


def _append(candidate: dict, page: DocumentPageLayout) -> None:
    source_fragments = _page_fragments(page)
    if not source_fragments:
        return
    candidate["sourceFragments"].extend(source_fragments)
    candidate["rawText"] += "\n" + "\n".join(item["text"] for item in source_fragments)
    candidate["sourcePageEnd"] = page.page_number
    if candidate["extractionMethod"] != page.extraction_method:
        candidate["extractionMethod"] = "HYBRID"
    candidate["continuationConfidence"] = 0.9


class SpeciesSectionDetector:
    """Stateful 2-8 page Species/Race and standalone Variant detector."""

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
                "contentType": "SPECIES",
                "matched": matched,
                "signals": signals,
                "reasonCodes": reasons,
            }
        )

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        self._diagnostics = []
        candidates: list[dict] = []
        current: dict | None = None
        for page in sorted(pages, key=lambda value: value.page_number):
            lines = _lines(page)
            signals = _signals(lines)
            standalone = _standalone_variant(lines)
            diagnostic_signals = {
                **signals,
                "standaloneVariant": standalone,
                "variantParent": _variant_parent(lines),
            }
            if not lines:
                self._record(
                    page,
                    False,
                    diagnostic_signals,
                    ["SPECIES_ENTITY_SIGNAL_MISSING", "SPECIES_CORE_SIGNALS_INSUFFICIENT"],
                )
                continue
            start = _start(lines)
            if start:
                current = _candidate(page, lines, start, "SPECIES")
                candidates.append(current)
                self._record(page, True, diagnostic_signals, [])
                continue
            if standalone:
                if (
                    current
                    and page.page_number == current["sourcePageEnd"] + 1
                    and not _variant_parent(lines)
                ):
                    _append(current, page)
                    self._record(page, True, diagnostic_signals, [])
                    continue
                signals = {
                    "variant": True,
                    "parentSpecies": _variant_parent(lines),
                    "traits": True,
                }
                current = _candidate(page, lines, signals, "VARIANT")
                candidates.append(current)
                self._record(page, True, diagnostic_signals, [])
                continue
            adjacent = bool(current and page.page_number == current["sourcePageEnd"] + 1)
            within_page_limit = bool(current and current["sourcePageEnd"] - current["sourcePageStart"] < 7)
            foreign = _foreign_start(lines)
            if (
                adjacent
                and within_page_limit
                and not foreign
            ):
                if _continuation_signal(lines):
                    _append(current, page)
                    self._record(page, True, diagnostic_signals, [])
                else:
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
                    self._record(page, False, diagnostic_signals, ["AMBIGUOUS_CONTINUATION"])
                    current = None
                continue
            reasons = []
            if adjacent and foreign:
                reasons.append("FOREIGN_CONTENT_BOUNDARY")
            if not signals["entityTerm"]:
                reasons.append("SPECIES_ENTITY_SIGNAL_MISSING")
            required_core = 2 if signals["entityTerm"] else 4
            if sum(signals.get(key, False) for key in ("size", "speed", "languages", "traits")) < required_core:
                reasons.append("SPECIES_CORE_SIGNALS_INSUFFICIENT")
            self._record(page, False, diagnostic_signals, reasons)
            current = None
        return candidates
