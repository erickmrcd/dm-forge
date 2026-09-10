from __future__ import annotations

import re

from tools.pdf_import.anchors import (
    BACKGROUND_ENTITY_ANCHORS,
    BACKGROUND_FIELD_ANCHORS,
    BACKGROUND_TABLE_ANCHORS,
    SPECIES_ENTITY_ANCHORS,
    SPECIES_FIELD_ANCHORS,
    plain,
)
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.contracts import DocumentPageLayout


def _regions(page: DocumentPageLayout) -> list[dict]:
    result: list[dict] = []
    for region in page.regions:
        if region.get("relevance") == "LOW":
            continue
        if region.get("role") == "SIDEBAR":
            values = [line.get("text", "").strip() for line in region.get("lines", [])]
            normalized = "\n".join(plain(value) for value in values)
            table_anchor = any(
                anchor in normalized
                for anchors in BACKGROUND_TABLE_ANCHORS.values()
                for anchor in anchors
            )
            numeric_cells = sum(bool(re.match(r"^(?:d\s*\d+\s+)?\d+", value, re.I)) for value in values)
            if not table_anchor and numeric_cells < 2:
                continue
        result.append(region)
    return result


def _lines(page: DocumentPageLayout) -> list[dict]:
    value = [
        line
        for region in _regions(page)
        for line in region.get("lines", [])
        if line.get("relevance") != "LOW" and line.get("text", "").strip()
    ]
    return sorted(value, key=lambda line: (line.get("readingOrder", 10_000), line.get("y", 0), line.get("x", 0)))


def _page_fragments(page: DocumentPageLayout) -> list[dict]:
    value: list[dict] = []
    for region in _regions(page):
        useful = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        value.extend(fragments(page.page_number, useful, region, include_items=True))
    return sorted(value, key=lambda item: (item["readingOrder"], item["y"], item["x"]))


def _entity_line(value: str) -> bool:
    normalized = plain(value).strip()
    return any(bool(re.match(rf"^{anchor}(?:\s*:|\s*$)", normalized)) for anchor in BACKGROUND_ENTITY_ANCHORS)


def _signals(lines: list[dict]) -> dict[str, bool]:
    values = [plain(line.get("text", "")) for line in lines]
    signals = {
        key: any(any(anchor in value for anchor in anchors) for value in values)
        for key, anchors in BACKGROUND_FIELD_ANCHORS.items()
    }
    signals["entityTerm"] = any(_entity_line(line.get("text", "")) for line in lines[:12])
    signals["characteristicTable"] = any(
        any(anchor in value for anchors in BACKGROUND_TABLE_ANCHORS.values() for anchor in anchors)
        for value in values
    )
    return signals


def _start(lines: list[dict]) -> dict[str, bool] | None:
    signals = _signals(lines)
    fields = sum(signals.get(key, False) for key in BACKGROUND_FIELD_ANCHORS)
    if (signals["entityTerm"] and fields >= 2) or fields >= 4:
        return signals
    return None


def _foreign_start(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines[:18])
    species_term = any(re.match(rf"^{anchor}(?:\s*:|\s*$)", line) for anchor in SPECIES_ENTITY_ANCHORS for line in text.splitlines())
    fields = sum(any(anchor in text for anchor in anchors) for anchors in SPECIES_FIELD_ANCHORS.values())
    return species_term and fields >= 2


def _continuation_signal(lines: list[dict]) -> bool:
    text = "\n".join(plain(line.get("text", "")) for line in lines)
    return any(
        anchor in text
        for anchors in (*BACKGROUND_FIELD_ANCHORS.values(), *BACKGROUND_TABLE_ANCHORS.values())
        for anchor in anchors
    )


def _candidate(page: DocumentPageLayout, lines: list[dict], signals: dict[str, bool]) -> dict:
    source_fragments = _page_fragments(page)
    confidences = [line.get("confidence") for line in lines if isinstance(line.get("confidence"), (int, float))]
    return {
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


class BackgroundSectionDetector:
    """Stateful multipage Background detector for 2014 and 2024 layouts."""

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        current: dict | None = None
        for page in sorted(pages, key=lambda value: value.page_number):
            lines = _lines(page)
            if not lines:
                continue
            start = _start(lines)
            if start:
                current = _candidate(page, lines, start)
                candidates.append(current)
                continue
            if (
                current
                and page.page_number == current["sourcePageEnd"] + 1
                and current["sourcePageEnd"] - current["sourcePageStart"] < 5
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
