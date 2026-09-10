# Feat compendium

Feats are descriptive reference entries with name, optional prerequisite text, optional repeatable flag, description, ruleset, and source provenance. Prerequisites are not converted into executable conditions, and bonuses/proficiencies/spells remain prose rather than character-builder effects.

Private PDF import prefers a feat name plus a recognized English/Spanish prerequisite heading and sufficient descriptive prose. A feat without prerequisites can also be detected from an emphasized short heading plus substantial prose, but receives lower confidence. These thresholds intentionally reject indexes and short tables. Conservative adjacent-page continuation supports multipage descriptions and stops when the next complete feat begins.

Every feat passes through `FeatImportCandidate`, Review, and explicit approval. High-confidence non-duplicates can be imported in bulk. Duplicate matching uses normalized name plus ruleset and never silently overwrites existing data. Approval creates `Feat` and `FeatSource` in one transaction.

`/compendium/feats` filters by search, presence of a prerequisite, ruleset, and source. Detail shows prerequisite, description, repeatable status when known, source page range, and a local source-document link.

Ornamented headings, low-resolution scans, missing prerequisite labels, and unconventional homebrew layouts can require manual Review or may not be detected.
