from __future__ import annotations

import re
from dataclasses import dataclass

from tools.pdf_import.anchors import plain
from tools.pdf_import.monsters.anchors import (
    MONSTER_FIELD_ANCHORS,
    is_identity_line,
    matching_section,
    normalized_contains,
)


ACTION_TEXT = re.compile(
    r"(?:\b(?:melee|ranged) (?:weapon|spell) attack\b|"
    r"\b(?:ataque|impacto|hit):?\s*|\b(?:DC|CD)\s*\d+\b)",
    re.IGNORECASE | re.MULTILINE,
)
ABILITY_LABEL = re.compile(r"\b(?:str|dex|con|int|wis|cha|fue|des|sab|car)\b", re.I)
ABILITY_VALUE_ROW = re.compile(
    r"(?:\b\d{1,2}\s*(?:\([+-]?\d+\)|[+-]\d+)\s*){3,}", re.I
)


@dataclass(frozen=True, slots=True)
class ContinuationAssessment:
    confidence: float
    decision: str
    signals: dict[str, bool]
    reason: str


class MonsterBlockContinuationDetector:
    """Conservatively scores an adjacent stat-block continuation."""

    automatic_threshold = 0.72
    review_threshold = 0.50
    max_pages = 6

    @staticmethod
    def _new_statblock(lines: list[dict]) -> bool:
        text = "\n".join(line.get("text", "") for line in lines[:12])
        identity = any(is_identity_line(line.get("text", "")) for line in lines[:6])
        anchors = sum(
            any(normalized_contains(text, anchor) for anchor in MONSTER_FIELD_ANCHORS[field])
            for field in ("armorClass", "hitPoints", "speed")
        )
        return identity and anchors >= 2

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

    @staticmethod
    def _peer_heading(previous: dict, lines: list[dict]) -> bool:
        root_level = previous.get("rootHeadingLevel")
        if not isinstance(root_level, int):
            return False
        first = next((line for line in lines if line.get("text", "").strip()), None)
        if not first or not isinstance(first.get("headingLevel"), int):
            return False
        return first["headingLevel"] <= root_level and matching_section(first["text"]) is None

    def assess(
        self, previous: dict, next_page_number: int, region: dict
    ) -> ContinuationAssessment:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        adjacent = next_page_number == previous.get("sourcePageEnd", 0) + 1
        span = next_page_number - previous.get("sourcePageStart", next_page_number) + 1
        if not lines or not adjacent:
            return ContinuationAssessment(
                0, "NONE", {"adjacentPage": adjacent}, "NOT_ADJACENT"
            )
        if span > self.max_pages:
            return ContinuationAssessment(
                0,
                "LIMIT",
                {"adjacentPage": True, "pageLimitReached": True},
                "PAGE_LIMIT",
            )
        if self._new_statblock(lines):
            return ContinuationAssessment(
                0,
                "NEW_STATBLOCK",
                {"adjacentPage": True, "newStatblock": True},
                "NEW_ENTITY",
            )
        if self._peer_heading(previous, lines):
            return ContinuationAssessment(
                0,
                "BOUNDARY",
                {"adjacentPage": True, "peerHeading": True},
                "PEER_HEADING",
            )

        text = "\n".join(line.get("text", "") for line in lines)
        first_lines = "\n".join(line.get("text", "") for line in lines[:5]).strip()
        previous_text = previous.get("rawText", "")
        missing = previous.get("missingRequiredSignals", [])
        section_start = any(matching_section(line.get("text", "")) for line in lines)
        field_continuation = any(
            any(normalized_contains(text, anchor) for anchor in MONSTER_FIELD_ANCHORS[field])
            for field in (
                "savingThrows",
                "skills",
                "damageVulnerabilities",
                "damageResistances",
                "damageImmunities",
                "conditionImmunities",
                "senses",
                "languages",
                "challengeRating",
                "proficiencyBonus",
            )
        )
        ability_labels = len(ABILITY_LABEL.findall(plain(text))) >= 3
        signals = {
            "adjacentPage": True,
            "sectionStart": section_start,
            "actionText": bool(ACTION_TEXT.search(first_lines)),
            "previousStatblockSection": any(
                matching_section(line) for line in previous_text.splitlines()
            ),
            "spatialContinuity": self._spatially_compatible(previous, region),
            "normalRegion": region.get("role") in ("MAIN", "SECONDARY", "BOXED"),
            "noNewHeader": True,
            "semanticContinuation": bool(ACTION_TEXT.search(text)),
            "fieldContinuation": field_continuation,
            "abilityContinuation": ability_labels or bool(ABILITY_VALUE_ROW.search(text)),
            "priorNeedsCoreSignals": bool(missing),
        }
        # Adjacency plus a compatible content column is enough to flag a
        # possible continuation for Review, but never enough to merge it.
        confidence = 0.36
        confidence += 0.30 if signals["sectionStart"] else 0
        confidence += 0.20 if signals["actionText"] else 0
        confidence += 0.22 if signals["fieldContinuation"] else 0
        confidence += 0.26 if signals["abilityContinuation"] else 0
        confidence += 0.10 if signals["previousStatblockSection"] else 0
        confidence += 0.10 if signals["spatialContinuity"] else 0
        confidence += 0.04 if signals["normalRegion"] else 0
        confidence += 0.04 if signals["semanticContinuation"] else 0
        confidence += (
            0.08
            if signals["priorNeedsCoreSignals"]
            and (signals["fieldContinuation"] or signals["abilityContinuation"])
            else 0
        )
        confidence = round(min(1.0, confidence), 4)
        decision = (
            "MERGE"
            if confidence >= self.automatic_threshold
            else "REVIEW"
            if confidence >= self.review_threshold
            else "NONE"
        )
        return ContinuationAssessment(confidence, decision, signals, "STRUCTURAL_SCORE")
