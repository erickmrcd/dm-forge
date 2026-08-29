from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from statistics import median
from typing import Any

from tools.pdf_import.anchors import plain
from tools.pdf_import.monsters.anchors import (
    ABILITY_FIELDS,
    ABILITY_SEQUENCES,
    MONSTER_ABILITY_LABELS,
)


MINUS_SIGNS = "−–—"
SIGNED_NUMBER = rf"[+\-{MINUS_SIGNS}]\s*\d{{1,2}}"
COMBINED_VALUE = re.compile(
    rf"^\s*(\d{{1,3}})[\s_]*\(\s*([+\-{MINUS_SIGNS}]?\s*\d{{1,2}})\s*\)\s*$"
)
SCORE_VALUE = re.compile(r"^\s*(\d{1,3})\s*$")
MODIFIER_VALUE = re.compile(rf"^\s*(?:\(\s*)?({SIGNED_NUMBER})(?:\s*\))?\s*$")
PAREN_MODIFIER_VALUE = re.compile(rf"^\s*\(\s*([+\-{MINUS_SIGNS}]?\s*\d{{1,2}})\s*\)\s*$")
TEXT_NUMBER_TOKEN = re.compile(
    rf"\d{{1,3}}[\s_]*\(\s*[+\-{MINUS_SIGNS}]?\s*\d{{1,2}}\s*\)"
    rf"|\(\s*[+\-{MINUS_SIGNS}]?\s*\d{{1,2}}\s*\)"
    rf"|[+\-{MINUS_SIGNS}]\s*\d{{1,2}}"
    r"|\b\d{1,3}\b"
)


def _signed_integer(value: str) -> int:
    normalized = value.translate(str.maketrans({character: "-" for character in MINUS_SIGNS}))
    return int(normalized.replace(" ", ""))


def expected_modifier(score: int) -> int:
    return math.floor((score - 10) / 2)


@dataclass(slots=True)
class ValueParts:
    score: int | None = None
    modifier: int | None = None


@dataclass(slots=True)
class AbilityGridResult:
    scores: dict[str, int | None] = field(
        default_factory=lambda: {field: None for field in ABILITY_FIELDS}
    )
    modifiers: dict[str, int | None] = field(
        default_factory=lambda: {field: None for field in ABILITY_FIELDS}
    )
    method: str = "NONE"
    language: str | None = None
    confidence: float = 0.0
    warnings: list[dict[str, str]] = field(default_factory=list)
    diagnostics: dict[str, Any] = field(default_factory=dict)


def _parts(value: str) -> ValueParts:
    normalized = value.strip()
    combined = COMBINED_VALUE.fullmatch(normalized)
    if combined:
        return ValueParts(int(combined.group(1)), _signed_integer(combined.group(2)))
    modifier = MODIFIER_VALUE.fullmatch(normalized)
    if modifier:
        return ValueParts(modifier=_signed_integer(modifier.group(1)))
    parenthesized = PAREN_MODIFIER_VALUE.fullmatch(normalized)
    if parenthesized:
        return ValueParts(modifier=_signed_integer(parenthesized.group(1)))
    score = SCORE_VALUE.fullmatch(normalized)
    return ValueParts(score=int(score.group(1))) if score else ValueParts()


def _is_upper_label(value: str) -> bool:
    letters = "".join(character for character in value if character.isalpha())
    return bool(letters) and letters == letters.upper()


def _atomic_items(source_fragments: list[dict]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for fragment in source_fragments:
        raw_items = fragment.get("items") or [fragment]
        for raw in raw_items:
            text = str(raw.get("text", "")).strip()
            if not text:
                continue
            matches = list(re.finditer(r"\S+", text))
            width = float(raw.get("width", 0))
            for match in matches:
                # Native extraction is already word-level. Proportional splitting
                # only supports OCR/test items that contain a complete visual row.
                x = float(raw.get("x", 0)) + width * match.start() / max(1, len(text))
                token_width = width * (match.end() - match.start()) / max(1, len(text))
                result.append(
                    {
                        "text": match.group(0),
                        "x": x,
                        "y": float(raw.get("y", 0)),
                        "width": token_width,
                        "height": float(raw.get("height", 0)),
                        "pageNumber": int(fragment.get("pageNumber", 1)),
                    }
                )
    return result


def _center_x(item: dict[str, Any]) -> float:
    return float(item["x"]) + float(item["width"]) / 2


def _center_y(item: dict[str, Any]) -> float:
    return float(item["y"]) + float(item["height"]) / 2


def _rows(items: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    if not items:
        return []
    typical_height = median(max(1.0, float(item["height"])) for item in items)
    tolerance = max(3.0, typical_height * 0.65)
    rows: list[list[dict[str, Any]]] = []
    for item in sorted(items, key=lambda value: (value["pageNumber"], _center_y(value), value["x"])):
        matching = next(
            (
                row
                for row in reversed(rows[-12:])
                if row[0]["pageNumber"] == item["pageNumber"]
                and abs(median(_center_y(value) for value in row) - _center_y(item)) <= tolerance
            ),
            None,
        )
        if matching is None:
            rows.append([item])
        else:
            matching.append(item)
    return rows


def _header_tokens(row: list[dict[str, Any]]) -> list[dict[str, Any]]:
    ordered = sorted(row, key=_center_x)
    tokens: list[dict[str, Any]] = []
    index = 0
    while index < len(ordered):
        item = ordered[index]
        label = plain(item["text"]).strip(".,:;()")
        if label in {entry for sequence in ABILITY_SEQUENCES.values() for entry in sequence} and _is_upper_label(item["text"]):
            tokens.append({**item, "label": label})
            index += 1
            continue
        if index + 1 < len(ordered):
            following = ordered[index + 1]
            combined = plain(item["text"] + following["text"]).strip(".,:;()")
            gap = float(following["x"]) - (float(item["x"]) + float(item["width"]))
            if (
                combined in {entry for sequence in ABILITY_SEQUENCES.values() for entry in sequence}
                and _is_upper_label(item["text"] + following["text"])
                and gap <= max(10.0, median((item["height"], following["height"])) * 1.3)
            ):
                tokens.append(
                    {
                        "text": item["text"] + following["text"],
                        "label": combined,
                        "x": item["x"],
                        "y": min(item["y"], following["y"]),
                        "width": float(following["x"]) + float(following["width"]) - float(item["x"]),
                        "height": max(
                            float(item["y"]) + float(item["height"]),
                            float(following["y"]) + float(following["height"]),
                        )
                        - min(float(item["y"]), float(following["y"])),
                        "pageNumber": item["pageNumber"],
                    }
                )
                index += 2
                continue
        index += 1
    return tokens


def _find_header(items: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]] | None:
    for row in _rows(items):
        candidates = _header_tokens(row)
        for language, sequence in ABILITY_SEQUENCES.items():
            selected: list[dict[str, Any]] = []
            last_x = float("-inf")
            for label in sequence:
                match = next(
                    (
                        candidate
                        for candidate in candidates
                        if candidate["label"] == label and _center_x(candidate) > last_x
                    ),
                    None,
                )
                if match is None:
                    break
                selected.append(match)
                last_x = _center_x(match)
            if len(selected) != len(ABILITY_FIELDS):
                continue
            span = _center_x(selected[-1]) - _center_x(selected[0])
            typical_height = median(max(1.0, float(item["height"])) for item in selected)
            if span >= typical_height * 8:
                return language, selected
    return None


def _column_for(item: dict[str, Any], headers: list[dict[str, Any]]) -> int | None:
    centers = [_center_x(header) for header in headers]
    value = _center_x(item)
    boundaries = [float("-inf"), *[(left + right) / 2 for left, right in zip(centers, centers[1:])], float("inf")]
    for index in range(len(centers)):
        if boundaries[index] <= value < boundaries[index + 1]:
            nearest_gap = min(
                centers[index] - centers[index - 1] if index else float("inf"),
                centers[index + 1] - centers[index] if index + 1 < len(centers) else float("inf"),
            )
            edge_tolerance = nearest_gap * 0.58 if math.isfinite(nearest_gap) else 35.0
            return index if abs(value - centers[index]) <= max(18.0, edge_tolerance) else None
    return None


def _geometry_result(source_fragments: list[dict]) -> AbilityGridResult | None:
    items = _atomic_items(source_fragments)
    found = _find_header(items)
    if not found:
        return None
    language, headers = found
    header_page = headers[0]["pageNumber"]
    header_bottom = max(float(item["y"]) + float(item["height"]) for item in headers)
    typical_height = median(max(1.0, float(item["height"])) for item in headers)
    numeric: list[dict[str, Any]] = []
    suspicious_modifier_columns: set[int] = set()
    for item in items:
        if item["pageNumber"] != header_page or float(item["y"]) < header_bottom - 1.5:
            continue
        if float(item["y"]) > header_bottom + max(90.0, typical_height * 8):
            continue
        parts = _parts(item["text"])
        column = _column_for(item, headers)
        if column is not None and re.fullmatch(
            rf"\s*\(\s*[+\-{MINUS_SIGNS}]?\s*[Oo]\s*\)\s*", item["text"]
        ):
            suspicious_modifier_columns.add(column)
        if parts.score is None and parts.modifier is None:
            continue
        if column is not None:
            numeric.append({**item, "parts": parts, "column": column})

    scores: dict[str, int | None] = {field: None for field in ABILITY_FIELDS}
    modifiers: dict[str, int | None] = {field: None for field in ABILITY_FIELDS}
    score_items: dict[str, dict[str, Any]] = {}
    modifier_items: dict[str, dict[str, Any]] = {}
    for item in sorted(numeric, key=lambda value: (_center_y(value), value["column"], value["x"])):
        field = ABILITY_FIELDS[item["column"]]
        parts: ValueParts = item["parts"]
        if parts.score is not None and scores[field] is None:
            scores[field] = parts.score
            score_items[field] = item
        if parts.modifier is not None and modifiers[field] is None:
            modifiers[field] = parts.modifier
            modifier_items[field] = item

    score_count = sum(value is not None for value in scores.values())
    if score_count < 4:
        return None
    modifier_count = sum(value is not None for value in modifiers.values())
    warnings: list[dict[str, str]] = []
    for column in sorted(suspicious_modifier_columns):
        field = ABILITY_FIELDS[column]
        warnings.append(
            {
                "severity": "WARNING",
                "field": field,
                "code": "SUSPECT_ABILITY_MODIFIER_TOKEN",
                "message": f"{field} has an O-shaped modifier digit. It was not converted to 0 automatically.",
            }
        )
    matches = 0
    for field in ABILITY_FIELDS:
        score = scores[field]
        modifier = modifiers[field]
        if score is not None and not 1 <= score <= 30:
            warnings.append(
                {
                    "severity": "WARNING",
                    "field": field,
                    "code": "ABILITY_OUT_OF_RANGE",
                    "message": f"{field} is outside the expected 1-30 range ({score}); it was preserved for review.",
                }
            )
        if score is not None and modifier is not None:
            if modifier == expected_modifier(score):
                matches += 1
            else:
                warnings.append(
                    {
                        "severity": "WARNING",
                        "field": field,
                        "code": "ABILITY_MODIFIER_MISMATCH",
                        "message": f"{field} score {score} has modifier {modifier:+d}; expected {expected_modifier(score):+d}. The score was not changed.",
                    }
                )

    confidence = 0.25 + score_count / 6 * 0.55
    if modifier_count:
        confidence += modifier_count / 6 * 0.10 + matches / 6 * 0.10
    diagnostics = {
        "method": "GEOMETRY",
        "language": language,
        "confidence": round(min(1.0, confidence), 4),
        "headers": [
            {
                "field": field,
                "label": header["text"],
                "x": round(float(header["x"]), 3),
                "y": round(float(header["y"]), 3),
                "width": round(float(header["width"]), 3),
                "height": round(float(header["height"]), 3),
            }
            for field, header in zip(ABILITY_FIELDS, headers)
        ],
        "values": {
            field: {
                "score": scores[field],
                "modifier": modifiers[field],
                "scoreX": round(float(score_items[field]["x"]), 3) if field in score_items else None,
                "scoreY": round(float(score_items[field]["y"]), 3) if field in score_items else None,
                "modifierX": round(float(modifier_items[field]["x"]), 3) if field in modifier_items else None,
                "modifierY": round(float(modifier_items[field]["y"]), 3) if field in modifier_items else None,
            }
            for field in ABILITY_FIELDS
        },
    }
    return AbilityGridResult(
        scores=scores,
        modifiers=modifiers,
        method="GEOMETRY",
        language=language,
        confidence=round(min(1.0, confidence), 4),
        warnings=warnings,
        diagnostics=diagnostics,
    )


def _text_parts(value: str) -> list[ValueParts]:
    return [_parts(match.group(0)) for match in TEXT_NUMBER_TOKEN.finditer(value)]


def _text_result(raw_text: str) -> AbilityGridResult:
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
    for header_index, line in enumerate(lines):
        normalized = plain(line)
        for language, sequence in ABILITY_SEQUENCES.items():
            labels = re.findall(r"\b(?:str|fue|dex|des|con|int|wis|sab|cha|car)\b", normalized)
            if labels != list(sequence):
                continue
            following = lines[header_index + 1 : header_index + 4]
            scores: list[int] = []
            modifiers: list[int] = []
            for value_line in following:
                for parts in _text_parts(value_line):
                    if parts.score is not None:
                        scores.append(parts.score)
                    if parts.modifier is not None:
                        modifiers.append(parts.modifier)
                if len(scores) >= 6 and (len(modifiers) >= 6 or len(following) == 1):
                    break
            if len(scores) >= 6:
                result = AbilityGridResult(method="TEXT", language=language, confidence=0.78)
                for field, score in zip(ABILITY_FIELDS, scores[:6]):
                    result.scores[field] = score
                for field, modifier in zip(ABILITY_FIELDS, modifiers[:6]):
                    result.modifiers[field] = modifier
                result.confidence += min(0.16, len(modifiers[:6]) / 6 * 0.08)
                valid_modifiers = 0
                for field in ABILITY_FIELDS:
                    score = result.scores[field]
                    modifier = result.modifiers[field]
                    if score is not None and not 1 <= score <= 30:
                        result.warnings.append(
                            {
                                "severity": "WARNING",
                                "field": field,
                                "code": "ABILITY_OUT_OF_RANGE",
                                "message": f"{field} is outside the expected 1-30 range ({score}); it was preserved for review.",
                            }
                        )
                    if score is not None and modifier is not None:
                        if modifier == expected_modifier(score):
                            valid_modifiers += 1
                        else:
                            result.warnings.append(
                                {
                                    "severity": "WARNING",
                                    "field": field,
                                    "code": "ABILITY_MODIFIER_MISMATCH",
                                    "message": f"{field} score {score} has modifier {modifier:+d}; expected {expected_modifier(score):+d}. The score was not changed.",
                                }
                            )
                result.confidence = round(min(0.94, result.confidence + valid_modifiers / 6 * 0.08), 4)
                result.diagnostics = {
                    "method": "TEXT",
                    "language": language,
                    "confidence": result.confidence,
                    "headers": [],
                    "values": {
                        field: {"score": result.scores[field], "modifier": result.modifiers[field]}
                        for field in ABILITY_FIELDS
                    },
                }
                return result

    # Legacy compact format: STR 16 DEX 14 ... or OCR-collapsed CHA7.
    result = AbilityGridResult(method="LABELED", confidence=0.0)
    normalized_text = plain(raw_text)
    valid_modifiers = 0
    for field, aliases in MONSTER_ABILITY_LABELS.items():
        labels = "|".join(aliases)
        match = re.search(
            rf"\b(?:{labels})\s*(\d{{1,3}})\b"
            rf"(?:[\s_]*\(\s*([+\-{MINUS_SIGNS}]?\s*\d{{1,2}})\s*\))?",
            normalized_text,
            re.IGNORECASE,
        )
        if match:
            result.scores[field] = int(match.group(1))
            if match.group(2) is not None:
                result.modifiers[field] = _signed_integer(match.group(2))
    detected = sum(value is not None for value in result.scores.values())
    if detected:
        result.confidence = round(detected / 6 * 0.68, 4)
        for field in ABILITY_FIELDS:
            score = result.scores[field]
            modifier = result.modifiers[field]
            if score is not None and not 1 <= score <= 30:
                result.warnings.append(
                    {
                        "severity": "WARNING",
                        "field": field,
                        "code": "ABILITY_OUT_OF_RANGE",
                        "message": f"{field} is outside the expected 1-30 range ({score}); it was preserved for review.",
                    }
                )
            if score is not None and modifier is not None:
                if modifier == expected_modifier(score):
                    valid_modifiers += 1
                else:
                    result.warnings.append(
                        {
                            "severity": "WARNING",
                            "field": field,
                            "code": "ABILITY_MODIFIER_MISMATCH",
                            "message": f"{field} score {score} has modifier {modifier:+d}; expected {expected_modifier(score):+d}. The score was not changed.",
                        }
                    )
        result.confidence = round(
            min(0.86, result.confidence + valid_modifiers / 6 * 0.12), 4
        )
        result.diagnostics = {
            "method": "LABELED",
            "language": None,
            "confidence": result.confidence,
            "headers": [],
            "values": {
                field: {"score": result.scores[field], "modifier": result.modifiers[field]}
                for field in ABILITY_FIELDS
            },
        }
    return result


class AbilityScoreGridParser:
    """Reconstructs a six-column ability table, preferring layout geometry."""

    def parse(self, source_fragments: list[dict], raw_text: str) -> AbilityGridResult:
        geometric = _geometry_result(source_fragments)
        if geometric and all(value is not None for value in geometric.scores.values()):
            return geometric
        textual = _text_result(raw_text)
        if all(value is not None for value in textual.scores.values()):
            return textual
        return geometric or textual
