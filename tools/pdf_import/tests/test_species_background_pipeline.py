from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from tools.pdf_import.backgrounds import BackgroundSectionDetector, BackgroundSectionParser
from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.markdown_document import pages_from_markdown
from tools.pdf_import.process import run
from tools.pdf_import.species import SpeciesSectionDetector, SpeciesSectionParser
from tools.pdf_import.species.validator import validate_species
from tools.pdf_import.tests.fixture_factory import native_text_pdf, scanned_pdf


EMBERKIN_ONE = """Species: EMBERKIN
Emberkin are wholly fictional people shaped by warm volcanic winds.
Creature Type: Humanoid
Size: Medium
Speed: 30 ft.
Languages: Common, Ignan
Ability Score Increase: +2 Strength, +1 Constitution
Traits
Ashborn Resilience.
You remain steady when harmless ash clouds obscure the road.
Ember Sight.
You can pick out warm silhouettes through light smoke.
"""

EMBERKIN_TWO = """Cinder Step.
Once after a rest, you cross a short patch of loose cinders without leaving tracks.
Variant: VOLCANIC EMBERKIN
Variant Traits
Lava Surefootedness.
You keep your footing on warm, uneven stone.
Caldera Voice.
Your voice carries clearly over the rumble of distant vents.
"""

RACE_FIXTURE = """Race: ASHLAND KIN
This fictional 2014-style entry retains its source terminology.
Size: Small or Medium
Speed: 30 ft.
Languages: Common and one language of your choice
Traits
Dust Listener.
You notice subtle changes in drifting dust.
"""

SPANISH_SPECIES = """Especie: LUMBRINO
Una especie ficticia de los valles de bruma.
Tamano: Pequeno
Velocidad: 25 pies
Idiomas: Comun, Primordial
Rasgos
Oido de Bruma.
Puedes distinguir ecos suaves en la niebla.
"""

STANDALONE_VARIANT = """New Emberkin Variant
VOLCANIC EMBERKIN
Parent Species: EMBERKIN
Variant Traits
Magma Memory.
You remember the safest path across stone you touched during the last hour.
Vent Walker.
You ignore harmless sulfurous drafts.
"""

MISSING_PARENT_VARIANT = """New Species Variant
GLASS EMBERKIN
Variant Traits
Prism Step.
You leave a brief harmless glimmer when you cross polished stone.
"""

SECOND_SPECIES = """Species: MOSSFOLK
A second wholly fictional Species.
Size: Small
Speed: 25 ft.
Languages: Common, Sylvan
Traits
Moss Mantle.
Soft moss hides the sound of your careful steps.
"""

RUIN_CARTOGRAPHER_ONE = """Background: RUIN CARTOGRAPHER
You preserve routes through fictional ruins before weather erases them.
Skill Proficiencies: Investigation, Survival
Tool Proficiency: Cartographer's Tools
Languages: One of your choice
Equipment: A charcoal case, blank vellum, measuring cord, and a weathered map tube
Feature: Forgotten Roads
You can reconstruct a recently collapsed route from marks, drafts, and measured distances.
Suggested Characteristics
"""

RUIN_CARTOGRAPHER_TABLES = """Personality Traits d8
1 I measure a doorway before I admire it.
2 I sketch every crossroads from three angles.
Ideals d6
1 Preservation. A route remembered can save a future traveler.
2 Curiosity. Blank spaces invite careful questions.
Bonds d6
1 My first mentor vanished while mapping a sealed stair.
2 I carry the unfinished chart of a ruined observatory.
Flaws d6
1 I trust a neat map more readily than a nervous witness.
2 I keep measuring when prudence says to leave.
"""

BACKGROUND_2024 = """Background: STAR HARBOR COURIER
A fictional 2024-style origin for messengers who read night beacons.
Ability Scores: Dexterity, Intelligence, Wisdom
Origin Feat: Patient Listener
Skill Proficiencies: Insight, Perception
Tool Proficiency: Navigator's Tools
Equipment: A signal lantern, travel clothes, and a sealed dispatch case
"""

SPANISH_BACKGROUND = """Trasfondo: VIGIA DE PUENTES
Un trasfondo ficticio para viajeros atentos.
Competencias con habilidades: Perspicacia, Supervivencia
Competencia con herramientas: Herramientas de carpintero
Idiomas: Comun
Equipo: Cuerda, tiza y un cuaderno
Rasgo: Paso Seguro
Recuerdas la estructura de cada puente que inspeccionas con calma.
"""

SECOND_BACKGROUND = """Background: LANTERN ARCHIVIST
A separate fictional Background.
Skill Proficiencies: History, Investigation
Tool Proficiency: Calligrapher's Supplies
Languages: Common
Equipment: A hooded lantern and index cards
Feature: Ordered Shelves
You can quickly retrace where you filed a record you handled personally.
"""


def items(text: str, page_number: int, method: str = "NATIVE") -> list[DocumentTextItem]:
    return [
        DocumentTextItem(
            text=line,
            x=40,
            y=60 + index * 19,
            width=520,
            height=11,
            block=page_number,
            line=index,
            confidence=0.94,
        )
        for index, line in enumerate(text.strip().splitlines())
    ]


def page(number: int, text: str, method: str = "NATIVE") -> DocumentPageLayout:
    value = DocumentPageLayout(number, 612, 792, method, items(text, number, method))
    normalize_document_layout([value])
    return value


class SpeciesPipelineTests(unittest.TestCase):
    def parse(self, pages: list[DocumentPageLayout]) -> tuple[dict, dict]:
        candidate = SpeciesSectionDetector().detect(pages)[0]
        return candidate, SpeciesSectionParser().parse_candidate(candidate)

    def test_species_race_english_and_spanish_terminology(self):
        _candidate, species = self.parse([page(1, EMBERKIN_ONE)])
        self.assertEqual(species["name"], "EMBERKIN")
        self.assertEqual(species["sourceEntityTerm"], "Species")
        self.assertEqual(species["size"], "MEDIUM")
        self.assertEqual(species["walkSpeed"], 30)
        self.assertEqual(species["languages"], ["Common", "Ignan"])
        self.assertEqual(species["abilityScoreBonuses"], [
            {"ability": "STRENGTH", "bonus": 2},
            {"ability": "CONSTITUTION", "bonus": 1},
        ])
        _candidate, race = self.parse([page(2, RACE_FIXTURE)])
        self.assertEqual(race["sourceEntityTerm"], "Race")
        self.assertIsNone(race["size"])
        self.assertEqual(race["sizeOptions"], ["SMALL", "MEDIUM"])
        self.assertEqual(race["languageChoiceCount"], 1)
        _candidate, spanish = self.parse([page(3, SPANISH_SPECIES)])
        self.assertEqual(spanish["name"], "LUMBRINO")
        self.assertEqual(spanish["walkSpeed"], 25)

    def test_discarded_species_page_exposes_stable_diagnostics(self):
        detector = SpeciesSectionDetector()
        detected = detector.detect([
            page(
                5,
                """ASHLING
Size: Medium
Speed: 30 feet
Languages: Common
A quiet people shaped by warm river stones.
""",
            )
        ])
        self.assertEqual(detected, [])
        self.assertEqual(detector.diagnostics[0]["pageNumber"], 5)
        self.assertEqual(detector.diagnostics[0]["contentType"], "SPECIES")
        self.assertFalse(detector.diagnostics[0]["matched"])
        self.assertTrue(detector.diagnostics[0]["signals"]["size"])
        self.assertIn("SPECIES_ENTITY_SIGNAL_MISSING", detector.diagnostics[0]["reasonCodes"])
        self.assertIn("SPECIES_CORE_SIGNALS_INSUFFICIENT", detector.diagnostics[0]["reasonCodes"])

    def test_multipage_traits_variant_and_provenance(self):
        candidate, parsed = self.parse([page(14, EMBERKIN_ONE), page(15, EMBERKIN_TWO)])
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (14, 15))
        self.assertEqual([trait["name"] for trait in parsed["traits"]], ["Ashborn Resilience", "Ember Sight", "Cinder Step"])
        self.assertEqual(parsed["traits"][-1]["pageStart"], 15)
        self.assertEqual(parsed["variants"][0]["name"], "VOLCANIC EMBERKIN")
        self.assertEqual([trait["name"] for trait in parsed["variants"][0]["traits"]], ["Lava Surefootedness", "Caldera Voice"])

    def test_standalone_variant_and_parent(self):
        candidate, parsed = self.parse([page(22, STANDALONE_VARIANT)])
        self.assertEqual(candidate["candidateKind"], "VARIANT")
        self.assertEqual(parsed["parentSpeciesName"], "EMBERKIN")
        self.assertEqual(parsed["variant"]["name"], "VOLCANIC EMBERKIN")

    def test_standalone_variant_without_parent_requires_review(self):
        candidate, parsed = self.parse([page(23, MISSING_PARENT_VARIANT)])
        self.assertEqual(candidate["candidateKind"], "VARIANT")
        self.assertIsNone(parsed["parentSpeciesName"])
        issues = validate_species(parsed)
        self.assertIn("PARENT_NOT_DETECTED", [issue["code"] for issue in issues])

    def test_two_species_are_not_mixed(self):
        detected = SpeciesSectionDetector().detect([
            page(14, EMBERKIN_ONE),
            page(15, EMBERKIN_TWO),
            page(16, SECOND_SPECIES),
        ])
        self.assertEqual(len(detected), 2)
        self.assertEqual(detected[0]["sourcePageEnd"], 15)
        names = [SpeciesSectionParser().parse_candidate(candidate)["name"] for candidate in detected]
        self.assertEqual(names, ["EMBERKIN", "MOSSFOLK"])

    def test_new_chapter_is_not_joined_to_species(self):
        chapter = "\n".join(
            [
                "CHAPTER NINE",
                "THE EMBER ROAD",
                "This is unrelated travel lore.",
                "Caravans cross at dawn.",
                "Old stones mark the way.",
                "No Species fields appear here.",
                "A bell rings at sunset.",
                "The road continues north.",
            ]
        )
        detected = SpeciesSectionDetector().detect(
            [page(1, EMBERKIN_ONE), page(2, EMBERKIN_TWO), page(3, chapter)]
        )
        self.assertEqual(detected[0]["sourcePageEnd"], 2)
        self.assertEqual(detected[0]["possibleContinuation"]["pageNumber"], 3)

    def test_native_two_column_and_worker_contract(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "species-native.pdf"
            native_text_pdf(document, [EMBERKIN_ONE + "\n---COLUMN---\n" + EMBERKIN_TWO], two_columns=True)
            result = run(document, "species-native", root / "output", "ENGLISH", 30, content_type="SPECIES")
            self.assertEqual(result["contentType"], "SPECIES")
            self.assertEqual(result["stats"]["detectedSpecies"], 1)
            self.assertEqual(result["stats"]["detectedVariants"], 1)

    def test_markdown_heading_depth_does_not_control_species_detection(self):
        for level in (1, 2, 3):
            with self.subTest(level=level):
                field_level = min(level + 2, 6)
                markdown = f"""<!-- source-page: {level} -->
{'#' * level} Emberkin
{'#' * (level + 1)} Species Traits
{'#' * field_level} Creature Type
Humanoid
{'#' * field_level} Size
Medium
{'#' * field_level} Speed
30 feet
{'#' * field_level} Ashborn Resilience
You resist harmless ash.
"""
                candidate, parsed = self.parse(pages_from_markdown(markdown))
                self.assertEqual(parsed["name"], "Emberkin")
                self.assertEqual(parsed["creatureType"], "Humanoid")
                self.assertEqual(parsed["size"], "MEDIUM")
                self.assertEqual(parsed["walkSpeed"], 30)
                self.assertEqual([trait["name"] for trait in parsed["traits"]], ["Ashborn Resilience"])
                self.assertEqual(candidate["sourceFragments"][0]["headingLevel"], level)

    def test_semantic_traits_continue_across_pages_with_offsets(self):
        markdown = """<!-- source-page: 14 -->
## Emberkin
### Species Traits
#### Size
Medium
#### Speed
30 feet
#### Languages
Common
#### Ashborn Resilience
You resist harmless ash.
<!-- source-page: 15 -->
#### Cinder Step
You cross loose cinders without leaving tracks.
"""
        candidate, parsed = self.parse(pages_from_markdown(markdown))
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (14, 15))
        self.assertEqual([trait["name"] for trait in parsed["traits"]], ["Ashborn Resilience", "Cinder Step"])
        self.assertEqual(parsed["traits"][-1]["pageStart"], 15)
        self.assertTrue(all("markdownStart" in fragment and "markdownEnd" in fragment for fragment in candidate["sourceFragments"]))
        self.assertEqual(
            [fragment["markdownStart"] for fragment in candidate["sourceFragments"]],
            sorted(fragment["markdownStart"] for fragment in candidate["sourceFragments"]),
        )

    def test_structural_lineages_are_nested_under_the_species(self):
        markdown = """<!-- source-page: 20 -->
# Emberkin
## Species Traits
### Size: Medium
### Speed: 30 feet
### Languages: Common
### Ash Step
You cross harmless ash safely.
## Emberkin Lineages
### Cinderborn
#### Cinder Memory
You remember warm paths.
### Glassborn
#### Prism Step
You leave a harmless glimmer.
"""
        candidate, parsed = self.parse(pages_from_markdown(markdown))
        self.assertEqual(candidate["candidateKind"], "SPECIES")
        self.assertEqual([trait["name"] for trait in parsed["traits"]], ["Ash Step"])
        self.assertEqual([variant["name"] for variant in parsed["variants"]], ["Cinderborn", "Glassborn"])
        self.assertEqual(parsed["variants"][0]["variantType"], "LINEAGE")
        self.assertEqual(parsed["variants"][0]["traits"][0]["name"], "Cinder Memory")

    def test_two_semantic_species_on_one_page_are_separate_candidates(self):
        markdown = """<!-- source-page: 30 -->
# Emberkin
## Species Traits
### Size: Medium
### Speed: 30 feet
### Languages: Common
### Ash Step
You cross ash safely.
# Mossfolk
## Species Traits
### Size: Small
### Speed: 25 feet
### Languages: Common
### Moss Mantle
You move quietly.
"""
        candidates = SpeciesSectionDetector().detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 2)
        self.assertEqual(
            [SpeciesSectionParser().parse_candidate(candidate)["name"] for candidate in candidates],
            ["Emberkin", "Mossfolk"],
        )
        self.assertTrue(all(candidate["sourcePageStart"] == candidate["sourcePageEnd"] == 30 for candidate in candidates))
        self.assertLessEqual(
            candidates[0]["sourceFragments"][-1]["markdownEnd"],
            candidates[1]["sourceFragments"][0]["markdownStart"],
        )

    def test_explicit_entity_heading_does_not_duplicate_nested_name_heading(self):
        markdown = """<!-- source-page: 31 -->
## Species
### Emberkin
#### Species Traits
##### Size: Medium
##### Speed: 30 feet
##### Languages: Common
##### Ash Step
You cross ash safely.
"""
        candidates = SpeciesSectionDetector().detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 1)
        self.assertEqual(SpeciesSectionParser().parse_candidate(candidates[0])["name"], "Emberkin")

    def test_narrative_mentions_and_monster_blocks_are_rejected_observably(self):
        narrative = """<!-- source-page: 40 -->
# Peoples of the Ash Coast
Scholars compare the size and speed of each community.
Their languages change between valleys.
Stories exaggerate their traits over time.
"""
        monster = """<!-- source-page: 41 -->
# Ash Stalker
Medium humanoid, neutral
Armor Class: 14
Hit Points: 45
Speed: 30 ft.
Languages: Common
Challenge: 3
## Traits
### Ash Step
The stalker moves through ash without a trace.
"""
        detector = SpeciesSectionDetector()
        self.assertEqual(detector.detect(pages_from_markdown(narrative + monster)), [])
        by_page = {item["pageNumber"]: item for item in detector.diagnostics}
        self.assertIn("SPECIES_CORE_SIGNALS_INSUFFICIENT", by_page[40]["reasonCodes"])
        self.assertIn("SPECIES_MONSTER_BLOCK_REJECTED", by_page[41]["reasonCodes"])
        self.assertTrue(by_page[41]["signals"]["monsterBlock"])
        self.assertTrue(by_page[40]["missingRequiredSignals"])

    def test_npc_profile_is_not_a_playable_species(self):
        markdown = """<!-- source-page: 42 -->
# Ember Guide NPC
## Species Traits
### Size: Medium
### Speed: 30 feet
### Languages: Common
### Helpful Route
The guide recalls a safe path.
"""
        detector = SpeciesSectionDetector()
        self.assertEqual(detector.detect(pages_from_markdown(markdown)), [])
        self.assertIn("SPECIES_NPC_BLOCK_REJECTED", detector.diagnostics[0]["reasonCodes"])

    def test_unassociated_species_summary_table_is_rejected(self):
        markdown = """<!-- source-page: 43 -->
# Species Summary
| Size | Speed | Languages | Traits |
| --- | --- | --- | --- |
| Medium | 30 feet | Common | Ash Step |
"""
        detector = SpeciesSectionDetector()
        self.assertEqual(detector.detect(pages_from_markdown(markdown)), [])
        self.assertIn(
            "SPECIES_UNASSOCIATED_TABLE_REJECTED",
            detector.diagnostics[0]["reasonCodes"],
        )

    def test_diagnostics_explain_acceptance_and_candidate_boundaries(self):
        markdown = """<!-- source-page: 52 -->
## Emberkin
### Racial Traits
#### Size: Medium
#### Speed: 30 feet
#### Languages: Common
#### Ash Step
You cross ash safely.
"""
        detector = SpeciesSectionDetector()
        candidates = detector.detect(pages_from_markdown(markdown))
        accepted = next(item for item in detector.diagnostics if item["matched"])
        self.assertEqual(len(candidates), 1)
        self.assertIn("SPECIES_CANDIDATE_ACCEPTED", accepted["reasonCodes"])
        self.assertEqual(accepted["missingRequiredSignals"], [])
        self.assertEqual(accepted["regionStart"]["pageNumber"], 52)
        self.assertEqual(accepted["regionEnd"]["pageNumber"], 52)
        self.assertIn("markdownStart", accepted["regionStart"])
        self.assertIn("markdownEnd", accepted["regionEnd"])

    def test_legacy_layout_without_markdown_semantics_remains_supported(self):
        candidate, parsed = self.parse([page(61, EMBERKIN_ONE)])
        self.assertNotIn("headingLevel", candidate["sourceFragments"][0])
        self.assertEqual(parsed["name"], "EMBERKIN")
        self.assertEqual(len(parsed["traits"]), 2)


class BackgroundPipelineTests(unittest.TestCase):
    def parse(self, pages: list[DocumentPageLayout]) -> tuple[dict, dict]:
        candidate = BackgroundSectionDetector().detect(pages)[0]
        return candidate, BackgroundSectionParser().parse_candidate(candidate)

    def test_2014_background_fields_feature_and_tables(self):
        candidate, parsed = self.parse([page(42, RUIN_CARTOGRAPHER_ONE), page(43, RUIN_CARTOGRAPHER_TABLES)])
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (42, 43))
        self.assertEqual(parsed["name"], "RUIN CARTOGRAPHER")
        self.assertEqual(parsed["skillProficiencies"], ["Investigation", "Survival"])
        self.assertEqual(parsed["toolProficiencies"], ["Cartographer's Tools"])
        self.assertEqual(parsed["languageChoiceCount"], 1)
        self.assertEqual(parsed["features"][0]["name"], "Forgotten Roads")
        self.assertEqual([table["type"] for table in parsed["characteristicTables"]], ["PERSONALITY_TRAIT", "IDEAL", "BOND", "FLAW"])
        self.assertEqual(parsed["characteristicTables"][0]["entries"][0], {"roll": 1, "text": "I measure a doorway before I admire it."})

    def test_spanish_and_2024_shape(self):
        _candidate, spanish = self.parse([page(1, SPANISH_BACKGROUND)])
        self.assertEqual(spanish["name"], "VIGIA DE PUENTES")
        self.assertEqual(spanish["features"][0]["name"], "Paso Seguro")
        _candidate, modern = self.parse([page(2, BACKGROUND_2024)])
        self.assertEqual(modern["originFeatText"], "Patient Listener")
        self.assertEqual(modern["abilityScoreOptions"], ["DEXTERITY", "INTELLIGENCE", "WISDOM"])

    def test_false_continuation_between_backgrounds(self):
        detected = BackgroundSectionDetector().detect([
            page(42, RUIN_CARTOGRAPHER_ONE),
            page(43, RUIN_CARTOGRAPHER_TABLES),
            page(44, SECOND_BACKGROUND),
        ])
        self.assertEqual(len(detected), 2)
        self.assertEqual(detected[0]["sourcePageEnd"], 43)

    def test_new_chapter_is_not_joined_to_background(self):
        chapter = "\n".join(
            [
                "CHAPTER FIVE",
                "RUINS OF THE NORTH",
                "This is unrelated setting lore.",
                "A tower overlooks the valley.",
                "Travelers avoid the old gate.",
                "The river bends west.",
                "No Background fields appear here.",
                "Night falls early.",
            ]
        )
        detected = BackgroundSectionDetector().detect(
            [page(42, RUIN_CARTOGRAPHER_ONE), page(43, RUIN_CARTOGRAPHER_TABLES), page(44, chapter)]
        )
        self.assertEqual(detected[0]["sourcePageEnd"], 43)
        self.assertEqual(detected[0]["possibleContinuation"]["pageNumber"], 44)

    def test_native_worker_multipage(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "background-native.pdf"
            native_text_pdf(document, [RUIN_CARTOGRAPHER_ONE, RUIN_CARTOGRAPHER_TABLES, SECOND_BACKGROUND])
            result = run(document, "background-native", root / "output", "ENGLISH", 30, content_type="BACKGROUNDS")
            self.assertEqual(result["stats"]["detectedBackgrounds"], 2)
            self.assertEqual(result["stats"]["characteristicTables"], 4)
            first_table = result["candidates"][0]["parsedData"]["characteristicTables"][0]
            self.assertEqual(first_table["entries"][0]["roll"], 1)
            self.assertIn("doorway", first_table["entries"][0]["text"].lower())

    @unittest.skipUnless(shutil.which("tesseract"), "Tesseract is not installed")
    def test_real_ocr_species_and_characteristic_table(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            species_pdf = root / "species-ocr.pdf"
            scanned_pdf(species_pdf, EMBERKIN_ONE)
            species = run(species_pdf, "species-ocr", root / "species-output", "ENGLISH", 60, content_type="SPECIES")
            self.assertEqual(species["stats"]["ocrPages"], 1)
            self.assertEqual(species["candidates"][0]["parsedData"]["name"], "EMBERKIN")

            background_pdf = root / "background-ocr.pdf"
            scanned_pdf(background_pdf, RUIN_CARTOGRAPHER_ONE + "\n" + RUIN_CARTOGRAPHER_TABLES)
            background = run(background_pdf, "background-ocr", root / "background-output", "ENGLISH", 60, content_type="BACKGROUNDS")
            self.assertEqual(background["stats"]["ocrPages"], 1)
            tables = background["candidates"][0]["parsedData"]["characteristicTables"]
            self.assertTrue(tables)
            self.assertEqual(tables[0]["entries"][0]["roll"], 1)
            self.assertIn("doorway", tables[0]["entries"][0]["text"].lower())


if __name__ == "__main__":
    unittest.main()
