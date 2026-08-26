from __future__ import annotations

import re
import unicodedata

from tools.pdf_import.contracts import DocumentPageLayout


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


class MonsterBlockDetector:
    """Finds likely 5e statblock regions without interpreting individual fields."""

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

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        candidates: list[dict] = []
        for page in pages:
            for region in page.regions:
                lines = region.get("lines", [])
                for start, end in self._candidate_ranges(lines):
                    block_lines = lines[start:end]
                    raw_text = "\n".join(line["text"].strip() for line in block_lines if line["text"].strip())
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
                        }
                    )
        return candidates
