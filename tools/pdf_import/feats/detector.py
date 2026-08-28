from __future__ import annotations

from tools.pdf_import.anchors import FEAT_FIELD_ANCHORS, plain, starts_with_anchor
from tools.pdf_import.candidate_blocks import candidate_from_lines, merge_candidate
from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.feats.continuation import FeatBlockContinuationDetector


class FeatBlockDetector:
    """Find complete feat entries while rejecting index and table rows."""

    def __init__(self, continuation_detector: FeatBlockContinuationDetector | None = None):
        self.continuation_detector = continuation_detector or FeatBlockContinuationDetector()

    def _page_candidates(self, page: DocumentPageLayout) -> list[dict]:
        result: list[dict] = []
        for region in page.regions:
            if region.get("relevance") == "LOW":
                continue
            lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
            prerequisites = [
                index for index, line in enumerate(lines)
                if starts_with_anchor(line.get("text", ""), FEAT_FIELD_ANCHORS["prerequisite"])
            ]
            starts = [max(0, index - 1) for index in prerequisites]
            used_starts: set[int] = set()
            for position, prerequisite_index in enumerate(prerequisites):
                start = starts[position]
                end = starts[position + 1] if position + 1 < len(starts) else len(lines)
                block = lines[start:end]
                description = " ".join(line.get("text", "") for line in lines[prerequisite_index + 1 : end]).strip()
                if len(description.split()) < 7 or len(description) < 35:
                    continue
                used_starts.add(start)
                result.append(candidate_from_lines(page, block, region, {"name": True, "prerequisite": True, "description": True}))
            heights = [float(line.get("height", 0)) for line in lines if float(line.get("height", 0)) > 0]
            median_height = sorted(heights)[len(heights) // 2] if heights else 0

            def heading(index: int) -> bool:
                value = lines[index].get("text", "").strip()
                words = value.split()
                if not 1 <= len(words) <= 6 or plain(value) in {"feat", "feats", "dotes", "dote", "name", "nombre"}:
                    return False
                emphasized = value.isupper() or (
                    value.istitle() and float(lines[index].get("height", 0)) >= median_height * 1.05
                )
                return emphasized and not starts_with_anchor(value, FEAT_FIELD_ANCHORS["prerequisite"])

            headings = [index for index in range(len(lines)) if heading(index)]
            for position, start in enumerate(headings):
                if start in used_starts or (start + 1 in prerequisites):
                    continue
                end = headings[position + 1] if position + 1 < len(headings) else len(lines)
                block = lines[start:end]
                description = " ".join(line.get("text", "") for line in block[1:]).strip()
                if len(description.split()) < 12 or len(description) < 60:
                    continue
                result.append(candidate_from_lines(page, block, region, {"name": True, "prerequisite": False, "description": True}))
        return result

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        for page in sorted(pages, key=lambda value: value.page_number):
            found = self._page_candidates(page)
            if found:
                candidates.extend(found)
                continue
            previous = next((item for item in reversed(candidates) if item["sourcePageEnd"] == page.page_number - 1), None)
            if previous is None:
                continue
            assessments = [
                (self.continuation_detector.assess(previous, page.page_number, region), region)
                for region in page.regions if region.get("relevance") != "LOW"
            ]
            if not assessments:
                continue
            assessment, region = max(assessments, key=lambda item: item[0].confidence)
            if assessment.decision == "MERGE":
                merge_candidate(previous, page, region, assessment.confidence)
            elif assessment.decision == "REVIEW":
                previous["forceReview"] = True
                previous["possibleContinuation"] = {"pageNumber": page.page_number, "confidence": assessment.confidence, "signals": assessment.signals}
        return candidates
