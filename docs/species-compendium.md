# Species compendium

Version 0.2.4 added DM-facing Species references at `/compendium/species`; version 0.3.9 hardens their PDF/Markdown detection. This is Compendium data, not a character builder, player sheet, build validator, or executable rules engine.

## Terminology and rulesets

The internal model uses `Species` for a neutral, modern domain name. The PDF adapter recognizes Race, Raza, Species, and Especie as entity terms. `sourceEntityTerm` retains the detected source term when useful, and descriptions and traits preserve source wording without reinterpretation. Duplicate and parent matching always include `Ruleset`; 2014 and 2024 records are never merged automatically.

## Model

`Species` keeps optional fixed facts that are useful to display or filter: a single size or size choices, source size text, display speed and common movement modes, creature type, typical alignment, age prose, languages and simple language-choice metadata, and optional ability-score bonuses plus their source text. None is mandatory across rulesets.

Heterogeneous mechanics are ordered `SpeciesTrait` rows with descriptions and optional document/page ranges. Traits are descriptive and are not converted into executable Darkvision, Breath Weapon, or similar columns.

`SpeciesVariant` represents Subrace, Variant, Lineage, and other heritage terms. It has its own ordered `SpeciesVariantTrait` rows and provenance. A Variant inherits its parent Species traits conceptually; inherited traits are displayed alongside Variant traits but never copied into the Variant table.

## PDF detection and review

`SpeciesSectionDetector` is stateful over adjacent normalized pages. It combines explicit entity terms or a plausible name heading with exact playable-profile labels, a Species/Racial Traits section, relative Markdown heading depth, geometry, and document sequence. No absolute ATX level is required. A Species can span up to eight pages, including deeper trait headings on following pages. A same-level sufficiently anchored Species starts a new candidate even on the same physical page. English and Spanish anchors live in the shared `tools/pdf_import/anchors.py` vocabulary.

Subrace, Variant, Lineage, and Heritage group headings make their deeper child headings dependent branches of the current Species. Explicit standalone sections still produce `VARIANT` candidates. Monster statblock signatures, NPC labels, chapter headings, narrative word mentions, and unassociated summary tables are negative evidence. Legacy documents without heading semantics remain supported through explicit entity labels and the previous conservative four-core-signal fallback.

Complete Species candidates contain traits and embedded Variants. A parent-bearing Variant-only section produces a standalone `VARIANT` candidate. The persistence layer matches its normalized parent name only inside the source ruleset. One match is preselected; zero or multiple matches remain `NEEDS_REVIEW` and require the reviewer to select a parent. DM Forge never invents a parent.

Review exposes source pages, raw fragments, field confidence, warnings, editable scalar fields, and editable validated JSON for traits and Variants. Fragments retain heading level, entry-heading state, Markdown offsets, table cells, and source geometry when present. Private debug diagnostics explain accepted and rejected regions with stable reason codes and missing required signals; they are not persisted. Approval is one transaction covering the Species, traits, embedded Variants, Variant traits, and all source rows. Standalone Variant approval creates only the Variant, its traits, and its source; it does not update the parent Species.

## Duplicates and provenance

Species duplicates use normalized name plus ruleset. Variant duplicates use parent Species, normalized Variant name, and ruleset. Review offers Add source, Keep separate, Replace after review, and Skip. Nothing is overwritten automatically. Slugs remain stable URL keys and receive numeric suffixes on collision, so equal names can coexist where review chooses that outcome.

`SpeciesSource` and `SpeciesVariantSource` retain book, optional private document, page range, ruleset, and import method. Trait rows retain their own optional document and page range. Deleting a private PDF sets document relations to null but preserves the imported records and source metadata.

## Known limitations

- Highly non-standard or ornamented Species layouts can require Review.
- Traits split across unusual sidebars can be difficult to associate.
- OCR can damage headings or page/table order.
- Ambiguous standalone Variant parents require manual selection.
- Exotic locomotion remains in descriptive traits when it cannot be mapped safely.
- Traits are stored descriptively and are not executed.
- Detection is optimized for material compatible with D&D 5e.
