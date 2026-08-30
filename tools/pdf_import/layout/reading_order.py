from __future__ import annotations

import re
from collections import Counter

from tools.pdf_import.anchors import plain
from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem


STRUCTURAL_MARGIN_ANCHORS = (
    "armor class",
    "clase de armadura",
    "hit points",
    "puntos de golpe",
    "speed",
    "velocidad",
    "challenge",
    "desafio",
    "saving throws",
    "tiradas de salvacion",
    "skills",
    "habilidades",
    "senses",
    "sentidos",
    "languages",
    "idiomas",
)
SIZE_WORDS = (
    "tiny",
    "small",
    "medium",
    "large",
    "huge",
    "gargantuan",
    "diminuto",
    "diminuta",
    "pequeno",
    "pequena",
    "mediano",
    "mediana",
    "grande",
    "enorme",
    "gigantesco",
    "gigantesca",
)


def _is_structural_content(value: str) -> bool:
    normalized = plain(value).strip()
    if any(
        len(normalized) >= len(anchor)
        and all(left == right or left == "\ufffd" for left, right in zip(normalized, anchor))
        for anchor in STRUCTURAL_MARGIN_ANCHORS
    ):
        return True
    if "," in normalized:
        words = [word.strip(".,;:()") for word in normalized.split()]
        if any(
            len(word) == len(size)
            and all(left == right or left == "\ufffd" for left, right in zip(word, size))
            for word in words
            for size in SIZE_WORDS
        ):
            return True
    return bool(
        re.search(
            r"\b(?:str|fue)\b.*\b(?:dex|des)\b.*\bcon\b.*\bint\b.*"
            r"\b(?:wis|sab)\b.*\b(?:cha|car)\b",
            normalized,
        )
    )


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
        # Keep word-level geometry. Region consumers that parse tables must not
        # have to reconstruct cells from the flattened line text.
        "items": [item.to_dict() for item in ordered],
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
        matching = next(
            (
                line
                for line in lines
                if abs((line["y"] + line["height"] / 2) - (item.y + item.height / 2))
                <= max(3.0, item.height * 0.55)
            ),
            None,
        )
        if matching is None:
            lines.append(_line_from_items([item]))
        else:
            # Loose coordinates are uncommon. Rebuild the line from its items so
            # both text order and the original cell geometry remain stable.
            merged_items = [DocumentTextItem(**value) for value in matching.get("items", [])]
            matching.update(_line_from_items([*merged_items, item]))
    return sorted(lines, key=lambda line: (line["y"], line["x"]))


def _region(
    lines: list[dict],
    column: int,
    role: str,
    relevance: str = "NORMAL",
    ambiguous: bool = False,
) -> dict:
    ordered = sorted(lines, key=lambda line: (line["y"], line["x"]))
    return {
        "column": column,
        "role": role,
        "relevance": relevance,
        "ambiguous": ambiguous,
        "x": min((line["x"] for line in ordered), default=0),
        "y": min((line["y"] for line in ordered), default=0),
        "width": max((line["x"] + line["width"] for line in ordered), default=0)
        - min((line["x"] for line in ordered), default=0),
        "height": max((line["y"] + line["height"] for line in ordered), default=0)
        - min((line["y"] for line in ordered), default=0),
        "lines": ordered,
        "text": "\n".join(line["text"] for line in ordered),
    }


def _cluster_columns(lines: list[dict], page_width: float) -> tuple[list[list[dict]], bool]:
    if len(lines) < 8:
        return [lines], False
    midpoint = page_width / 2
    left = [line for line in lines if line["x"] + line["width"] / 2 < midpoint]
    right = [line for line in lines if line not in left]
    if len(left) >= 4 and len(right) >= 4:
        return [left, right], False

    # Conservative three-column fallback based on starting coordinates. It only
    # activates when every band contains enough lines and the gaps are substantial.
    bands = [[], [], []]
    for line in lines:
        index = min(2, int(max(0, line["x"]) / max(1, page_width) * 3))
        bands[index].append(line)
    if all(len(band) >= 4 for band in bands):
        return bands, True
    return [lines], False


def identify_regions(lines: list[dict], page_width: float, page_height: float) -> list[dict]:
    header = [
        line
        for line in lines
        if line.get("role") == "HEADER" and line.get("relevance") == "LOW"
    ]
    footer = [
        line
        for line in lines
        if line.get("role") == "FOOTER" and line.get("relevance") == "LOW"
    ]
    body = [line for line in lines if line not in header and line not in footer]
    preliminary, ambiguous = _cluster_columns(body, page_width)
    if len(preliminary) > 1:
        full = [line for line in body if line["width"] >= page_width * 0.68]
        column_lines = [line for line in body if line not in full]
        columns, columns_ambiguous = _cluster_columns(column_lines, page_width)
        ambiguous = ambiguous or columns_ambiguous
    else:
        full = []
        columns = preliminary

    regions: list[dict] = []
    if header:
        regions.append(_region(header, -1, "HEADER", "LOW"))
    if full:
        regions.append(_region(full, -1, "MAIN", ambiguous=ambiguous))
    for index, column in enumerate(columns):
        if not column:
            continue
        width = max(line["x"] + line["width"] for line in column) - min(
            line["x"] for line in column
        )
        left_margin = min(line["x"] for line in column)
        right_margin = page_width - max(line["x"] + line["width"] for line in column)
        if (
            len(columns) == 1
            and width < page_width * 0.70
            and left_margin > page_width * 0.08
            and right_margin > page_width * 0.08
        ):
            role = "BOXED"
        elif width < page_width * 0.31 and len(columns) > 1:
            role = "SIDEBAR"
        else:
            role = "MAIN" if index == 0 else "SECONDARY"
        regions.append(_region(column, index, role, ambiguous=ambiguous))
    if footer:
        regions.append(_region(footer, -1, "FOOTER", "LOW"))
    return regions


def _margin_keys(page: DocumentPageLayout) -> list[str]:
    keys: list[str] = []
    for line in group_items_into_lines(page.items):
        if line["y"] <= page.height * 0.09 or line["y"] + line["height"] >= page.height * 0.91:
            normalized = re.sub(r"\d+", "#", line["text"].strip().lower())
            if normalized:
                keys.append(normalized)
    return keys


def normalize_document_layout(pages: list[DocumentPageLayout]) -> list[DocumentPageLayout]:
    counts = Counter(key for page in pages for key in set(_margin_keys(page)))
    repeated = {key for key, count in counts.items() if count >= 2}

    for page in pages:
        lines = group_items_into_lines(page.items)
        for index, line in enumerate(lines):
            key = re.sub(r"\d+", "#", line["text"].strip().lower())
            if line["y"] <= page.height * 0.09:
                line["role"] = "HEADER"
                line["relevance"] = (
                    "LOW" if key in repeated and not _is_structural_content(line["text"]) else "NORMAL"
                )
            elif line["y"] + line["height"] >= page.height * 0.91:
                line["role"] = "FOOTER"
                line["relevance"] = (
                    "LOW" if key in repeated and not _is_structural_content(line["text"]) else "NORMAL"
                )
            else:
                line["role"] = "BODY"
                line["relevance"] = "NORMAL"
            line["readingOrder"] = index
        page.regions = identify_regions(lines, page.width, page.height)
    return pages
