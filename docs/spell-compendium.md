# Spell compendium

DM Forge imports spell entries from user-provided private PDFs through the shared local document pipeline. No private content is bundled, uploaded to a cloud service, scraped, or sent to a third party.

## Model and import

`Spell` stores an integer level (0 is a cantrip), a fixed eight-school enum, casting time, range, structured V/S/M flags, optional material text, duration, concentration, ritual, description, optional higher-level prose, temporary `classNames`, ruleset, and source metadata. `SpellSource` records every book/document/page range and import method. `classNames String[]` deliberately avoids anticipating the class relationships planned for v0.2.3.

`SpellBlockDetector` requires all four structural anchors—Casting Time, Range, Components, and Duration—or their centralized Spanish equivalents. A level heading plus a list of names is therefore not a complete candidate. `SpellBlockParser` recognizes English/Spanish schools and level forms, V/S/M, material parentheses, concentration/ritual variants, higher-level headings, and optional class lines. Mechanical effects remain prose.

Multipage reconstruction is adjacent-page and confidence-gated. A new full spell header stops continuation. Uncertain continuations remain separate and produce review warnings.

## Review, duplicates, and limits

The shared source/editor Review layout permits corrections before import. High-confidence bulk import excludes invalid candidates and possible duplicates. Duplicate lookup is normalized name plus exact ruleset. The user must add the new source, keep a separate record, replace a non-SRD record, or skip; DM Forge never silently replaces or merges content.

OCR errors, ornamented layouts, uncommon translations, complex tables, and non-standard entries can require review. This parser does not automate damage, saves, targets, conditions, or combat behavior.
