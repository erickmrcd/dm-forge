# Background compendium

Version 0.2.4 adds DM-facing Background references at `/compendium/backgrounds`. Background data is descriptive Compendium/reference content; it does not create characters or validate builds.

## 2014 and 2024 representation

The model does not assume one edition shape. A 2014-style Background can store skill and tool proficiencies, languages, equipment source text, ordered features, and Suggested Characteristics. A 2024-style Background can additionally store extensible ability-score options and an Origin Feat reference while leaving traditional features or characteristic tables empty.

Skills, tools, and languages remain strings rather than foreign keys. Equipment remains authoritative `equipmentDescription` text with optional reviewed JSON entries. This avoids fragile word-by-word matching to Equipment or Magic Items.

An Origin Feat is linked only when one existing Feat has the same normalized name and ruleset. Otherwise `originFeatText` is preserved, no Feat is created, and the candidate is sent to Review when the worker persistence layer detects the unresolved or ambiguous reference.

## Features and characteristic tables

`BackgroundFeature` is an ordered, repeatable model rather than a permanent single feature column. Each feature can retain a source document and page range.

`BackgroundCharacteristicTable` has a semantic type (`PERSONALITY_TRAIT`, `IDEAL`, `BOND`, `FLAW`, or `OTHER`), display title, optional die expression, order, and JSON entries shaped as `{ roll?: number | string, text: string }`. This is ready for a future roller without adding Run Mode in this release.

The parser reuses the same coordinate-aware row grouping primitive as class progression tables. Native and OCR fragments are grouped by page and vertical position; the Background parser then interprets characteristic headings, roll cells, and wrapped text. Empty or malformed tables receive warnings.

## PDF detection, transactions, and duplicates

`BackgroundSectionDetector` combines Background/Trasfondo headings with centralized English/Spanish anchors for skills, tools, languages, equipment, features, Suggested Characteristics, ability scores, and Origin Feats. It continues across adjacent feature/table pages and starts a new candidate for another sufficiently anchored Background, avoiding false continuation.

Review displays source pages, editable proficiencies/equipment, features, and characteristic tables. Approval is one transaction covering the Background, features, tables, optional same-ruleset Origin Feat relation, and source. A critical failure rolls everything back.

Duplicates use normalized name plus ruleset. Review offers Add source, Keep separate, Replace after review, and Skip; the importer never overwrites automatically. `BackgroundSource` retains book, optional document, page range, ruleset, and import method. Feature provenance retains document/page granularity.

## Known limitations

- Extremely ornamented Background pages can require Review.
- OCR can confuse roll values, wrapped rows, or adjacent table text.
- Non-standard proficiency labels may remain in description/equipment text.
- Origin Feat matching is deliberately exact and same-ruleset only.
- The parser stores mechanics descriptively and does not execute them.
- Detection is optimized for material compatible with D&D 5e.
