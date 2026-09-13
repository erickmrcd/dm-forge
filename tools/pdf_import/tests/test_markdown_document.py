from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.candidate_blocks import fragments
from tools.pdf_import.extraction import extract_document
from tools.pdf_import.extraction.pdf_extractor import _native_items
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.markdown_document import (
    document_metadata,
    extraction_version_from_markdown,
    generate_markdown,
    pages_from_markdown,
)
from tools.pdf_import.monsters import MonsterBlockDetector, MonsterStatBlockParser, validate_monster
from tools.pdf_import.normalization import candidate_for_parsing
from tools.pdf_import.process import run
from tools.pdf_import.tests.fixture_factory import hybrid_pdf, native_text_pdf
from tools.pdf_import.tests.test_monster_layout import ABILITY_FIELDS, fictional_statblock_items
from tools.pdf_import.tests.test_pipeline import (
    ASH_CAVERN_STALKER, GLASS_MARSH_HERON, MULTIPAGE_END, MULTIPAGE_START,
    FakeOcrEngine, text_items,
)


MARKDOWN_MONSTER = """# Fictional field guide

<!-- source-page: 88 -->

## Glass Marsh Heron

**Large beast, unaligned**

**Armor Class:** 13
**Hit Points:** 38 (7d10)
**Speed:** 20 ft., fly 50 ft.

| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 14 | 16 | 10 | 3 | 14 | 6 |

Senses passive Perception 12
Languages —
Challenge 1/2 (100 XP)

### Actions

#### Beak

Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 7 piercing damage.
"""


def normalized_page(text: str, number: int = 1) -> DocumentPageLayout:
    page = DocumentPageLayout(number, 612, 792, "NATIVE", text_items(text))
    normalize_document_layout([page])
    return page


def parse_markdown(markdown: str) -> list[dict]:
    return [
        MonsterStatBlockParser().parse_candidate(candidate_for_parsing(candidate))
        for candidate in MonsterBlockDetector().detect(pages_from_markdown(markdown))
    ]


class MarkdownDocumentTests(unittest.TestCase):
    def test_manual_markdown_preserves_all_heading_levels_without_geometry(self):
        markdown = """<!-- source-page: 7 -->
<!-- source-region: {"role":"MAIN","relevance":"NORMAL","index":0} -->
# First
## Second
### Third
#### Fourth
##### Fifth
###### Sixth
"""
        page = pages_from_markdown(markdown)[0]
        lines = page.regions[0]["lines"]
        self.assertEqual([line["headingLevel"] for line in lines], [1, 2, 3, 4, 5, 6])
        self.assertEqual([line["entryHeading"] for line in lines], [False, False, False, True, True, True])
        self.assertEqual([line["text"] for line in lines], ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"])

    def test_generated_markdown_projects_heading_semantics_onto_matching_geometry(self):
        geometry = normalized_page("FIELD GUIDE\nActions\nA final paragraph.")
        original_heading = next(
            line
            for region in geometry.regions
            for line in region["lines"]
            if line["text"] == "FIELD GUIDE"
        )
        markdown = generate_markdown([geometry], "DM Forge guide")
        rebuilt = pages_from_markdown(markdown, [geometry])[0]
        heading = next(
            line
            for region in rebuilt.regions
            for line in region["lines"]
            if line["text"] == "FIELD GUIDE"
        )
        actions = next(
            line
            for region in rebuilt.regions
            for line in region["lines"]
            if line["text"] == "Actions"
        )
        self.assertEqual(heading["headingLevel"], 2)
        self.assertEqual(actions["headingLevel"], 3)
        self.assertEqual((heading["x"], heading["confidence"]), (original_heading["x"], original_heading["confidence"]))
        self.assertEqual(
            tuple(rebuilt.regions[0][key] for key in ("x", "y", "width", "height")),
            tuple(geometry.regions[0][key] for key in ("x", "y", "width", "height")),
        )
        self.assertIn("markdownStart", heading)
        self.assertIn("markdownEnd", heading)

    def test_all_heading_levels_are_projected_to_matching_physical_lines(self):
        texts = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"]
        source_lines = [
            {
                "text": text,
                "x": 25 + index,
                "y": 50 + index * 20,
                "width": 200,
                "height": 13,
                "readingOrder": index,
                "confidence": 0.91,
                "items": [],
            }
            for index, text in enumerate(texts)
        ]
        geometry = DocumentPageLayout(
            4,
            640,
            900,
            "OCR",
            [],
            regions=[
                {
                    "role": "MAIN",
                    "relevance": "NORMAL",
                    "lines": source_lines,
                    "text": "\n".join(texts),
                }
            ],
        )
        markdown = "<!-- source-page: 4 -->\n" + "\n".join(
            f"{'#' * level} {text}" for level, text in enumerate(texts, 1)
        )
        lines = pages_from_markdown(markdown, [geometry])[0].regions[0]["lines"]
        self.assertEqual([line["headingLevel"] for line in lines], [1, 2, 3, 4, 5, 6])
        self.assertEqual([line["x"] for line in lines], [25, 26, 27, 28, 29, 30])
        self.assertTrue(all(line["confidence"] == 0.91 for line in lines))

    def test_entry_heading_merge_remains_parser_compatible(self):
        markdown = """<!-- source-page: 1 -->
#### Beak
Melee Weapon Attack: +5 to hit.
"""
        line = pages_from_markdown(markdown)[0].regions[0]["lines"][0]
        self.assertEqual(line["text"], "Beak. Melee Weapon Attack: +5 to hit.")
        self.assertEqual(line["headingLevel"], 4)
        self.assertFalse(line["entryHeading"])

    def test_table_cells_offsets_and_semantics_reach_candidate_fragments(self):
        markdown = """<!-- source-page: 3 -->
<!-- source-region: {"role":"MAIN","relevance":"NORMAL","index":0} -->
## Ember Ledger
| Die | Result |
| --- | --- |
| 1 | Warm light |
"""
        page = pages_from_markdown(markdown)[0]
        region = page.regions[0]
        source_fragments = fragments(page.page_number, region["lines"], region)
        self.assertEqual(source_fragments[0]["headingLevel"], 2)
        self.assertEqual(source_fragments[1]["cells"], ["Die", "Result"])
        self.assertEqual(source_fragments[2]["cells"], ["1", "Warm light"])
        self.assertTrue(all(fragment["pageNumber"] == 3 for fragment in source_fragments))
        self.assertTrue(all(fragment["markdownStart"] < fragment["markdownEnd"] for fragment in source_fragments))

    def test_manual_page_and_region_boundaries_survive_with_offsets(self):
        markdown = """<!-- source-page: 2 -->
<!-- source-region: {"role":"MAIN","relevance":"NORMAL","index":0} -->
## First region
<!-- source-region: {"role":"SECONDARY","relevance":"NORMAL","index":1} -->
Second region
<!-- source-page: 9 -->
Final page
"""
        pages = pages_from_markdown(markdown)
        self.assertEqual([page.page_number for page in pages], [2, 9])
        self.assertEqual([region["role"] for region in pages[0].regions], ["MAIN", "SECONDARY"])
        offsets = [
            (line["markdownStart"], line["markdownEnd"])
            for page in pages
            for region in page.regions
            for line in region["lines"]
        ]
        self.assertEqual(offsets, sorted(offsets))

    def test_headings_paragraphs_lists_and_special_characters_survive(self):
        page = normalized_page("FIELD GUIDE\nA paragraph with café, ñ, & <runes>.\n- First item\n- Second item\nActions\nA final paragraph.")
        markdown = generate_markdown([page], "Guide & notes", "fictional-book")
        self.assertIn("# Guide &amp; notes", markdown)
        self.assertIn("## FIELD GUIDE", markdown)
        self.assertIn("### Actions", markdown)
        self.assertIn("- First item", markdown)
        self.assertIn("café, ñ, &amp; &lt;runes&gt;", markdown)
        self.assertIn('<!-- source-document-id: "fictional-book" -->', markdown)
        document = pages_from_markdown(markdown)
        plain = "\n".join(region["text"] for region in document[0].regions)
        self.assertIn("café, ñ, & <runes>", plain)

    def test_source_text_cannot_inject_page_delimiters(self):
        page = normalized_page("SAMPLE\n<!-- source-page: 99 -->\nMore text.")
        markdown = generate_markdown([page], "Guide")
        self.assertIn("&lt;!-- source-page: 99 --&gt;", markdown)
        self.assertEqual([page.page_number for page in pages_from_markdown(markdown)], [1])

    def test_multiple_pages_keep_physical_page_references(self):
        pages = [normalized_page(ASH_CAVERN_STALKER, 3), normalized_page(GLASS_MARSH_HERON, 4)]
        markdown = generate_markdown(pages, "Guide")
        candidates = MonsterBlockDetector().detect(pages_from_markdown(markdown))
        self.assertEqual([item["sourcePageStart"] for item in candidates], [3, 4])
        self.assertEqual(len(candidates), 2)

    def test_multipage_entity_keeps_continuation(self):
        pages = [normalized_page(MULTIPAGE_START), normalized_page(MULTIPAGE_END, 2)]
        candidates = MonsterBlockDetector().detect(pages_from_markdown(generate_markdown(pages, "Guide")))
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["sourcePageEnd"], 2)
        parsed = MonsterStatBlockParser().parse_candidate(candidate_for_parsing(candidates[0]))
        self.assertEqual(parsed["legendaryActions"][0]["name"], "Wing Beat")

    def test_standalone_markdown_statblock_with_table_and_nested_headings(self):
        parsed = parse_markdown(MARKDOWN_MONSTER)[0]
        self.assertEqual(parsed["name"], "Glass Marsh Heron")
        self.assertEqual(parsed["armorClass"], 13)
        self.assertEqual([parsed[field] for field in ABILITY_FIELDS], [14, 16, 10, 3, 14, 6])
        self.assertEqual(parsed["actions"][0]["name"], "Beak")
        self.assertFalse(any(issue["severity"] == "ERROR" for issue in validate_monster(parsed)))

    def test_generated_visual_table_can_be_parsed_without_geometry_sidecar(self):
        page = DocumentPageLayout(1, 612, 792, "NATIVE", fictional_statblock_items())
        normalize_document_layout([page])
        markdown = generate_markdown([page], "Fictional cave guide")
        self.assertIn("| FUE | DES | CON | INT | SAB | CAR |", markdown)
        parsed = parse_markdown(markdown)[0]
        self.assertEqual([parsed[field] for field in ABILITY_FIELDS], [23, 16, 18, 7, 14, 12])

    def test_two_monsters_on_same_page_are_detected(self):
        page = normalized_page(ASH_CAVERN_STALKER + "\n" + GLASS_MARSH_HERON)
        parsed = parse_markdown(generate_markdown([page], "Guide"))
        self.assertEqual({item["name"] for item in parsed}, {"Ash Cavern Stalker", "Glass Marsh Heron"})

    def test_partial_entity_is_detected_and_flagged(self):
        markdown = MARKDOWN_MONSTER.replace("**Hit Points:** 38 (7d10)\n", "")
        parsed = parse_markdown(markdown)[0]
        self.assertIsNone(parsed["hitPoints"])
        self.assertTrue(any(issue["field"] == "hitPoints" for issue in validate_monster(parsed)))

    def test_invalid_content_and_empty_markdown_do_not_create_entities(self):
        self.assertEqual(parse_markdown("# A hiking journal\n\nNothing resembling a monster here."), [])
        self.assertEqual(parse_markdown(""), [])
        self.assertEqual(document_metadata(pages_from_markdown(""))["extractionStatus"], "FAILED")

    def test_edited_markdown_is_authoritative_over_original_geometry(self):
        page = normalized_page(ASH_CAVERN_STALKER)
        markdown = generate_markdown([page], "Guide").replace("Armor Class 15", "Armor Class 18")
        candidate = MonsterBlockDetector().detect(pages_from_markdown(markdown, [page]))[0]
        parsed = MonsterStatBlockParser().parse_candidate(candidate_for_parsing(candidate))
        self.assertEqual(parsed["armorClass"], 18)

    def test_duplicate_page_numbers_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            pages_from_markdown("<!-- source-page: 1 -->\nA\n<!-- source-page: 1 -->\nB")

    def test_document_metadata_keeps_source_and_markdown_pipeline_version(self):
        markdown = "<!-- document-extraction-version: fixture-pipeline/7 -->\n<!-- source-page: 1 -->\nText"
        metadata = document_metadata(
            pages_from_markdown(markdown),
            "fictional-document",
            extraction_version_from_markdown(markdown),
        )
        self.assertEqual(metadata["extractionVersion"], "fixture-pipeline/7")
        self.assertEqual(metadata["sourceDocumentId"], "fictional-document")


class MarkdownPipelineTests(unittest.TestCase):
    def test_detection_diagnostics_are_debug_only(self):
        markdown_text = """<!-- source-page: 1 -->
## Almost a class
Hit Dice: d10
Hit Points at 1st Level: 10 + Constitution modifier
Proficiencies: Light armor
Equipment: A shield
"""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            markdown = root / "class.md"
            markdown.write_text(markdown_text, encoding="utf-8")
            debug_output = root / "debug-output"
            run(
                root / "missing.pdf",
                "class-debug",
                debug_output,
                "ENGLISH",
                10,
                debug=True,
                content_type="CHARACTER_CLASSES",
                reuse_markdown=markdown,
            )
            artifact = json.loads((debug_output / "debug" / "detected-regions.json").read_text(encoding="utf-8"))
            self.assertEqual(artifact["diagnostics"][0]["contentType"], "CHARACTER_CLASSES")
            self.assertIn("CLASS_HIT_DIE_DEFINITION_MISSING", artifact["diagnostics"][0]["reasonCodes"])

            normal_output = root / "normal-output"
            run(
                root / "missing.pdf",
                "class-normal",
                normal_output,
                "ENGLISH",
                10,
                content_type="CHARACTER_CLASSES",
                reuse_markdown=markdown,
            )
            self.assertFalse((normal_output / "debug" / "detected-regions.json").exists())

    def test_native_pdf_writes_document_before_detection_and_keeps_review_candidates(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "fictional.pdf"
            output = root / "output"
            native_text_pdf(document, [ASH_CAVERN_STALKER, GLASS_MARSH_HERON])
            detect = MonsterBlockDetector.detect

            def inspect_artifacts(detector, pages):
                self.assertTrue((output / "extracted.md").is_file())
                self.assertTrue((output / "document.json").is_file())
                return detect(detector, pages)

            with patch.object(MonsterBlockDetector, "detect", inspect_artifacts), patch("tools.pdf_import.process.TesseractOcrEngine.analyze_page", side_effect=AssertionError("Native PDF must not use OCR")):
                result = run(document, "native-md", output, "AUTO", 10, title="Fictional guide", source_document_id="fictional-book")
            self.assertEqual(result["document"]["extractionStatus"], "EXTRACTED")
            self.assertEqual(result["document"]["pageCount"], 2)
            self.assertEqual(result["stats"]["ocrPages"], 0)
            self.assertEqual(len(result["candidates"]), 2)
            self.assertTrue(all(item["status"] in ("PARSED", "NEEDS_REVIEW") for item in result["candidates"]))
            self.assertIn("<!-- source-page: 2 -->", result["candidates"][1]["rawMarkdown"])
            self.assertEqual(result["candidates"][0]["rawMarkdown"], result["candidates"][0]["sourceFragments"][0]["rawMarkdown"])
            saved = json.loads((output / "document.json").read_text(encoding="utf-8"))
            self.assertEqual(saved, result["document"])

    def test_markdown_reparse_needs_neither_pdf_ocr_nor_old_result(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            markdown = root / "existing.md"
            markdown.write_text(MARKDOWN_MONSTER.replace("<!-- source-page: 88 -->", '<!-- source-page: 88 -->\n<!-- page-metadata: {"extractionMethod":"OCR"} -->'), encoding="utf-8")
            with patch("tools.pdf_import.process.extract_document", side_effect=AssertionError("Must not extract")), patch("tools.pdf_import.process.TesseractOcrEngine.version", side_effect=AssertionError("Must not invoke OCR")), patch("tools.pdf_import.process.TesseractOcrEngine.analyze_page", side_effect=AssertionError("Must not OCR")):
                result = run(root / "missing.pdf", "reparse", root / "output", "AUTO", 10, reuse_markdown=markdown, reuse_result=root / "missing-result.json")
            self.assertEqual(result["candidates"][0]["parsedData"]["name"], "Glass Marsh Heron")
            self.assertEqual(result["candidates"][0]["sourcePageStart"], 88)
            self.assertEqual((root / "output" / "extracted.md").read_text(encoding="utf-8"), markdown.read_text(encoding="utf-8"))

    def test_old_result_without_markdown_can_be_upgraded_without_pdf(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            prior = root / "legacy-result.json"
            page = normalized_page(ASH_CAVERN_STALKER)
            prior.write_text(json.dumps({"pages": [page.to_dict()]}), encoding="utf-8")
            with patch("tools.pdf_import.process.extract_document", side_effect=AssertionError("Must not extract")):
                result = run(root / "missing.pdf", "legacy", root / "output", "AUTO", 10, reuse_result=prior)
            self.assertEqual(result["document"]["extractionStatus"], "EXTRACTED")
            self.assertEqual(len(result["candidates"]), 1)

    def test_document_is_retained_if_detector_raises(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "fictional.pdf"
            native_text_pdf(document, [ASH_CAVERN_STALKER])
            with patch.object(MonsterBlockDetector, "detect", side_effect=ValueError("fixture detector failure")):
                with self.assertRaisesRegex(ValueError, "fixture detector"):
                    run(document, "failed-detection", root / "output", "AUTO", 10)
            self.assertTrue((root / "output" / "extracted.md").is_file())
            self.assertEqual(json.loads((root / "output" / "document.json").read_text(encoding="utf-8"))["extractionStatus"], "EXTRACTED")

    def test_hybrid_document_only_ocrs_image_page(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "hybrid.pdf"
            hybrid_pdf(document)
            engine = FakeOcrEngine()
            with patch("tools.pdf_import.process.TesseractOcrEngine", return_value=engine):
                result = run(document, "hybrid-md", root / "output", "AUTO", 10)
            self.assertEqual(engine.calls, 1)
            self.assertEqual(result["document"]["textPages"], 1)
            self.assertEqual(result["document"]["ocrPages"], 1)
            self.assertEqual(len(result["candidates"]), 2)

    def test_blank_and_sparse_native_pages_do_not_use_ocr(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "blank.pdf"
            native_text_pdf(document, ["", ""])
            with patch("tools.pdf_import.process.TesseractOcrEngine.analyze_page", side_effect=AssertionError("Must not OCR blank page")):
                result = run(document, "blank-md", root / "output", "AUTO", 10)
            self.assertEqual(result["document"]["pageCount"], 2)
            self.assertEqual(result["document"]["extractionStatus"], "FAILED")
            self.assertEqual(result["candidates"], [])
            native_text_pdf(root / "title.pdf", ["A short title"])
            engine = FakeOcrEngine()
            pages = extract_document(root / "title.pdf", root / "pages", "AUTO", engine, 10)
            self.assertEqual(pages[0].extraction_method, "NATIVE")
            self.assertEqual(engine.calls, 0)

    def test_problematic_native_page_does_not_abort_multipage_document(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "problem.pdf"
            native_text_pdf(document, [ASH_CAVERN_STALKER] * 3)

            def native(page):
                if page.number == 1:
                    raise RuntimeError("synthetic native failure")
                return _native_items(page)

            with patch("tools.pdf_import.extraction.pdf_extractor._native_items", side_effect=native):
                result = run(document, "partial-md", root / "output", "AUTO", 10)
            self.assertEqual(result["document"]["extractionStatus"], "PARTIAL")
            self.assertEqual(result["document"]["failedPages"], 1)
            self.assertEqual(result["document"]["pageErrors"][0]["pageNumber"], 2)
            self.assertEqual([item["sourcePageStart"] for item in result["candidates"]], [1, 3])
            self.assertIn("synthetic native failure", (root / "output" / "extracted.md").read_text(encoding="utf-8"))

    def test_render_failure_is_recorded_without_losing_native_page(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "render.pdf"
            hybrid_pdf(document)
            with patch("pymupdf.Page.get_pixmap", side_effect=RuntimeError("synthetic render failure")):
                result = run(document, "render-md", root / "output", "AUTO", 10)
            self.assertEqual(result["document"]["extractionStatus"], "PARTIAL")
            self.assertEqual(result["document"]["failedPages"], 1)
            self.assertEqual(len(result["candidates"]), 1)

    def test_all_failed_pages_still_write_failed_document_artifacts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "failed.pdf"
            native_text_pdf(document, [ASH_CAVERN_STALKER])
            with patch("tools.pdf_import.extraction.pdf_extractor._native_items", side_effect=RuntimeError("synthetic failure")):
                result = run(document, "failed-md", root / "output", "AUTO", 10)
            self.assertEqual(result["document"]["extractionStatus"], "FAILED")
            self.assertEqual(result["document"]["failedPages"], 1)
            self.assertTrue((root / "output" / "extracted.md").is_file())


if __name__ == "__main__":
    unittest.main()
