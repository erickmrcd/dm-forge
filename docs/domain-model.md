# Domain model

```text
Campaign 1 -- * Adventure 1 -- * Chapter 1 -- * Scene
    |              |                                |
    |              +-- * Encounter 1 -- * EncounterMonster * -- 1 Monster
    |              +-- * Puzzle 1 -- * PuzzleClue             |
    |                                                       links
    +-- * Npc * ----------------------------------------------+
             |
             +-- 0..1 base Monster

Global knowledge: Monster, Condition, Equipment, RuleArticle
Monster source: SRD_5_1 (read-only) | HOMEBREW (editable)
```

## Campaign structure

A `Campaign` owns reusable `Npc` records and contains `Adventure` records. An Adventure has a lifecycle status and optional recommended level range. Ordered `Chapter` records contain ordered `Scene` records. The database enforces unique order numbers within each parent.

## Monsters and provenance

`Monster` remains the single global statblock model introduced in v0.1. `sourceType` identifies imported `SRD_5_1` data or user-owned `HOMEBREW` data, while `sourceReference` records provenance. A stable unique slug addresses compendium entries; homebrew routes keep their database IDs.

Frequently filtered fixed values are columns. `challengeRating` preserves the display label (`1/8`, `1/4`, `1/2`, and so on), while decimal `challengeRatingValue` enables numeric filtering and ordering. Speed modes have optional numeric columns and retain the display-oriented `speed` string for v0.1 compatibility. Ability modifiers are derived from scores.

Variable named entries—traits, actions, bonus actions, reactions, and legendary actions—are JSON arrays shaped as `{ name, description }` and parsed through domain-level Zod types. Saves and skills are JSON maps; immunity and resistance lists use PostgreSQL string arrays.

## Compendium records

- `Condition` stores a slug, name, descriptive rules text, and source metadata.
- `Equipment` stores a slug, category, text, optional cost and weight, JSON properties, and source metadata.
- `RuleArticle` stores a slug, title, category, article content, and source metadata.

The v0.2 importer owns records marked `SRD_5_1`; the regular interface does not mutate them.

## NPCs, encounters, and puzzles

An `Npc` belongs to one campaign and may appear in many scenes. `baseMonsterId` is optional and points to a reusable Monster statblock without merging or overriding the NPC's independent narrative and combat fields.

An `Encounter` belongs to an adventure and may be linked to many scenes. `EncounterMonster` is the explicit join entity holding quantity and participant notes. The same relation accepts an SRD or homebrew Monster, and its foreign key restricts deletion while referenced.

A `Puzzle` belongs to an adventure and may be linked to many scenes. Its ordered clues have optional skill/DC and an explicit visibility enum (`OBVIOUS`, `DISCOVERABLE`, or `HIDDEN`). Outcomes are separate prose fields and are intentionally not automated.

## Cascades

Deleting a parent removes records it exclusively owns: Campaign → Adventure/Npc, Adventure → Chapter/Encounter/Puzzle, Chapter → Scene, Encounter → EncounterMonster, and Puzzle → PuzzleClue. Deleting a Monster sets NPC base references to null but is restricted while encounter participants reference it. Many-to-many scene link rows are removed without deleting their reusable records.
