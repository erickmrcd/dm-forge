# Changelog

All notable changes to DM Forge are documented here. The format is based on Keep a Changelog. The current development version is v0.3.11; no distribution artifact has been produced for it.

## [Unreleased]

### Documentation

- Documented the v0.3.7 Source → Markdown Document → Entity boundary, extraction metadata, private inspection, reparse workflow, and focused validation; application version remains 0.3.0 pending the separate packaged release.
- Added a maintainer documentation index, PostgreSQL/Prisma workflow, testing and smoke checklist, troubleshooting, maintenance and Git guides.
- Updated development setup and the complete script/environment inventory, including direct Python diagnostic behavior and packaged overrides.
- Expanded distribution internals and the manual release checklist for the future v0.4.0 packaging milestone.
- Corrected outdated checkout, worker-log, reset/seed and startup-time descriptions; clarified private data ownership and backup limitations.
- Recorded v0.3.6 as documentation pending manual review, without changing the application version or publishing a release.

### Fixed

- Replaced page-sized Monster matching with structural stat-block candidates that combine an entity heading, size/type/alignment classification, AC, HP, speed, the six abilities, CR, supporting fields, and traits/actions without a monster-name whitelist.
- Segmented multiple Monsters or compatible NPC stat blocks at relative heading/identity boundaries, preserved narrative-to-stat-block transitions, joined stat-block columns on the same page, and joined action/core-field continuations even when a new Monster begins later on the continuation page.
- Bounded Monster continuation to six adjacent pages and stopped it at peer headings, new stat blocks, non-adjacent pages, and explicit object, vehicle, trap, hazard, or spell classifications.
- Parsed Markdown ability tables split across pages, inline and heading-followed-by-value fields, explicit Traits/Spellcasting/Action families, and named entries while retaining attack/DC prose exactly for Review.
- Rejected narrative NPCs, encounter/CR tables, non-creature blocks, and incomplete fragments through combined structural evidence rather than isolated AC, HP, or CR mentions.
- Kept parser/detector diagnostics in private debug artifacts only; new candidates retain source text, pages, geometry, cells, heading semantics, and offsets without diagnostic payloads being persisted to Prisma.
- Made Class detection independent of known class names and absolute ATX depth by combining a candidate heading, Hit Die definition, progression table, and multiple profile signals across adjacent pages.
- Segmented multiple classes on one page at relative heading boundaries and stopped conservative continuation at new entities, chapters, foreign statblocks, or unsupported optional-feature sections.
- Parsed inline and heading-followed-by-value Class fields, Markdown table cells split across pages, class descriptions, semantic feature headings, and class-specific progression columns without changing the Review contract.
- Detected generic nested and standalone Subclass containers, including specialist/specialization terminology, while requiring an explicit subclass marker plus levelled feature structure and leaving unresolved parents observable for Review.
- Preserved column-local reading order in flattened converted Markdown, kept introductory class titles ahead of peer-level section headings, and split class-option chapters into individual Subclass candidates with contextual parent detection and exact terminal boundaries.
- Added exact Class diagnostic boundaries, required-signal lists, and stable acceptance, rejection, attachment, continuation, and cut reason codes to debug-only artifacts.
- Rejected narrative mentions, monsters/PNJs, feats, spells, magic items, isolated progression tables, spell lists, and optional class features as new Class candidates.
- Made Species/Race detection independent of absolute Markdown heading depth and segmented consecutive entries at structural heading boundaries instead of treating every page as one candidate.
- Parsed heading/value Species fields, multipage trait sections, and nested Subrace, Variant, Lineage, or Heritage branches while retaining fragment pages, geometry, heading semantics, and Markdown offsets.
- Rejected narrative mentions, monster statblocks, chapter headings, and unassociated tables using observable structural signals rather than loose word-substring matches.
- Preserved `headingLevel`, `entryHeading`, table cells, and Markdown offsets when worker source fragments cross the TypeScript validation boundary into Review.
- Expanded private Species detector diagnostics with stable acceptance/rejection codes, missing required signals, and exact candidate start/end boundaries; diagnostics remain debug-only and are not persisted to Prisma.
- Preserved ATX heading levels 1–6 when rebuilding detector pages from generated or manually corrected Markdown, with or without matching PDF geometry.
- Propagated Markdown heading, entry, table-cell, and source-offset semantics into compact candidate source fragments while retaining legacy-document compatibility.
- Added page-level Class and Species detection diagnostics with stable reason codes to private `debug/detected-regions.json`; candidate thresholds remain unchanged for the planned v0.3.9 and v0.3.10 fixes.
- Added a shared, ruleset-aware candidate validation contract with stable `INFO`, `WARNING`, and blocking `ERROR` diagnostics across every private PDF content type.
- Revalidated saved manual corrections and final approval data, preserving immutable parser output separately from resumable reviewed data.
- Hardened complete Class aggregate validation for 1–20 progression gaps and duplicates, feature/progression conflicts, subclass boundaries, and granular source ranges.
- Prevented high-confidence bulk imports when candidates have blocking validation, low confidence, or a duplicate that requires an explicit decision.
- Isolated unexpected candidate-validator failures so one malformed candidate no longer aborts persistence of the whole import job.
- Improved Spanish D&D 5e ability-score grid parsing with native PDF geometry and modifier validation.
- Improved monster statblock name detection by associating headings with classification, Armor Class, Hit Points, and Speed.
- Reduced false association with lore, chapter, and unrelated page headings.
- Preserved word-level geometry for native/OCR class progression and Background tables, including rows whose PDF words share one extracted line.
- Prevented class table headers from leaking across pages and turning feature level headings into false progression rows.
- Kept unrelated sidebars and unanchored next-chapter prose out of Class, Species, and Background candidates; ambiguous adjacent pages now remain unjoined for Review.
- Added parser-only normalization for Unicode minus/dashes, non-breaking spaces, soft hyphens, ligatures, spaced dice tokens, and conservative wrapped-word repair while retaining original source text.
- Separated parser/extraction confidence from domain validation and surfaced per-field confidence factors across typed Review screens.
- Prevented same-name root entities from being treated as Subclass/Variant duplicates and stopped ambiguous multi-match duplicates from selecting an arbitrary record.
- Clamped persisted progress counters to non-negative, page-consistent values and converted unexpected result/persistence failures into diagnosable failed jobs.
- Recognized suspicious Spanish `CD` outliers alongside English `DC` without silently correcting source values.

### Added

- Stable debug-only Monster diagnostics for candidates, found/missing signals, exact region boundaries, entity separation, ability-table completeness, continuation/cut decisions, rejection families, final acceptance, and confidence level.
- Synthetic v0.3.11 coverage for variable ATX depth, unknown names, same-page and multipage segmentation, fragmented ability tables, complete NPC stat blocks, false-positive families, section parsing, provenance, legacy documents, and the continuation page cap.
- Canonical private Markdown snapshots generated before entity detection, with page provenance, extraction version, complete/partial/failed outcomes, and page diagnostics.
- Nullable Markdown metadata on existing source documents, library/job document status, and a private plain-text viewer without destructive backfill.
- Markdown-based detection/reparse through the existing jobs and adapters, standalone monster Markdown input, and retained legacy extraction-result reuse.
- Synthetic coverage for Markdown structure, multi-entity parsing, per-page failures, old documents, and reparse without PDF extraction or OCR.
- Added hierarchical Class import previews, issue-to-editor/source navigation, explicit subentity exclusions, Review queue filters, and error-first prioritization.
- Added persisted `reviewedData`, common validation issues, and validation timestamps to all private import candidate types.
- Windows x64 standalone distribution build with a self-contained .NET launcher.
- Bundled, pinned Node.js, PostgreSQL, PyInstaller PDF worker, Tesseract OCR, and `eng`/`spa`/`osd` language data.
- Private Local AppData layout, generated PostgreSQL credentials, saved dynamic ports, first-run cluster initialization, production migrations, and idempotent SRD bootstrap.
- Single-instance, health-gated browser launch, child-process monitoring, clean shutdown, bounded logs, and packaged runtime diagnostics.
- Distribution structure/cleanliness checks and first-run, second-run, persistence, native-PDF, and scanned-PDF smoke coverage.
- Windows Sandbox clean-machine validation procedure and expanded third-party runtime notices.
- Dedicated Node streaming endpoint for large private PDFs, XHR upload progress/cancellation, temporary-file cleanup, inline SHA-256, structured upload errors, and 256 MiB HTTP integration coverage.
- Bounded retry for transient Windows sharing violations while atomically replacing PDF-worker progress files.
- Synthetic regression coverage for native table rows, sidebars, false chapter continuations, broken/Unicode tokens, confidence/validation separation, hierarchical duplicate collisions, structured failures, and inconsistent counters.

### Changed

- Private document parsers consume generated Markdown; retained PDF geometry supplements matching text for grids, tables, and provenance without replacing the document representation.
- Next.js now emits its production standalone server.
- Application, private-storage, worker, OCR, runtime, and SRD paths resolve through an explicit development/packaged boundary.
- Packaged import jobs invoke the bundled executable while development continues to invoke the Python source worker.
- DM Forge version metadata now comes from `package.json` and is surfaced in the launcher, artifact, health response, and UI.
- Private PDF bytes no longer pass through a Server Action or whole-file `ArrayBuffer`; `MAX_PDF_UPLOAD_MB` now defaults to a configurable 500 MB while ordinary Server Actions remain capped at 2 MB.

### Security

- Packaged HTTP and PostgreSQL listeners bind only to `127.0.0.1`.
- Packaged database credentials are randomly generated in private user configuration and are not written to program files or logs.
- Runtime downloads are build-time only and verified against committed SHA-256 hashes.

### Known limitations

- The binaries are not yet code-signed and the external clean-Windows validation remains a release gate.
- PyMuPDF distribution requires confirmation of AGPL-3.0 compliance or an Artifex commercial license.
- This version intentionally does not include an installer, updater, or backup/restore UI.
