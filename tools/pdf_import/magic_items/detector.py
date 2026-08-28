from __future__ import annotations

from tools.pdf_import.anchors import MAGIC_ITEM_CATEGORIES, MAGIC_ITEM_RARITIES, plain
from tools.pdf_import.candidate_blocks import candidate_from_lines, merge_candidate
from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.magic_items.continuation import MagicItemBlockContinuationDetector


def _header_signals(value: str) -> dict[str, bool]:
    normalized = plain(value)
    return {
        "category": any(label in normalized for label in MAGIC_ITEM_CATEGORIES),
        "rarity": any(label in normalized for label in MAGIC_ITEM_RARITIES),
    }


class MagicItemBlockDetector:
    """Detects descriptive magic-item entries and rejects tabular name/rarity lists."""

    def __init__(self, continuation_detector: MagicItemBlockContinuationDetector | None = None):
        self.continuation_detector = continuation_detector or MagicItemBlockContinuationDetector()

    def _page_candidates(self, page: DocumentPageLayout) -> list[dict]:
        result: list[dict] = []
        for region in page.regions:
            if region.get("relevance") == "LOW":
                continue
            lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
            headers = [index for index, line in enumerate(lines) if all(_header_signals(line.get("text", "")).values())]
            starts = [max(0, index - 1) for index in headers]
            for position, header_index in enumerate(headers):
                start = starts[position]
                end = starts[position + 1] if position + 1 < len(starts) else len(lines)
                block = lines[start:end]
                description = " ".join(line.get("text", "") for line in lines[header_index + 1 : end]).strip()
                # Tables typically have short rows and no descriptive prose.
                if len(description) < 35 or len(description.split()) < 7:
                    continue
                signals = {**_header_signals(lines[header_index].get("text", "")), "description": True}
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

