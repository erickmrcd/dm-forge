from __future__ import annotations

from tools.pdf_import.anchors import SPELL_FIELD_ANCHORS, starts_with_anchor
from tools.pdf_import.candidate_blocks import candidate_from_lines, merge_candidate
from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.spells.continuation import SpellBlockContinuationDetector


class SpellBlockDetector:
    """Detects complete spell entries from normalized document layout."""

    def __init__(self, continuation_detector: SpellBlockContinuationDetector | None = None):
        self.continuation_detector = continuation_detector or SpellBlockContinuationDetector()

    @staticmethod
    def _signals(lines: list[dict]) -> dict[str, bool]:
        return {
            field: any(starts_with_anchor(line.get("text", ""), SPELL_FIELD_ANCHORS[field]) for line in lines)
            for field in ("castingTime", "range", "components", "duration")
        }

    def _ranges(self, lines: list[dict]) -> list[tuple[int, int]]:
        casting_indices = [
            index
            for index, line in enumerate(lines)
            if starts_with_anchor(line.get("text", ""), SPELL_FIELD_ANCHORS["castingTime"])
        ]
        starts = sorted({max(0, index - 2) for index in casting_indices})
        return [
            (start, starts[position + 1]) if position + 1 < len(starts) else (start, len(lines))
            for position, start in enumerate(starts)
        ]

    def _page_candidates(self, page: DocumentPageLayout) -> list[dict]:
        result: list[dict] = []
        for region in page.regions:
            if region.get("relevance") == "LOW":
                continue
            lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
            for start, end in self._ranges(lines):
                block = lines[start:end]
                signals = self._signals(block)
                # Four independent field anchors intentionally reject spell lists and indexes.
                if not all(signals.values()) or len(block) < 7:
                    continue
                result.append(candidate_from_lines(page, block, region, signals))
        return result

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        for page in sorted(pages, key=lambda value: value.page_number):
            page_candidates = self._page_candidates(page)
            if page_candidates:
                candidates.extend(page_candidates)
                continue
            previous = next((item for item in reversed(candidates) if item["sourcePageEnd"] == page.page_number - 1), None)
            if previous is None:
                continue
            assessments = [
                (self.continuation_detector.assess(previous, page.page_number, region), region)
                for region in page.regions
                if region.get("relevance") != "LOW"
            ]
            if not assessments:
                continue
            assessment, region = max(assessments, key=lambda item: item[0].confidence)
            if assessment.decision == "MERGE":
                merge_candidate(previous, page, region, assessment.confidence)
            elif assessment.decision == "REVIEW":
                previous["forceReview"] = True
                previous["possibleContinuation"] = {
                    "pageNumber": page.page_number,
                    "confidence": assessment.confidence,
                    "signals": assessment.signals,
                }
        return candidates

