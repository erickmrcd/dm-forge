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

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        current: dict | None = None
        for page in sorted(pages, key=lambda value: value.page_number):
            lines = _lines(page)
            if not lines:
                continue
            start = _start(lines)
            standalone = _standalone_variant(lines)
            if start:
                current = _candidate(page, lines, start, "SPECIES")
                candidates.append(current)
                continue
            if standalone:
                if (
                    current
                    and page.page_number == current["sourcePageEnd"] + 1
                    and not _variant_parent(lines)
                ):
                    _append(current, page)
                    continue
                signals = {
                    "variant": True,
                    "parentSpecies": _variant_parent(lines),
                    "traits": True,
                }
                current = _candidate(page, lines, signals, "VARIANT")
                candidates.append(current)
                continue
            if (
                current
                and page.page_number == current["sourcePageEnd"] + 1
                and current["sourcePageEnd"] - current["sourcePageStart"] < 7
                and not _foreign_start(lines)
            ):
                if _continuation_signal(lines):
                    _append(current, page)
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
                    current = None
                continue
            current = None
        return candidates
