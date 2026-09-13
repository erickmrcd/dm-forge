from __future__ import annotations

from tools.pdf_import.contracts import DocumentPageLayout


def fragments(
    page_number: int,
    lines: list[dict],
    region: dict,
    include_items: bool = False,
) -> list[dict]:
    values = [
        {
            "pageNumber": page_number,
            "text": line["text"].strip(),
            "x": line.get("x", 0),
            "y": line.get("y", 0),
            "width": line.get("width", 0),
            "height": line.get("height", 0),
            "readingOrder": line.get("readingOrder", index),
            "regionRole": region.get("role", "MAIN"),
            "relevance": line.get("relevance", region.get("relevance", "NORMAL")),
            **{
                key: line[key]
                for key in (
                    "headingLevel",
                    "entryHeading",
                    "cells",
                    "markdownStart",
                    "markdownEnd",
                )
                if key in line
            },
        }
        for index, line in enumerate(lines)
        if line.get("text", "").strip()
    ]
    if include_items:
        source_lines = [line for line in lines if line.get("text", "").strip()]
        for fragment, line in zip(values, source_lines):
            fragment["items"] = line.get("items", [])
    return values


def candidate_from_lines(page: DocumentPageLayout, lines: list[dict], region: dict, signals: dict[str, bool]) -> dict:
    source_fragments = fragments(page.page_number, lines, region)
    confidences = [
        line["confidence"]
        for line in lines
        if isinstance(line.get("confidence"), (int, float))
    ]
    return {
        "sourcePageStart": page.page_number,
        "sourcePageEnd": page.page_number,
        "extractionMethod": page.extraction_method,
        "rawText": "\n".join(fragment["text"] for fragment in source_fragments),
        "sourceFragments": source_fragments,
        "detectionConfidence": round(sum(signals.values()) / max(1, len(signals)), 4),
        "ocrConfidence": round(sum(confidences) / len(confidences), 4) if confidences else None,
        "signals": signals,
        "region": {
            "x": region.get("x", 0),
            "y": region.get("y", 0),
            "width": region.get("width", 0),
            "height": region.get("height", 0),
        },
        "layoutAmbiguous": bool(region.get("ambiguous")),
        "forceReview": bool(region.get("ambiguous")),
        "continuationConfidence": None,
        "possibleContinuation": None,
    }


def merge_candidate(candidate: dict, page: DocumentPageLayout, region: dict, confidence: float) -> None:
    lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
    source_fragments = fragments(page.page_number, lines, region)
    candidate["sourceFragments"].extend(source_fragments)
    candidate["rawText"] += "\n" + "\n".join(fragment["text"] for fragment in source_fragments)
    candidate["sourcePageEnd"] = page.page_number
    if candidate["extractionMethod"] != page.extraction_method:
        candidate["extractionMethod"] = "HYBRID"
    previous = candidate.get("continuationConfidence")
    candidate["continuationConfidence"] = min(previous, confidence) if previous is not None else confidence
