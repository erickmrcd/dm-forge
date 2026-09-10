# Class and subclass compendium

Version 0.2.3 adds Classes and Subclasses as DM-facing reference content. It does not add player characters, character sheets, a character builder, automatic level-up, spell preparation, or executable class mechanics.

## Persistence

`CharacterClass` (database table `Class`) stores the stable class identity, structured Hit Die, descriptive class metadata, proficiencies, ruleset, source type, and reference. `ClassProgressionLevel` is unique by class and numeric level. Standard values use dedicated fields (`level`, `proficiencyBonus`, `featureNames`); arbitrary class-specific columns live in typed JSON `progressionData`.

Class and subclass features are ordered records with numeric levels and prose. They retain optional `sourceDocumentId`, `pageStart`, and `pageEnd`, so the UI can show and open the exact source even when a feature spans pages. Subclasses require a parent class, but their source book/document is independent from the base class.

## Stateful PDF extraction

The class detector consumes normalized pages once and maintains the current document section. A strong class start combines a heading with several structural anchors. Adjacent pages continue the current class until a new strong class start appears. Embedded subclass headings are parsed within the hierarchy; a supplement containing only a subclass produces a standalone subclass candidate.

The progression parser uses layout coordinates. Fragments are grouped into rows by page/y proximity, table headers establish x-coordinate columns, and cells are assigned to the nearest header. The parser validates levels 1–20 and increasing uniqueness. Missing intermediate levels produce a Review warning, not a fatal failure. Custom and spellcasting columns remain descriptive JSON.

## Review and import

Review shows the source PDF beside general fields, editable progression rows, features with levels/page ranges, and detected subclasses. A class is always approved as a complete hierarchy in one database transaction. A critical failure rolls back class, progression, features, subclasses, and sources together. Standalone subclasses use their own transaction and do not update the parent.

Duplicate class matching uses normalized class name plus ruleset. Duplicate subclass matching also includes parent class. Review supports Add source, Replace after review, Keep separate, and Skip. A standalone parent is proposed only when exactly one same-ruleset class matches; otherwise the reviewer must select it.

## Compendium UI

`/compendium/classes` filters by search text, Hit Die, ruleset, and source. Detail renders metadata, a horizontally scrollable progression table, grouped/expandable features, subclasses, and source navigation. `/compendium/subclasses` filters by parent class, ruleset, and source; detail renders level-grouped features and its independent provenance.

## Known limitations

- Extremely decorative or irregular tables may need Review correction.
- Table OCR can confuse adjacent columns or level rows.
- Nonstandard/homebrew chapter layouts may not trigger conservative detection.
- Highly fragmented feature prose or unclear level headings may need manual editing.
- The parser targets common D&D 5e-compatible English and Spanish formats and does not promise universal document understanding.
