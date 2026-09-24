from __future__ import annotations

import json
import random
import tempfile
import unittest
from pathlib import Path

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.monsters import (
    AbilityScoreGridParser,
    MonsterBlockDetector,
    MonsterNameDetector,
    MonsterStatBlockParser,
    score_candidate,
    validate_monster,
)
from tools.pdf_import.process import run


ABILITY_FIELDS = (
    "strength",
    "dexterity",
    "constitution",
    "intelligence",
    "wisdom",
    "charisma",
)


def item(
    text: str,
    x: float,
    y: float,
    width: float | None = None,
    *,
    block: int,
    line: int,
    confidence: float | None = None,
) -> DocumentTextItem:
    return DocumentTextItem(
        text=text,
        x=x,
        y=y,
        width=width if width is not None else max(8, len(text) * 5.2),
        height=10,
        block=block,
        line=line,
        confidence=confidence,
    )


def fictional_statblock_items(
    *,
    x: float = 45,
    y: float = 80,
    block: int = 0,
    language: str = "ES",
    name: str = "CAVERN THUNDERER",
    extraction_method: str = "NATIVE",
    split_strength_header: bool = False,
) -> list[DocumentTextItem]:
    del extraction_method
    confidence = None
    values: list[DocumentTextItem] = []

    def add_line(text: str, offset: float, line_number: int, width: float = 245) -> None:
        values.append(
            item(
                text,
                x,
                y + offset,
                width,
                block=block + line_number,
                line=0,
                confidence=confidence,
            )
        )

    add_line(name, 0, 0)
    add_line(
        "Monstruosidad Enorme, neutral" if language == "ES" else "Huge monstrosity, neutral",
        14,
        1,
    )
    add_line("Clase de Armadura: 17" if language == "ES" else "Armor Class: 17", 30, 2)
    add_line(
        "Puntos de golpe: 168 (16d12 + 64)"
        if language == "ES"
        else "Hit Points: 168 (16d12 + 64)",
        44,
        3,
    )
    add_line("Velocidad: 50 pies" if language == "ES" else "Speed: 50 ft.", 58, 4)

    headers = ("FUE", "DES", "CON", "INT", "SAB", "CAR") if language == "ES" else (
        "STR",
        "DEX",
        "CON",
        "INT",
        "WIS",
        "CHA",
    )
    centers = [x + 18 + index * 39 for index in range(6)]
    for index, (label, center) in enumerate(zip(headers, centers)):
        if index == 0 and split_strength_header:
            values.extend(
                [
                    item("F", center - 8, y + 76, 4, block=block + 5, line=0),
                    item("UE", center - 3, y + 76, 10, block=block + 5, line=0),
                ]
            )
        else:
            values.append(item(label, center - 8, y + 76, 16, block=block + 5, line=0))

    scores = (23, 16, 18, 7, 14, 12)
    modifiers = (6, 3, 4, -2, 2, 1)
    for index, (score, modifier, center) in enumerate(zip(scores, modifiers, centers)):
        values.extend(
            [
                item(str(score), center - 12, y + 88 + index * 0.2, 10, block=block + 6, line=index),
                item(
                    f"({modifier:+d})",
                    center,
                    y + 88 + index * 0.2,
                    21,
                    block=block + 6,
                    line=index,
                ),
            ]
        )

    add_line("Habilidades: Percepción +6" if language == "ES" else "Skills: Perception +6", 108, 7)
    add_line("Sentidos: visión en la oscuridad 60 pies" if language == "ES" else "Senses: darkvision 60 ft.", 122, 8)
    add_line("Idiomas: Primordial" if language == "ES" else "Languages: Primordial", 136, 9)
    add_line("Desafío: 11 (7200 PX)" if language == "ES" else "Challenge: 11 (7200 XP)", 150, 10)
    add_line("ACCIONES" if language == "ES" else "ACTIONS", 166, 11)
    add_line(
        "Golpe. Ataque de arma cuerpo a cuerpo: +10 al ataque."
        if language == "ES"
        else "Slam. Melee Weapon Attack: +10 to hit.",
        180,
        12,
    )
    return values


def page_from_items(
    values: list[DocumentTextItem], extraction_method: str = "NATIVE", page_number: int = 1
) -> DocumentPageLayout:
    return DocumentPageLayout(page_number, 612, 792, extraction_method, values)


def detected_candidate(values: list[DocumentTextItem], extraction_method: str = "NATIVE") -> dict:
    page = page_from_items(values, extraction_method)
    normalize_document_layout([page])
    candidates = MonsterBlockDetector().detect([page])
    if len(candidates) != 1:
        raise AssertionError(f"Expected one candidate, found {len(candidates)}")
    return candidates[0]


def native_grid_pdf(path: Path) -> None:
    import pymupdf

    document = pymupdf.open()
    page = document.new_page(width=612, height=792)
    for text, y in (
        ("CAVERN THUNDERER", 70),
        ("Monstruosidad Enorme, neutral", 85),
        ("Clase de Armadura: 17", 103),
        ("Puntos de golpe: 168 (16d12 + 64)", 118),
        ("Velocidad: 50 pies", 133),
        ("Habilidades: Percepcion +6", 177),
        ("Sentidos: vision en la oscuridad 60 pies", 192),
        ("Idiomas: Primordial", 207),
        ("Desafio: 11 (7200 PX)", 222),
        ("ACCIONES", 240),
        ("Golpe. Ataque de arma cuerpo a cuerpo: +10 al ataque.", 255),
    ):
        page.insert_text((45, y), text, fontsize=10)
    centers = [65 + index * 50 for index in range(6)]
    for label, center in zip(("FUE", "DES", "CON", "INT", "SAB", "CAR"), centers):
        page.insert_text((center - 8, 148), label, fontsize=9)
    for score, modifier, center in zip(
        (23, 16, 18, 7, 14, 12), (6, 3, 4, -2, 2, 1), centers
    ):
        page.insert_text((center - 10, 162), str(score), fontsize=9)
        page.insert_text((center + 2, 162), f"({modifier:+d})", fontsize=9)
    document.save(path)
    document.close()


class AbilityScoreGridTests(unittest.TestCase):
    def assert_expected_grid(self, parsed: dict) -> None:
        self.assertEqual([parsed[field] for field in ABILITY_FIELDS], [23, 16, 18, 7, 14, 12])
        diagnostics = parsed["_parserDiagnostics"]["abilityGrid"]
        self.assertEqual(
            [diagnostics["values"][field]["modifier"] for field in ABILITY_FIELDS],
            [6, 3, 4, -2, 2, 1],
        )

    def test_spanish_horizontal_grid_uses_geometry(self):
        parsed = MonsterStatBlockParser().parse_candidate(
            detected_candidate(fictional_statblock_items(language="ES"))
        )
        self.assert_expected_grid(parsed)
        self.assertEqual(parsed["_parserDiagnostics"]["abilityGrid"]["method"], "GEOMETRY")
        self.assertEqual(parsed["_parserDiagnostics"]["abilityGrid"]["confidence"], 1.0)

    def test_english_horizontal_grid_regression(self):
        parsed = MonsterStatBlockParser().parse_candidate(
            detected_candidate(fictional_statblock_items(language="EN"))
        )
        self.assert_expected_grid(parsed)

    def test_shuffled_extraction_order_is_reconstructed_by_coordinates(self):
        values = fictional_statblock_items(language="ES")
        random.Random(731).shuffle(values)
        parsed = MonsterStatBlockParser().parse_candidate(detected_candidate(values))
        self.assert_expected_grid(parsed)

    def test_reasonable_split_header_is_supported(self):
        parsed = MonsterStatBlockParser().parse_candidate(
            detected_candidate(fictional_statblock_items(split_strength_header=True))
        )
        self.assert_expected_grid(parsed)

    def test_modifier_mismatch_warns_without_overwriting_score(self):
        values = fictional_statblock_items()
        modifier = next(value for value in values if value.text == "(+4)" and value.y > 160)
        modifier.text = "(+9)"
        parsed = MonsterStatBlockParser().parse_candidate(detected_candidate(values))
        self.assertEqual(parsed["constitution"], 18)
        self.assertTrue(
            any(issue["code"] == "ABILITY_MODIFIER_MISMATCH" for issue in parsed["_parserIssues"])
        )
        issues = [*validate_monster(parsed), *parsed["_parserIssues"]]
        mismatch_confidence = score_candidate(parsed, issues, 1, None)["overall"]

        valid = MonsterStatBlockParser().parse_candidate(
            detected_candidate(fictional_statblock_items())
        )
        self.assertGreater(
            score_candidate(valid, validate_monster(valid), 1, None)["overall"],
            mismatch_confidence,
        )

    def test_text_fallback_supports_alternating_and_separate_rows(self):
        parser = AbilityScoreGridParser()
        alternating = parser.parse(
            [],
            "FUE DES CON INT SAB CAR\n23 (+6) 16 (+3) 18 (+4) 7 (-2) 14 (+2) 12 (+1)",
        )
        separate = parser.parse(
            [],
            "STR DEX CON INT WIS CHA\n23 16 18 7 14 12\n+6 +3 +4 -2 +2 +1",
        )
        self.assertEqual(list(alternating.scores.values()), [23, 16, 18, 7, 14, 12])
        self.assertEqual(list(separate.modifiers.values()), [6, 3, 4, -2, 2, 1])

    def test_compact_labeled_fallback_validates_modifiers(self):
        result = AbilityScoreGridParser().parse(
            [],
            "STR 23 (+6) DEX 16 (+3) CON 18 (+4) INT 7 (-2) WIS 14 (+2) CHA 12 (+1)",
        )
        self.assertEqual(list(result.scores.values()), [23, 16, 18, 7, 14, 12])
        self.assertEqual(list(result.modifiers.values()), [6, 3, 4, -2, 2, 1])
        self.assertFalse(result.warnings)

    def test_ocr_items_with_coordinates_use_same_geometry_parser(self):
        values = fictional_statblock_items(extraction_method="OCR")
        for value in values:
            value.confidence = 0.92
        parsed = MonsterStatBlockParser().parse_candidate(detected_candidate(values, "OCR"))
        self.assert_expected_grid(parsed)


class MonsterNameAndRegionTests(unittest.TestCase):
    def test_repeated_top_statblock_fields_are_not_discarded_as_page_headers(self):
        pages = []
        for page_number in range(1, 4):
            values = fictional_statblock_items(y=8, name=f"CAVERN THUNDERER {page_number}")
            pages.append(page_from_items(values, page_number=page_number))
        normalize_document_layout(pages)
        candidates = MonsterBlockDetector().detect(pages)
        self.assertEqual(len(candidates), 3)
        self.assertTrue(all(candidate["signals"]["armorClass"] for candidate in candidates))

    def test_lore_heading_loses_to_statblock_name(self):
        lore = [
            item("THE CAVERN THUNDERER", 45, 30, 260, block=80, line=0),
            item(
                "Ancient stories fill this fictional paragraph without rules anchors.",
                45,
                46,
                260,
                block=81,
                line=0,
            ),
        ]
        parsed = MonsterStatBlockParser().parse_candidate(
            detected_candidate([*lore, *fictional_statblock_items(y=100)])
        )
        self.assertEqual(parsed["name"], "Cavern Thunderer")
        self.assertEqual(parsed["_parserDiagnostics"]["name"]["method"], "STATBLOCK_GEOMETRY")

    def test_unrelated_heading_is_not_the_monster_name(self):
        source = [
            item("CREATURES OF THE DEEP", 45, 28, 260, block=70, line=0),
            *fictional_statblock_items(y=90),
        ]
        parsed = MonsterStatBlockParser().parse_candidate(detected_candidate(source))
        self.assertEqual(parsed["name"], "Cavern Thunderer")

    def test_two_statblocks_on_one_page_produce_two_candidates(self):
        left = fictional_statblock_items(x=35, y=60, block=0, name="CAVERN THUNDERER")
        right = fictional_statblock_items(
            x=330, y=75, block=100, name="EMBER MARSH SENTINEL", language="EN"
        )
        for value in [*left, *right]:
            value.width = min(value.width, 235)
        page = page_from_items([*left, *right])
        normalize_document_layout([page])
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual(len(candidates), 2)
        names = {MonsterStatBlockParser().parse_candidate(candidate)["name"] for candidate in candidates}
        self.assertEqual(names, {"Cavern Thunderer", "Ember Marsh Sentinel"})

    def test_duplicate_lore_heading_does_not_create_a_duplicate_monster(self):
        values = [
            item("CAVERN THUNDERER", 45, 25, 250, block=90, line=0),
            item("Fictional lore without statblock anchors.", 45, 40, 250, block=91, line=0),
            *fictional_statblock_items(y=90),
        ]
        page = page_from_items(values)
        normalize_document_layout([page])
        self.assertEqual(len(MonsterBlockDetector().detect([page])), 1)

    def test_name_detector_can_score_a_region_containing_lore_and_statblock(self):
        values = [
            item("THE CAVERN THUNDERER", 45, 25, 250, block=90, line=0),
            *fictional_statblock_items(y=90),
        ]
        page = page_from_items(values)
        normalize_document_layout([page])
        region = next(region for region in page.regions if region["role"] != "HEADER")
        fragments = [
            {
                "pageNumber": 1,
                "text": line["text"],
                "x": line["x"],
                "y": line["y"],
                "width": line["width"],
                "height": line["height"],
            }
            for line in region["lines"]
        ]
        result = MonsterNameDetector().detect(fragments, region["text"])
        self.assertEqual(result.name, "Cavern Thunderer")


class NativeMonsterPdfIntegrationTests(unittest.TestCase):
    def test_native_pdf_visual_grid_runs_through_complete_pipeline(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "fictional-native-grid.pdf"
            output = root / "output"
            native_grid_pdf(pdf)
            result = run(pdf, "native-grid-fixture", output, "AUTO", 10, debug=True)
            self.assertEqual(result["stats"]["nativePages"], 1)
            self.assertEqual(result["stats"]["ocrPages"], 0)
            self.assertEqual(len(result["candidates"]), 1)
            candidate = result["candidates"][0]
            self.assertEqual(
                [candidate["parsedData"][field] for field in ABILITY_FIELDS],
                [23, 16, 18, 7, 14, 12],
            )
            self.assertTrue(
                all("parserDiagnostics" not in fragment for fragment in candidate["sourceFragments"])
            )
            saved = json.loads(
                (output / "debug" / "monster-regions.json").read_text(encoding="utf-8")
            )
            diagnostics = saved["candidates"][0]["parserDiagnostics"]
            self.assertEqual(diagnostics["abilityGrid"]["method"], "GEOMETRY")
            self.assertEqual(saved["candidates"][0]["parserDiagnostics"]["name"]["confidence"], 0.98)


if __name__ == "__main__":
    unittest.main()
