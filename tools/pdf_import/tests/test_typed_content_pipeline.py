from __future__ import annotations

import unittest

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.magic_items import MagicItemBlockDetector, MagicItemBlockParser
from tools.pdf_import.magic_items.validator import validate_magic_item
from tools.pdf_import.spells import SpellBlockDetector, SpellBlockParser
from tools.pdf_import.spells.validator import validate_spell


EMBER_STEP = """EMBER STEP
2nd-level conjuration
Casting Time: 1 bonus action
Range: Self
Components: V
Duration: Instantaneous
You vanish in a brief flash of harmless embers and appear in a space you can see.
At Higher Levels: The harmless glow lasts one additional round for each slot above 2nd.
Classes: Bard, Wizard
"""

STILL_MIND = """STILL MIND
1st-level abjuration (ritual)
Casting Time: 1 action
Range: Touch
Components: V, S, M (a smooth blue pebble)
Duration: Concentration, up to 1 minute
The target hears a quiet cadence that steadies its thoughts.
"""

PASO_DE_BRASA = """PASO DE BRASA
Conjuración de nivel 2
Tiempo de lanzamiento: 1 acción adicional
Alcance: Personal
Componentes: V, S, M (una pizca de ceniza)
Duración: Concentración, hasta 1 minuto
Desapareces entre ascuas inofensivas y reapareces cerca.
A niveles superiores: El resplandor permanece un asalto adicional.
"""

LANTERN = """LANTERN OF QUIET STARS
Wondrous item, rare (requires attunement by a spellcaster)
This silver lantern contains a patient constellation that sheds dim, harmless light.
"""

ANILLO = """ANILLO DEL ECO SERENO
Anillo, poco común (requiere sintonización por un lanzador de conjuros)
Este aro de vidrio devuelve como un susurro las palabras pronunciadas cerca de él.
"""


def items(text: str, block: int = 0, x: float = 40, y: float = 80) -> list[DocumentTextItem]:
    result = []
    for index, line in enumerate(text.strip().splitlines()):
        result.append(DocumentTextItem(text=line, x=x, y=y + index * 20, width=250, height=12, block=block, line=index, confidence=0.91))
    return result


def page(number: int, text: str, method: str = "NATIVE") -> DocumentPageLayout:
    value = DocumentPageLayout(number, 612, 792, method, items(text, block=number))
    normalize_document_layout([value])
    return value


class SpellPipelineTests(unittest.TestCase):
    def test_detects_and_parses_complete_spell(self):
        candidate = SpellBlockDetector().detect([page(1, EMBER_STEP)])[0]
        parsed = SpellBlockParser().parse(candidate["rawText"])
        self.assertEqual((parsed["name"], parsed["level"], parsed["school"]), ("EMBER STEP", 2, "CONJURATION"))
        self.assertEqual(parsed["castingTime"], "1 bonus action")
        self.assertEqual(parsed["range"], "Self")
        self.assertTrue(parsed["verbal"])
        self.assertEqual(parsed["higherLevels"], "The harmless glow lasts one additional round for each slot above 2nd.")
        self.assertEqual(parsed["classNames"], ["Bard", "Wizard"])
        self.assertFalse(validate_spell(parsed))

    def test_rejects_spell_lists_without_structural_anchors(self):
        listing = "1st Level\nEmber Step\nStill Mind\nQuiet Spark\n2nd Level\nAshen Door"
        self.assertEqual(SpellBlockDetector().detect([page(1, listing)]), [])

    def test_components_concentration_and_ritual_are_structured(self):
        parsed = SpellBlockParser().parse(SpellBlockDetector().detect([page(1, STILL_MIND)])[0]["rawText"])
        self.assertTrue(parsed["ritual"])
        self.assertTrue(parsed["concentration"])
        self.assertTrue(parsed["verbal"] and parsed["somatic"] and parsed["material"])
        self.assertEqual(parsed["materialDescription"], "a smooth blue pebble")

    def test_spanish_anchors_school_and_higher_levels(self):
        parsed = SpellBlockParser().parse(SpellBlockDetector().detect([page(1, PASO_DE_BRASA, "OCR")])[0]["rawText"])
        self.assertEqual((parsed["level"], parsed["school"]), (2, "CONJURATION"))
        self.assertTrue(parsed["concentration"])
        self.assertIn("resplandor", parsed["higherLevels"])

    def test_multipage_spell_is_joined_but_next_spell_is_not(self):
        start = EMBER_STEP.replace("You vanish in a brief flash of harmless embers and appear in a space you can see.\nAt Higher Levels: The harmless glow lasts one additional round for each slot above 2nd.\nClasses: Bard, Wizard", "You vanish in a brief flash of harmless embers and")
        continued = "appear in a space you can see.\nAt Higher Levels: The harmless glow lasts one additional round."
        pages = [page(1, start), page(2, continued)]
        candidate = SpellBlockDetector().detect(pages)[0]
        self.assertEqual((candidate["sourcePageStart"], candidate["sourcePageEnd"]), (1, 2))
        separate = SpellBlockDetector().detect([page(1, EMBER_STEP), page(2, STILL_MIND)])
        self.assertEqual(len(separate), 2)
        self.assertEqual([item["sourcePageEnd"] for item in separate], [1, 2])

    def test_two_columns_keep_spells_separate(self):
        left = items(EMBER_STEP, block=1, x=35)
        right = items(STILL_MIND, block=2, x=330)
        value = DocumentPageLayout(1, 612, 792, "NATIVE", left + right)
        normalize_document_layout([value])
        self.assertEqual(len(SpellBlockDetector().detect([value])), 2)


class MagicItemPipelineTests(unittest.TestCase):
    def test_detects_category_rarity_attunement_and_requirements(self):
        candidate = MagicItemBlockDetector().detect([page(1, LANTERN)])[0]
        parsed = MagicItemBlockParser().parse(candidate["rawText"])
        self.assertEqual((parsed["category"], parsed["rarity"]), ("WONDROUS_ITEM", "RARE"))
        self.assertTrue(parsed["requiresAttunement"])
        self.assertEqual(parsed["attunementRequirements"], "by a spellcaster")
        self.assertFalse(validate_magic_item(parsed))

    def test_spanish_item_vocabulary(self):
        parsed = MagicItemBlockParser().parse(MagicItemBlockDetector().detect([page(1, ANILLO, "OCR")])[0]["rawText"])
        self.assertEqual((parsed["category"], parsed["rarity"]), ("RING", "UNCOMMON"))
        self.assertTrue(parsed["requiresAttunement"])

    def test_table_is_not_an_item(self):
        table = "d100\nItem\nRarity\n01\nQuiet Lantern\nRare\n02\nEcho Ring\nUncommon"
        self.assertEqual(MagicItemBlockDetector().detect([page(1, table)]), [])

    def test_multipage_item_and_false_continuation(self):
        start = LANTERN.replace("light.", "light and")
        candidate = MagicItemBlockDetector().detect([page(1, start), page(2, "reveals tiny motes drifting through the nearby air.")])[0]
        self.assertEqual(candidate["sourcePageEnd"], 2)
        separate = MagicItemBlockDetector().detect([page(1, LANTERN), page(2, ANILLO)])
        self.assertEqual(len(separate), 2)
        self.assertEqual([item["sourcePageEnd"] for item in separate], [1, 2])

    def test_two_adjacent_items_are_separate(self):
        detected = MagicItemBlockDetector().detect([page(1, LANTERN + "\n" + ANILLO)])
        self.assertEqual(len(detected), 2)


if __name__ == "__main__":
    unittest.main()
