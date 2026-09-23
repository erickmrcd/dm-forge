from __future__ import annotations

import unittest
import tempfile
from pathlib import Path

from tools.pdf_import.character_classes import ClassSectionDetector, ClassSectionParser
from tools.pdf_import.character_classes.parser import _flat_progression_is_stronger
from tools.pdf_import.character_classes.validator import validate_character_option
from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.feats import FeatBlockDetector, FeatBlockParser
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.markdown_document import pages_from_markdown
from tools.pdf_import.process import run
from tools.pdf_import.tests.fixture_factory import native_text_pdf


WARDEN_HEADER = """WARDEN
Hit Points
Hit Dice: d10 per warden level
Primary Ability: Wisdom
Saving Throws: Strength, Wisdom
Proficiencies
Armor: Light armor, medium armor, shields
Weapons: Simple weapons
Tools: Herbalism kit
Skills: Choose two nature skills
Equipment: A shield and a traveler's pack
Level Proficiency Bonus Features Wards
1 +2 Guardian's Mark 2
2 +2 Earthen Step 2
3 +2 Warden Path 3
"""

WARDEN_FEATURES = """CLASS FEATURES
Level 1
Guardian's Mark
You place an original protective mark that warns nearby allies of danger.
Level 2
Earthen Step
You cross loose stone without disturbing it and leave no ordinary trail.
Level 3
Warden Path
You choose a path that shapes how your vigilance protects the wild frontier.
"""

STONE_SENTINEL = """PATH OF THE STONE SENTINEL
Level 3
Sentinel Stance
You root your footing and shelter a nearby ally behind a wall of patient stone.
Level 7
Granite Reprisal
When a marked creature strikes your ally, stone answers with a harmless warning crack.
"""

BARD = """BARD
Hit Points
Hit Dice: d8 per bard level
Primary Ability: Charisma
Saving Throws: Dexterity, Charisma
Proficiencies
Armor: Light armor
Weapons: Simple weapons
Equipment: A musical instrument
Level Proficiency Bonus Features
1 +2 First Chord
"""

SUPPLEMENT = """New Subclass Option
PATH OF THE STONE SENTINEL
for Warden
Level 3
Sentinel Stance
You root your footing and shelter a nearby ally behind patient stone.
Level 7
Granite Reprisal
Stone answers when an ally is threatened nearby.
"""

IRON_MEMORY = """IRON MEMORY
Prerequisite: Level 4+
You have trained your memory against distraction. You can perfectly recall a short route traveled during the last day.
"""

PATIENT_LISTENER = """PATIENT LISTENER
You attend to every careful word spoken nearby and can summarize the exchange with unusual clarity after a short rest.
"""


def items(text: str, page_number: int, x: float = 40, start_y: float = 60, width: float = 500) -> list[DocumentTextItem]:
    return [
        DocumentTextItem(text=line, x=x, y=start_y + index * 18, width=width, height=11, block=page_number, line=index, confidence=0.93)
        for index, line in enumerate(text.strip().splitlines())
    ]


def page(number: int, text: str, method: str = "NATIVE") -> DocumentPageLayout:
    result = DocumentPageLayout(number, 612, 792, method, items(text, number))
    normalize_document_layout([result])
    return result


def progression_page(number: int = 2) -> DocumentPageLayout:
    cells = [
        ("Level", 40, 80), ("Proficiency Bonus", 110, 80), ("Features", 250, 80), ("Wards", 450, 80),
        ("1", 40, 105), ("+2", 110, 105), ("Guardian's Mark", 250, 105), ("2", 450, 105),
        ("2", 40, 130), ("+2", 110, 130), ("Earthen Step", 250, 130), ("2", 450, 130),
        ("3", 40, 155), ("+2", 110, 155), ("Warden Path", 250, 155), ("3", 450, 155),
    ]
    value = DocumentPageLayout(number, 612, 792, "NATIVE", [
        DocumentTextItem(text=text, x=x, y=y, width=90, height=11, block=number, line=index, confidence=0.95)
        for index, (text, x, y) in enumerate(cells)
    ])
    normalize_document_layout([value])
    return value


class CharacterClassPipelineTests(unittest.TestCase):
    def parse(self, pages: list[DocumentPageLayout]) -> tuple[dict, dict]:
        candidate = ClassSectionDetector().detect(pages)[0]
        return candidate, ClassSectionParser().parse_candidate(candidate)

    def test_heading_aware_artificer_structure_preserves_fields_features_and_subclasses(self):
        markdown = """<!-- source-page: 40 -->
# Artificer
A maker turns patient craft into practical magic.
## Artificer Progression
| Level | Proficiency Bonus | Features | Infusions |
| --- | --- | --- | --- |
| 1 | +2 | Magical Tinkering, Spellcasting | 0 |
| 2 | +2 | Infuse Item | 2 |
| 3 | +2 | Artificer Specialist | 2 |
<!-- source-page: 41 -->
## Class Features
### Hit Points
### Hit Dice
1d8 per artificer level
### Proficiencies
#### Armor
Light armor, medium armor, shields
#### Tools
Thieves' tools, tinker's tools
### Equipment
A light hammer and a pack
### Magical Tinkering
At level 1, you awaken a harmless spark in a Tiny object.
### Spellcasting
At level 1, you prepare practical spells from the class list.
<!-- source-page: 42 -->
## Artificer Specialists
### Alchemical Adept
Adept specialists combine reagents with deliberate care.
#### Experimental Draft
At level 3, you prepare a useful experimental mixture.
### Steel Guardian
These specialists shape protective metal companions.
#### Guardian Model
At level 3, you assemble a compact defensive guardian.
"""
        detector = ClassSectionDetector()
        candidates = detector.detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 1)
        candidate = candidates[0]
        parsed = ClassSectionParser().parse_candidate(candidate)
        self.assertEqual(parsed["name"], "Artificer")
        self.assertEqual(parsed["description"], "A maker turns patient craft into practical magic.")
        self.assertEqual(parsed["hitDie"], 8)
        self.assertEqual(parsed["armorProficiencies"], ["Light armor", "medium armor", "shields"])
        self.assertEqual(parsed["toolProficiencies"], ["Thieves' tools", "tinker's tools"])
        self.assertEqual([row["level"] for row in parsed["progression"]], [1, 2, 3])
        self.assertEqual([feature["name"] for feature in parsed["features"]], ["Magical Tinkering", "Spellcasting"])
        self.assertEqual([subclass["name"] for subclass in parsed["subclasses"]], ["Alchemical Adept", "Steel Guardian"])
        self.assertTrue(all(subclass["parentClassName"] == "Artificer" for subclass in parsed["subclasses"]))
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (40, 42))
        self.assertTrue(any(fragment.get("cells") for fragment in candidate["sourceFragments"]))
        self.assertTrue(all("markdownStart" in fragment and "markdownEnd" in fragment for fragment in candidate["sourceFragments"]))
        self.assertTrue(any(fragment.get("headingLevel") == 4 for fragment in candidate["sourceFragments"]))
        self.assertTrue(any("entryHeading" in fragment for fragment in candidate["sourceFragments"]))
        self.assertTrue(all("regionRole" in fragment for fragment in candidate["sourceFragments"]))
        self.assertEqual(set(candidate["region"]), {"x", "y", "width", "height"})
        self.assertIn("CLASS_CANDIDATE_ACCEPTED", detector.diagnostics[0]["reasonCodes"])
        self.assertEqual(detector.diagnostics[0]["regionStart"]["markdownStart"], candidate["sourceFragments"][0]["markdownStart"])
        self.assertEqual(detector.diagnostics[0]["regionEnd"]["pageNumber"], 42)

    def test_progression_table_split_across_pages_keeps_rows_and_sources(self):
        markdown = """<!-- source-page: 6 -->
### Lantern Keeper
#### Progression
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 1 | +2 | Guiding Flame |
<!-- source-page: 7 -->
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 2 | +2 | Patient Beacon |
<!-- source-page: 8 -->
#### Class Features
##### Hit Points
##### Hit Dice
1d8 per lantern keeper level
##### Proficiencies
Light armor and simple weapons
##### Equipment
A lantern and a travel pack
##### Guiding Flame
At level 1, your lantern marks a safe path through nearby mist.
##### Patient Beacon
At level 2, its steady light reassures companions on a difficult road.
"""
        candidate, parsed = self.parse(pages_from_markdown(markdown))
        self.assertEqual(parsed["name"], "Lantern Keeper")
        self.assertEqual([row["level"] for row in parsed["progression"]], [1, 2])
        self.assertEqual([row["sourcePage"] for row in parsed["progression"]], [6, 7])
        self.assertEqual(candidate["sourcePageEnd"], 8)

    def test_two_heading_aware_classes_on_one_page_have_exact_boundaries(self):
        markdown = """<!-- source-page: 9 -->
# Warden
## Hit Points
## Hit Dice
1d10 per warden level
## Proficiencies
Light armor
## Equipment
A shield
## Progression
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 1 | +2 | Guardian Mark |
# Beaconer
## Hit Points
## Hit Dice
1d8 per beaconer level
## Proficiencies
Simple weapons
## Equipment
A lantern
## Progression
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 1 | +2 | Beacon Light |
"""
        candidates = ClassSectionDetector().detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 2)
        parsed = [ClassSectionParser().parse_candidate(candidate) for candidate in candidates]
        self.assertEqual([item["name"] for item in parsed], ["Warden", "Beaconer"])
        self.assertNotIn("Beaconer", candidates[0]["rawText"])
        self.assertEqual(candidates[0]["sourceFragments"][-1]["cells"], ["1", "+2", "Guardian Mark"])

    def test_flat_peer_headings_keep_the_intro_title_as_the_class_name(self):
        markdown = """<!-- source-page: 10 -->
## FORJADORES
Los forjadores convierten una disciplina paciente en herramientas extraordinarias.
Su trabajo mezcla estudio, oficio y una gran atención a los detalles.
Cada creación refleja el camino elegido por su autor.
## VIDA ENTRE TALLERES
Muchos forjadores aprenden mientras viajan de ciudad en ciudad.
## CREACIÓN DE UN FORJADOR
Escoge el tipo de taller en el que comenzó tu aprendizaje.
<!-- source-page: 11 -->
## Puntos de golpe
## Dados de Golpe
1d8 por nivel de forjador
## Competencias
Armadura ligera y armas sencillas
## Equipo
Herramientas y un paquete de viaje
## Progresión
| Nivel | Bonificador de competencia | Rasgos |
| --- | --- | --- |
| 1 | +2 | Oficio paciente |
"""
        candidate, parsed = self.parse(pages_from_markdown(markdown))
        self.assertEqual(parsed["name"], "FORJADORES")
        self.assertNotEqual(parsed["name"], "CREACIÓN DE UN FORJADOR")
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (10, 11))

    def test_flat_class_options_split_subclasses_and_resolve_contextual_parent(self):
        markdown = """<!-- source-page: 20 -->
## CUSTODIO
## RASGOS DE CLASE OPCIONALES
La clase custodio recibe nuevos rasgos y subclases
## SENDAS DEL UMBRAL
## SENDA DEL CRISTAL
Los caminantes del cristal vigilan los pasos olvidados.
## MURALLA TRANSPARENTE
Rasgo de la Senda del Cristal de nivel 3
En el nivel 3, levantas una barrera que protege a un aliado cercano.
<!-- source-page: 21 -->
## SENDA DE LA BRUMA
Quienes siguen la bruma ocultan los caminos de sus compañeros.
## PASO VELADO
Rasgo de la Senda de la Bruma de nivel 3
En el nivel 3, cruzas una zona de niebla sin revelar tu posición.
<!-- source-page: 22 -->
## DOTES
## OJO ATENTO
Obtienes una mejora ajena a las opciones de subclase anteriores.
"""
        detector = ClassSectionDetector()
        candidates = detector.detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 2)
        parsed = [ClassSectionParser().parse_candidate(candidate) for candidate in candidates]
        self.assertEqual(
            [item["subclass"]["name"] for item in parsed],
            ["SENDA DEL CRISTAL", "SENDA DE LA BRUMA"],
        )
        self.assertTrue(all(item["parentClassName"] == "Custodio" for item in parsed))
        self.assertEqual(
            [(candidate["sourcePageStart"], candidate["sourcePageEnd"]) for candidate in candidates],
            [(20, 20), (21, 21)],
        )
        self.assertTrue(all(candidate["candidateKind"] == "SUBCLASS" for candidate in candidates))
        self.assertNotIn("DOTES", candidates[-1]["rawText"])

    def test_class_options_stop_at_following_class_without_feats_heading(self):
        markdown = """<!-- source-page: 20 -->
## CUSTODIO
## RASGOS DE CLASE OPCIONALES
La clase custodio recibe nuevos rasgos y subclases
## SENDA DEL CRISTAL
Los caminantes del cristal vigilan los pasos olvidados.
## MURALLA TRANSPARENTE
Rasgo de la Senda del Cristal de nivel 3
En el nivel 3, levantas una barrera que protege a un aliado cercano.
<!-- source-page: 21 -->
# Warden
## Hit Points
## Hit Dice
1d10 per warden level
## Proficiencies
Light armor
## Equipment
A shield
## Progression
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 1 | +2 | Guardian Mark |
"""
        candidates = ClassSectionDetector().detect(pages_from_markdown(markdown))
        self.assertEqual(
            [(candidate["candidateKind"], candidate["sourcePageStart"], candidate["sourcePageEnd"]) for candidate in candidates],
            [("SUBCLASS", 20, 20), ("CLASS", 21, 21)],
        )
        self.assertEqual(ClassSectionParser().parse_candidate(candidates[1])["name"], "Warden")

    def test_class_options_stop_at_appendix_without_feats_heading(self):
        markdown = """<!-- source-page: 30 -->
## CUSTODIO
## RASGOS DE CLASE OPCIONALES
La clase custodio recibe nuevos rasgos y subclases
## SENDA DEL CRISTAL
## MURALLA TRANSPARENTE
Rasgo de la Senda del Cristal de nivel 3
En el nivel 3, levantas una barrera que protege a un aliado cercano.
<!-- source-page: 31 -->
# Appendix A: Creatures
## Clockwork Guard
Medium construct
Armor Class: 16
Hit Points: 45
Challenge: 3
Actions
"""
        candidates = ClassSectionDetector().detect(pages_from_markdown(markdown))
        self.assertEqual(len(candidates), 1)
        self.assertEqual((candidates[0]["sourcePageStart"], candidates[0]["sourcePageEnd"]), (30, 30))
        self.assertNotIn("Appendix", candidates[0]["rawText"])

    def test_standalone_subclass_with_variable_depth_resolves_parent_and_description(self):
        markdown = """<!-- source-page: 30 -->
## New Subclass Option
### Clock Savant
for the Warden
Clock savants measure danger in careful, repeated intervals.
#### Measured Response
At level 3, you warn one nearby ally before a hazard unfolds.
"""
        candidate = ClassSectionDetector().detect(pages_from_markdown(markdown))[0]
        parsed = ClassSectionParser().parse_candidate(candidate)
        self.assertEqual(candidate["candidateKind"], "SUBCLASS")
        self.assertEqual(parsed["parentClassName"], "Warden")
        self.assertEqual(parsed["subclass"]["name"], "Clock Savant")
        self.assertEqual(parsed["subclass"]["description"], "Clock savants measure danger in careful, repeated intervals.")
        self.assertEqual(parsed["subclass"]["features"][0]["level"], 3)

    def test_unresolved_standalone_subclass_remains_reviewable(self):
        markdown = """<!-- source-page: 31 -->
## New Subclass Option
### Quiet Sentinel
A quiet sentinel watches the road without naming its parent class.
#### Patient Warning
At level 3, you alert a nearby companion to approaching danger.
"""
        detector = ClassSectionDetector()
        candidate = detector.detect(pages_from_markdown(markdown))[0]
        parsed = ClassSectionParser().parse_candidate(candidate)
        self.assertIsNone(parsed["parentClassName"])
        self.assertTrue(any(issue["code"] == "SUBCLASS_PARENT_UNRESOLVED" for issue in validate_character_option(parsed)))
        self.assertIn("SUBCLASS_PARENT_UNRESOLVED", detector.diagnostics[0]["reasonCodes"])

    def test_class_false_positive_families_are_observably_rejected(self):
        fixtures = {
            "narrative": "# A Veteran's Story\nThe warden class features in this tale, and level three changes the journey.",
            "monster": "# Clockwork Guard\nMedium construct\nArmor Class: 16\nHit Points: 45\nChallenge: 3\nActions\nSlam attack.",
            "table": "| Level | Proficiency Bonus | Features |\n| --- | --- | --- |\n| 1 | +2 | Example |",
            "spells": "# Warden Spells\n## Cantrips\n### Spark\n### Mending\n### Light\n### Whisper",
            "optional": "# Optional Class Features\n## Level 3\n### Patient Guard\nThis replaces an existing feature for a current class.",
        }
        expected_codes = {
            "monster": "CLASS_MONSTER_OR_NPC_REJECTED",
            "table": "CLASS_UNASSOCIATED_TABLE_REJECTED",
            "spells": "CLASS_SPELL_LIST_REJECTED",
            "optional": "CLASS_OPTIONAL_FEATURES_REJECTED",
        }
        for name, body in fixtures.items():
            with self.subTest(name=name):
                detector = ClassSectionDetector()
                self.assertEqual(detector.detect(pages_from_markdown(f"<!-- source-page: 1 -->\n{body}")), [])
                self.assertTrue(detector.diagnostics)
                if name in expected_codes:
                    self.assertTrue(any(expected_codes[name] in diagnostic["reasonCodes"] for diagnostic in detector.diagnostics))

    def test_diagnostics_explain_continuation_and_cut_boundaries(self):
        detector = ClassSectionDetector()
        candidates = detector.detect(
            [
                page(1, WARDEN_HEADER),
                page(2, WARDEN_FEATURES),
                page(3, "CHAPTER FOUR\nA different subject begins here with unrelated prose."),
            ]
        )
        self.assertEqual(candidates[0]["sourcePageEnd"], 2)
        self.assertIn("CLASS_CANDIDATE_ACCEPTED", detector.diagnostics[0]["reasonCodes"])
        self.assertIn("CLASS_CONTINUATION_ACCEPTED", detector.diagnostics[1]["reasonCodes"])
        self.assertIn("CLASS_CONTINUATION_CUT", detector.diagnostics[2]["reasonCodes"])
        self.assertIn("regionStart", detector.diagnostics[0])
        self.assertIn("regionEnd", detector.diagnostics[0])

    def test_detects_class_and_structured_core_fields(self):
        candidate, parsed = self.parse([page(10, WARDEN_HEADER), page(11, WARDEN_FEATURES)])
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (10, 11))
        self.assertEqual(parsed["name"], "WARDEN")
        self.assertEqual(parsed["hitDie"], 10)
        self.assertEqual(parsed["primaryAbilities"], ["Wisdom"])
        self.assertEqual(parsed["savingThrowProficiencies"], ["Strength", "Wisdom"])
        self.assertIn("Light armor", parsed["armorProficiencies"])

    def test_discarded_class_page_exposes_stable_diagnostics(self):
        detector = ClassSectionDetector()
        detected = detector.detect([page(1, WARDEN_HEADER.replace("Hit Dice: d10 per warden level", "Hit Dice: d10"))])
        self.assertEqual(detected, [])
        self.assertEqual(detector.diagnostics[0]["pageNumber"], 1)
        self.assertEqual(detector.diagnostics[0]["contentType"], "CHARACTER_CLASSES")
        self.assertFalse(detector.diagnostics[0]["matched"])
        self.assertTrue(detector.diagnostics[0]["signals"]["proficiencies"])
        self.assertIn("CLASS_HIT_DIE_DEFINITION_MISSING", detector.diagnostics[0]["reasonCodes"])

    def test_progression_levels_pb_features_and_custom_column(self):
        header = WARDEN_HEADER.split("Level Proficiency Bonus", 1)[0]
        _candidate, parsed = self.parse([page(1, header), progression_page(2)])
        self.assertEqual([row["level"] for row in parsed["progression"]], [1, 2, 3])
        self.assertEqual([row["proficiencyBonus"] for row in parsed["progression"]], [2, 2, 2])
        self.assertEqual(parsed["progression"][0]["featureNames"], ["Guardian's Mark"])
        self.assertEqual(parsed["progression"][0]["progressionData"], {"Wards": "2"})
        self.assertTrue(all("tableConfidence" in row for row in parsed["progression"]))

    def test_duplicate_markdown_progression_levels_reach_validation(self):
        markdown = """<!-- source-page: 1 -->
# Warden
## Hit Points
## Hit Dice
1d10 per warden level
## Proficiencies
Light armor
## Equipment
A shield
## Progression
| Level | Proficiency Bonus | Features |
| --- | --- | --- |
| 1 | +2 | Guardian Mark |
| 1 | +2 | Conflicting Mark |
"""
        candidate, parsed = self.parse(pages_from_markdown(markdown))
        self.assertEqual([row["level"] for row in parsed["progression"]], [1, 1])
        self.assertIn(
            "CLASS_PROGRESSION_DUPLICATE_LEVEL",
            [issue["code"] for issue in validate_character_option(parsed)],
        )

    def test_complete_flat_progression_wins_over_shifted_wide_table_geometry(self):
        geometric = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {"known": str(level)},
            }
            for level in range(1, 20)
        ]
        flat = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {},
            }
            for level in range(1, 21)
        ]
        self.assertTrue(_flat_progression_is_stronger(geometric, flat))

    def test_numeric_headers_mark_complete_geometric_progression_as_shifted(self):
        geometric = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {"2": "3", "3": "2"},
            }
            for level in range(1, 21)
        ]
        flat = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {},
            }
            for level in range(1, 21)
        ]
        self.assertTrue(_flat_progression_is_stronger(geometric, flat))

    def test_flat_recovery_does_not_hide_duplicate_geometric_levels(self):
        geometric = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {},
            }
            for level in [*range(1, 21), 20]
        ]
        flat = [
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": [],
                "progressionData": {},
            }
            for level in range(1, 21)
        ]
        self.assertFalse(_flat_progression_is_stronger(geometric, flat))

    def test_split_spanish_header_and_missing_edge_levels_are_reconstructed(self):
        fragments = [
            {
                "text": text,
                "pageNumber": 1,
                "readingOrder": order,
                "x": x,
                "y": y,
                "width": 80,
                "height": 11,
                "regionRole": "MAIN",
            }
            for order, (text, x, y) in enumerate(
                [
                    ("Nivel", 40, 80),
                    ("competencia", 95, 80),
                    ("Rasgos", 170, 80),
                    ("+2", 95, 100),
                    ("Furia", 170, 100),
                    *[
                        (value, x, 100 + level * 15)
                        for level in range(2, 20)
                        for value, x in (
                            (str(level), 40),
                            (f"+{2 + (level - 1) // 4}", 95),
                            (f"Rasgo {level}", 170),
                        )
                    ],
                    ("+6", 95, 400),
                    ("Campeón Primordial", 170, 400),
                    ("Dados de Golpe: ldl2 por nivel de bárbaro.", 320, 500),
                    ("Puntos de Golpe a nivel 1: 12 + Constitución.", 320, 515),
                    ("Competencias", 320, 530),
                ]
            )
        ]
        parsed = ClassSectionParser().parse_candidate(
            {
                "candidateKind": "CLASS",
                "sourcePageStart": 1,
                "sourcePageEnd": 1,
                "sourceFragments": fragments,
            }
        )
        self.assertEqual([row["level"] for row in parsed["progression"]], list(range(1, 21)))
        self.assertEqual(parsed["progression"][0]["featureNames"], ["Furia"])
        self.assertEqual(parsed["progression"][-1]["featureNames"], ["Campeón Primordial"])

    def test_flat_feature_labels_complete_an_inexact_geometry_table(self):
        main_fragments = [
            {
                "text": text,
                "pageNumber": 1,
                "readingOrder": order,
                "x": x,
                "y": y,
                "width": 80,
                "height": 11,
                "regionRole": "MAIN",
            }
            for order, (text, x, y) in enumerate(
                [
                    ("Level", 40, 80),
                    ("Proficiency Bonus", 100, 80),
                    ("Features", 220, 80),
                    *[
                        (value, x, 80 + level * 15)
                        for level in range(1, 21)
                        for value, x in (
                            (str(level), 40),
                            (f"+{2 + (level - 1) // 4}", 100),
                            (f"Feature {level}", 220),
                        )
                    ],
                ]
            )
        ]
        secondary_text = [
            "Hidden Trail",
            *[str(level) for level in range(1, 21)],
            "HIDDEN TRAIL",
            "At level 10, you can conceal the signs of your passage from ordinary trackers.",
        ]
        secondary_fragments = [
            {
                "text": text,
                "pageNumber": 1,
                "readingOrder": order,
                "x": 500,
                "y": 500 + order * 12,
                "width": 240,
                "height": 11,
                "regionRole": "SECONDARY",
            }
            for order, text in enumerate(secondary_text)
        ]
        parsed = ClassSectionParser().parse_candidate(
            {
                "candidateKind": "CLASS",
                "sourcePageStart": 1,
                "sourcePageEnd": 1,
                "sourceFragments": main_fragments + secondary_fragments,
            }
        )
        self.assertEqual(len(parsed["progression"]), 20)
        self.assertIn(
            ("HIDDEN TRAIL", 10),
            [(feature["name"], feature["level"]) for feature in parsed["features"]],
        )

    def test_native_line_items_preserve_table_columns_and_rows(self):
        rows = [
            [("Level", 40), ("Proficiency", 110), ("Bonus", 178), ("Features", 270), ("Resource", 450)],
            [("1", 40), ("+2", 110), ("Feature", 270), ("A", 320), ("2", 450)],
            [("2", 40), ("+2", 110), ("Feature", 270), ("B", 320), ("2", 450)],
        ]
        table_items = [
            DocumentTextItem(
                text=text,
                x=x,
                y=80 + row_index * 25,
                width=max(12, len(text) * 6),
                height=11,
                block=8,
                line=row_index,
                confidence=0.95,
            )
            for row_index, row in enumerate(rows)
            for text, x in row
        ]
        header = WARDEN_HEADER.split("Level Proficiency Bonus", 1)[0]
        value = DocumentPageLayout(1, 612, 792, "NATIVE", items(header, 1, start_y=180) + table_items)
        normalize_document_layout([value])
        _candidate, parsed = self.parse([value])
        self.assertEqual(
            [
                (row["level"], row["proficiencyBonus"], row["featureNames"], row["progressionData"])
                for row in parsed["progression"]
            ],
            [
                (1, 2, ["Feature A"], {"Resource": "2"}),
                (2, 2, ["Feature B"], {"Resource": "2"}),
            ],
        )

    def test_feature_levels_multipage_and_provenance(self):
        _candidate, parsed = self.parse([page(10, WARDEN_HEADER), page(11, WARDEN_FEATURES)])
        feature = next(item for item in parsed["features"] if item["name"] == "Guardian's Mark")
        self.assertEqual(feature["level"], 1)
        self.assertEqual((feature["pageStart"], feature["pageEnd"]), (11, 11))

    def test_integrated_subclass_and_features(self):
        _candidate, parsed = self.parse([page(10, WARDEN_HEADER), page(11, WARDEN_FEATURES), page(12, STONE_SENTINEL)])
        self.assertEqual(parsed["subclasses"][0]["name"], "PATH OF THE STONE SENTINEL")
        self.assertEqual(parsed["subclasses"][0]["parentClassName"], "WARDEN")
        self.assertEqual([item["level"] for item in parsed["subclasses"][0]["features"]], [3, 7])

    def test_multiple_subclasses_keep_independent_multipage_branches(self):
        first_path = """PRIMAL PATHS
PATH OF EMBERS
Ember wardens stand watch where the old mountains still breathe smoke.
EMBER GUARD
At level 3, you learn to shelter nearby allies from sudden waves of heat.
"""
        first_path_continuation = """TR.uco POTENTE
A pa rtir de nivel 6, your smallest flames can still mark a protected target.
"""
        second_path = """PATH OF TIDES
Tide wardens follow the patient rhythm of rivers and distant seas.
TIDAL STEP
At level 3, you can cross shallow water without slowing your movement.
DEEP CURRENT
At level l l, you can redirect a current that would move a nearby ally.
"""
        _candidate, parsed = self.parse(
            [
                page(10, WARDEN_HEADER),
                page(11, WARDEN_FEATURES),
                page(12, first_path),
                page(13, first_path_continuation),
                page(14, second_path),
            ]
        )
        self.assertEqual(
            [subclass["name"] for subclass in parsed["subclasses"]],
            ["PATH OF EMBERS", "PATH OF TIDES"],
        )
        self.assertEqual(
            [(subclass["pageStart"], subclass["pageEnd"]) for subclass in parsed["subclasses"]],
            [(12, 13), (14, 14)],
        )
        self.assertEqual(
            [[feature["level"] for feature in subclass["features"]] for subclass in parsed["subclasses"]],
            [[3, 6], [3, 11]],
        )

    def test_two_consecutive_classes_are_not_concatenated(self):
        detected = ClassSectionDetector().detect([page(10, WARDEN_HEADER), page(11, WARDEN_FEATURES), page(12, BARD)])
        self.assertEqual(len(detected), 2)
        parsed = [ClassSectionParser().parse_candidate(candidate) for candidate in detected]
        self.assertEqual([item["name"] for item in parsed], ["WARDEN", "BARD"])
        self.assertEqual(detected[0]["sourcePageEnd"], 11)

    def test_next_class_title_page_is_not_an_uncertain_continuation(self):
        intro = """BARD
Music and magic shape a bard's calling.
Their stories inspire companions on every road.
"""
        detected = ClassSectionDetector().detect(
            [page(10, WARDEN_HEADER + "\n" + WARDEN_FEATURES), page(11, intro), page(12, BARD)]
        )
        self.assertEqual(len(detected), 2)
        self.assertEqual(detected[0]["sourcePageEnd"], 10)
        self.assertIsNone(detected[0]["possibleContinuation"])

    def test_two_column_class_layout_preserves_features(self):
        value = DocumentPageLayout(
            1,
            612,
            792,
            "NATIVE",
            items(WARDEN_HEADER, 1, x=35, width=240)
            + items(WARDEN_FEATURES, 2, x=330, width=240),
        )
        normalize_document_layout([value])
        candidate = ClassSectionDetector().detect([value])[0]
        parsed = ClassSectionParser().parse_candidate(candidate)
        self.assertEqual(parsed["name"], "WARDEN")
        self.assertIn("Earthen Step", [feature["name"] for feature in parsed["features"]])

    def test_sidebar_does_not_contaminate_class_candidate(self):
        sidebar = "\n".join(
            [
                "SIDEBAR",
                "Rumor one",
                "Rumor two",
                "Rumor three",
                "Rumor four",
                "Rumor five",
                "Rumor six",
                "Rumor seven",
            ]
        )
        value = DocumentPageLayout(
            1,
            612,
            792,
            "NATIVE",
            items(WARDEN_HEADER, 1, x=35, width=240)
            + items(sidebar, 2, x=455, width=100),
        )
        normalize_document_layout([value])
        candidate = ClassSectionDetector().detect([value])[0]
        self.assertNotIn("Rumor", candidate["rawText"])

    def test_new_chapter_is_not_joined_as_class_continuation(self):
        chapter = "\n".join(
            [
                "CHAPTER FOUR",
                "THE GLASS MARSH",
                "Travelers tell an unrelated tale.",
                "This prose contains no class structure.",
                "A bridge crosses the water.",
                "Lanterns mark the road.",
                "Birds gather at dusk.",
                "The watch closes the gate.",
            ]
        )
        detected = ClassSectionDetector().detect(
            [page(1, WARDEN_HEADER + "\n" + WARDEN_FEATURES), page(2, chapter)]
        )
        self.assertEqual(detected[0]["sourcePageEnd"], 1)
        self.assertEqual(detected[0]["possibleContinuation"]["pageNumber"], 2)

    def test_explicit_classes_chapter_limits_detection(self):
        contents = """CONTENTS
CHAPTER 1: CHARACTERS
CHAPTER 3: CLASSES
CHAPTER 4: PERSONALITY
"""
        false_class = WARDEN_HEADER.replace("WARDEN", "FALSE ENTRY")
        detected = ClassSectionDetector().detect(
            [
                page(1, contents + "\n" + false_class),
                page(2, false_class),
                page(3, "CAPÍTULO 3: CLASES\nIntroducción a las clases."),
                page(4, WARDEN_HEADER),
                page(5, WARDEN_FEATURES),
                page(6, "CAPÍTULO 4: PERSONALIDAD Y TRASFONDO\n" + BARD),
            ]
        )
        self.assertEqual(len(detected), 1)
        self.assertEqual((detected[0]["sourcePageStart"], detected[0]["sourcePageEnd"]), (4, 5))
        self.assertEqual(ClassSectionParser().parse_candidate(detected[0])["name"], "WARDEN")

    def test_hit_dice_mentions_do_not_start_a_new_class(self):
        feature_page = """CLASS FEATURES
Level 2
RECOVERY
You can spend Hit Dice to regain hit points after a short rest.
Proficiencies and equipment remain unchanged.
"""
        detected = ClassSectionDetector().detect(
            [page(1, WARDEN_HEADER), page(2, feature_page), page(3, WARDEN_FEATURES)]
        )
        self.assertEqual(len(detected), 1)
        self.assertEqual((detected[0]["sourcePageStart"], detected[0]["sourcePageEnd"]), (1, 3))

    def test_standalone_subclass_detects_parent(self):
        candidate, parsed = self.parse([page(34, SUPPLEMENT)])
        self.assertEqual(candidate["candidateKind"], "SUBCLASS")
        self.assertEqual(parsed["parentClassName"], "Warden")
        self.assertEqual(parsed["subclass"]["features"][0]["level"], 3)

    def test_missing_progression_is_review_warning_not_fatal(self):
        _candidate, parsed = self.parse([page(1, WARDEN_HEADER.replace("1 +2 Guardian's Mark 2\n2 +2 Earthen Step 2\n3 +2 Warden Path 3", ""))])
        issues = validate_character_option(parsed)
        self.assertIn("CLASS_PROGRESSION_NOT_DETECTED", [issue["code"] for issue in issues])
        self.assertFalse(any(issue["severity"] == "ERROR" and issue["field"] == "progression" for issue in issues))

    def test_spanish_ocr_hit_die_variants_are_normalized(self):
        variants = (("ld6", 6), ("ld8", 8), ("ldlO", 10), ("ldl2", 12))
        for token, expected in variants:
            with self.subTest(token=token):
                parsed = ClassSectionParser().parse(
                    WARDEN_HEADER.replace("Hit Dice: d10 per warden level", f"Dados de Golpe: {token} por nivel de guardián")
                )
                self.assertEqual(parsed["hitDie"], expected)

    def test_native_multipage_worker_contract(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            document = root / "warden-native.pdf"
            native_text_pdf(document, [WARDEN_HEADER, WARDEN_FEATURES, STONE_SENTINEL, BARD])
            result = run(document, "native-classes", root / "output", "ENGLISH", 30, content_type="CHARACTER_CLASSES")
            self.assertEqual(result["contentType"], "CHARACTER_CLASSES")
            self.assertEqual(result["stats"]["nativePages"], 4)
            self.assertEqual(result["stats"]["detectedClasses"], 2)
            self.assertEqual([candidate["parsedData"]["name"] for candidate in result["candidates"]], ["WARDEN", "BARD"])
            candidate = result["candidates"][0]
            self.assertEqual(candidate["parsedData"]["hitDie"], 10)
            self.assertTrue(candidate["parsedData"]["features"])
            self.assertTrue(candidate["parsedData"]["subclasses"])
            self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (1, 3))
            self.assertTrue(candidate["sourceFragments"])
            self.assertIn("confidence", candidate)
            self.assertIn("warnings", candidate)


class FeatPipelineTests(unittest.TestCase):
    def test_detects_name_prerequisite_description(self):
        candidate = FeatBlockDetector().detect([page(40, IRON_MEMORY)])[0]
        parsed = FeatBlockParser().parse(candidate["rawText"])
        self.assertEqual(parsed["name"], "IRON MEMORY")
        self.assertEqual(parsed["prerequisiteText"], "Level 4+")
        self.assertIn("perfectly recall", parsed["description"])

    def test_rejects_feat_index(self):
        listing = "FEATS\nName Prerequisite\nIron Memory Level 4+\nStone Reader Wisdom 13+"
        self.assertEqual(FeatBlockDetector().detect([page(1, listing)]), [])

    def test_detects_feat_without_prerequisite_conservatively(self):
        candidate = FeatBlockDetector().detect([page(2, PATIENT_LISTENER)])[0]
        parsed = FeatBlockParser().parse(candidate["rawText"])
        self.assertEqual(parsed["name"], "PATIENT LISTENER")
        self.assertIsNone(parsed["prerequisiteText"])
        self.assertLess(candidate["detectionConfidence"], 1)

    def test_multipage_and_false_continuation(self):
        start = IRON_MEMORY.replace("last day.", "last")
        detected = FeatBlockDetector().detect([page(40, start), page(41, "day, including each turn and landmark that you deliberately observed.")])
        self.assertEqual(detected[0]["sourcePageEnd"], 41)
        separate = FeatBlockDetector().detect([page(40, IRON_MEMORY), page(41, "STONE READER\nPrerequisite: Wisdom 13+\nYou listen to patient stone and remember the direction of nearby natural caverns.")])
        self.assertEqual(len(separate), 2)

    def test_ocr_candidate_keeps_method_and_fragments(self):
        candidate = FeatBlockDetector().detect([page(40, IRON_MEMORY, "OCR")])[0]
        self.assertEqual(candidate["extractionMethod"], "OCR")
        self.assertTrue(all(fragment["pageNumber"] == 40 for fragment in candidate["sourceFragments"]))


if __name__ == "__main__":
    unittest.main()
