from __future__ import annotations

from dataclasses import dataclass

from tools.pdf_import.anchors import SPELL_FIELD_ANCHORS, plain, starts_with_anchor


@dataclass(frozen=True, slots=True)
class ContinuationAssessment:
    confidence: float
    decision: str
    signals: dict[str, bool]


class SpellBlockContinuationDetector:
    automatic_threshold = 0.65
    review_threshold = 0.56

    @staticmethod
    def _new_spell(lines: list[dict]) -> bool:
        text = "\n".join(line.get("text", "") for line in lines[:10])
        anchors = sum(
            any(starts_with_anchor(line.get("text", ""), values) for line in lines[:10])
            for values in (
                SPELL_FIELD_ANCHORS["castingTime"],
                SPELL_FIELD_ANCHORS["range"],
                SPELL_FIELD_ANCHORS["components"],
                SPELL_FIELD_ANCHORS["duration"],
            )
        )
        return anchors >= 3 and len(text.strip()) > 20

    def assess(self, previous: dict, next_page_number: int, region: dict) -> ContinuationAssessment:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        if not lines or next_page_number != previous.get("sourcePageEnd", 0) + 1:
            return ContinuationAssessment(0, "NONE", {"adjacentPage": False})
        if self._new_spell(lines):
            return ContinuationAssessment(0, "NEW_SPELL", {"newSpell": True})
        first = plain(lines[0].get("text", "")).strip()
        previous_text = previous.get("rawText", "").rstrip()
        higher_levels = any(first.startswith(anchor) for anchor in SPELL_FIELD_ANCHORS["higherLevels"])
        unfinished = bool(previous_text) and previous_text[-1] not in ".!?\u201d\""
        prose = len(" ".join(line.get("text", "") for line in lines).split()) >= 6
        spatial = region.get("role") in ("MAIN", "SECONDARY", "BOXED")
        signals = {
            "adjacentPage": True,
            "higherLevels": higher_levels,
            "unfinishedPrevious": unfinished,
            "descriptiveProse": prose,
            "spatialContinuity": spatial,
            "noNewSpell": True,
        }
        confidence = 0.28 + (0.38 if higher_levels else 0) + (0.25 if unfinished else 0)
        confidence += 0.08 if prose else 0
        confidence += 0.05 if spatial else 0
        confidence = round(min(1.0, confidence), 4)
        decision = "MERGE" if confidence >= self.automatic_threshold else "REVIEW" if confidence >= self.review_threshold else "NONE"
        return ContinuationAssessment(confidence, decision, signals)
