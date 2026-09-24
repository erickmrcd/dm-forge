# Architecture

DM Forge is a modular monolith built with the Next.js App Router and one PostgreSQL database. Version 0.3.0 preserves those application boundaries and adds a Windows x64 deployment shell around the production build.

## Layers

```text
Browser UI → Next pages / actions / narrow Route Handlers → Prisma → PostgreSQL
PDF → streaming storage → SourceDocument + ImportJob → local queue
    → worker → native/OCR → layout → Markdown → detection → parser → validation
    → typed candidate → Review → transactional domain import + provenance
```

Development queue dispatch starts a detached Node/tsx process via `scripts/process-pdf-job.ts`; it invokes Python on demand. Packaged dispatch runs the queue inside the server and spawns the bundled worker. Neither requires a separately started Python service. PostgreSQL can be local or provided by Compose; `pnpm dev` starts only Next.

No ADR collection exists in this repository. The decisions maintained here and in [distribution](distribution.md)—local monolith, explicit process/path boundaries, JSON worker contract and human review—are sufficient without adding a separate decision-record workflow. Operational entry points are [development](desarrollo.md), [database](database.md), [testing](testing.md) and [maintenance](maintenance.md).

- `src/app` contains routes, Server Components, and Server Actions. Pages query Prisma directly when a separate service would add no useful boundary.
- `src/components` contains reusable interface components such as the sidebar, validated entity form, and monster statblock.
- `src/features/<domain>` contains concrete domain behavior. The compendium importer and global search live here because both are shared outside a single route.
- `src/domain` contains framework-independent helpers for statblock JSON, ability modifiers, CR conversion, slugs, and monster links.
- `src/lib` contains the Prisma singleton, form schemas, and small formatting helpers.
- `prisma` is the source of truth for persistence and migrations. Its seed contains only fictional DM Forge demonstration content.
- `data/srd-5.1` is the versioned, normalized input to the compendium import; it is not a runtime API dependency.
- `src/features/pdf-import` owns private storage, worker orchestration, the JSON contract, candidate validation, and explicit import behavior.
- `tools/pdf_import` is a small local Python worker. It is part of the modular monolith deployment, not a network service.
- `launcher` is the native owner of the packaged runtime. It manages local ports, PostgreSQL, migrations, health, browser launch, monitoring, and shutdown.
- `src/lib/app-paths.ts` is the centralized development/packaged path boundary.

## Request and mutation flow

Server Components read through the generated Prisma client. Small mutating forms call Server Actions and validate untrusted `FormData` with Zod before Prisma receives it. Successful mutations revalidate affected routes and redirect to the saved record. Large private PDF bytes are the deliberate exception: they use one raw-body Node Route Handler so the request can stream to disk without entering the Server Action multipart parser.

SRD records are exposed through read-only compendium routes. Homebrew monster actions set `sourceType = HOMEBREW`; update and delete actions reject `SRD_5_1` records. The UI derives editability from that source type rather than storing another boolean.

There is no general-purpose REST API. Narrow Route Handlers exist for health, runtime shutdown, contained source-document review, and private PDF streaming upload.

## Standalone runtime boundary

The Windows distribution remains a local web application rather than an Electron rewrite:

```text
DMForge.exe (.NET 8 self-contained launcher)
  -> private PostgreSQL on 127.0.0.1
  -> Prisma migrate deploy
  -> idempotent SRD bootstrap
  -> bundled Node.js + Next.js standalone on 127.0.0.1
  -> /api/health
  -> default browser
```

The program folder contains immutable application and runtime files. Mutable database, private documents, extraction artifacts, configuration, logs, and future backups live under `%LOCALAPPDATA%\DMForge` by default. `DMFORGE_PACKAGED=1` is the explicit mode switch; packaged worker and OCR resolution never depends on `PATH`. Development keeps Docker PostgreSQL, the Python source worker, system Tesseract, and repository-local private storage.

The launcher is the process owner. A local named mutex prevents duplicate launchers, the saved application and database ports are reused while available, and both services bind only to loopback. A token-protected local shutdown route lets the launcher disconnect Prisma and stop Next before `pg_ctl stop -m fast`. HTTP health queries the database and checks storage access; packaged mode also checks worker/OCR executable and language-file access, without processing a PDF. Development reports worker/OCR as `development` and requires a separate `pdf:check`. Launcher runtime diagnostics execute the bundled components. See [distribution.md](distribution.md) for the full lifecycle and artifact contract.

Private PDF upload uses `POST /api/private-documents/upload` with `Content-Type: application/pdf` and a raw request body. The Node-only handler streams into `AppPaths.documentUploads`, enforces `MAX_PDF_UPLOAD_MB` against both declared and received bytes, validates filename/MIME/header/trailer, and calculates SHA-256 in the same pass. It flushes the temporary file, atomically renames it inside private storage, and only then transactionally creates `SourceBook`, `SourceDocument`, and `ImportJob`. The queue is awakened after that transaction. Browser upload progress and cancellation use XHR for this route only; all other application requests keep their existing mechanisms.

No `middleware.ts` or `proxy.ts` exists, and the upload route is not proxied or intercepted. The packaged listener remains bound to `127.0.0.1`; custom request headers also keep cross-origin browser requests outside the same-origin path. Server Actions retain a separate 2 MB limit.

## Import flow

```text
data/srd-5.1/*.json
        |
        v
Zod collection validation
        |
        v
Prisma transaction + slug upserts
        |
        v
read-only compendium records
```

`scripts/import-srd.ts` reads all four collections before opening the write transaction. Invalid JSON reports the filename, entry index, field path, and validation reason. A valid dataset is transformed and upserted by stable slug. Re-running it updates owned SRD records without creating duplicates. A collision with a homebrew monster slug aborts instead of overwriting user content.

## Private PDF import flow

```text
raw HTTP PDF stream
        |
        v
documents/tmp/<uuid>.part + inline SHA-256/validation
        |
        v
fsync + atomic rename to private documents
        |
        v
SourceDocument (STORED) + ImportJob (QUEUED)
        |
        v
concurrency-limited local runner
        |
        v
Python: native/render → preprocessing → adaptive local OCR
        → page segmentation → extracted.md + document metadata
        → Markdown reader → detector + continuation detector
        → parser → validator
        |
        v
atomic result.json → MonsterImportCandidate rows
        |
        v
persist parsedData + validation issues
        |
        v
reviewedData + revalidation + explicit duplicate resolution
        |
        v
typed domain entity + typed Source relation
```

The v0.3.7 boundary separates **Source** (the original PDF and existing book/document identity), **Document** (normalized private Markdown), and **Entity** (typed candidates and approved compendium records). Each job writes an immutable `extracted.md` and `document.json` extraction metadata before detection; nullable `SourceDocument.markdownPath`/`markdownMetadata` reference the latest usable generated document. A failed regeneration preserves a prior usable document, and earlier jobs retain their snapshots. Page markers preserve book/page provenance, and extraction status distinguishes complete, partial, and failed documents independently of parsing. This adds no second storage system or queue, and older documents remain valid without Markdown.

The normalized document pipeline is shared. `ImportJob.type` selects one content adapter after reading the Markdown document: Monster, Spell, Magic Item, Character Class, Feat, Species, or Background. Matching prior page geometry can supplement the Markdown for grids, tables, and spatial continuation; changed text discards stale hints. The Monster adapter also accepts standalone Markdown and is stateful across pages: it combines classification/core/supporting signals, relative headings, ability-table structure, and section evidence; splits peer entities; and caps continuation at six pages without consulting names. `ClassSectionDetector`, `SpeciesSectionDetector`, and `BackgroundSectionDetector` are likewise stateful across pages. The Species adapter uses relative Markdown heading depth to delimit peer species and attach deeper traits or variants; legacy fragments without heading semantics retain a conservative explicit-label path. Class progression and Background characteristic tables share one fragment-geometry row grouper; their parsers interpret different headers and cells. Adapters own only detection, conservative continuation, parsing, validation, and deterministic confidence. They do not duplicate upload, storage, extraction, preprocessing, OCR, reading order, progress, cancellation, or reprocessing.

Candidates remain typed (`MonsterImportCandidate`, `SpellImportCandidate`, `MagicItemImportCandidate`, `ClassImportCandidate`, `FeatImportCandidate`, `SpeciesImportCandidate`, and `BackgroundImportCandidate`) instead of using an unbounded JSON catch-all. Class candidates contain a validated hierarchical payload: metadata, progression, features, embedded subclasses, subclass features, fragment provenance, and parser version. Species candidates contain either a complete Species/traits/Variants hierarchy or a standalone Variant. Background candidates contain proficiencies, optional 2024 fields, features, and structured characteristic tables. Standalone subclass and Variant candidates use the same audited lifecycle but require an explicit parent before import.

The Python boundary preserves page geometry and is versioned with `schemaVersion`, `extractorVersion`, and `parserVersion`; Markdown metadata separately records its `extractionVersion`. Markdown, metadata, progress, and results are written atomically under the ignored private job directory; PostgreSQL remains authoritative for user-visible status and queue membership. OCR is an interface with a replaceable local engine, currently Tesseract. A page independently chooses native extraction or OCR, so hybrid documents do not pay unnecessary OCR cost. Page extraction errors are recorded while other pages continue; the generated document survives downstream parser failure.

Extraction, image preprocessing, OCR selection/fallback, reading-order reconstruction, page segmentation, statblock detection, cross-page continuation, parsing, validation, confidence scoring, and persistence are separate modules. The parser never decides whether pages continue and never inserts a Monster. Candidate data and original extracted text must pass through review/import behavior first. Detector/parser diagnostics are emitted only to private debug artifacts; persisted candidates contain typed data, confidence, validation issues, original text, and provenance, not diagnostic internals.

Before parsing, a transient normalized view canonicalizes common PDF token artifacts (Unicode minus/dashes, non-breaking spaces, soft hyphens, compatibility ligatures, and spaced dice notation). Conservative line-wrap repair uses page, region, vertical adjacency, and column-edge geometry. The original page items, candidate fragments, and `rawText` remain unchanged for provenance and review.

Preprocessing uses local Pillow/OpenCV and is conservative: OSD orientation, bounded deskew, contrast normalization, light denoise, conditional binarization, and optional upscale. Original and preprocessed OCR results compete on quality. The initial Tesseract PSM follows the detected layout and at most two alternative modes run after a low-quality result.

Multipage candidates retain ordered source fragments with page number, bounding box, region role, and reading order. The continuation detector joins only high-confidence adjacent regions; uncertain continuity and ambiguous layouts route to review. Repeated headers and footers remain in the page model with low relevance rather than being destroyed.

`ImportJob` rows receive periodic heartbeats. Queue startup and import pages reconcile stale active rows to `INTERRUPTED`; Retry creates a linked job for the same document. A private local scheduler lock prevents duplicate runners, `PDF_IMPORT_MAX_CONCURRENCY` bounds heavy work, and PostgreSQL—not the lock or process memory—remains the queue source of truth. Cancellation is cooperative between pages. Reprocessing can either rebuild Markdown from the PDF or reuse saved Markdown and rerun detection/parsing without PDF extraction or OCR. Legacy page-result reuse first creates Markdown. The private library exposes document status and a contained plain-text Markdown view; editing remains a future workflow. See [pdf-import](pdf-import.md) for metadata, CLI usage, and layout limitations.

## Rendering and queries

Pages and data components are Server Components by default. Only the sidebar (active-route state) and reusable entity form (`useActionState`) are Client Components.

Compendium monster, spell, magic-item, class, subclass, and feat lists compose PostgreSQL filters and ordering in one query and load filter facets in parallel. Class progression renders from extensible JSON columns in a horizontally scrollable table. Indexed structured fields, normalized name/ruleset, parent class, and provenance columns support these access patterns. Global search executes one bounded query per entity type in parallel and constructs source-aware routes; it does not perform per-result lookups.

## Data ownership

Campaign owns Adventures and NPCs. Adventure owns Chapters, Encounters, and Puzzles. Chapter owns Scenes. Deletes cascade down this ownership tree. Monsters are global records; both SRD and homebrew entries share the existing `Monster` model. `EncounterMonster` references either source without duplication, and `Npc.baseMonsterId` optionally points at either source while narrative NPC fields stay independent.

Conditions, Equipment, and RuleArticle are independent global compendium records. Their schemas include stable slugs and source metadata so future legal datasets or homebrew workflows can use the same provenance boundary.

Private source documents do not own imported domain entities. Soft-deleting a document removes the private PDF, generated Markdown, and private job artifacts while retaining Monsters, Spells, Magic Items, Classes, Subclasses, Feats, Species, Variants, Backgrounds, and provenance metadata. Source-document foreign keys are optional so imported records survive a missing document. Class/subclass features, Species/Variant traits, and Background features retain direct page ranges. Retry jobs link to their predecessor for traceability, and candidates preserve multipage fragment geometry. Duplicate detection uses normalized name plus ruleset; subclasses and Variants additionally include their parent. Matching never crosses the 2014/2024 boundary.

Class approval is a single database transaction covering the class, progression rows, class features, embedded subclasses, subclass features, and all source rows. Species approval similarly covers the Species, traits, embedded Variants, Variant traits, and source rows. Background approval covers the Background, features, characteristic tables, optional unambiguous Origin Feat relation, and source. Standalone subclass and Variant approvals are separately atomic and do not update their parents. Restrictive content foreign keys prevent an accidental parent delete from cascading through a hierarchy; callers must explicitly inspect and remove dependants.

Confidence describes extraction/parser evidence and is persisted as global plus per-field factors. Domain validation is evaluated separately: a confidently read but implausible value remains visible with a validation warning/error and routes to Review without rewriting the confidence evidence. Review screens render these two channels separately.

Parsing, confidence, and validation are separate contracts. Parsing reconstructs the apparent document structure, confidence records extraction evidence, and validation checks whether that structure is coherent for the selected ruleset and source scope. The common validation result uses stable issue codes with `INFO`, `WARNING`, or blocking `ERROR` severity. Every manual save and final approval reruns the same domain validator; approval is allowed only when no unresolved `ERROR` remains. Unexpected validator exceptions fail only the affected candidate.

Candidate persistence keeps the original `parsedData` unchanged and stores user corrections in `reviewedData`, together with the latest validation issues and timestamp. Review reloads `reviewedData` when present, so saved corrections survive browser refreshes and application restarts. Final entities are created from reviewed data in the existing per-aggregate transactions. High-confidence bulk import additionally requires a valid, parsed, non-duplicate candidate; low-confidence and duplicate candidates always remain manual decisions.

## Deliberate limits

The application has one trusted local DM and no authentication or authorization. Private PDF serving is therefore local-installation privacy, not multi-user access control. Statblock entries and rule prose are descriptive data, not an executable rules engine. Puzzle effects remain DM notes, and encounter XP is a basic unadjusted sum. The bundled compendium is a deliberately useful SRD subset; its importer is ready for additional validated SRD entries and categories. PDF layout and parsing limitations are documented in [pdf-import.md](pdf-import.md).
