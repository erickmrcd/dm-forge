from __future__ import annotations

from dataclasses import dataclass

from tools.pdf_import.anchors import FEAT_FIELD_ANCHORS, starts_with_anchor


@dataclass(frozen=True, slots=True)
class ContinuationAssessment:
    confidence: float
    decision: str
    signals: dict[str, bool]


class FeatBlockContinuationDetector:
    automatic_threshold = 0.75
    review_threshold = 0.56

    def assess(self, previous: dict, next_page_number: int, region: dict) -> ContinuationAssessment:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        if not lines or next_page_number != previous.get("sourcePageEnd", 0) + 1:
            return ContinuationAssessment(0, "NONE", {"adjacentPage": False})
        if any(starts_with_anchor(line.get("text", ""), FEAT_FIELD_ANCHORS["prerequisite"]) for line in lines[:5]):
            return ContinuationAssessment(0, "NEW_FEAT", {"newFeat": True})
        first = lines[0].get("text", "").strip()
        if first.isupper() and 1 <= len(first.split()) <= 6 and len(" ".join(line.get("text", "") for line in lines[1:]).split()) >= 10:
            return ContinuationAssessment(0, "NEW_FEAT", {"newFeat": True})
        text = " ".join(line.get("text", "") for line in lines).strip()
        previous_text = previous.get("rawText", "").rstrip()
        unfinished = bool(previous_text) and previous_text[-1] not in '.!?\u201d"'
        prose = len(text.split()) >= 8
        spatial = region.get("role") in ("MAIN", "SECONDARY", "BOXED")
        signals = {"adjacentPage": True, "unfinishedPrevious": unfinished, "descriptiveProse": prose, "spatialContinuity": spatial, "noNewFeat": True}
        confidence = min(1.0, 0.35 + (0.36 if unfinished else 0) + (0.12 if prose else 0) + (0.06 if spatial else 0))
        decision = "MERGE" if confidence >= self.automatic_threshold else "REVIEW" if confidence >= self.review_threshold else "NONE"
        return ContinuationAssessment(round(confidence, 4), decision, signals)
