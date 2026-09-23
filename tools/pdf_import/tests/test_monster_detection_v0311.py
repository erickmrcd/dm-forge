from __future__ import annotations

import unittest

from tools.pdf_import.contracts import DocumentPageLayout
from tools.pdf_import.markdown_document import pages_from_markdown
from tools.pdf_import.monsters import MonsterBlockDetector, MonsterStatBlockParser
from tools.pdf_import.normalization import candidate_for_parsing


def statblock(
    name: str = "SAPPHIRE DUSK WARDEN",
    *,
    root: int = 2,
    identity: str = "Medium humanoid (shapechanger), neutral good",
) -> str:
    section = min(6, root + 1)
    entry = min(6, root + 2)
    return f"""{'#' * root} {name}
*{identity}*
**Armor Class:** 16 (woven armor)
**Hit Points:** 71 (11d8 + 22)
**Speed:** 30 ft., climb 20 ft.

| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 14 (+2) | 17 (+3) | 15 (+2) | 12 (+1) | 13 (+1) | 16 (+3) |

**Saving Throws:** Dex +5, Cha +5
**Skills:** Insight +3, Stealth +5
**Damage Resistances:** cold; psychic
**Condition Immunities:** charmed
**Senses:** darkvision 60 ft., passive Perception 11
**Languages:** Common, Deep Speech
**Challenge:** 4 (1,100 XP)
**Proficiency Bonus:** +2

{'#' * section} Traits
{'#' * entry} Veil Step
The warden can move through dim light.

{'#' * entry} Spellcasting
The warden casts a fictional ward at will.

{'#' * section} Actions
{'#' * entry} Silver Blade
*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 8 (1d10 + 3) slashing damage plus 3 (1d6) cold damage.

{'#' * section} Bonus Actions
{'#' * entry} Fade
The warden takes the Hide action.

{'#' * section} Reactions
{'#' * entry} Deflect
When hit, the warden adds 2 to its Armor Class.

{'#' * section} Legendary Actions
{'#' * entry} Glimmer
One creature must succeed on a DC 13 Wisdom saving throw or be dazzled.
"""


def detect(markdown: str) -> tuple[MonsterBlockDetector, list[dict]]:
    detector = MonsterBlockDetector()
    return detector, detector.detect(pages_from_markdown(markdown))


def parse(candidate: dict) -> dict:
    return MonsterStatBlockParser().parse_candidate(candidate_for_parsing(candidate))


class MonsterDetectionV0311Tests(unittest.TestCase):
    def test_complete_statblock_accepts_every_atx_root_depth_without_name_whitelist(self):
        for level in range(1, 7):
            with self.subTest(level=level):
                _, candidates = detect(statblock(f"UNLISTED QUARTZ BEING {level}", root=level))
                self.assertEqual(len(candidates), 1)
                self.assertEqual(parse(candidates[0])["name"], f"Unlisted Quartz Being {level}")

    def test_two_monsters_share_one_markdown_region_without_merging(self):
        _, candidates = detect(statblock("DUSK WARDEN") + "\n" + statblock("DAWN WARDEN"))
        self.assertEqual(len(candidates), 2)
        self.assertEqual(
            {parse(candidate)["name"] for candidate in candidates},
            {"Dusk Warden", "Dawn Warden"},
        )
        self.assertLess(
            candidates[0]["sourceFragments"][-1]["markdownEnd"],
            candidates[1]["sourceFragments"][0]["markdownStart"],
        )

    def test_overlapping_identity_shaped_prose_never_creates_an_empty_region(self):
        markdown = statblock("OVERLAP WARDEN").replace(
            "**Armor Class:** 16 (woven armor)",
            "Large escort, neutral\n**Armor Class:** 16 (woven armor)",
        )
        detector, candidates = detect(markdown)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(parse(candidates[0])["name"], "Overlap Warden")
        self.assertTrue(detector.diagnostics)

    def test_statblock_core_and_actions_can_span_two_same_page_columns(self):
        markdown = """<!-- source-page: 4 -->
<!-- source-region: {"role":"MAIN","relevance":"NORMAL","index":0} -->
## COLUMN SHADE
Medium undead, neutral evil
Armor Class 14
Hit Points 45 (6d8 + 18)
Speed 30 ft.
STR 15 DEX 13 CON 16 INT 7 WIS 12 CHA 8
<!-- source-region: {"role":"SECONDARY","relevance":"NORMAL","index":1} -->
Senses darkvision 60 ft., passive Perception 11
Languages understands Common
Challenge 2 (450 XP)
### Actions
#### Talon
Melee Weapon Attack: +4 to hit. Hit: 7 slashing damage.
"""
        detector, candidates = detect(markdown)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(parse(candidates[0])["actions"][0]["name"], "Talon")
        self.assertEqual(
            {fragment["regionRole"] for fragment in candidates[0]["sourceFragments"]},
            {"MAIN", "SECONDARY"},
        )
        self.assertTrue(
            any(
                "MONSTER_SAME_PAGE_COLUMN_ATTACHED" in item["reasonCodes"]
                for item in detector.diagnostics
            )
        )

    def test_statblock_continues_before_a_new_entity_on_the_next_page(self):
        first = statblock("NIGHT GLASS REGENT").split("### Actions", 1)[0]
        second = """<!-- source-page: 2 -->
### Actions
#### Shard
Melee Weapon Attack: +5 to hit. Hit: 7 piercing damage.

## RIVER COAL HERON
Large beast, unaligned
Armor Class 13
Hit Points 38 (7d10)
Speed 20 ft., fly 50 ft.
| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 14 | 16 | 10 | 3 | 14 | 6 |
Senses passive Perception 12
Languages —
Challenge 1/2 (100 XP)
### Actions
#### Beak
Melee Weapon Attack: +5 to hit. Hit: 7 piercing damage.
"""
        detector, candidates = detect(
            "<!-- source-page: 1 -->\n" + first + "\n" + second
        )
        self.assertEqual(len(candidates), 2)
        self.assertEqual((candidates[0]["sourcePageStart"], candidates[0]["sourcePageEnd"]), (1, 2))
        self.assertEqual(parse(candidates[0])["actions"][0]["name"], "Shard")
        self.assertIn(
            "MONSTER_CONTINUATION_ACCEPTED",
            {code for item in detector.diagnostics for code in item["reasonCodes"]},
        )
        self.assertIn(
            "MONSTER_ENTITY_SEPARATED",
            {code for item in detector.diagnostics for code in item["reasonCodes"]},
        )

    def test_new_entity_at_page_start_owns_its_following_action_column(self):
        first = "<!-- source-page: 1 -->\n" + statblock("EMBER ARCHIVIST")
        second = """<!-- source-page: 2 -->
<!-- source-region: {"role":"MAIN","relevance":"NORMAL","index":0} -->
## MARBLE TIDE HUNTER
Large monstrosity, unaligned
Armor Class 15
Hit Points 68 (8d10 + 24)
Speed 30 ft., swim 40 ft.
STR 18 DEX 12 CON 16 INT 5 WIS 13 CHA 7
Senses darkvision 60 ft., passive Perception 11
Languages understands Aquan
Challenge 4 (1,100 XP)
<!-- source-region: {"role":"SECONDARY","relevance":"NORMAL","index":1} -->
### Actions
#### Tidal Claw
Melee Weapon Attack: +6 to hit. Hit: 11 slashing damage.
"""
        detector, candidates = detect(first + "\n" + second)
        self.assertEqual(len(candidates), 2)
        self.assertEqual(candidates[0]["sourcePageEnd"], 1)
        self.assertEqual(candidates[1]["sourcePageStart"], 2)
        self.assertEqual(parse(candidates[1])["actions"][0]["name"], "Tidal Claw")
        page_two_cuts = [
            item
            for item in detector.diagnostics
            if item["pageNumber"] == 2
            and "MONSTER_CONTINUATION_CUT" in item["reasonCodes"]
        ]
        self.assertTrue(page_two_cuts)
        self.assertIn("MONSTER_ENTITY_SEPARATED", page_two_cuts[0]["reasonCodes"])

    def test_split_markdown_ability_table_is_reconstructed_across_pages(self):
        markdown = """<!-- source-page: 7 -->
## OPAL FEN WALKER
Medium monstrosity, neutral
Armor Class 15
Hit Points 52 (8d8 + 16)
Speed 30 ft.
| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
<!-- source-page: 8 -->
| 16 (+3) | 14 (+2) | 15 (+2) | 6 (-2) | 12 (+1) | 7 (-2) |
| --- | --- | --- | --- | --- | --- |
Senses darkvision 60 ft., passive Perception 11
Languages understands Terran
Challenge 3 (700 XP)
### Actions
#### Claw
Melee Weapon Attack: +5 to hit. Hit: 8 slashing damage.
"""
        detector, candidates = detect(markdown)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["sourcePageEnd"], 8)
        parsed = parse(candidates[0])
        self.assertEqual(
            [parsed[field] for field in ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")],
            [16, 14, 15, 6, 12, 7],
        )
        codes = {code for item in detector.diagnostics for code in item["reasonCodes"]}
        self.assertIn("MONSTER_ABILITY_TABLE_DETECTED", codes)

    def test_heading_followed_by_value_fields_and_all_sections_are_parsed(self):
        markdown = """## AMBER QUILL ENVOY
Medium humanoid, lawful neutral
### Armor Class
14 (leather coat)
### Hit Points
44 (8d8 + 8)
### Speed
30 ft.
| STR | DEX | CON | INT | WIS | CHA |
| --- | --- | --- | --- | --- | --- |
| 10 | 16 | 12 | 15 | 14 | 13 |
### Senses
passive Perception 12
### Languages
Common, Elvish
### Challenge
2 (450 XP)
### Proficiency Bonus
+2
### Traits
#### Careful Caster
The envoy has advantage on concentration checks.
### Spellcasting
The envoy casts harmless lights at will.
### Actions
#### Quill
Ranged Weapon Attack: +5 to hit. Hit: 6 piercing damage.
### Bonus Actions
#### Reposition
The envoy moves 10 feet.
### Reactions
#### Parry
The envoy adds 2 to its Armor Class.
### Legendary Actions
#### Signal
An ally moves up to half its speed.
### Lair Actions
#### Falling Ink
Each creature must make a DC 12 Dexterity saving throw.
### Regional Effects
#### Bright Script
Harmless runes appear nearby.
"""
        _, candidates = detect(markdown)
        parsed = parse(candidates[0])
        self.assertEqual(parsed["armorClass"], 14)
        self.assertEqual(parsed["hitPoints"], 44)
        self.assertEqual(parsed["proficiencyBonus"], 2)
        self.assertEqual(parsed["traits"][0]["name"], "Careful Caster")
        self.assertEqual(parsed["spellcasting"][0]["name"], "Spellcasting")
        for field in (
            "actions",
            "bonusActions",
            "reactions",
            "legendaryActions",
            "lairActions",
            "regionalEffects",
        ):
            self.assertTrue(parsed[field], field)
        self.assertIn("+5 to hit", parsed["actions"][0]["description"])
        self.assertIn("DC 12", parsed["lairActions"][0]["description"])

    def test_multiple_flattened_fields_on_one_line_are_parsed_without_inventing_values(self):
        markdown = """## FLAT ROW SENTINEL
Medium construct, neutral
Armor Class 15 Hit Points 52 (8d8 + 16) Speed 30 ft.
STR 16 DEX 14 CON 15 INT 6 WIS 12 CHA 7
Senses visión en la oscuridad 60 ft. Languages común, Terran Challenge 3 (700 XP) Proficiency Bonus +2
### Actions
#### Claw
Melee Weapon Attack: +5 to hit. Hit: 8 slashing damage.
"""
        _, candidates = detect(markdown)
        parsed = parse(candidates[0])
        self.assertEqual(parsed["armorClass"], 15)
        self.assertEqual(parsed["hitPoints"], 52)
        self.assertEqual(parsed["challengeRating"], "3")
        self.assertEqual(parsed["proficiencyBonus"], 2)
        self.assertEqual(parsed["senses"], "visión en la oscuridad 60 ft")
        self.assertEqual(parsed["languages"], "común, Terran")

    def test_full_named_npc_is_accepted_but_narrative_npc_is_rejected(self):
        detector, candidates = detect(
            "## Captain Ilyra Venn\nIlyra keeps a detailed journal and distrusts strangers.\n\n"
            + statblock("CAPTAIN ORRO VENN")
        )
        self.assertEqual([parse(candidate)["name"] for candidate in candidates], ["Captain Orro Venn"])
        self.assertTrue(
            any(
                "MONSTER_NARRATIVE_REJECTED" in diagnostic["reasonCodes"]
                for diagnostic in detector.diagnostics
            )
        )

    def test_encounter_table_and_isolated_challenge_table_are_rejected(self):
        markdown = """## Marsh Encounters
| d6 | Name | Armor Class | Hit Points | Speed | STR | DEX | CON | INT | WIS | CHA | Challenge |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Glass bird | 13 | 8 | 30 ft. | 4 | 16 | 10 | 2 | 12 | 5 | 1/4 |
"""
        detector, candidates = detect(markdown)
        self.assertEqual(candidates, [])
        self.assertTrue(
            any(
                "MONSTER_ISOLATED_TABLE_REJECTED" in item["reasonCodes"]
                for item in detector.diagnostics
            )
        )

    def test_object_vehicle_and_trap_stat_blocks_are_rejected(self):
        for label in ("object", "vehicle", "trap"):
            with self.subTest(label=label):
                detector, candidates = detect(
                    statblock("BRASS TEST FIXTURE", identity=f"Large {label}, unaligned")
                )
                self.assertEqual(candidates, [])
                self.assertTrue(
                    any(
                        "MONSTER_NON_CREATURE_BLOCK_REJECTED" in item["reasonCodes"]
                        for item in detector.diagnostics
                    )
                )

    def test_incomplete_block_is_rejected_with_stable_diagnostic(self):
        markdown = """## PAPER ECHO
Small construct, unaligned
Armor Class 12
Hit Points 9 (2d6 + 2)
"""
        detector, candidates = detect(markdown)
        self.assertEqual(candidates, [])
        rejected = next(
            item
            for item in detector.diagnostics
            if "MONSTER_INCOMPLETE_BLOCK_REJECTED" in item["reasonCodes"]
        )
        self.assertIn("Speed", rejected["missingRequiredSignals"])
        self.assertIn("AbilityGrid", rejected["missingRequiredSignals"])

    def test_narrative_before_and_after_statblock_does_not_cross_relative_boundary(self):
        markdown = """## Old Marsh Stories
Travelers describe lights in the reeds, but give no game statistics.

## VIOLET REED HUNTER
Medium monstrosity, neutral
Armor Class 14
Hit Points 45 (6d8 + 18)
Speed 30 ft.
STR 15 DEX 13 CON 16 INT 7 WIS 12 CHA 8
Senses darkvision 60 ft., passive Perception 11
Languages understands Common
Challenge 2 (450 XP)
### Actions
#### Talon
Melee Weapon Attack: +4 to hit. Hit: 7 slashing damage.

## Roads Beyond the Marsh
This travel section is not part of the hunter's actions.
"""
        _, candidates = detect(markdown)
        self.assertEqual(len(candidates), 1)
        self.assertNotIn("Roads Beyond", candidates[0]["rawText"])
        self.assertNotIn("Old Marsh Stories", candidates[0]["rawText"])

    def test_provenance_keeps_cells_pages_headings_and_offsets(self):
        _, candidates = detect("<!-- source-page: 12 -->\n" + statblock())
        fragments = candidates[0]["sourceFragments"]
        self.assertTrue(any(fragment.get("cells") for fragment in fragments))
        self.assertTrue(any(fragment.get("headingLevel") == 2 for fragment in fragments))
        self.assertTrue(all(fragment["pageNumber"] == 12 for fragment in fragments))
        self.assertTrue(
            all("markdownStart" in fragment and "markdownEnd" in fragment for fragment in fragments)
        )

    def test_legacy_fragments_without_markdown_semantics_remain_supported(self):
        text = "\n".join(
            line.lstrip("# ").replace("*", "")
            for line in statblock("LEGACY SHADE").splitlines()
            if not line.startswith("|") and line.strip()
        ).replace(
            "STR  DEX  CON  INT  WIS  CHA", "STR 14 DEX 17 CON 15 INT 12 WIS 13 CHA 16"
        )
        lines = [
            {
                "text": line,
                "x": 40,
                "y": 40 + index * 14,
                "width": 500,
                "height": 11,
                "readingOrder": index,
                "relevance": "NORMAL",
            }
            for index, line in enumerate(text.splitlines())
        ]
        page = DocumentPageLayout(
            1,
            612,
            792,
            "NATIVE",
            [],
            regions=[
                {
                    "role": "MAIN",
                    "relevance": "NORMAL",
                    "x": 40,
                    "y": 40,
                    "width": 500,
                    "height": 600,
                    "lines": lines,
                }
            ],
        )
        detector = MonsterBlockDetector()
        candidates = detector.detect([page])
        self.assertEqual(len(candidates), 1)
        self.assertNotIn("headingLevel", candidates[0]["sourceFragments"][0])

    def test_mythic_actions_remain_in_source_and_raise_review_warning(self):
        markdown = statblock() + """
### Mythic Actions
#### Shatter the Veil
The warden creates a harmless flash.
"""
        _, candidates = detect(markdown)
        parsed = parse(candidates[0])
        self.assertIn("Mythic Actions", candidates[0]["rawText"])
        self.assertTrue(
            any(
                issue["code"] == "UNMODELED_MONSTER_SECTION"
                for issue in parsed["_parserIssues"]
            )
        )

    def test_diagnostics_explain_acceptance_rejection_boundaries_and_confidence(self):
        detector, candidates = detect(
            statblock("DIAGNOSTIC WARDEN")
            + "\n## Narrative Friend\nA biography with no game statistics.\n"
        )
        self.assertEqual(len(candidates), 1)
        accepted = next(item for item in detector.diagnostics if item["matched"])
        rejected = next(
            item
            for item in detector.diagnostics
            if "MONSTER_NARRATIVE_REJECTED" in item["reasonCodes"]
        )
        self.assertIn("MONSTER_CANDIDATE_ACCEPTED", accepted["reasonCodes"])
        self.assertIn("MONSTER_REGION_START", accepted["reasonCodes"])
        self.assertIn("MONSTER_REGION_END", accepted["reasonCodes"])
        self.assertIn(accepted["confidenceLevel"], ("HIGH", "MEDIUM", "LOW"))
        self.assertIn("regionStart", accepted)
        self.assertIn("regionEnd", accepted)
        self.assertFalse(rejected["matched"])

    def test_page_limit_prevents_absorbing_a_long_chapter(self):
        first = "<!-- source-page: 1 -->\n" + statblock("BOUND WARDEN")
        continuation_pages = "".join(
            f"\n<!-- source-page: {page} -->\n### Actions\n#### Pulse {page}\nMelee Weapon Attack: +5 to hit. Hit: 5 force damage.\n"
            for page in range(2, 9)
        )
        detector, candidates = detect(first + continuation_pages)
        self.assertEqual(len(candidates), 1)
        self.assertEqual(candidates[0]["sourcePageEnd"], 6)
        self.assertTrue(
            any(
                "MONSTER_CONTINUATION_PAGE_LIMIT" in item["reasonCodes"]
                for item in detector.diagnostics
            )
        )


if __name__ == "__main__":
    unittest.main()
