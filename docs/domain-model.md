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

```text
CharacterClass 1 -- * ClassProgressionLevel
       |       1 -- * ClassFeature
       |       1 -- * Subclass 1 -- * SubclassFeature
       +---------- * ClassSource
Subclass ------------------------- * SubclassSource
Feat 1 ---------------------------- * FeatSource

ImportJob 1 -- * ClassImportCandidate
          1 -- * FeatImportCandidate
```

```text
Species 1 -- * SpeciesTrait
        1 -- * SpeciesVariant 1 -- * SpeciesVariantTrait
        1 -- * SpeciesSource
SpeciesVariant 1 -- * SpeciesVariantSource

Background 1 -- * BackgroundFeature
           1 -- * BackgroundCharacteristicTable
           1 -- * BackgroundSource
           * -- 0..1 Feat (unambiguous same-ruleset Origin Feat only)

ImportJob 1 -- * SpeciesImportCandidate
          1 -- * BackgroundImportCandidate
```

## Species and Backgrounds

`Species` is the neutral internal name for both 2014 Race/Raza and later Species/Especie records. `sourceEntityTerm` preserves meaningful source terminology without changing source prose. Fixed, commonly filtered facts such as size and standard movement modes are optional columns. Heterogeneous rules remain descriptive `SpeciesTrait` rows. `SpeciesVariant` represents Subrace, Variant, Lineage, or other heritage terminology without copying inherited Species traits.

`Background` supports both 2014 proficiencies/features/Suggested Characteristics and 2024 ability-score options/Origin Feat references. Skill, tool, and language names are strings rather than foreign keys. Equipment remains source text plus optional structured JSON. An Origin Feat relation is stored only for one normalized-name match in the same ruleset; otherwise `originFeatText` remains authoritative. Characteristic tables store a typed category, optional die expression, and ordered `{ roll?, text }` JSON entries for future Run Mode use without implementing a roller now.

Trait and feature rows keep optional document/page provenance. Entity source relations point to `SourceBook` and optionally `SourceDocument`; document deletion sets the document link to null and preserves the imported reference. Restrictive ownership foreign keys require callers to remove traits, variants, features, and tables deliberately before deleting their parent.

## Campaign structure

A `Campaign` owns reusable `Npc` records and contains `Adventure` records. An Adventure has a lifecycle status and optional recommended level range. Ordered `Chapter` records contain ordered `Scene` records. The database enforces unique order numbers within each parent.

## Monsters and provenance

`Monster` remains the single global statblock model introduced in v0.1. `sourceType` identifies imported `SRD_5_1`, reviewed `PRIVATE_PDF`, or user-owned `HOMEBREW` data, while `sourceReference` retains a concise display provenance. A stable unique slug addresses compendium/imported entries; homebrew routes keep their database IDs. `ruleset` prevents 2014 and 2024 duplicate resolution from being mixed, and `normalizedName` supports deterministic duplicate lookup.

Frequently filtered fixed values are columns. `challengeRating` preserves the display label (`1/8`, `1/4`, `1/2`, and so on), while decimal `challengeRatingValue` enables numeric filtering and ordering. Speed modes have optional numeric columns and retain the display-oriented `speed` string for v0.1 compatibility. Ability modifiers are derived from scores.

Variable named entries—traits, actions, bonus actions, reactions, and legendary actions—are JSON arrays shaped as `{ name, description }` and parsed through domain-level Zod types. Saves and skills are JSON maps; immunity and resistance lists use PostgreSQL string arrays.

Lair actions, regional effects, and spellcasting use the same descriptive JSON entry shape. None of these fields is executable combat logic.

## Classes, subclasses, progression, and features

The Prisma model is named `CharacterClass` and maps to the PostgreSQL table `Class`; this keeps application code unambiguous while preserving the domain name in storage. Hit Die is stored as its structured die size (`6`, `8`, `10`, or `12`) with optional original source text. Variable proficiencies, skill choices, equipment, and starting values use arrays or typed JSON rather than per-class columns.

`ClassProgressionLevel` is unique by class and level. It stores level, optional proficiency bonus, referenced feature names, a generic `progressionData` object, source page, and table confidence. Spell slots, cantrips known, rages, martial-arts dice, and other source columns remain descriptive data inside that object; they do not drive a spellcasting or level-up engine.

`ClassFeature` and `SubclassFeature` store numeric levels from 1 through 20, stable source order, prose, optional source document, and page range. Repeated or improved features remain separate entries when the source presents them separately. A `Subclass` always references a `CharacterClass`, but its `SubclassSource` can reference a different supplement from the class's `ClassSource`.

Class and feature relationships use restrictive deletion. Removing a class with progression, features, or subclasses requires explicit dependent cleanup and cannot silently cascade.

## Feats

`Feat` stores name, normalized name, slug, prose description, optional unparsed prerequisite text, optional repeatable flag, source type, ruleset, and provenance. Prerequisites and effects are intentionally not executable rules.

## Private document import

- `SourceBook` records title, optional short name/publisher, ruleset, document language, source kind, and notes.
- `SourceDocument` records sanitized original metadata, generated storage path, unique SHA-256, MIME, size/page count, lifecycle status, and soft-deletion timestamp.
- `ImportJob` records the durable processing state, heartbeat, current page, page/candidate counters, OCR metadata, timings, interruption/cancellation, retry linkage, error, and extractor/parser/OCR versions. Retry and reprocessing create a traceable new job for the same document; extraction may be reused explicitly.
- `MonsterImportCandidate` records source page range, ordered geometric source fragments, extraction method, continuation confidence, unmodified source text, editable parsed JSON, field/overall confidence, validation issues, status, duplicate match, and eventual imported Monster.
- `MonsterSource` joins a Monster to a book and optional document/page range with ruleset and import method.
- `SpellImportCandidate` and `MagicItemImportCandidate` mirror the audit/provenance lifecycle without weakening their parsed-data schemas.
- `SpellSource` and `MagicItemSource` preserve book, optional document, page range, ruleset, and import method. Reprints add source rows rather than silently overwriting an entity.
- `ClassImportCandidate` preserves the logical `{ class, progression, features, subclasses, source, confidence, warnings }` payload without duplicating source text. Core class fields plus `progression`, class `features`, and nested `subclasses[].features` live in typed `parsedData`; `sourcePageStart`, `sourcePageEnd`, geometric `sourceFragments`, `fieldConfidence`, global `confidence`, validation errors, and warnings are audited candidate columns. Standalone subclasses use the same model with an explicit parent match.
- `FeatImportCandidate` preserves the same audited lifecycle for descriptive feats.
- `ClassSource`, `SubclassSource`, and `FeatSource` allow independent source books/documents and page ranges; feature records retain their own page provenance.

A job owns candidates of its declared type. A candidate must exist before a PDF result can become a Monster, Spell, Magic Item, Class, Subclass, Feat, Species, Variant, or Background. Approval, bulk import eligibility, duplicate resolution, and rejection operate on candidate status rather than writing OCR output directly to a domain model.

## Spells and magic items

`Spell.level` is an integer from 0 through 9 and `school` is a fixed enum. V/S/M, concentration, and ritual are booleans; material prose and the original component line remain available. `classNames String[]` remains descriptive source text: class import does not automatically duplicate or create Spell Compendium relationships. Description and higher-level prose remain descriptive, not executable rules.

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

## Maintainer navigation

Compendium is a collection of domain models, not a `Compendium` database table. Species Variants share `SpeciesImportCandidate`; standalone subclasses share `ClassImportCandidate`. Candidates retain immutable `parsedData` and separate persisted `reviewedData`; validation is rerun on save and approval. For migrations and reset boundaries see [database](database.md); for private data ownership see [maintenance](maintenance.md).
