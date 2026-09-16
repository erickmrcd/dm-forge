# Class and subclass compendium

Version 0.2.3 adds Classes and Subclasses as DM-facing reference content. It does not add player characters, character sheets, a character builder, automatic level-up, spell preparation, or executable class mechanics.

## Persistence

`CharacterClass` (database table `Class`) stores the stable class identity, structured Hit Die, descriptive class metadata, proficiencies, ruleset, source type, and reference. `ClassProgressionLevel` is unique by class and numeric level. Standard values use dedicated fields (`level`, `proficiencyBonus`, `featureNames`); arbitrary class-specific columns live in typed JSON `progressionData`.

Class and subclass features are ordered records with numeric levels and prose. They retain optional `sourceDocumentId`, `pageStart`, and `pageEnd`, so the UI can show and open the exact source even when a feature spans pages. Subclasses require a parent class, but their source book/document is independent from the base class.

## Stateful PDF extraction

The class detector consumes normalized pages once and maintains the current document section. It does not use a list of known class names. A strong class start combines a plausible entity heading, a complete Hit Die definition, and either a progression table plus multiple profile fields or a sufficiently complete profile. Evidence may span adjacent pages, allowing an introductory progression page to be joined to a following Class Features page. No single `class`, `level`, `features`, or Hit Dice mention is sufficient.

When Markdown semantics are available, relative heading depth defines exact candidate boundaries: peer headings can separate two classes on one page, while deeper headings identify fields, features, and subclass branches regardless of their absolute ATX level. Adjacent pages continue only with class-specific structure and stop at another class, chapter, foreign entry, or ambiguous prose. Documents created before heading levels and offsets remain supported by a conservative English/Spanish label and typography fallback.

Embedded subclasses require an explicit subclass container (for example Subclasses, Specialists, or Specializations), child entity headings, and levelled feature evidence. When a converter flattens the container, subclass names, and feature headings to the same depth, repeated levelled ownership labels recover the individual branches without treating ordinary feature headings as subclasses. Legacy family headings remain available as a compatibility fallback.

A supplement containing an explicit standalone subclass marker and levelled features produces a standalone candidate. Class-option chapters can also announce a contextual parent once and then contain several flattened subclasses; each repeated levelled ownership label produces its own bounded candidate, while the parent context is carried into parsing. Feat sections, another class heading, and unrelated subclass appendices terminate the candidate instead of being absorbed. An absent or ambiguous parent remains unset and is reported for Review.

The progression parser uses preserved Markdown cells first and layout coordinates as its geometry fallback. Repeated page-local headers allow a table split across pages; cells are assigned to stable Level, Proficiency Bonus, Features, and arbitrary class-specific columns. The parser validates levels 1–20 and increasing uniqueness. Missing intermediate levels produce a Review warning, not a fatal failure. Custom and spellcasting columns remain descriptive JSON.

## Review and import

Review shows the source PDF beside general fields, editable progression rows, features with levels/page ranges, and detected subclasses. A class is always approved as a complete hierarchy in one database transaction. A critical failure rolls back class, progression, features, subclasses, and sources together. Standalone subclasses use their own transaction and do not update the parent.

Duplicate class matching uses normalized class name plus ruleset. Duplicate subclass matching also includes parent class. Review supports Add source, Replace after review, Keep separate, and Skip. A standalone parent is proposed only when exactly one same-ruleset class matches; otherwise the reviewer must select it.

## Compendium UI

`/compendium/classes` filters by search text, Hit Die, ruleset, and source. Detail renders metadata, a horizontally scrollable progression table, grouped/expandable features, subclasses, and source navigation. `/compendium/subclasses` filters by parent class, ruleset, and source; detail renders level-grouped features and its independent provenance.

## Known limitations

- Extremely decorative or irregular tables may need Review correction.
- Table OCR can confuse adjacent columns or level rows.
- A class profile without a recoverable Hit Die definition remains undetected rather than being guessed.
- Nonstandard/homebrew chapter layouts with neither Markdown hierarchy nor recognizable English/Spanish labels may not trigger conservative legacy detection.
- Highly fragmented feature prose or unclear level headings may need manual editing.
- Standalone subclasses without a unique parent stay unresolved until Review.
- The parser targets common D&D 5e-compatible English and Spanish formats and does not promise universal document understanding.
