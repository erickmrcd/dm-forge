from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from tools.pdf_import.monsters.anchors import (
    MONSTER_FIELD_ANCHORS,
    is_identity_line,
    matching_section,
    normalized_prefix_matches,
    split_identity_line,
)


@dataclass(slots=True)
class MonsterNameResult:
    name: str
    confidence: float
    diagnostics: dict[str, Any]


def _looks_like_heading(value: str) -> bool:
    clean = value.strip()
    if not clean or len(clean) > 100 or clean.endswith((".", ";", ":")):
        return False
    letters = "".join(character for character in clean if character.isalpha())
    if not letters:
        return False
    words = clean.split()
    return len(words) <= 10 and (letters == letters.upper() or clean == clean.title())


def _display_name(value: str) -> str:
    clean = re.sub(r"\s+", " ", value).strip()
    letters = "".join(character for character in clean if character.isalpha())
    return clean.title() if letters and letters == letters.upper() else clean


def _is_anchor(value: str) -> bool:
    return any(
        normalized_prefix_matches(value, anchor)
        for anchors in MONSTER_FIELD_ANCHORS.values()
        for anchor in anchors
    ) or matching_section(value) is not None


class MonsterNameDetector:
    """Selects the heading spatially and structurally attached to a statblock."""

    def detect(self, source_fragments: list[dict], raw_text: str) -> MonsterNameResult:
        fragments = [
            fragment
            for fragment in source_fragments
            if str(fragment.get("text", "")).strip()
        ]
        if not fragments:
            fallback = next((line.strip() for line in raw_text.splitlines() if line.strip()), "")
            return MonsterNameResult(
                _display_name(fallback),
                0.35 if fallback else 0.0,
                {"method": "TEXT", "confidence": 0.35 if fallback else 0.0, "candidates": []},
            )

        candidates: list[dict[str, Any]] = []
        for index, fragment in enumerate(fragments):
            text = str(fragment["text"]).strip()
            if (
                embedded_identity
                and embedded_identity[0]
                and (
                    isinstance(fragment.get("headingLevel"), int)
                    or _looks_like_heading(embedded_identity[0])
                )
            ):
                confidence = 0.98 if isinstance(fragment.get("headingLevel"), int) else 0.9
                return MonsterNameResult(
                    _display_name(embedded_identity[0]),
                    confidence,
                    {
                        "method": "MERGED_MARKDOWN_HEADING",
                        "confidence": confidence,
                        "selected": {
                            "text": embedded_identity[0],
                            "x": round(float(fragment.get("x", 0)), 3),
                            "y": round(float(fragment.get("y", 0)), 3),
                        },
                        "candidates": [],
                    },
                )
            semantic_heading = isinstance(fragment.get("headingLevel"), int)
            if (
                _is_anchor(text)
                or is_identity_line(text)
                or (not semantic_heading and not _looks_like_heading(text))
            ):
                continue
            next_identity = next(
                (
                    position
                    for position in range(index + 1, min(len(fragments), index + 4))
                    if is_identity_line(str(fragments[position]["text"]))
                ),
                None,
            )
            following = [str(value["text"]) for value in fragments[index + 1 : index + 9]]
            signals = {
                "classificationBelow": next_identity is not None,
                "armorClassBelow": any(
                    any(normalized_prefix_matches(line, anchor) for anchor in MONSTER_FIELD_ANCHORS["armorClass"])
                    for line in following
                ),
                "hitPointsBelow": any(
                    any(normalized_prefix_matches(line, anchor) for anchor in MONSTER_FIELD_ANCHORS["hitPoints"])
                    for line in following
                ),
                "speedBelow": any(
                    any(normalized_prefix_matches(line, anchor) for anchor in MONSTER_FIELD_ANCHORS["speed"])
                    for line in following
                ),
                "uppercaseHeading": "".join(character for character in text if character.isalpha()).isupper(),
                "headingSemantic": semantic_heading,
            }
            score = 0.08
            score += 0.46 if signals["classificationBelow"] else 0
            score += 0.16 if signals["armorClassBelow"] else 0
            score += 0.12 if signals["hitPointsBelow"] else 0
            score += 0.08 if signals["speedBelow"] else 0
            score += 0.06 if signals["uppercaseHeading"] else 0
            score += 0.08 if signals["headingSemantic"] else 0
            if (
                not signals["classificationBelow"]
                and signals["armorClassBelow"]
                and signals["hitPointsBelow"]
                and signals["speedBelow"]
            ):
                # A damaged/omitted classification does not outweigh a compact
                # heading that governs all three core statblock anchors.
                score += 0.38
            if next_identity == index + 1:
                score += 0.04
            candidates.append(
                {
                    "index": index,
                    "text": text,
                    "x": round(float(fragment.get("x", 0)), 3),
                    "y": round(float(fragment.get("y", 0)), 3),
                    "width": round(float(fragment.get("width", 0)), 3),
                    "height": round(float(fragment.get("height", 0)), 3),
                    "confidence": round(min(0.98, score), 4),
                    "signals": signals,
                }
            )

        if candidates:
            selected = max(candidates, key=lambda value: (value["confidence"], value["index"]))
            return MonsterNameResult(
                _display_name(selected["text"]),
                selected["confidence"],
                {
                    "method": "STATBLOCK_GEOMETRY",
                    "confidence": selected["confidence"],
                    "selected": {
                        key: value for key, value in selected.items() if key not in ("index", "signals")
                    },
                    "candidates": [
                        {
                            key: value
                            for key, value in candidate.items()
                            if key not in ("index", "text")
                        }
                        for candidate in candidates
                    ],
                },
            )

        fallback = next((line.strip() for line in raw_text.splitlines() if line.strip()), "")
        return MonsterNameResult(
            _display_name(fallback),
            0.35 if fallback else 0.0,
            {"method": "TEXT", "confidence": 0.35 if fallback else 0.0, "candidates": []},
        )
