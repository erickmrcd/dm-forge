from __future__ import annotations

import re
from collections import Counter

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem


def _line_from_items(items: list[DocumentTextItem]) -> dict:
    ordered = sorted(items, key=lambda item: item.x)
    x0 = min(item.x for item in ordered)
    y0 = min(item.y for item in ordered)
    x1 = max(item.x + item.width for item in ordered)
    y1 = max(item.y + item.height for item in ordered)
    return {
        "text": " ".join(item.text for item in ordered),
        "x": round(x0, 3),
        "y": round(y0, 3),
        "width": round(x1 - x0, 3),
        "height": round(y1 - y0, 3),
        "confidence": round(
            sum(item.confidence for item in ordered if item.confidence is not None)
            / max(1, sum(item.confidence is not None for item in ordered)),
            4,
        )
        if any(item.confidence is not None for item in ordered)
        else None,
    }


def group_items_into_lines(items: list[DocumentTextItem]) -> list[dict]:
    keyed: dict[tuple[int, int], list[DocumentTextItem]] = {}
    loose: list[DocumentTextItem] = []
    for item in items:
        if item.block is not None and item.line is not None:
            keyed.setdefault((item.block, item.line), []).append(item)
        else:
            loose.append(item)

    lines = [_line_from_items(value) for value in keyed.values()]
    for item in sorted(loose, key=lambda value: (value.y, value.x)):
        center = item.y + item.height / 2
        matching = next(
            (
                line
                for line in lines
                if abs((line["y"] + line["height"] / 2) - center)
                <= max(3.0, item.height * 0.55)
            ),
            None,
        )
        if matching is None:
            lines.append(_line_from_items([item]))
        else:
            matching["_items"] = matching.get("_items", []) + [item]

    rebuilt: list[dict] = []
    for line in lines:
        if "_items" in line:
            original = [
                DocumentTextItem(
                    text=part,
                    x=line["x"],
                    y=line["y"],
                    width=line["width"],
                    height=line["height"],
                )
                for part in line["text"].split()
            ]
            rebuilt.append(_line_from_items(original + line.pop("_items")))
        else:
            rebuilt.append(line)
    return sorted(rebuilt, key=lambda line: (line["y"], line["x"]))


def _region(lines: list[dict], column: int) -> dict:
    ordered = sorted(lines, key=lambda line: (line["y"], line["x"]))
    return {
        "column": column,
        "x": min((line["x"] for line in ordered), default=0),
        "y": min((line["y"] for line in ordered), default=0),
        "width": max((line["x"] + line["width"] for line in ordered), default=0)
        - min((line["x"] for line in ordered), default=0),
        "height": max((line["y"] + line["height"] for line in ordered), default=0)
        - min((line["y"] for line in ordered), default=0),
        "lines": ordered,
        "text": "\n".join(line["text"] for line in ordered),
    }


def identify_regions(lines: list[dict], page_width: float) -> list[dict]:
    midpoint = page_width / 2
    margin = page_width * 0.06
    full = [
        line
        for line in lines
        if line["x"] < midpoint - margin and line["x"] + line["width"] > midpoint + margin
    ]
    left = [line for line in lines if line not in full and line["x"] + line["width"] / 2 < midpoint]
    right = [line for line in lines if line not in full and line["x"] + line["width"] / 2 >= midpoint]

    if len(left) >= 4 and len(right) >= 4:
        regions = []
        if full:
            regions.append(_region(full, -1))
        regions.append(_region(left, 0))
        regions.append(_region(right, 1))
        return regions
    return [_region(lines, 0)] if lines else []


def _margin_keys(page: DocumentPageLayout) -> list[str]:
    keys: list[str] = []
    for line in group_items_into_lines(page.items):
        if line["y"] <= page.height * 0.08 or line["y"] + line["height"] >= page.height * 0.92:
            normalized = re.sub(r"\d+", "#", line["text"].strip().lower())
            if normalized:
                keys.append(normalized)
    return keys


def normalize_document_layout(pages: list[DocumentPageLayout]) -> list[DocumentPageLayout]:
    counts = Counter(key for page in pages for key in set(_margin_keys(page)))
    repeated = {key for key, count in counts.items() if count >= 2}

    for page in pages:
        lines = group_items_into_lines(page.items)
        filtered = []
        for line in lines:
            in_margin = line["y"] <= page.height * 0.08 or (
                line["y"] + line["height"] >= page.height * 0.92
            )
            key = re.sub(r"\d+", "#", line["text"].strip().lower())
            if in_margin and key in repeated:
                continue
            filtered.append(line)
        page.regions = identify_regions(filtered, page.width)
    return pages
