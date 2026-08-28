from __future__ import annotations

from dataclasses import dataclass

from tools.pdf_import.anchors import MAGIC_ITEM_CATEGORIES, MAGIC_ITEM_RARITIES, plain


@dataclass(frozen=True, slots=True)
class ContinuationAssessment:
    confidence: float
    decision: str
    signals: dict[str, bool]


class MagicItemBlockContinuationDetector:
    automatic_threshold = 0.75
    review_threshold = 0.55

    @staticmethod
    def _new_item(lines: list[dict]) -> bool:
        for line in lines[:5]:
            value = plain(line.get("text", ""))
            if any(label in value for label in MAGIC_ITEM_CATEGORIES) and any(label in value for label in MAGIC_ITEM_RARITIES):
                return True
        return False

    def assess(self, previous: dict, next_page_number: int, region: dict) -> ContinuationAssessment:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        if not lines or next_page_number != previous.get("sourcePageEnd", 0) + 1:
            return ContinuationAssessment(0, "NONE", {"adjacentPage": False})
        if self._new_item(lines):
            return ContinuationAssessment(0, "NEW_ITEM", {"newItem": True})
        previous_text = previous.get("rawText", "").rstrip()
        unfinished = bool(previous_text) and previous_text[-1] not in ".!?\u201d\""
        prose = len(" ".join(line.get("text", "") for line in lines).split()) >= 8
        spatial = region.get("role") in ("MAIN", "SECONDARY", "BOXED")
        signals = {
            "adjacentPage": True,
            "unfinishedPrevious": unfinished,
            "descriptiveProse": prose,
            "spatialContinuity": spatial,
            "noNewItem": True,
        }
        confidence = 0.35 + (0.36 if unfinished else 0) + (0.12 if prose else 0) + (0.06 if spatial else 0)
        confidence = round(min(1.0, confidence), 4)
        decision = "MERGE" if confidence >= self.automatic_threshold else "REVIEW" if confidence >= self.review_threshold else "NONE"
        return ContinuationAssessment(confidence, decision, signals)

