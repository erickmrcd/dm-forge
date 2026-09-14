"""The reusable document boundary, independent of PDF and entity parsers.

Page/region comments retain reading order and provenance. Historical geometry is
an optional hint, used only when its complete region text still matches Markdown.
The Markdown can therefore be corrected or parsed without the PDF or a sidecar.
"""
from __future__ import annotations

import json
import re
import unicodedata
from copy import deepcopy
from datetime import datetime, timezone

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem


DOCUMENT_EXTRACTION_VERSION = "dm-forge-markdown/1"
_COMMENT = re.compile(r"^\s*<!--\s*([\w-]+):\s*(.*?)\s*-->\s*$")
_HEADING = re.compile(r"^\s{0,3}(#{1,6})(?:[ \t]+|$)")
_SEPARATOR = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$")
_SECTION_NAMES = {
    "actions", "reactions", "bonus actions", "legendary actions", "lair actions",
    "traits", "features", "acciones", "reacciones", "acciones legendarias",
    "acciones adicionales", "rasgos", "class features", "rasgos de clase",
}


def _clean(value: str) -> str:
    value = unicodedata.normalize("NFC", value).replace("\u00ad", "").replace("\ufeff", "")
    return re.sub(r"[\t\u00a0\u2007\u202f ]+", " ", value).strip()


def _escape(value: str) -> str:
    # Source HTML must remain text, including strings resembling our delimiters.
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _plain(value: str) -> str:
    import html

    value = re.sub(r"^\s{0,3}#{1,6}\s+", "", value)
    value = re.sub(r"^\s*>\s?", "", value)
    value = re.sub(r"^\s*[-*+]\s+", "", value)
    value = re.sub(r"\*\*(.*?)\*\*|__(.*?)__", lambda match: match[1] or match[2], value)
    value = re.sub(r"(?<!\w)\*([^*]+)\*(?!\w)", r"\1", value)
    value = re.sub(r"`([^`]+)`", r"\1", value)
    value = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", value)
    return _clean(html.unescape(value.replace("\\|", "|")))


def _words(value: str) -> str:
    return re.sub(r"\s+", "", _clean(value))


def _format_line(text: str, height: float, typical_height: float) -> str:
    escaped = _escape(text)
    if "<" in text or ">" in text:
        return escaped
    if re.match(r"^#{1,6}\s|^[-*+]\s|^\d+[.)]\s|^>\s", text):
        return escaped
    if text.lower() in _SECTION_NAMES:
        return "### " + escaped
    letters = "".join(character for character in text if character.isalpha())
    if len(text) <= 110 and len(text.split()) <= 12 and not re.search(r"[\d,:.!?]", text):
        if letters and (letters.isupper() or height >= typical_height * 1.24):
            return "## " + escaped
    if ":" in text:
        label, value = text.split(":", 1)
        if 1 <= len(label.split()) <= 5 and len(label) <= 45:
            return f"**{_escape(label)}:**{_escape(value)}"
    return escaped


def _region_markdown(lines: list[dict]) -> str:
    from statistics import median

    if not lines:
        return ""
    typical = median(float(line.get("height", 12)) for line in lines)
    result: list[str] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        text = _clean(str(line.get("text", "")))
        if not text:
            index += 1
            continue
        # Reconstruct simple aligned tables, including ability grids. Require an
        # unambiguous header and exactly one value per cell; otherwise keep text.
        headers = text.split()
        if len(headers) >= 3 and all(re.fullmatch(r"[A-ZÁÉÍÓÚÜÑ]{2,5}", cell) for cell in headers):
            values: list[str] = []
            end = index + 1
            while end < len(lines) and len(values) < len(headers):
                row = _clean(str(lines[end].get("text", "")))
                matches = re.findall(r"\d{1,3}(?:\s*\([+\-−–]?\s*\d{1,2}\))?", row)
                if not matches or re.sub(r"\d{1,3}(?:\s*\([+\-−–]?\s*\d{1,2}\))?", "", row).strip():
                    break
                values.extend(matches)
                end += 1
            if len(values) == len(headers):
                result.extend([
                    "", "| " + " | ".join(headers) + " |",
                    "| " + " | ".join("---" for _ in headers) + " |",
                    "| " + " | ".join(values) + " |", "",
                ])
                index = end
                continue
        formatted = _format_line(text, float(line.get("height", 12)), typical)
        if formatted.startswith("#"):
            result.extend(["", formatted, ""])
        else:
            if index and float(line.get("y", 0)) - (
                float(lines[index - 1].get("y", 0)) + float(lines[index - 1].get("height", 12))
            ) > typical * 0.7:
                result.append("")
            result.append(formatted + "  ")
        index += 1
    return re.sub(r"\n{3,}", "\n\n", "\n".join(result)).strip()


def generate_markdown(pages: list[DocumentPageLayout], title: str, source_document_id: str | None = None) -> str:
    parts = [f"# {_escape(_clean(title))}", f"<!-- document-extraction-version: {DOCUMENT_EXTRACTION_VERSION} -->"]
    if source_document_id:
        parts.append(f"<!-- source-document-id: {json.dumps(source_document_id)} -->")
    for page in pages:
        parts.append(f"<!-- source-page: {page.page_number} -->")
        metadata = {**page.extraction_metadata, "extractionMethod": page.extraction_method}
        if page.error:
            metadata["error"] = page.error
        encoded_metadata = json.dumps(metadata, ensure_ascii=True).replace("--", "\\u002d\\u002d")
        parts.append(f"<!-- page-metadata: {encoded_metadata} -->")
        for index, region in enumerate(page.regions):
            attributes = {
                "index": index, "role": region.get("role", "MAIN"),
                "relevance": region.get("relevance", "NORMAL"), "ambiguous": bool(region.get("ambiguous")),
            }
            parts.append(f"<!-- source-region: {json.dumps(attributes)} -->")
            parts.append(_region_markdown(region.get("lines", [])))
    return "\n\n".join(parts).rstrip() + "\n"


def pages_from_markdown(markdown: str, geometry_pages: list[DocumentPageLayout] | None = None) -> list[DocumentPageLayout]:
    """Adapt the document to the existing detector interface without PDF access."""
    page_values: list[dict] = []
    current_page: dict | None = None
    region: dict | None = None
    explicit_pages = bool(re.search(r"<!--\s*source-page:\s*\d+\s*-->", markdown))
    code_fence = False
    cursor = 0
    for raw in markdown.splitlines(keepends=True):
        start, end = cursor, cursor + len(raw)
        cursor = end
        comment = _COMMENT.match(raw)
        if comment:
            kind, value = comment.groups()
            if kind == "source-page":
                number = int(value)
                if number < 1:
                    raise ValueError("Markdown source pages must be positive integers.")
                if any(page["number"] == number for page in page_values):
                    raise ValueError("Markdown contains a duplicate source page marker.")
                current_page = {"number": number, "metadata": {}, "regions": []}
                page_values.append(current_page)
                region = None
            elif kind == "page-metadata" and current_page is not None:
                current_page["metadata"] = json.loads(value)
            elif kind == "source-region" and current_page is not None:
                region = {**json.loads(value), "lines": []}
                current_page["regions"].append(region)
            continue
        if current_page is None:
            if explicit_pages:
                continue  # document title/metadata are outside the page content
            current_page = {"number": 1, "metadata": {}, "regions": []}
            page_values.append(current_page)
        if raw.lstrip().startswith(("```", "~~~")):
            code_fence = not code_fence
            continue
        if not raw.strip() or raw.strip() in ("---", "***", "___") or _SEPARATOR.match(raw):
            continue
        if raw.lstrip().startswith("<!--"):
            continue
        if region is None:
            region = {"role": "MAIN", "relevance": "NORMAL", "lines": []}
            current_page["regions"].append(region)
        heading = None if code_fence else _HEADING.match(raw)
        heading_level = len(heading.group(1)) if heading else None
        text = _clean(raw) if code_fence else _plain(raw)
        cells: list[str] = []
        if raw.strip().startswith("|") and raw.strip().endswith("|"):
            cells = [_plain(cell) for cell in re.split(r"(?<!\\)\|", raw.strip()[1:-1])]
            text = " ".join(cells)
        if not text:
            continue
        # A fourth-level heading names an entry; retain the parser's established
        # "Name. description" convention when the next paragraph arrives.
        entry_heading = heading_level is not None and heading_level >= 4
        semantic_segment = {
            "text": text,
            "markdownStart": start,
            "markdownEnd": end,
            **({"headingLevel": heading_level} if heading_level is not None else {}),
            **({"entryHeading": True} if entry_heading else {}),
            **({"cells": cells} if cells else {}),
        }
        if region["lines"] and region["lines"][-1].get("entryHeading") and not raw.lstrip().startswith("#"):
            previous = region["lines"][-1]
            previous["text"] = previous["text"].rstrip(".") + ". " + text
            previous["markdownEnd"] = end
            previous["entryHeading"] = False
            previous["_semanticSegments"].append(semantic_segment)
        else:
            region["lines"].append({
                "text": text,
                "markdownStart": start,
                "markdownEnd": end,
                "cells": cells,
                "entryHeading": entry_heading,
                **({"headingLevel": heading_level} if heading_level is not None else {}),
                "_semanticSegments": [semantic_segment],
            })

    hints = {page.page_number: page for page in geometry_pages or []}
    pages: list[DocumentPageLayout] = []
    for value in page_values:
        hint = hints.get(value["number"])
        metadata = value["metadata"]
        method = metadata.get("extractionMethod", hint.extraction_method if hint else "NATIVE")
        if method not in ("NATIVE", "OCR"):
            raise ValueError("Unsupported extraction method in Markdown metadata.")
        page = DocumentPageLayout(value["number"], hint.width if hint else 612, hint.height if hint else 792, method, [], error=metadata.get("error"), extraction_metadata={"documentFormat": "MARKDOWN", **metadata})
        for index, source_region in enumerate(value["regions"]):
            md_lines = source_region["lines"]
            source_hint = hint.regions[index] if hint and len(hint.regions) > index else None
            semantic_segments = [
                segment
                for line in md_lines
                for segment in line["_semanticSegments"]
            ]
            expected = "".join(_words(segment["text"]) for segment in semantic_segments)
            original = "".join(_words(line["text"]) for line in source_hint.get("lines", [])) if source_hint else None
            geometry_matches = source_hint is not None and expected == original
            lines: list[dict] = []
            if geometry_matches:
                # Text equality guards against a sidecar overriding corrections.
                lines = deepcopy(source_hint["lines"])
                offset = 0
                spans: list[tuple[int, int, dict]] = []
                for segment in semantic_segments:
                    length = len(_words(segment["text"]))
                    spans.append((offset, offset + length, segment))
                    offset += length
                offset = 0
                for line in lines:
                    line["text"] = _clean(line["text"])
                    length = len(_words(line["text"]))
                    matches = [item for left, right, item in spans if left < offset + length and right > offset]
                    if matches:
                        for key in ("headingLevel", "entryHeading", "cells", "markdownStart", "markdownEnd"):
                            line.pop(key, None)
                        line["markdownStart"] = matches[0]["markdownStart"]
                        line["markdownEnd"] = matches[-1]["markdownEnd"]
                        heading_matches = [item for item in matches if "headingLevel" in item]
                        if heading_matches:
                            line["headingLevel"] = heading_matches[0]["headingLevel"]
                        if any(item.get("entryHeading") for item in matches):
                            line["entryHeading"] = True
                        cell_matches = [item for item in matches if item.get("cells")]
                        if cell_matches:
                            line["cells"] = list(cell_matches[0]["cells"])
                    offset += length
            else:
                for order, md_line in enumerate(md_lines):
                    line = {
                        **{key: value for key, value in md_line.items() if key != "_semanticSegments"},
                        "x": 40,
                        "y": 40 + order * 16,
                        "width": 500,
                        "height": 12,
                        "readingOrder": order,
                        "confidence": None,
                    }
                    cells = md_line["cells"]
                    line["items"] = [
                        {"text": cell, "x": 40 + cell_index * 500 / len(cells), "y": line["y"], "width": 500 / len(cells) - 4, "height": 12}
                        for cell_index, cell in enumerate(cells)
                    ] if cells else []
                    lines.append(line)
            region_value = {
                **(deepcopy(source_hint) if geometry_matches else {}),
                **source_region, "lines": lines, "text": "\n".join(line["text"] for line in lines),
                **(
                    {}
                    if geometry_matches
                    else {"x": 40, "y": 40, "width": 500, "height": max(16, len(lines) * 16)}
                ),
            }
            page.regions.append(region_value)
            for line in lines:
                page.items.extend(DocumentTextItem(**{key: item[key] for key in ("text", "x", "y", "width", "height", "confidence", "block", "line") if key in item}) for item in line.get("items", []))
        pages.append(page)
    return pages


def extraction_version_from_markdown(markdown: str) -> str:
    match = re.search(
        r"<!--\s*document-extraction-version:\s*([^>]+?)\s*-->", markdown
    )
    return _clean(match.group(1)) if match else DOCUMENT_EXTRACTION_VERSION


def document_metadata(
    pages: list[DocumentPageLayout],
    source_document_id: str | None = None,
    extraction_version: str = DOCUMENT_EXTRACTION_VERSION,
) -> dict:
    failures = [{"pageNumber": page.page_number, "message": page.error} for page in pages if page.error]
    has_content = any(region.get("text", "").strip() for page in pages for region in page.regions)
    status = "FAILED" if not has_content or len(failures) == len(pages) else "PARTIAL" if failures else "EXTRACTED"
    return {
        "markdownFile": "extracted.md", "extractionVersion": extraction_version,
        "extractionStatus": status, "pageCount": len(pages),
        "textPages": sum(page.extraction_method == "NATIVE" for page in pages),
        "ocrPages": sum(page.extraction_method == "OCR" for page in pages),
        "failedPages": len(failures), "pageErrors": failures,
        "createdAt": datetime.now(timezone.utc).isoformat(),
        **({"sourceDocumentId": source_document_id} if source_document_id else {}),
    }


def candidate_markdown(markdown: str, candidate: dict) -> str:
    fragments = [fragment for fragment in candidate.get("sourceFragments", []) if "markdownStart" in fragment]
    if not fragments:
        return ""
    start = min(fragment["markdownStart"] for fragment in fragments)
    end = max(fragment["markdownEnd"] for fragment in fragments)
    return f"<!-- source-page: {candidate['sourcePageStart']} -->\n\n" + markdown[start:end].strip() + "\n"
