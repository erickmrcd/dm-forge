from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


SECTION_START = re.compile(
    r"^(?:actions|bonus actions|reactions|legendary actions|lair actions|regional effects|"
    r"acciones|acciones adicionales|reacciones|acciones legendarias|acciones de guarida|"
    r"efectos regionales)\b",
    re.IGNORECASE,
)
ACTION_TEXT = re.compile(
    r"(?:^[^.!?]{2,80}\.\s+|\b(?:melee|ranged) (?:weapon|spell) attack\b|\bhit:\s*|\bDC\s*\d+\b)",
    re.IGNORECASE,
)
IDENTITY = re.compile(
    r"^(?:tiny|small|medium|large|huge|gargantuan|diminut[oa]|pequen[oa]|median[oa]|"
    r"grande|enorme|gigantesc[oa])\b",
    re.IGNORECASE,
)


def _plain(value: str) -> str:
    return "".join(
        character
        for character in unicodedata.normalize("NFKD", value.lower())
        if not unicodedata.combining(character)
    )


@dataclass(frozen=True, slots=True)
class ContinuationAssessment:
    confidence: float
    decision: str
    signals: dict[str, bool]


class MonsterBlockContinuationDetector:
    """Scores cross-page continuity without interpreting monster fields."""

    automatic_threshold = 0.74
    review_threshold = 0.55

    @staticmethod
    def _new_statblock(lines: list[dict]) -> bool:
        text = "\n".join(line.get("text", "") for line in lines)
        plain = _plain(text)
        identity = any(IDENTITY.search(_plain(line.get("text", "")).strip()) for line in lines[:5])
        anchors = sum(
            marker in plain
            for marker in ("armor class", "hit points", "speed", "challenge")
        ) + sum(marker in plain for marker in ("clase de armadura", "puntos de golpe", "velocidad", "desafio"))
        return identity and anchors >= 3

    @staticmethod
    def _spatially_compatible(previous: dict, region: dict) -> bool:
        previous_region = previous.get("region", {})
        left = max(float(previous_region.get("x", 0)), float(region.get("x", 0)))
        right = min(
            float(previous_region.get("x", 0)) + float(previous_region.get("width", 0)),
            float(region.get("x", 0)) + float(region.get("width", 0)),
        )
        denominator = max(
            1.0,
            min(float(previous_region.get("width", 0)), float(region.get("width", 0))),
        )
        return max(0.0, right - left) / denominator >= 0.45

    def assess(self, previous: dict, next_page_number: int, region: dict) -> ContinuationAssessment:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        if not lines or next_page_number != previous.get("sourcePageEnd", 0) + 1:
            return ContinuationAssessment(0, "NONE", {"adjacentPage": False})
        if self._new_statblock(lines):
            return ContinuationAssessment(0, "NEW_STATBLOCK", {"newStatblock": True})

        text = "\n".join(line.get("text", "") for line in lines)
        first_lines = "\n".join(line.get("text", "") for line in lines[:4]).strip()
        previous_text = previous.get("rawText", "")
        signals = {
            "adjacentPage": True,
            "sectionStart": bool(SECTION_START.search(_plain(first_lines))),
            "actionText": bool(ACTION_TEXT.search(first_lines)),
            "previousStatblockSection": bool(
                re.search(
                    r"\b(?:actions|traits|reactions|legendary actions|acciones|reacciones)\b",
                    _plain(previous_text),
                )
            ),
            "spatialContinuity": self._spatially_compatible(previous, region),
            "normalRegion": region.get("role") in ("MAIN", "SECONDARY", "BOXED"),
            "noNewHeader": not self._new_statblock(lines),
            "semanticContinuation": bool(ACTION_TEXT.search(text)),
        }
        confidence = 0.18 + 0.18
        confidence += 0.34 if signals["sectionStart"] else 0.18 if signals["actionText"] else 0
        confidence += 0.10 if signals["previousStatblockSection"] else 0
        confidence += 0.12 if signals["spatialContinuity"] else 0
        confidence += 0.04 if signals["normalRegion"] else 0
        confidence += 0.04 if signals["semanticContinuation"] else 0
        confidence = round(min(1.0, confidence), 4)
        decision = (
            "MERGE"
            if confidence >= self.automatic_threshold
            else "REVIEW"
            if confidence >= self.review_threshold
            else "NONE"
        )
        return ContinuationAssessment(confidence, decision, signals)
