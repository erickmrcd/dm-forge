from __future__ import annotations

import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.extraction import extract_document
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.monsters import (
    MonsterBlockDetector,
    MonsterStatBlockParser,
    score_candidate,
    validate_monster,
)
from tools.pdf_import.monsters.validator import validate_dice_expression
from tools.pdf_import.ocr import OcrEngine
from tools.pdf_import.process import run


ASH_CAVERN_STALKER = """ASH CAVERN STALKER
Medium monstrosity, neutral evil
Armor Class 15 (natural armor)
Hit Points 52 (8d8 + 16)
Speed 30 ft., climb 20 ft.
STR 16 DEX 14 CON 15 INT 6 WIS 12 CHA 7
Skills Stealth +4, Perception +3
Senses darkvision 60 ft., passive Perception 13
Languages understands Terran but can't speak
Challenge 3 (700 XP)
Ash Camouflage. The stalker has advantage on Dexterity (Stealth) checks in ash.
Actions
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) slashing damage.
"""

GLASS_MARSH_HERON = """GLASS MARSH HERON
Large beast, unaligned
Armor Class 13
Hit Points 38 (7d10)
Speed 20 ft., fly 50 ft.
STR 14 DEX 16 CON 10 INT 3 WIS 14 CHA 6
Senses passive Perception 12
Languages —
Challenge 1/2 (100 XP)
Actions
Beak. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
"""

ACECHADOR_DE_BRUMA = """ACECHADOR DE BRUMA
Mediana aberración, neutral malvada
Clase de Armadura 14 (armadura natural)
Puntos de Golpe 45 (6d8 + 18)
Velocidad 30 pies
FUE 15 DES 13 CON 16 INT 7 SAB 12 CAR 8
Sentidos visión en la oscuridad 60 pies, Percepción pasiva 11
Idiomas entiende profundo
Desafío 2 (450 PX)
Acciones
Garra. Ataque de arma cuerpo a cuerpo: +4 al ataque. Impacto: 7 de daño cortante.
"""


class FakeOcrEngine(OcrEngine):
    name = "Fake fixture OCR"

    def __init__(self, text: str = ASH_CAVERN_STALKER):
        self.text = text
        self.calls = 0

    def availability(self) -> tuple[bool, str | None]:
        return True, None

    def version(self) -> str:
        return "fixture-1"

    def installed_languages(self) -> list[str]:
        return ["eng", "spa"]

    def resolve_language(self, requested: str) -> str:
        return "eng+spa" if requested in ("AUTO", "ENGLISH_SPANISH") else "eng"

    def analyze_page(
        self,
        image_path: Path,
        requested_language: str,
        page_width: float,
        page_height: float,
        timeout_seconds: int,
    ) -> list[DocumentTextItem]:
        del image_path, requested_language, page_width, page_height, timeout_seconds
        self.calls += 1
        return text_items(self.text, confidence=0.94)


def text_items(text: str, x: float = 40, block: int = 0, confidence: float | None = None):
    items: list[DocumentTextItem] = []
    for line_number, line in enumerate(text.strip().splitlines()):
        items.append(
            DocumentTextItem(
                text=line,
                x=x,
                y=40 + line_number * 18,
                width=min(480, max(20, len(line) * 6)),
                height=12,
                confidence=confidence,
                block=block,
                line=line_number,
            )
        )
    return items


def native_pdf(path: Path, pages: list[str]) -> None:
    import pymupdf

    document = pymupdf.open()
    for text in pages:
        page = document.new_page(width=612, height=792)
        page.insert_textbox(pymupdf.Rect(40, 40, 570, 750), text, fontsize=10)
    document.save(path)
    document.close()


def scanned_pdf(path: Path, page_count: int = 1) -> None:
    import pymupdf
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (1224, 1584), "white")
    draw = ImageDraw.Draw(image)
    draw.multiline_text((80, 80), ASH_CAVERN_STALKER, fill="black", spacing=10)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    document = pymupdf.open()
    for _ in range(page_count):
        page = document.new_page(width=612, height=792)
        page.insert_image(page.rect, stream=buffer.getvalue())
    document.save(path)
    document.close()


class ExtractionTests(unittest.TestCase):
    def test_native_pdf_is_processed_without_ocr(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "native.pdf"
            native_pdf(pdf, [ASH_CAVERN_STALKER])
            engine = FakeOcrEngine()
            pages = extract_document(pdf, root / "pages", "AUTO", engine, 10)
            self.assertEqual([page.extraction_method for page in pages], ["NATIVE"])
            self.assertEqual(engine.calls, 0)

    def test_scanned_pdf_activates_ocr(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "scanned.pdf"
            scanned_pdf(pdf)
            engine = FakeOcrEngine()
            pages = extract_document(pdf, root / "pages", "ENGLISH", engine, 10)
            self.assertEqual([page.extraction_method for page in pages], ["OCR"])
            self.assertEqual(engine.calls, 1)
            self.assertTrue((root / "pages" / "page-00001.png").exists())

    def test_hybrid_pdf_selects_extraction_per_page(self):
        import pymupdf
        from PIL import Image

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "hybrid.pdf"
            document = pymupdf.open()
            page = document.new_page(width=612, height=792)
            page.insert_textbox(pymupdf.Rect(40, 40, 570, 750), ASH_CAVERN_STALKER, fontsize=10)
            image = Image.new("RGB", (600, 800), "white")
            buffer = BytesIO()
            image.save(buffer, format="PNG")
            page = document.new_page(width=612, height=792)
            page.insert_image(page.rect, stream=buffer.getvalue())
            document.save(pdf)
            document.close()
            engine = FakeOcrEngine(GLASS_MARSH_HERON)
            pages = extract_document(pdf, root / "pages", "AUTO", engine, 10)
            self.assertEqual([page.extraction_method for page in pages], ["NATIVE", "OCR"])
            self.assertEqual(engine.calls, 1)


class LayoutDetectionParsingTests(unittest.TestCase):
    def test_detects_and_parses_fictional_statblock(self):
        page = DocumentPageLayout(1, 612, 792, "NATIVE", text_items(ASH_CAVERN_STALKER))
        normalize_document_layout([page])
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual(len(candidates), 1)
        parsed = MonsterStatBlockParser().parse(candidates[0]["rawText"])
        self.assertEqual(parsed["name"], "ASH CAVERN STALKER")
        self.assertEqual(parsed["armorClass"], 15)
        self.assertEqual(parsed["hitPoints"], 52)
        self.assertEqual(parsed["hitDice"], "8d8 + 16")
        self.assertEqual(
            [parsed[field] for field in ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")],
            [16, 14, 15, 6, 12, 7],
        )
        self.assertEqual(parsed["challengeRating"], "3")
        self.assertEqual(parsed["actions"][0]["name"], "Claw")

    def test_detects_spanish_structural_labels(self):
        page = DocumentPageLayout(1, 612, 792, "OCR", text_items(ACECHADOR_DE_BRUMA, confidence=0.9))
        normalize_document_layout([page])
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual(len(candidates), 1)
        parsed = MonsterStatBlockParser().parse(candidates[0]["rawText"])
        self.assertEqual(parsed["name"], "ACECHADOR DE BRUMA")
        self.assertEqual(parsed["armorClass"], 14)
        self.assertEqual(parsed["hitPoints"], 45)
        self.assertEqual(parsed["challengeRating"], "2")
        self.assertEqual(parsed["actions"][0]["name"], "Garra")

    def test_two_columns_keep_two_monsters_separate(self):
        left = text_items(ASH_CAVERN_STALKER, x=35, block=0)
        right = text_items(GLASS_MARSH_HERON, x=330, block=1)
        for item in left + right:
            item.width = min(item.width, 240)
        page = DocumentPageLayout(1, 612, 792, "NATIVE", left + right)
        normalize_document_layout([page])
        self.assertEqual(len(page.regions), 2)
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual({item["rawText"].splitlines()[0] for item in candidates}, {"ASH CAVERN STALKER", "GLASS MARSH HERON"})

    def test_two_statblocks_in_one_region_are_detected(self):
        combined = ASH_CAVERN_STALKER + "\n" + GLASS_MARSH_HERON
        page = DocumentPageLayout(1, 612, 1100, "NATIVE", text_items(combined))
        normalize_document_layout([page])
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual(len(candidates), 2)

    def test_cr_fractions_and_dice_validation(self):
        parser = MonsterStatBlockParser()
        for label, numeric in (("1/8", 0.125), ("1/4", 0.25), ("1/2", 0.5)):
            text = ASH_CAVERN_STALKER.replace("Challenge 3 (700 XP)", f"Challenge {label} (25 XP)")
            self.assertEqual(parser.parse(text)["challengeRatingValue"], numeric)
        self.assertEqual(validate_dice_expression("2d8 + 4"), [])
        suspect = validate_dice_expression("2dB + 4")
        self.assertEqual(suspect[0]["code"], "SUSPECT_OCR_DICE")

    def test_invalid_ability_is_preserved_and_flagged(self):
        parsed = MonsterStatBlockParser().parse(ASH_CAVERN_STALKER.replace("STR 16", "STR 76"))
        self.assertEqual(parsed["strength"], 76)
        issues = validate_monster(parsed)
        self.assertTrue(any(issue["code"] == "ABILITY_OUT_OF_RANGE" for issue in issues))
        confidence = score_candidate(parsed, issues, 1, None)
        self.assertNotEqual(confidence["level"], "HIGH")

    def test_native_worker_writes_json_contract(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "native.pdf"
            output = root / "output"
            native_pdf(pdf, [ASH_CAVERN_STALKER])
            result = run(pdf, "fixture-job", output, "AUTO", 10)
            saved = json.loads((output / "result.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["jobId"], "fixture-job")
            self.assertEqual(result["stats"]["nativePages"], 1)
            self.assertEqual(result["stats"]["ocrPages"], 0)
            self.assertEqual(len(result["candidates"]), 1)


if __name__ == "__main__":
    unittest.main()
