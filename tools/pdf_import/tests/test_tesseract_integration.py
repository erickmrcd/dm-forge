from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from tools.pdf_import.ocr import OcrUnavailableError, TesseractOcrEngine
from tools.pdf_import.process import run
from tools.pdf_import.tests.fixture_factory import hybrid_pdf, scanned_pdf
from tools.pdf_import.tests.test_typed_content_pipeline import EMBER_STEP, LANTERN
from tools.pdf_import.tests.test_character_options_pipeline import IRON_MEMORY, WARDEN_HEADER, WARDEN_FEATURES


class TesseractIntegrationTests(unittest.TestCase):
    """Integration fixtures use only original DM Forge test fiction."""

    def setUp(self):
        engine = TesseractOcrEngine()
        try:
            engine.version()
            languages = set(engine.installed_languages())
        except OcrUnavailableError:
            self.skipTest("SKIPPED: Tesseract unavailable")
        if "eng" not in languages or "osd" not in languages:
            self.skipTest("SKIPPED: Tesseract unavailable (eng/osd language data missing)")

    def _run_fixture(self, root: Path, name: str, **fixture_options):
        pdf = root / f"{name}.pdf"
        output = root / f"{name}-output"
        scanned_pdf(pdf, **fixture_options)
        return run(pdf, name, output, "ENGLISH", 45)

    def test_integration_real_tesseract_scanned_candidate(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self._run_fixture(Path(directory), "real-scanned")
            self.assertEqual(result["stats"]["ocrPages"], 1)
            self.assertEqual(len(result["candidates"]), 1)
            monster = result["candidates"][0]["parsedData"]
            self.assertEqual(monster["name"], "Ash Cavern Stalker")
            self.assertEqual(monster["armorClass"], 15)
            self.assertEqual(monster["hitPoints"], 52)
            self.assertEqual(monster["challengeRating"], "3")
            self.assertEqual(
                [
                    monster[field]
                    for field in (
                        "strength",
                        "dexterity",
                        "constitution",
                        "intelligence",
                        "wisdom",
                        "charisma",
                    )
                ],
                [16, 14, 15, 6, 12, 7],
            )
            metadata = result["pages"][0]["extractionMetadata"]
            self.assertEqual(metadata["ocrEngine"], "Tesseract")
            self.assertIn(metadata["psm"], (3, 4, 6, 11))

    def test_integration_real_tesseract_hybrid_document(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "hybrid.pdf"
            hybrid_pdf(pdf)
            result = run(pdf, "real-hybrid", root / "output", "ENGLISH", 45)
            self.assertEqual(result["stats"]["nativePages"], 1)
            self.assertEqual(result["stats"]["ocrPages"], 1)
            self.assertEqual(len(result["candidates"]), 2)

    def test_integration_real_tesseract_deskews_three_degrees(self):
        with tempfile.TemporaryDirectory() as directory:
            result = self._run_fixture(Path(directory), "deskew", angle=3)
            metadata = result["pages"][0]["extractionMetadata"]
            self.assertGreater(abs(metadata["detectedDeskewAngle"]), 1)
            self.assertEqual(result["candidates"][0]["parsedData"]["armorClass"], 15)

    def test_integration_real_tesseract_corrects_rotated_pages(self):
        for orientation in (90, 180):
            with self.subTest(orientation=orientation), tempfile.TemporaryDirectory() as directory:
                result = self._run_fixture(
                    Path(directory), f"rotated-{orientation}", orientation=orientation
                )
                metadata = result["pages"][0]["extractionMetadata"]
                self.assertIn(metadata["detectedRotation"], (90, 180, 270))
                self.assertEqual(result["candidates"][0]["parsedData"]["hitPoints"], 52)

    def test_integration_real_tesseract_scanned_spell(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "spell.pdf"
            scanned_pdf(pdf, text=EMBER_STEP)
            result = run(pdf, "ocr-spell", root / "output", "ENGLISH", 45, content_type="SPELLS")
            self.assertEqual(result["stats"]["ocrPages"], 1)
            self.assertEqual(result["candidates"][0]["parsedData"]["school"], "CONJURATION")

    def test_integration_real_tesseract_scanned_magic_item(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "magic-item.pdf"
            scanned_pdf(pdf, text=LANTERN)
            result = run(pdf, "ocr-item", root / "output", "ENGLISH", 45, content_type="MAGIC_ITEMS")
            self.assertEqual(result["stats"]["ocrPages"], 1)
            self.assertEqual(result["candidates"][0]["parsedData"]["rarity"], "RARE")

    def test_integration_real_tesseract_scanned_class_table(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "warden.pdf"
            scanned_pdf(pdf, text=WARDEN_HEADER + "\n" + WARDEN_FEATURES)
            result = run(pdf, "ocr-class", root / "output", "ENGLISH", 45, content_type="CHARACTER_CLASSES")
            self.assertEqual(result["stats"]["ocrPages"], 1)
            parsed = result["candidates"][0]["parsedData"]
            self.assertEqual((parsed["name"], parsed["hitDie"]), ("WARDEN", 10))
            self.assertTrue(parsed["progression"])
            self.assertIn("proficiencyBonus", parsed["progression"][0])

    def test_integration_real_tesseract_scanned_feat(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            pdf = root / "iron-memory.pdf"
            scanned_pdf(pdf, text=IRON_MEMORY)
            result = run(pdf, "ocr-feat", root / "output", "ENGLISH", 45, content_type="FEATS")
            self.assertEqual(result["stats"]["ocrPages"], 1)
            self.assertEqual(result["candidates"][0]["parsedData"]["name"], "IRON MEMORY")


if __name__ == "__main__":
    unittest.main()
