# Magic-item compendium

Magic Items are independent from general Equipment. They use the same private local PDF, extraction, OCR, layout, job, review, and provenance infrastructure as Monsters and Spells.

## Model and import

`MagicItem` stores a structured category and rarity, attunement boolean, optional freeform attunement requirement, descriptive text, ruleset, and source metadata. `MagicItemSource` records every book/document/page range and import method. Charges, activation, bonuses, DCs, damage, and embedded spell behavior intentionally remain in description text.

`MagicItemBlockDetector` recognizes English/Spanish category and rarity vocabulary in entry headers and requires meaningful descriptive prose. Short table rows and indexes do not become candidates. The parser recognizes attunement wording and preserves its requirement as text. Unknown rarity/category values warn and route through Review instead of discarding raw text.

Multipage joining is adjacent and confidence-gated; a new category/rarity header blocks a merge. Duplicate lookup uses normalized name plus exact ruleset and requires an explicit add-source, keep-separate, replace, or skip decision.

Poor OCR, highly ornamented pages, uncommon translations, complex tables, and non-standard item headings may require normal Review UI correction. No magic-item rules automation is included.
