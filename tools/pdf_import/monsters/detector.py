from __future__ import annotations

import re
import unicodedata

from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.monsters.continuation import MonsterBlockContinuationDetector


def _plain(value: str) -> str:
    return "".join(
        character
        for character in unicodedata.normalize("NFKD", value.lower())
        if not unicodedata.combining(character)
    )


IDENTITY_PATTERN = re.compile(
    r"^(tiny|small|medium|large|huge|gargantuan|diminut[oa]|pequen[oa]|median[oa]|grande|enorme|gigantesc[oa])\b",
    re.IGNORECASE,
)


def _fragments(page_number: int, lines: list[dict], region: dict) -> list[dict]:
    return [
        {
            "pageNumber": page_number,
            "text": line["text"].strip(),
            "x": line.get("x", 0),
            "y": line.get("y", 0),
            "width": line.get("width", 0),
            "height": line.get("height", 0),
            "readingOrder": line.get("readingOrder", index),
            "regionRole": region.get("role", "MAIN"),
            "relevance": line.get("relevance", region.get("relevance", "NORMAL")),
        }
        for index, line in enumerate(lines)
        if line.get("text", "").strip()
    ]


class MonsterBlockDetector:
    """Finds likely 5e statblock regions without interpreting individual fields."""

    def __init__(self, continuation_detector: MonsterBlockContinuationDetector | None = None):
        self.continuation_detector = continuation_detector or MonsterBlockContinuationDetector()

    def _signals(self, text: str) -> dict[str, bool]:
        value = _plain(text)
        return {
            "armorClass": bool(re.search(r"\b(armor class|clase de armadura)\b", value)),
            "hitPoints": bool(re.search(r"\b(hit points|puntos de golpe)\b", value)),
            "speed": bool(re.search(r"\b(speed|velocidad)\b", value)),
            "abilities": sum(
                bool(re.search(rf"\b{label}\b", value))
                for label in ("str|fue", "dex|des", "con", "int", "wis|sab", "cha|car")
            )
            >= 5,
            "challenge": bool(re.search(r"\b(challenge|desafio)\b", value)),
        }

    def _candidate_ranges(self, lines: list[dict]) -> list[tuple[int, int]]:
        starts: list[int] = []
        for index in range(1, len(lines)):
            if IDENTITY_PATTERN.search(_plain(lines[index]["text"]).strip()):
                starts.append(index - 1)
        starts = sorted(set(starts))
        if not starts and sum(self._signals("\n".join(line["text"] for line in lines)).values()) >= 4:
            starts = [0]
        return [
            (start, starts[position + 1] if position + 1 < len(starts) else len(lines))
            for position, start in enumerate(starts)
        ]

    def _page_candidates(self, page: DocumentPageLayout) -> list[dict]:
        candidates: list[dict] = []
        for region in page.regions:
            if region.get("relevance") == "LOW":
                continue
            lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
            for start, end in self._candidate_ranges(lines):
                block_lines = lines[start:end]
                raw_text = "\n".join(
                    line["text"].strip() for line in block_lines if line["text"].strip()
                )
                signals = self._signals(raw_text)
                score = sum(signals.values()) / len(signals)
                if sum(signals.values()) < 4:
                    continue
                confidences = [
                    line["confidence"]
                    for line in block_lines
                    if isinstance(line.get("confidence"), (int, float))
                ]
                candidates.append(
                    {
                        "sourcePageStart": page.page_number,
                        "sourcePageEnd": page.page_number,
                        "extractionMethod": page.extraction_method,
                        "rawText": raw_text,
                        "sourceFragments": _fragments(page.page_number, block_lines, region),
                        "detectionConfidence": round(score, 4),
                        "ocrConfidence": round(sum(confidences) / len(confidences), 4)
                        if confidences
                        else None,
                        "signals": signals,
                        "region": {
                            "x": region.get("x", 0),
                            "y": region.get("y", 0),
                            "width": region.get("width", 0),
                            "height": region.get("height", 0),
                        },
                        "layoutAmbiguous": bool(region.get("ambiguous")),
                        "forceReview": bool(region.get("ambiguous")),
                        "continuationConfidence": None,
                        "possibleContinuation": None,
                    }
                )
        return candidates

    @staticmethod
    def _merge(candidate: dict, page: DocumentPageLayout, region: dict, confidence: float) -> None:
        lines = [line for line in region.get("lines", []) if line.get("relevance") != "LOW"]
        fragments = _fragments(page.page_number, lines, region)
        candidate["sourceFragments"].extend(fragments)
        candidate["rawText"] += "\n" + "\n".join(fragment["text"] for fragment in fragments)
        candidate["sourcePageEnd"] = page.page_number
        if candidate["extractionMethod"] != page.extraction_method:
            candidate["extractionMethod"] = "HYBRID"
        previous_confidence = candidate.get("continuationConfidence")
        candidate["continuationConfidence"] = (
            min(previous_confidence, confidence) if previous_confidence is not None else confidence
        )
        page_confidences = [
            line["confidence"]
            for line in lines
            if isinstance(line.get("confidence"), (int, float))
        ]
        if page_confidences:
            page_average = sum(page_confidences) / len(page_confidences)
            current = candidate.get("ocrConfidence")
            candidate["ocrConfidence"] = round(
                (current + page_average) / 2 if current is not None else page_average,
                4,
            )

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        for page in sorted(pages, key=lambda value: value.page_number):
            page_candidates = self._page_candidates(page)
            if page_candidates:
                candidates.extend(page_candidates)
                continue

            previous = next(
                (
                    candidate
                    for candidate in reversed(candidates)
                    if candidate["sourcePageEnd"] == page.page_number - 1
                ),
                None,
            )
            if previous is None:
                continue
            assessments = []
            for region in page.regions:
                if region.get("relevance") == "LOW":
                    continue
                assessment = self.continuation_detector.assess(previous, page.page_number, region)
                assessments.append((assessment, region))
            if not assessments:
                continue
            assessment, region = max(assessments, key=lambda value: value[0].confidence)
            if assessment.decision == "MERGE":
                self._merge(previous, page, region, assessment.confidence)
            elif assessment.decision == "REVIEW":
                previous["forceReview"] = True
                previous["possibleContinuation"] = {
                    "pageNumber": page.page_number,
                    "confidence": assessment.confidence,
                    "signals": assessment.signals,
                }
        return candidates
