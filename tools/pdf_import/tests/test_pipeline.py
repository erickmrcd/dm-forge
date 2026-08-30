from __future__ import annotations

import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem, OcrPageResult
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
from tools.pdf_import.ocr.preprocessing import PreprocessedImage
from tools.pdf_import.ocr.tesseract import TesseractOcrEngine
from tools.pdf_import.ocr.tesseract import score_ocr_items, select_initial_psm
from tools.pdf_import.process import _atomic_json, run


class AtomicJsonTests(unittest.TestCase):
    def test_retries_transient_windows_replace_denial(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            destination = Path(temporary_directory) / "progress.json"
            real_replace = __import__("os").replace
            attempts = 0

            def transient_replace(source, target):
                nonlocal attempts
                attempts += 1
                if attempts < 3:
                    raise PermissionError(5, "sharing violation")
                real_replace(source, target)

            with patch("tools.pdf_import.process.os.replace", side_effect=transient_replace):
                _atomic_json(destination, {"stage": "EXTRACTING", "processedPages": 46})

            self.assertEqual(attempts, 3)
            self.assertEqual(
                json.loads(destination.read_text(encoding="utf-8")),
                {"stage": "EXTRACTING", "processedPages": 46},
            )
            self.assertFalse(destination.with_suffix(".json.tmp").exists())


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

MULTIPAGE_START = """EMBER VAULT TYRANT
Huge dragon, lawful evil
Armor Class 19 (natural armor)
Hit Points 225 (18d12 + 108)
Speed 40 ft., fly 80 ft.
STR 25 DEX 10 CON 23 INT 16 WIS 15 CHA 19
Senses blindsight 60 ft., passive Perception 12
Languages Common, Draconic
Challenge 17 (18000 XP)
Vault Sentinel. The tyrant can see through smoke.
Actions
Multiattack. The tyrant makes three attacks.
Bite. Melee Weapon Attack: +13 to hit. Hit: 18 piercing damage.
"""

MULTIPAGE_END = """Tail. Melee Weapon Attack: +13 to hit. Hit: 16 bludgeoning damage.
Frightful Presence. Each chosen creature must succeed on a DC 18 Wisdom saving throw.
Legendary Actions
Wing Beat. The tyrant beats its wings and moves up to half its flying speed.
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
        debug_directory: Path | None = None,
    ) -> OcrPageResult:
        del image_path, requested_language, page_width, page_height, timeout_seconds, debug_directory
        self.calls += 1
        return OcrPageResult(
            text_items(self.text, confidence=0.94),
            {"psm": 4, "ocrLanguage": "eng", "ocrConfidence": 0.94},
        )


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
            self.assertFalse((root / "pages" / "page-00001.png").exists())
            self.assertEqual(pages[0].extraction_metadata["psm"], 4)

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

    def test_repeated_headers_are_preserved_with_low_relevance(self):
        pages = []
        for page_number in range(1, 4):
            header = DocumentTextItem(
                text=f"Ember Bestiary {page_number}",
                x=40,
                y=10,
                width=150,
                height=12,
                block=99,
                line=0,
            )
            body = text_items(ASH_CAVERN_STALKER, block=page_number)
            for item in body:
                item.y += 80
            pages.append(DocumentPageLayout(page_number, 612, 792, "NATIVE", [header, *body]))
        normalize_document_layout(pages)
        repeated = pages[0].regions[0]
        self.assertEqual(repeated["role"], "HEADER")
        self.assertEqual(repeated["relevance"], "LOW")
        self.assertIn("Ember Bestiary", repeated["text"])
        self.assertEqual(len(MonsterBlockDetector().detect(pages)), 3)

    def test_two_statblocks_in_one_region_are_detected(self):
        combined = ASH_CAVERN_STALKER + "\n" + GLASS_MARSH_HERON
        page = DocumentPageLayout(1, 612, 1100, "NATIVE", text_items(combined))
        normalize_document_layout([page])
        candidates = MonsterBlockDetector().detect([page])
        self.assertEqual(len(candidates), 2)

    def test_multipage_statblock_preserves_fragments_and_sections(self):
        pages = [
            DocumentPageLayout(1, 612, 792, "NATIVE", text_items(MULTIPAGE_START)),
            DocumentPageLayout(2, 612, 792, "NATIVE", text_items(MULTIPAGE_END)),
        ]
        normalize_document_layout(pages)
        candidates = MonsterBlockDetector().detect(pages)
        self.assertEqual(len(candidates), 1)
        candidate = candidates[0]
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (1, 2))
        self.assertEqual(
            {fragment["pageNumber"] for fragment in candidate["sourceFragments"]}, {1, 2}
        )
        parsed = MonsterStatBlockParser().parse(candidate["rawText"])
        self.assertEqual(parsed["actions"][-1]["name"], "Frightful Presence")
        self.assertEqual(parsed["legendaryActions"][0]["name"], "Wing Beat")

    def test_new_monster_on_next_page_is_not_joined(self):
        pages = [
            DocumentPageLayout(1, 612, 792, "NATIVE", text_items(ASH_CAVERN_STALKER)),
            DocumentPageLayout(2, 612, 792, "NATIVE", text_items(GLASS_MARSH_HERON)),
        ]
        normalize_document_layout(pages)
        candidates = MonsterBlockDetector().detect(pages)
        self.assertEqual(len(candidates), 2)
        self.assertEqual([candidate["sourcePageEnd"] for candidate in candidates], [1, 2])

    def test_uncertain_continuation_is_not_joined_and_forces_review(self):
        trailing = "A broken paragraph continues here without a recognizable section heading."
        pages = [
            DocumentPageLayout(1, 612, 792, "NATIVE", text_items(MULTIPAGE_START)),
            DocumentPageLayout(2, 612, 792, "NATIVE", text_items(trailing)),
        ]
        normalize_document_layout(pages)
        candidate = MonsterBlockDetector().detect(pages)[0]
        self.assertEqual(candidate["sourcePageEnd"], 1)
        self.assertTrue(candidate["forceReview"])
        self.assertEqual(candidate["possibleContinuation"]["pageNumber"], 2)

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
        self.assertEqual(
            score_candidate(parsed, issues, 1, None),
            score_candidate(parsed, [], 1, None),
        )

    def test_spanish_dc_outlier_is_suspicious_without_autocorrection(self):
        parsed = MonsterStatBlockParser().parse(
            ASH_CAVERN_STALKER.replace(
                "Melee Weapon Attack: +5 to hit",
                "Ataque de arma cuerpo a cuerpo: +5 al ataque; CD 150",
            )
        )
        issues = validate_monster(parsed)
        self.assertTrue(any(issue["code"] == "UNUSUAL_DC" for issue in issues))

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

    def test_psm_selection_and_quality_favor_structured_statblock_text(self):
        self.assertEqual(select_initial_psm("MULTI_COLUMN"), 3)
        self.assertEqual(select_initial_psm("SINGLE_COLUMN"), 4)
        self.assertEqual(select_initial_psm("DENSE_BLOCK"), 6)
        self.assertEqual(select_initial_psm("SPARSE"), 11)
        structured = text_items(ASH_CAVERN_STALKER, confidence=0.92)
        noise = text_items("ornament page caption", confidence=0.92)
        self.assertGreater(score_ocr_items(structured), score_ocr_items(noise))

    def test_low_quality_initial_psm_selects_better_fallback(self):
        class FixturePreprocessor:
            def preprocess(self, image_path: Path):
                return PreprocessedImage(image_path, 0, 0, "SINGLE_COLUMN")

        class ControlledEngine(TesseractOcrEngine):
            def resolve_language(self, requested: str) -> str:
                return "eng"

            def version(self) -> str:
                return "fixture"

            def _attempt(self, image_path, language, psm, page_width, page_height, timeout_seconds):
                del image_path, language, page_width, page_height, timeout_seconds
                quality = 0.86 if psm == 6 else 0.31
                return text_items(ASH_CAVERN_STALKER, confidence=quality), quality

        with tempfile.TemporaryDirectory() as directory:
            image = Path(directory) / "fixture.png"
            image.touch()
            result = ControlledEngine(FixturePreprocessor()).analyze_page(
                image, "ENGLISH", 612, 792, 10
            )
            self.assertEqual(result.metadata["psm"], 6)
            self.assertTrue(result.metadata["psmFallback"])


if __name__ == "__main__":
    unittest.main()
