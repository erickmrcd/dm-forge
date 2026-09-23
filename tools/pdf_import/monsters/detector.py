from __future__ import annotations

import re
from typing import Any

from tools.pdf_import.anchors import plain
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.monsters.anchors import (
    MONSTER_ABILITY_LABELS,
    MONSTER_FIELD_ANCHORS,
    MONSTER_NEGATIVE_ENTITY_TERMS,
    is_identity_line,
    matching_section,
    normalized_contains,
    split_identity_line,
    starts_with_field,
)
from tools.pdf_import.monsters.continuation import MonsterBlockContinuationDetector


CORE_SIGNALS = ("armorClass", "hitPoints", "speed", "abilities", "challenge")
SUPPORTING_FIELDS = (
    "savingThrows",
    "skills",
    "damageVulnerabilities",
    "damageResistances",
    "damageImmunities",
    "conditionImmunities",
    "senses",
    "languages",
    "proficiencyBonus",
)
CHAPTER_RE = re.compile(
    r"^(?:chapter|appendix|capitulo|apendice|bestiary|bestiario|monsters|monstruos|creatures|criaturas)\b",
    re.I,
)


def _boundary(fragment: dict) -> dict[str, Any]:
    return {
        "pageNumber": fragment.get("pageNumber"),
        "readingOrder": fragment.get("readingOrder"),
        **(
            {"headingLevel": fragment["headingLevel"]}
            if isinstance(fragment.get("headingLevel"), int)
            else {}
        ),
        **(
            {"markdownStart": fragment["markdownStart"]}
            if isinstance(fragment.get("markdownStart"), int)
            else {}
        ),
        **(
            {"markdownEnd": fragment["markdownEnd"]}
            if isinstance(fragment.get("markdownEnd"), int)
            else {}
        ),
    }


def _looks_like_name(line: dict) -> bool:
    text = str(line.get("text", "")).strip()
    if not text or len(text) > 120 or text.endswith((".", ";", ":")):
        return False
    if is_identity_line(text) or matching_section(text) is not None:
        return False
    if any(starts_with_field(text, field) for field in MONSTER_FIELD_ANCHORS):
        return False
    if CHAPTER_RE.match(plain(text)):
        return False
    words = text.split()
    letters = "".join(character for character in text if character.isalpha())
    semantic_heading = isinstance(line.get("headingLevel"), int)
    styled_heading = bool(letters) and (letters.isupper() or text == text.title())
    return len(words) <= 12 and (semantic_heading or styled_heading)


def _ability_heading(value: str) -> bool:
    normalized = plain(value).strip()
    labels = {
        label
        for aliases in MONSTER_ABILITY_LABELS.values()
        for label in aliases
    }
    words = normalized.split()
    return bool(words) and all(word in labels for word in words)


class MonsterBlockDetector:
    """Detect bounded 5e creature stat blocks from combined structural evidence."""

    def __init__(
        self, continuation_detector: MonsterBlockContinuationDetector | None = None
    ):
        self.continuation_detector = (
            continuation_detector or MonsterBlockContinuationDetector()
        )
        self._diagnostics: list[dict] = []

    @property
    def diagnostics(self) -> list[dict]:
        return [
            {
                **item,
                "signals": dict(item["signals"]),
                "reasonCodes": list(item["reasonCodes"]),
                "missingRequiredSignals": list(item["missingRequiredSignals"]),
                **(
                    {"regionStart": dict(item["regionStart"])}
                    if item.get("regionStart")
                    else {}
                ),
                **(
                    {"regionEnd": dict(item["regionEnd"])}
                    if item.get("regionEnd")
                    else {}
                ),
            }
            for item in self._diagnostics
        ]

    @staticmethod
    def _signals(lines: list[dict], entity_heading: bool = False) -> dict[str, bool]:
        text = "\n".join(str(line.get("text", "")) for line in lines)
        normalized = plain(text)
        ability_hits = {
            field
            for field, labels in MONSTER_ABILITY_LABELS.items()
            if any(re.search(rf"\b{re.escape(label)}\b", normalized) for label in labels)
        }
        table_rows = sum(bool(line.get("cells")) for line in lines)
        identity_lines = [
            str(line.get("text", ""))
            for line in lines
            if is_identity_line(str(line.get("text", "")))
        ]
        top_text = " ".join(str(line.get("text", "")) for line in lines[:4])
        negative_entity = any(
            re.search(rf"\b{re.escape(term)}\b", plain(top_text))
            for term in MONSTER_NEGATIVE_ENTITY_TERMS
        ) and not identity_lines
        if identity_lines:
            identity_parts = split_identity_line(identity_lines[0])
            classification = plain(
                (identity_parts[1] if identity_parts else identity_lines[0]).split(",", 1)[0]
            )
            negative_entity = any(
                re.search(rf"\b{re.escape(term)}\b", classification)
                for term in MONSTER_NEGATIVE_ENTITY_TERMS
            )
        signals = {
            "entityHeading": entity_heading,
            "identity": bool(identity_lines),
            "armorClass": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["armorClass"]
            ),
            "hitPoints": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["hitPoints"]
            ),
            "speed": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["speed"]
            ),
            "abilities": len(ability_hits) >= 5,
            "abilityTableIncomplete": 0 < len(ability_hits) < 5,
            "challenge": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["challengeRating"]
            ),
            "senses": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["senses"]
            ),
            "languages": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["languages"]
            ),
            "proficiencyBonus": any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS["proficiencyBonus"]
            ),
            "traitsOrActions": any(
                matching_section(str(line.get("text", ""))) is not None for line in lines
            )
            or bool(re.search(r"^[^.!?]{2,100}\.\s+.+", text, re.M)),
            "markdownTable": table_rows > 0,
            "isolatedTable": table_rows >= 2
            and table_rows >= max(2, len(lines) // 2)
            and not identity_lines,
            "negativeEntityType": negative_entity,
        }
        for field in SUPPORTING_FIELDS:
            signals[field] = any(
                normalized_contains(text, anchor)
                for anchor in MONSTER_FIELD_ANCHORS[field]
            )
        return signals

    @staticmethod
    def _missing(signals: dict[str, bool]) -> list[str]:
        required = {
            "entityHeading": "EntityHeading",
            "identity": "Classification",
            "armorClass": "ArmorClass",
            "hitPoints": "HitPoints",
            "speed": "Speed",
            "abilities": "AbilityGrid",
            "challenge": "ChallengeRating",
        }
        return [label for signal, label in required.items() if not signals.get(signal)]

    @staticmethod
    def _score(signals: dict[str, bool]) -> float:
        score = 0.16 if signals["entityHeading"] else 0
        score += 0.14 if signals["identity"] else 0
        score += sum(0.1 for field in CORE_SIGNALS if signals[field])
        score += 0.05 if signals["senses"] else 0
        score += 0.04 if signals["languages"] else 0
        score += 0.07 if signals["traitsOrActions"] else 0
        score += 0.04 if any(signals[field] for field in SUPPORTING_FIELDS) else 0
        if signals["negativeEntityType"] or signals["isolatedTable"]:
            score *= 0.35
        return round(min(1.0, score), 4)

    @staticmethod
    def _confidence_level(confidence: float) -> str:
        return "HIGH" if confidence >= 0.9 else "MEDIUM" if confidence >= 0.7 else "LOW"

    @staticmethod
    def _accepted(signals: dict[str, bool]) -> bool:
        core_count = sum(signals[field] for field in CORE_SIGNALS)
        if signals["negativeEntityType"] or signals["isolatedTable"]:
            return False
        normal = signals["entityHeading"] and signals["identity"] and core_count >= 4
        damaged_identity = (
            signals["entityHeading"]
            and core_count == len(CORE_SIGNALS)
            and signals["traitsOrActions"]
        )
        return normal or damaged_identity

    @staticmethod
    def _provisional(signals: dict[str, bool]) -> bool:
        core_count = sum(signals[field] for field in CORE_SIGNALS)
        return (
            not signals["negativeEntityType"]
            and not signals["isolatedTable"]
            and signals["entityHeading"]
            and ((signals["identity"] and core_count >= 2) or core_count >= 4)
        )

    @staticmethod
    def _name_start(lines: list[dict], identity_index: int) -> int:
        nearby = range(max(0, identity_index - 4), identity_index)
        candidates = [index for index in nearby if _looks_like_name(lines[index])]
        if candidates:
            semantic = [
                index
                for index in candidates
                if isinstance(lines[index].get("headingLevel"), int)
            ]
            return (semantic or candidates)[-1]
        return max(0, identity_index - 1)

    def _candidate_ranges(self, lines: list[dict]) -> list[tuple[int, int, int]]:
        identities = [
            index
            for index, line in enumerate(lines)
            if is_identity_line(str(line.get("text", "")))
        ]
        starts: list[tuple[int, int]] = []
        for identity in identities:
            start = self._name_start(lines, identity)
            # Dense tables and prose can contain another size/alignment-shaped
            # line before the first candidate has even passed its own identity.
            # Treat those overlaps as evidence inside one considered region,
            # never as a zero-length second entity.
            if starts and start <= starts[-1][1]:
                continue
            starts.append((start, identity))
        if not starts:
            signals = self._signals(lines)
            if sum(signals[field] for field in CORE_SIGNALS) >= 4:
                first_anchor = next(
                    (
                        index
                        for index, line in enumerate(lines)
                        if any(
                            starts_with_field(str(line.get("text", "")), field)
                            for field in (
                                "armorClass",
                                "hitPoints",
                                "speed",
                                "challengeRating",
                            )
                        )
                    ),
                    0,
                )
                starts = [(self._name_start(lines, first_anchor), first_anchor)]

        ranges: list[tuple[int, int, int]] = []
        for position, (start, identity) in enumerate(starts):
            end = starts[position + 1][0] if position + 1 < len(starts) else len(lines)
            root_level = lines[start].get("headingLevel")
            if isinstance(root_level, int):
                seen_core = False
                for index in range(identity + 1, end):
                    text = str(lines[index].get("text", ""))
                    if any(
                        starts_with_field(text, field)
                        for field in (
                            "armorClass",
                            "hitPoints",
                            "speed",
                            "challengeRating",
                        )
                    ):
                        seen_core = True
                    level = lines[index].get("headingLevel")
                    if (
                        seen_core
                        and isinstance(level, int)
                        and level <= root_level
                        and matching_section(text) is None
                        and not _ability_heading(text)
                        and not any(
                            starts_with_field(text, field)
                            for field in MONSTER_FIELD_ANCHORS
                        )
                        and _looks_like_name(lines[index])
                    ):
                        end = index
                        break
            ranges.append((start, end, identity))
        return ranges

    def _record(
        self,
        page_number: int,
        source_fragments: list[dict],
        signals: dict[str, bool],
        reason_codes: list[str],
        *,
        matched: bool = False,
        confidence: float | None = None,
    ) -> int:
        self._diagnostics.append(
            {
                "pageNumber": page_number,
                "contentType": "MONSTERS",
                "matched": matched,
                "signals": dict(signals),
                "reasonCodes": reason_codes,
                "missingRequiredSignals": self._missing(signals),
                "confidence": confidence if confidence is not None else self._score(signals),
                "confidenceLevel": self._confidence_level(
                    confidence if confidence is not None else self._score(signals)
                ),
                **(
                    {
                        "regionStart": _boundary(source_fragments[0]),
                        "regionEnd": _boundary(source_fragments[-1]),
                    }
                    if source_fragments
                    else {}
                ),
            }
        )
        return len(self._diagnostics) - 1

    def _rejection_codes(self, signals: dict[str, bool]) -> list[str]:
        codes = ["MONSTER_CANDIDATE_CONSIDERED"]
        if any(signals[field] for field in CORE_SIGNALS):
            codes.append("MONSTER_SIGNALS_FOUND")
        if signals["abilities"]:
            codes.append("MONSTER_ABILITY_TABLE_DETECTED")
        elif signals["abilityTableIncomplete"]:
            codes.append("MONSTER_ABILITY_TABLE_INCOMPLETE")
        if self._missing(signals):
            codes.append("MONSTER_PRIMARY_SIGNALS_MISSING")
        if signals["isolatedTable"]:
            codes.append("MONSTER_ISOLATED_TABLE_REJECTED")
        elif signals["negativeEntityType"]:
            codes.append("MONSTER_NON_CREATURE_BLOCK_REJECTED")
        elif sum(signals[field] for field in CORE_SIGNALS) >= 2:
            codes.append("MONSTER_INCOMPLETE_BLOCK_REJECTED")
        else:
            codes.append("MONSTER_NARRATIVE_REJECTED")
        return codes

    def _new_candidate(
        self,
        page: DocumentPageLayout,
        region: dict,
        lines: list[dict],
        identity_index: int,
    ) -> dict | None:
        source_fragments = fragments(
            page.page_number, lines, region, include_items=True
        )
        embedded_identity = split_identity_line(str(lines[identity_index].get("text", "")))
        entity_heading = (identity_index > 0 and _looks_like_name(lines[0])) or bool(
            embedded_identity and embedded_identity[0]
        )
        signals = self._signals(lines, entity_heading)
        codes = ["MONSTER_CANDIDATE_CONSIDERED", "MONSTER_REGION_START"]
        if any(signals[field] for field in CORE_SIGNALS):
            codes.append("MONSTER_SIGNALS_FOUND")
        if signals["abilities"]:
            codes.append("MONSTER_ABILITY_TABLE_DETECTED")
        elif signals["abilityTableIncomplete"]:
            codes.append("MONSTER_ABILITY_TABLE_INCOMPLETE")
        if self._missing(signals):
            codes.append("MONSTER_PRIMARY_SIGNALS_MISSING")
        diagnostic_index = self._record(
            page.page_number, source_fragments, signals, codes
        )
        if not self._provisional(signals):
            self._diagnostics[diagnostic_index]["reasonCodes"].extend(
                code
                for code in self._rejection_codes(signals)
                if code not in self._diagnostics[diagnostic_index]["reasonCodes"]
            )
            return None

        confidences = [
            line["confidence"]
            for line in lines
            if isinstance(line.get("confidence"), (int, float))
        ]
        return {
            "sourcePageStart": page.page_number,
            "sourcePageEnd": page.page_number,
            "extractionMethod": page.extraction_method,
            "rawText": "\n".join(fragment["text"] for fragment in source_fragments),
            "sourceFragments": source_fragments,
            "detectionConfidence": self._score(signals),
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
            "rootHeadingLevel": lines[0].get("headingLevel"),
            "missingRequiredSignals": self._missing(signals),
            "_diagnosticIndex": diagnostic_index,
        }

    @staticmethod
    def _merge(
        candidate: dict,
        page: DocumentPageLayout,
        region: dict,
        lines: list[dict],
        confidence: float,
    ) -> None:
        source_fragments = fragments(
            page.page_number, lines, region, include_items=True
        )
        candidate["sourceFragments"].extend(source_fragments)
        candidate["rawText"] += "\n" + "\n".join(
            fragment["text"] for fragment in source_fragments
        )
        candidate["sourcePageEnd"] = page.page_number
        if candidate["extractionMethod"] != page.extraction_method:
            candidate["extractionMethod"] = "HYBRID"
        previous_confidence = candidate.get("continuationConfidence")
        candidate["continuationConfidence"] = (
            min(previous_confidence, confidence)
            if previous_confidence is not None
            else confidence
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

    def _continuation(
        self,
        candidates: list[dict],
        page: DocumentPageLayout,
        region_infos: list[tuple[dict, list[dict], list[tuple[int, int, int]]]],
    ) -> tuple[int | None, bool]:
        previous = next(
            (
                candidate
                for candidate in reversed(candidates)
                if candidate["sourcePageEnd"] == page.page_number - 1
            ),
            None,
        )
        if previous is None:
            return None, False

        # A complete entity beginning at the start of a region is a page-order
        # barrier. Regions after that barrier belong to the new entity, even
        # when they contain tempting action/section continuation signals. A
        # region before the barrier may still finish the previous stat block.
        leading_entity_region = next(
            (
                region_index
                for region_index, (_region, _lines, ranges) in enumerate(region_infos)
                if ranges and ranges[0][0] == 0
            ),
            None,
        )
        assessments = []
        for region_index, (region, lines, ranges) in enumerate(region_infos):
            if (
                leading_entity_region is not None
                and region_index > leading_entity_region
            ):
                continue
            prefix = lines[: ranges[0][0]] if ranges else lines
            if not prefix:
                assessment = self.continuation_detector.assess(
                    previous, page.page_number, region
                )
            else:
                prefix_region = {**region, "lines": prefix}
                assessment = self.continuation_detector.assess(
                    previous, page.page_number, prefix_region
                )
            assessments.append((assessment, region_index, prefix))
        if not assessments:
            return None, False

        assessment, region_index, prefix = max(
            assessments, key=lambda value: value[0].confidence
        )
        diagnostic_fragments = fragments(
            page.page_number,
            prefix,
            region_infos[region_index][0],
            include_items=False,
        )
        if assessment.decision == "MERGE" and prefix:
            self._merge(
                previous,
                page,
                region_infos[region_index][0],
                prefix,
                assessment.confidence,
            )
            merged_lines = [
                {key: value for key, value in fragment.items() if key != "items"}
                for fragment in previous["sourceFragments"]
            ]
            merged_signals = self._signals(
                merged_lines, bool(previous["signals"].get("entityHeading"))
            )
            previous["signals"] = merged_signals
            previous["missingRequiredSignals"] = self._missing(merged_signals)
            self._record(
                page.page_number,
                diagnostic_fragments,
                assessment.signals,
                [
                    "MONSTER_CONTINUATION_ACCEPTED",
                    "MONSTER_REGION_END",
                    *(
                        ["MONSTER_ENTITY_SEPARATED"]
                        if region_infos[region_index][2]
                        else []
                    ),
                ],
                matched=True,
                confidence=assessment.confidence,
            )
            return region_index, True

        cut_codes = ["MONSTER_CONTINUATION_CUT"]
        if assessment.decision == "NEW_STATBLOCK":
            cut_codes.append("MONSTER_ENTITY_SEPARATED")
        elif assessment.decision == "LIMIT":
            cut_codes.append("MONSTER_CONTINUATION_PAGE_LIMIT")
        elif assessment.decision == "BOUNDARY":
            cut_codes.append("MONSTER_HEADING_BOUNDARY")
        if assessment.decision == "REVIEW":
            previous["forceReview"] = True
            previous["possibleContinuation"] = {
                "pageNumber": page.page_number,
                "confidence": assessment.confidence,
                "signals": assessment.signals,
            }
        self._record(
            page.page_number,
            diagnostic_fragments,
            assessment.signals,
            cut_codes,
            confidence=assessment.confidence,
        )
        return None, False

    def _attach_same_page_column(
        self,
        candidates: list[dict],
        page: DocumentPageLayout,
        region: dict,
        lines: list[dict],
    ) -> bool:
        previous = candidates[-1] if candidates else None
        if previous is None or previous["sourcePageEnd"] != page.page_number:
            return False
        signals = self._signals(lines)
        if signals["negativeEntityType"] or signals["isolatedTable"] or signals["identity"]:
            return False
        section_heading = any(
            matching_section(str(line.get("text", ""))) is not None for line in lines
        )
        supporting_count = sum(
            signals[field]
            for field in (*SUPPORTING_FIELDS, "challenge", "armorClass", "hitPoints", "speed")
        )
        structural_column = (
            section_heading
            or (signals["abilities"] and supporting_count >= 1)
            or supporting_count >= 2
        )
        if not structural_column:
            return False

        confidence = 0.92 if section_heading else 0.82
        self._merge(previous, page, region, lines, confidence)
        merged_lines = [
            {key: value for key, value in fragment.items() if key != "items"}
            for fragment in previous["sourceFragments"]
        ]
        merged_signals = self._signals(
            merged_lines, bool(previous["signals"].get("entityHeading"))
        )
        previous["signals"] = merged_signals
        previous["missingRequiredSignals"] = self._missing(merged_signals)
        self._record(
            page.page_number,
            fragments(page.page_number, lines, region),
            signals,
            [
                "MONSTER_SAME_PAGE_COLUMN_ATTACHED",
                "MONSTER_CONTINUATION_ACCEPTED",
                "MONSTER_REGION_END",
            ],
            matched=True,
            confidence=confidence,
        )
        return True

    def _finalize(self, candidates: list[dict]) -> list[dict]:
        accepted: list[dict] = []
        for candidate in candidates:
            entity_heading = bool(candidate.get("signals", {}).get("entityHeading"))
            lines = [
                {key: value for key, value in fragment.items() if key != "items"}
                for fragment in candidate["sourceFragments"]
            ]
            signals = self._signals(lines, entity_heading)
            confidence = self._score(signals)
            missing = self._missing(signals)
            diagnostic_index = candidate.pop("_diagnosticIndex")
            diagnostic = self._diagnostics[diagnostic_index]
            diagnostic["signals"] = dict(signals)
            diagnostic["missingRequiredSignals"] = missing
            diagnostic["confidence"] = confidence
            diagnostic["confidenceLevel"] = self._confidence_level(confidence)
            diagnostic["regionEnd"] = _boundary(candidate["sourceFragments"][-1])
            if self._accepted(signals):
                diagnostic["matched"] = True
                diagnostic["reasonCodes"].extend(
                    code
                    for code in (
                        "MONSTER_REGION_END",
                        "MONSTER_CANDIDATE_ACCEPTED",
                        f"MONSTER_CONFIDENCE_{self._confidence_level(confidence)}",
                    )
                    if code not in diagnostic["reasonCodes"]
                )
                candidate["signals"] = signals
                candidate["detectionConfidence"] = confidence
                candidate.pop("rootHeadingLevel", None)
                candidate.pop("missingRequiredSignals", None)
                accepted.append(candidate)
            else:
                diagnostic["reasonCodes"].extend(
                    code
                    for code in self._rejection_codes(signals)
                    if code not in diagnostic["reasonCodes"]
                )
                diagnostic["reasonCodes"].append("MONSTER_REGION_END")
        return accepted

    def detect(self, pages: list[DocumentPageLayout]) -> list[dict]:
        self._diagnostics = []
        candidates: list[dict] = []
        for page in sorted(pages, key=lambda value: value.page_number):
            repeated_name: dict | None = None
            region_infos: list[
                tuple[dict, list[dict], list[tuple[int, int, int]]]
            ] = []
            for region in page.regions:
                if region.get("relevance") == "LOW":
                    low_lines = [
                        line
                        for line in region.get("lines", [])
                        if line.get("text", "").strip()
                    ]
                    if (
                        region.get("role") == "HEADER"
                        and low_lines
                        and _looks_like_name(low_lines[-1])
                    ):
                        repeated_name = {**low_lines[-1], "relevance": "NORMAL"}
                    continue
                lines = [
                    line
                    for line in region.get("lines", [])
                    if line.get("relevance") != "LOW" and line.get("text", "").strip()
                ]
                if lines:
                    if (
                        repeated_name is not None
                        and is_identity_line(str(lines[0].get("text", "")))
                    ):
                        lines = [repeated_name, *lines]
                    region_infos.append(
                        (region, lines, self._candidate_ranges(lines))
                    )

            continued_region, merged = self._continuation(
                candidates, page, region_infos
            )
            for region_index, (region, lines, ranges) in enumerate(region_infos):
                if not ranges:
                    if merged and region_index == continued_region:
                        continue
                    if self._attach_same_page_column(
                        candidates, page, region, lines
                    ):
                        continue
                    source_fragments = fragments(page.page_number, lines, region)
                    signals = self._signals(lines)
                    self._record(
                        page.page_number,
                        source_fragments,
                        signals,
                        self._rejection_codes(signals),
                    )
                    continue

                for start, end, identity in ranges:
                    block_lines = lines[start:end]
                    candidate = self._new_candidate(
                        page, region, block_lines, identity - start
                    )
                    if candidate is not None:
                        candidates.append(candidate)

                unowned: list[list[dict]] = []
                if ranges[0][0] > 0 and not (
                    merged and region_index == continued_region
                ):
                    unowned.append(lines[: ranges[0][0]])
                for position, (_start, end, _identity) in enumerate(ranges):
                    following_start = (
                        ranges[position + 1][0]
                        if position + 1 < len(ranges)
                        else len(lines)
                    )
                    if end < following_start:
                        unowned.append(lines[end:following_start])
                for rejected_lines in unowned:
                    source_fragments = fragments(
                        page.page_number, rejected_lines, region
                    )
                    signals = self._signals(rejected_lines)
                    self._record(
                        page.page_number,
                        source_fragments,
                        signals,
                        self._rejection_codes(signals),
                    )

        accepted = self._finalize(candidates)
        self._diagnostics.sort(
            key=lambda item: (
                item["pageNumber"],
                item.get("regionStart", {}).get("readingOrder", -1),
            )
        )
        return accepted
