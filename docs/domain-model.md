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
Monster source: SRD_5_1 (read-only) | PRIVATE_PDF (reviewed) | HOMEBREW (editable)

SourceBook 1 -- * SourceDocument 1 -- * ImportJob
    |                    |                  |-- * MonsterImportCandidate
    |                    |                  |-- * SpellImportCandidate
    |                    |                  +-- * MagicItemImportCandidate
    |                    |
    +-- * MonsterSource * -- 1 Monster
    +-- * SpellSource * ----- 1 Spell
    +-- * MagicItemSource * - 1 MagicItem
```

## Campaign structure

A `Campaign` owns reusable `Npc` records and contains `Adventure` records. An Adventure has a lifecycle status and optional recommended level range. Ordered `Chapter` records contain ordered `Scene` records. The database enforces unique order numbers within each parent.

## Monsters and provenance

`Monster` remains the single global statblock model introduced in v0.1. `sourceType` identifies imported `SRD_5_1`, reviewed `PRIVATE_PDF`, or user-owned `HOMEBREW` data, while `sourceReference` retains a concise display provenance. A stable unique slug addresses compendium/imported entries; homebrew routes keep their database IDs. `ruleset` prevents 2014 and 2024 duplicate resolution from being mixed, and `normalizedName` supports deterministic duplicate lookup.

Frequently filtered fixed values are columns. `challengeRating` preserves the display label (`1/8`, `1/4`, `1/2`, and so on), while decimal `challengeRatingValue` enables numeric filtering and ordering. Speed modes have optional numeric columns and retain the display-oriented `speed` string for v0.1 compatibility. Ability modifiers are derived from scores.

Variable named entries—traits, actions, bonus actions, reactions, and legendary actions—are JSON arrays shaped as `{ name, description }` and parsed through domain-level Zod types. Saves and skills are JSON maps; immunity and resistance lists use PostgreSQL string arrays.

Lair actions, regional effects, and spellcasting use the same descriptive JSON entry shape. None of these fields is executable combat logic.

## Private document import

- `SourceBook` records title, optional short name/publisher, ruleset, document language, source kind, and notes.
- `SourceDocument` records sanitized original metadata, generated storage path, unique SHA-256, MIME, size/page count, lifecycle status, and soft-deletion timestamp.
- `ImportJob` records the durable processing state, heartbeat, current page, page/candidate counters, OCR metadata, timings, interruption/cancellation, retry linkage, error, and extractor/parser/OCR versions. Retry and reprocessing create a traceable new job for the same document; extraction may be reused explicitly.
- `MonsterImportCandidate` records source page range, ordered geometric source fragments, extraction method, continuation confidence, unmodified source text, editable parsed JSON, field/overall confidence, validation issues, status, duplicate match, and eventual imported Monster.
- `MonsterSource` joins a Monster to a book and optional document/page range with ruleset and import method.
- `SpellImportCandidate` and `MagicItemImportCandidate` mirror the audit/provenance lifecycle without weakening their parsed-data schemas.
- `SpellSource` and `MagicItemSource` preserve book, optional document, page range, ruleset, and import method. Reprints add source rows rather than silently overwriting an entity.

A job owns candidates of its declared type. A candidate must exist before a PDF result can become a Monster, Spell, or Magic Item. Approval, bulk import eligibility, duplicate resolution, and rejection operate on candidate status rather than writing OCR output directly to a domain model.

## Spells and magic items

`Spell.level` is an integer from 0 through 9 and `school` is a fixed enum. V/S/M, concentration, and ritual are booleans; material prose and the original component line remain available. `classNames String[]` is an intentional temporary bridge until v0.2.3 introduces class relations. Description and higher-level prose remain descriptive, not executable rules.

`MagicItem` is separate from general `Equipment`. Category, rarity, and attunement are structured; freeform attunement requirements and description preserve mechanics without trying to automate charges, activation, DCs, damage, or embedded spells.

Deleting a private PDF does not delete the `SourceDocument` row or imported Monsters. It marks the document deleted and removes the local PDF plus per-job filesystem artifacts; source-page opening is then unavailable. Database candidate audit data remains local. Deleting a Monster cascades its provenance rows, while deleting a document reference sets `MonsterSource.sourceDocumentId` to null only if the database row itself is explicitly removed.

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
