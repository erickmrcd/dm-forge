# Private compendium PDF import

The v0.3.11 milestone provides a local, deterministic `PDF → extracted Markdown → typed candidate → reviewed domain entity` workflow for native, scanned, hybrid, rotated, skewed, and multipage source material. It accepts only files supplied by the user, never downloads or scrapes documents, never calls a cloud OCR service, and does not use an LLM.

## Architecture

```text
XHR raw upload with progress/cancel
  → Node-only `/api/private-documents/upload`
  → streaming `documents/tmp/<uuid>.part` + SHA-256 + byte limit
  → PDF validation + fsync + atomic rename
  → SourceDocument (STORED)
  → PostgreSQL ImportJob (QUEUED)
  → concurrency-limited local queue runner
  → Python document worker
      → page-level native extraction or rendered scan
      → image preprocessing + local Tesseract OCR
      → coordinate-preserving page segmentation
      → atomic extracted.md + document.json
      → Markdown document reader (optional matching geometry hints)
      → statblock detection + continuation detection
      → deterministic parsing, validation, and confidence
  → atomic result.json contract
  → persisted MonsterImportCandidate rows
  → human review and duplicate resolution
  → Monster + MonsterSource provenance
```

The database is the source of truth for queue and lifecycle state. A worker is not held inside an HTTP request and never starts before the completed file has been atomically promoted. Upload and processing are separate UI phases. No Redis, RabbitMQ, Kafka, BullMQ, WebSocket, microservice, or distributed coordinator is involved.

The binary is not sent through a Server Action. The dedicated route consumes neither multipart `request.formData()` nor `File.arrayBuffer()`, never encodes PDF bytes as base64, and never builds a whole-file `Buffer`. It uses stream backpressure from the incoming request to the filesystem while retaining only fixed validation windows and the incremental hash state. Server Actions remain capped at 2 MB for ordinary mutations.

The stable process boundary remains JSON, alongside the reusable Markdown document. The runner invokes `tools/pdf_import/process.py` with a contained document path, job directory, OCR language, timeout, cooperative cancel file, and optional debug/reuse flags. Normal logs identify document, job, page, extraction method, and stage without printing full extracted content.

## Source, Document, and Entity

- **Source:** the original private PDF and existing `SourceDocument`/`SourceBook` identity.
- **Document:** UTF-8 `imports/<job-id>/extracted.md`, generated before entity detection. It preserves readable headings, paragraphs, lists, conservatively reconstructed tables, content regions, and `<!-- source-page: N -->` page boundaries. ATX headings `#` through `######` become `headingLevel: 1` through `6` on reconstructed lines. Parsing never overwrites it.
- **Entity:** typed candidates keep `rawText`, compact semantic `sourceFragments`, immutable `parsedData`, and separate user `reviewedData`; approval still writes domain entities and provenance through the existing Review workflow. When present, fragments retain `headingLevel`, compatible `entryHeading`, Markdown table `cells`, and `markdownStart`/`markdownEnd` offsets.

`SourceDocument.markdownPath` and `markdownMetadata` are nullable, additive fields pointing to the latest usable generated document; a completely failed regeneration preserves a prior document when available. Older jobs retain their own Markdown snapshot. Existing document identity, title, original filename, timestamps, and page count are reused rather than copied into a second library model. Existing PDFs and imported entities require no destructive migration or automatic backfill. Apply the added migration with `pnpm exec prisma migrate deploy` against the intended development database and regenerate the client with `pnpm db:generate` before running the updated application; validation against an isolated database does not update another installation.

The Markdown metadata records `extractionVersion`, `extractionStatus` (`EXTRACTED`, `PARTIAL`, or `FAILED`), `pageCount`, `textPages`, `ocrPages`, `failedPages`, and page-specific errors. The worker saves it before parsing, so a parser failure does not discard a successful extraction. These document outcomes complement the existing job lifecycle: a fully extracted document may still have invalid candidates or a failed parser. A failed page remains represented by its page boundary and diagnostic; usable later pages continue through detection. No usable pages produces `FAILED`, not a successful empty extraction.

All content adapters consume pages reconstructed from Markdown. Existing `result.json` page geometry is optional supporting evidence for ability grids, tables, and spatial continuation only when its text still matches the Markdown region. Changed text invalidates those hints. With matching text, heading/table semantics and Markdown offsets are projected onto the corresponding physical lines while coordinates, confidence, word items, and other geometry remain intact. Without geometry, deterministic synthetic coordinates keep the Markdown usable as the document source. Levels 4–6 retain the established `entryHeading` joining convention used by existing parsers. Monsters can be detected from standalone Markdown without the PDF or an extraction result; complex tables in other adapters may lose precision without geometry. Original page items remain in `result.json` for source inspection.

Monster statblocks are detected as bounded structural regions rather than page-sized matches or known names. Acceptance combines an entity heading, size/type/alignment classification, AC, HP, speed, the six abilities, CR, and supporting fields/sections; an isolated AC, HP, CR, or name never suffices. Properly named NPCs use the same route when they contain a complete compatible stat block. Narrative NPC profiles, encounter/CR tables, incomplete fragments, and explicit object, vehicle, trap, hazard, or spell blocks are rejected.

Relative heading depth and classification boundaries separate multiple entities on one page. Structurally compatible core and action regions can join across same-page columns; a new entity at the start of a region becomes an ordering barrier, so later action columns cannot leak into the previous entity. An action or field prefix on the next page can still attach before a later entity begins on that same page. Continuation requires adjacent pages plus field, ability-table, action, or section evidence; peer headings and new classifications cut it, uncertainty stays unjoined for Review, and the hard six-page span prevents a candidate from consuming a chapter. This cap is intentionally conservative and can leave unusually long valid blocks for manual review.

Six-column English (`STR DEX CON INT WIS CHA`) and Spanish (`FUE DES CON INT SAB CAR`) ability grids use word bounding boxes as their primary source, so score/modifier cells do not depend on generic PDF reading order. Markdown cells and deterministic text fallbacks cover standalone Markdown and tables split at a page boundary. The parser supports inline and heading-followed-by-value fields, explicit trait/action families, spellcasting, lair actions, and regional effects. Names are selected from headings structurally attached to the classification and core anchors. Attack and save prose remains normalized descriptive text; v0.3.11 does not introduce an executable ability language. Mythic Actions have no dedicated current Monster field, so their original text/fragments remain visible in Review with `UNMODELED_MONSTER_SECTION` instead of being mapped to a different section.

All adapters receive a parser-only normalized view. It canonicalizes Unicode minus/dashes, non-breaking spaces, soft hyphens, compatibility ligatures, and spacing inside dice tokens. A split word is rejoined only when adjacent lower-case text stays on the same page/region and the two lines meet the detected column edges. Stored page items, source fragments, and `rawText` retain the original extraction.

## Required local environment

### Diagnostic context

`pnpm pdf:check` runs `python tools/pdf_import/process.py --check` from the repository root. It uses Python on PATH, does not read `.env`, and does not select `PDF_WORKER_PYTHON`. Activate the venv or invoke `.\.venv\Scripts\python.exe tools/pdf_import/process.py --check` explicitly. To test a non-default development storage path and OCR installation, set their environment variables in that terminal. For the standard Windows installation (adjust paths if installed elsewhere):

```powershell
$env:DMFORGE_TESSERACT_EXE = 'C:\Program Files\Tesseract-OCR\tesseract.exe'
$env:TESSDATA_PREFIX = 'C:\Program Files\Tesseract-OCR\tessdata'
$env:PRIVATE_STORAGE_PATH = Join-Path (Get-Location) 'storage\private'
pnpm pdf:check
```

The implementation checks Python >=3.11, importability/version reporting for PyMuPDF and preprocessing dependencies, Tesseract availability/version, eng/spa/osd presence, and temporary-file creation in private storage. NumPy/pytesseract participate as dependencies but do not have independent report rows. It does not enforce an exact Tesseract build version, test PostgreSQL, inspect all storage permissions, process a PDF or certify parser accuracy. Exact packaged versions belong to the distribution build checks.

The complete importer requires:

- Python 3.11 or later;
- PyMuPDF;
- Pillow;
- NumPy 1.26;
- OpenCV headless 4.10–4.11;
- pytesseract;
- Tesseract 5 with `eng`, `spa`, and `osd` trained data;
- writable private storage.

Install Python packages with:

```bash
python -m pip install -r tools/pdf_import/requirements.txt
```

In development, Tesseract remains an operating-system dependency. Verify the executable and data directly:

```bash
tesseract --version
tesseract --list-langs
pnpm pdf:check
```

`pnpm pdf:check` checks Python, PyMuPDF, Pillow, OpenCV, the Tesseract executable and version, all three required language packs, and write access under `PRIVATE_STORAGE_PATH`. Missing components produce an actionable message and a non-zero exit code.

In packaged mode, `DMFORGE_PACKAGED=1` selects `runtime/pdf-worker/dmforge-pdf-worker.exe` explicitly. The launcher also sets `DMFORGE_TESSERACT_EXE` and `TESSDATA_PREFIX` to the private `runtime/tesseract` tree, so neither Python nor Tesseract is resolved from the target machine's `PATH`. `pnpm runtime:check` validates those packaged components; `pnpm dist:smoke` processes both a fictional native PDF and a fictional scanned PDF with the executable and bundled OCR.

OCR language selections map as follows:

| UI selection      | Tesseract language |
| ----------------- | ------------------ |
| Auto              | `eng+spa`          |
| English           | `eng`              |
| Spanish           | `spa`              |
| English + Spanish | `eng+spa`          |

`AUTO` intentionally starts with `eng+spa`; it does not claim to perform language identification.

## Privacy, storage, and debug artifacts

The default private layout is:

```text
storage/private/
├── documents/       uploaded PDFs with generated UUID filenames
│   └── tmp/         in-progress UUID `.part` files
├── imports/         per-job extracted.md, metadata, result/progress/error JSON
│   └── <job>/debug/ optional private images/text/regions in either mode
└── pages/           reserved private page artifacts
```

`/storage/private/` and `/data/private/` are ignored by Git. `PRIVATE_STORAGE_PATH` may point elsewhere, but all stored relative paths pass a containment check. Browser access resolves a `SourceDocument.id`; browser-supplied paths and filenames are not trusted. `GET /api/source-documents/<id>/markdown` serves contained private content as plain text with no caching; embedded HTML is not executed. Extracted Markdown has the same privacy requirements as the PDF and must stay out of fixtures, Git, and distribution artifacts. Deleting a source document also removes its generated Markdown and private job artifacts while preserving imported compendium records.

Rendered working images are removed after OCR by default. With `PDF_IMPORT_DEBUG=true`, the worker retains the original render, preprocessed render, selected OCR text/metadata, and detected regions under the private job directory. `debug/detected-regions.json` also includes Monster, Class, and Species detector diagnostics with boolean signals, `matched`, missing required signals, exact boundaries, confidence, and stable reason codes. Monster codes cover consideration, found/missing signals, ability-table completeness, acceptance, narrative/table/incomplete/non-creature rejection, continuation/cut, entity separation, heading/page-limit boundaries, and confidence level. These diagnostics are debug-only artifacts and are not persisted in Prisma; parser geometry details likewise live only in `debug/monster-regions.json`. Debug artifacts must be reviewed before sharing and must never become fixtures, snapshots, seeds, or Git content.

Upload validation enforces `.pdf`, a safe PDF MIME type, `%PDF-` magic bytes, a trailing `%%EOF`, non-empty content, and `MAX_PDF_UPLOAD_MB` (500 MB by default). `Content-Length` can reject an obviously oversized request early, but an independent streaming counter remains authoritative and returns structured 413 JSON. Stored filenames are generated UUIDs and the inline SHA-256 prevents duplicate document storage.

A successful stream is flushed before an atomic same-filesystem rename. `SourceDocument` does not exist while a `.part` is being written; `ImportJob` is created in the same later database transaction and queued only after the stored file is complete. Abort, invalid data, duplicate data, permission errors, `ENOSPC`, and other filesystem failures remove the temporary file. Expected errors return structured 400/409/413/500 responses; the XHR UI translates them into useful messages instead of surfacing `Failed to fetch`.

The packaged Python worker also keeps progress updates atomic. On Windows it retries a short, bounded series of transient sharing-denial failures around `os.replace`, which can occur when the Node runner is polling `progress.json`; a persistent permission failure still stops the job and preserves its diagnostics.

## Native extraction and OCR

PyMuPDF extracts native words with bounding boxes. `NativeTextPolicy` accepts a page with at least 80 alphanumeric characters and 12 word items. Pages below that threshold are rendered at 2× scale and sent through the `OcrEngine` boundary; native pages are not OCRed again, so hybrid documents mix `NATIVE` and `OCR` page results without unnecessary work.

Every OCR word retains text, bounding box, confidence, block, and line identifiers. Per-page metadata records:

```text
extractionMethod
ocrEngine / ocrVersion / ocrLanguage
psm / psmFallback
ocrConfidence / ocrQuality
preprocessed
rotationApplied / detectedRotation
deskewAngle / detectedDeskewAngle
attempt summaries
```

This metadata is persisted as JSON on the job instead of adding a database column for every tuning detail.

## Image preprocessing

`ImagePreprocessor` is independent of the parser and OCR engine. It applies a conservative pipeline:

```text
grayscale
→ Tesseract OSD orientation (0° / 90° / 180° / 270°)
→ small-angle deskew (bounded to ±8°)
→ CLAHE contrast normalization
→ light median denoise
→ adaptive threshold only for weak-contrast pages
→ upscale only when the render is narrow
```

OSD declines sparse pages rather than guessing. Deskew estimates the foreground rectangle and ignores negligible or implausibly large angles. Tesseract runs against both the original and preprocessed variants on the initial segmentation mode; the quality scorer keeps the better result, so preprocessing is not applied destructively or unconditionally.

## PSM selection and fallback

The initial PSM follows a lightweight image-layout hint:

| Layout hint   | Initial PSM | Intent                      |
| ------------- | ----------- | --------------------------- |
| Multi-column  | 3           | Automatic page segmentation |
| Single column | 4           | Variable-size column text   |
| Dense block   | 6           | One uniform block           |
| Sparse text   | 11          | Sparse text                 |

OCR quality combines mean Tesseract confidence, recognized token count, and English/Spanish 5e anchors such as Armor Class, Hit Points, abilities, Challenge, and Actions. If the best original/preprocessed result remains low, at most two suitable alternatives from PSM 3/4/6/11 are tried. Retries stop early once quality is strong; all four modes are never launched blindly.

## Page segmentation and repeated margins

`DocumentTextItem` retains geometry. Layout normalization groups words into lines and segments pages approximately into header, footer, main, secondary, sidebar, and boxed regions. It supports a conservative two-column split and a review-oriented three-band fallback for ambiguous pages.

Repeated top/bottom text is normalized across pages and marked `LOW` relevance as a probable running header, footer, chapter title, or page number. It remains in the page layout and result JSON; it is not irreversibly deleted. Statblock detection ignores only those low-relevance regions.

Decorative captions, multiple boxes, unusual tables, and irregular columns are not assumed to be understood perfectly. Ambiguous segmentation adds a warning and forces `NEEDS_REVIEW`.

## Multipage statblocks and provenance

`MonsterBlockContinuationDetector` is separate from `MonsterStatBlockParser`. After normal page-level detection, it scores an adjacent region using:

- absence of a clearly new creature header;
- an Actions/Reactions/Legendary/Lair/Regional heading;
- action-like opening text;
- a previous statblock section;
- adjacent page number;
- horizontal/spatial compatibility;
- a normal semantic region rather than a repeated margin.

A high-confidence continuation is joined and may continue across successive pages. A medium-confidence continuation is not joined: the original candidate is marked `NEEDS_REVIEW` with a `POSSIBLE_CONTINUATION` warning and percentage. A page containing a clearly new statblock blocks continuation, preventing consecutive monsters from being combined.

Joining never flattens whole pages. Each candidate keeps ordered source fragments:

```typescript
type SourceFragment = {
  pageNumber: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  readingOrder: number;
  regionRole: string;
  relevance: string;
};
```

`sourcePageStart`, `sourcePageEnd`, fragment geometry, and an optional continuation confidence are persisted. Candidates spanning native and OCR pages use `HYBRID` extraction provenance. Review and Compendium provenance display the complete page range.

## Parsing, validation, confidence, and review

`MonsterBlockDetector` identifies likely 5e structures. `MonsterStatBlockParser` deterministically extracts identity, defenses, speed, abilities, CR/XP, traits, actions, reactions, legendary/lair actions, regional effects, and spellcasting descriptions. It accepts benign OCR spacing loss such as `CHA7` without changing the numeric value.

Validation preserves suspicious source values and reports invalid fields or warnings. Confidence combines required fields, parser structure, and extraction/OCR evidence without validation penalties; per-field factors explain the global score. Low confidence, invalid data, layout ambiguity, uncertain continuation, duplicates, and warnings independently route to human review. Only parsed, high-confidence, valid, non-duplicate candidates qualify for bulk import.

## Durable job lifecycle

Normal lifecycle:

```text
QUEUED
→ ANALYZING
→ EXTRACTING / OCR
→ DETECTING
→ PARSING
→ VALIDATING
→ REVIEW_REQUIRED
→ COMPLETED after candidate resolution
```

Terminal alternatives are `INTERRUPTED`, `FAILED`, and `CANCELLED`.

The runner updates `lastHeartbeatAt` while the Python child is alive, including intervals between progress-file writes. Queue startup and import pages reconcile active jobs whose heartbeat exceeds `PDF_IMPORT_STALE_MINUTES` (5 by default), mark them `INTERRUPTED`, preserve diagnostics, and make Retry available.

Retry creates a new `ImportJob` for the same `SourceDocument` and stores `retryOfJobId`; the original job remains auditable. Full reprocessing regenerates Markdown from the PDF; detection from existing Markdown skips extraction and OCR. Legacy jobs with only reusable `result.json` pages can still reuse extraction, generating Markdown before detection. PostgreSQL remains authoritative for every job.

Cancellation sets durable `CANCELLED` state. The TypeScript runner writes a private cancel request and Python checks it between pages, allowing the current OCR call to finish instead of killing it unsafely.

The local queue uses `PDF_IMPORT_MAX_CONCURRENCY=1` by default. One private scheduler lock prevents duplicate local runners, while queued jobs and active states remain in PostgreSQL. A stale scheduler lock expires only beyond the configured job timeout.

The library and job UI expose Markdown availability and extraction outcome alongside existing PDF, page, candidate, and warning details. View Markdown opens the generated document as private plain text. Versions, retry linkage, extraction reuse, and page OCR metadata live under Technical details.

## Performance and reprocessing

- Native pages never pay OCR cost.
- Original/preprocessed comparison is bounded.
- PSM fallback is quality-triggered and limited.
- Working renders are removed outside debug mode.
- Parser-only reprocessing reads saved Markdown and skips PDF extraction, rendering, preprocessing, and OCR.
- Full reprocessing creates a traceable new job and never replaces the source document.

### Generate, inspect, and reparse

In the application, upload a PDF at `/compendium/import`, select one or more content types and a ruleset, and let the jobs complete extraction and detection. The first job extracts the PDF once; the remaining selected adapters wait for that job and reuse its Markdown. Each type keeps a separate candidate Review screen. Open View Markdown to inspect the document before importing. Generate Markdown or Regenerate Markdown performs full reprocessing; Reuse saved extraction remains available for legacy jobs when retained page results permit it. Detect content from Markdown creates new candidates without changing approved entities or previous review work.

For local debugging with a fictional document, the same worker can be run directly:

```powershell
python tools/pdf_import/process.py --document storage/private/documents/fictional.pdf --job markdown-demo --output storage/private/imports/markdown-demo --title "Fictional Bestiary" --content-type MONSTERS
Get-Content -Encoding UTF8 storage/private/imports/markdown-demo/extracted.md
python tools/pdf_import/process.py --reuse-markdown storage/private/imports/markdown-demo/extracted.md --job markdown-reparse --output storage/private/imports/markdown-reparse --content-type MONSTERS
```

Use a new output directory for each run. Direct CLI runs write private artifacts; the application runner is responsible for persisting candidates and associating the document with a library record. `--reuse-result <prior-result.json>` remains the legacy extraction-reuse path. The optional `--title` supplies the document heading. Reparse can operate without the PDF; it cannot recover text that the original extraction missed. Full regeneration is the action for extraction defects.

## Typed content adapters

The upload form requires at least one explicit content type: Monsters, Spells, Magic Items, Classes / Subclasses, Feats, Species, or Backgrounds. A single upload can select any combination. The server creates one traceable `ImportJob` per adapter under the same `SourceDocument`, while dependent jobs reuse the first job's Markdown rather than extracting or OCRing the PDF again. Spell detection requires Casting Time, Range, Components, and Duration (or centralized Spanish equivalents), preventing lists and indexes from becoming candidates. Magic-item detection requires a category/rarity header plus descriptive prose, preventing ordinary tables from becoming entries.

Species detection combines Race/Raza/Species/Especie terminology with exact playable-field labels and the relative Markdown heading hierarchy; no absolute ATX level is required. A candidate begins at an explicit entity label or a plausible name heading backed by a Species/Racial Traits section and profile fields. Same-page peer headings separate consecutive species, deeper headings identify fields and traits, and an adjacent deeper trait or Variant/Subrace/Lineage section can continue the candidate for up to eight pages. Explicit standalone variants remain separate Review candidates, while structurally nested variants stay under their parent Species. The parser accepts both inline labels and heading-followed-by-value forms.

Monster candidates use the structural rules described above; no Monster or NPC name list participates in detection. In debug mode, `detected-regions.json` records acceptance or rejection codes, every structural signal, missing mandatory evidence, confidence, and the first/last source fragment including page, reading order, heading level, and Markdown offsets when available. These diagnostics are not part of normal worker results and never reach Prisma. Candidate `sourceFragments` retain pages, geometry, confidence context, `headingLevel`, `entryHeading`, cells, and Markdown offsets through Review. Documents produced before those semantic fields existed continue through the conservative classification/core-field path.

Background detection combines Background/Trasfondo with 2014 and 2024 field anchors, continues through feature and Suggested Characteristics pages, and stops when another anchored Background begins. All English/Spanish vocabulary is centralized in `anchors.py`.

Background characteristic tables reuse the coordinate-based row grouping used by class progression. The Background parser recognizes Personality Traits, Ideals, Bonds, and Flaws, retaining optional die expressions and ordered `{ roll?, text }` entries. OCR row association is conservative; empty or malformed tables generate Review warnings rather than invented entries.

Spell parsing structures level, school, V/S/M, concentration, ritual, higher levels, and optional class-name text. Magic-item parsing structures category, rarity, attunement, optional attunement requirements, and description. Both preserve `rawText`, parser version, field confidence, page geometry, and multipage provenance. Reprocessing can reuse extraction for a different explicit content type.

### Character options

`ClassSectionDetector` detects bounded document regions rather than whole page blocks and does not use a class-name whitelist. A complete Hit Die definition must be backed by either a progression table plus multiple profile fields or a sufficiently complete class profile. Relative Markdown heading depth separates peer classes and relates deeper field, feature, and subclass sections without relying on an absolute ATX level. When conversion flattens headings, region-local reading order and repeated levelled ownership labels preserve the introductory class title and recover individual subclasses. Evidence can span adjacent pages, including a progression page followed by Class Features, but continuation stops at a peer entity, chapter, foreign block, optional-feature-only section, or unsupported prose.

An embedded subclass must sit below an explicit subclass container and contain levelled features. Standalone subclass candidates normally require an explicit subclass marker and level evidence. A class-option chapter may instead announce its parent once and then identify each flattened subclass through repeated levelled ownership labels; candidates stop at the next subclass, class, feat section, or unrelated appendix. Parent context is extracted only when stated safely and otherwise remains unresolved for Review. Older extracted documents without heading semantics use the existing label/typography fallback, including legacy subclass-family recognition.

Class progression parsing groups source fragments by page and vertical proximity, identifies header x-coordinates, and assigns each row cell to the nearest column. `Level`, proficiency bonus, and features receive stable fields; every other header/value pair remains in `progressionData`. Each row has dedicated confidence. Non-increasing, duplicate, or out-of-range levels are invalid; gaps are warnings routed to Review because OCR may have dropped a row.

Table candidates retain nested word items even when PyMuPDF or Tesseract reports a complete visual row as one text line. Header geometry is page-local, so a table on one page cannot reinterpret later `Level N` feature headings as progression rows. Narrow numeric table columns remain eligible while unrelated prose sidebars are excluded from the principal hierarchical candidate.

`FeatBlockDetector` prefers an entry name, prerequisite heading, and descriptive prose. Feats without prerequisites can use emphasized short headings plus substantial prose at lower confidence. These thresholds reject short index/list/table rows. Its continuation detector can join adjacent prose pages but stops at a new complete feat. Both adapters preserve ordered page/bounding-box/text fragments and use the same native/OCR/hybrid extraction path as older content types.

Standalone subclasses normalize their detected parent name and match only classes in the same ruleset. One match is proposed; no match or multiple matches remain `NEEDS_REVIEW` and require an explicit parent selection. Class candidates must be approved as a hierarchy, while high-confidence feats retain bulk import.

The persisted Class candidate corresponds to the logical `ClassImportCandidate { class, progression, features, subclasses, source, confidence, warnings }` boundary. For schema compatibility, core `class` fields are the top-level fields of typed `parsedData`; progression/features/subclasses remain nested there, while source fragments, page range, confidence factors, validation errors, and warnings use dedicated candidate columns. Approval writes the complete hierarchy and provenance in one transaction.

## Tests

Run:

```bash
pnpm pdf:test
pnpm test
```

Python tests generate only original DM Forge fiction at runtime. Fast deterministic tests retain fake OCR engines for native/scanned/hybrid selection, layout, PSM fallback, parser validation, multipage joining, uncertain continuation, and false-continuation protection. Monster/Markdown regressions cover ATX roots 1–6, unknown names, multiple candidates, continuation followed by a new entity, split ability tables, field heading→value forms, action families and spellcasting, complete/narrative NPCs, encounter tables, non-creature and incomplete blocks, exact provenance, legacy fragments, debug-only diagnostics, and the six-page cap. Class regressions cover variable heading depths, a structurally detected Artificer-like supplement, split progression tables, heading-followed-by-value fields, levelled features, nested and standalone subclasses, same-page boundaries, unresolved parents, semantic provenance, legacy documents, false-positive families, and acceptance/continuation/cut diagnostics. Species regressions additionally cover relative heading depths, multiple traits, page continuations, nested lineages, same-page candidate separation, narrative and monster rejection, semantic provenance, legacy fragments, and acceptance/rejection diagnostics. See [testing](testing.md) for database isolation and application smoke checks.

The integration suite invokes installed Tesseract against raster-only PDFs and covers scanned Monster, Spell, Magic Item, Class progression, and Feat candidates, a hybrid native/OCR document, +3° deskew, and 90°/180° rotation. If Tesseract or required data is absent it reports `SKIPPED: Tesseract unavailable`; on the supported development machine it runs rather than skips. PostgreSQL integration covers provenance, hierarchy transactions, rollback, standalone subclass sources, duplicate decisions, SRD regression, and Global Search.

`tests/pdf-upload-http.integration.test.ts` starts the actual Next HTTP server and dynamically writes an original synthetic 256 MiB PDF outside Git. It verifies success, stored size, SHA-256, `SourceDocument`, `ImportJob`, small-PDF regression, streaming memory bounds, structured 413 with a 1 MB test limit, abort cleanup and subsequent health, malformed data, duplicate SHA-256, Unicode/spaced filenames, and traversal/Windows-path sanitization. The large fixture and private storage are removed after the run.

## Configuration

The canonical environment table, including packaged behavior, is in [development](desarrollo.md).

## When PDF import does not work: parser debugging

First separate HTTP upload failure, worker failure and a candidate legitimately requiring Review; follow [troubleshooting](troubleshooting.md). Use the selected content adapter and ruleset shown in Technical details. The diagram above illustrates Monsters; the same boundary persists Spell, MagicItem, Class/Subclass, Feat, Species/Variant and Background candidates through their corresponding models before domain import.

Set `PDF_IMPORT_DEBUG=true` in `.env` for development and restart Next before creating a new job. Packaged mode can inherit the environment flag too; it is not technically restricted to development. Full Reprocess rebuilds extraction and Markdown; detection from Markdown reruns parsing from the saved document, so it cannot repair missing original OCR words.

Under private `imports/<job-id>/`, first compare `extracted.md` and `document.json` with the PDF. `result.json` retains page items and candidates, `progress.json` describes processing, and `error.json` is written on failure. Optional `debug/` includes `detected-regions.json` (including Monster/Class/Species diagnostics), `monster-regions.json` for Monster parser geometry, renders/preprocessed images and OCR evidence. Neither diagnostic file is copied into candidate `sourceFragments` or Prisma. The shared runner log is `<app-data>/logs/pdf-worker.log`; there is no per-job `worker.log`. Compare these locally with Review source fragments and immutable `parsedData`; user corrections persist in separate `reviewedData`.

| Problem                              | Inspect locally                                                                         | Relevant implementation / next step                                                                                   |
| ------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Wrong name                           | Heading geometry relative to classification/AC/HP; source fragments                     | `monsters/name_detector.py`; distinguish lore headings from statblock headings                                        |
| Missing statblock                    | Native word threshold, selected adapter, region relevance and anchors                   | `extraction/pdf_extractor.py`, `layout/reading_order.py`, adapter detector; retry full OCR only if extraction was bad |
| Ability grid shifted                 | Six score/modifier columns, word x/y, Spanish labels and Unicode minus                  | `monsters/ability_grid.py`, `normalization.py`; do not fix geometry by inventing values                               |
| Table row/cell missing               | Page-local column headers and word geometry versus progression/characteristic output    | `tables.py`, class/background parsers; check nearby sidebar contamination                                             |
| Wrong continuation                   | Ordered source fragments, adjacent-page anchors, new entity heading                     | Adapter continuation/detector; uncertain joins should stay in Review                                                  |
| OCR failure                          | Original vs preprocessed render, language, rotation/deskew, PSM attempts and confidence | `ocr/tesseract.py`, `ocr/preprocessing.py`; missing language/runtime first, then source quality                       |
| Candidate validation blocks approval | Stable issue code/severity/path, reviewed value and ruleset                             | `tools/pdf_import/validation.py`, `src/features/pdf-import` validators; correct in Review, save and revalidate        |

Confidence measures extraction evidence; a high-confidence value can still violate domain validation. An unresolved ERROR blocks approval; warnings are not instructions to silently rewrite source values. Translate confirmed bugs into wholly fictional regression fixtures using [testing](testing.md), not screenshots/text from private manuals. Turn debug off after diagnosis. Neither debug files nor normal result JSON containing private content may be committed or attached publicly.

## Remaining limitations

- TODO: add an explicit Markdown correction/save workflow with revision provenance and reparse; v0.3.9 preserves and reparses generated or externally corrected snapshots but does not add an editor.
- TODO: improve complex table reconstruction, including merged cells and ambiguous column alignment, without inventing missing values.
- TODO: improve automatic column/reading-order detection for irregular layouts; current segmentation and Markdown conversion are best effort.
- OCR is not infallible; very low resolution, damaged scans, unusual fonts, or severe backgrounds can fail.
- Extremely ornamented or non-standard layouts can require manual region/text correction.
- Continuation is deliberately conservative and may leave a genuinely related page for review rather than risk combining distinct entries.
- Monster continuation stops after six adjacent pages; unusually long stat blocks may therefore require manual source review.
- Mythic Actions and other future stat-block sections without a dedicated Monster field remain in source text/provenance with a Review warning; they are not coerced into Legendary Actions.
- Attack, damage, range, target, and saving-throw clauses remain descriptive entry text rather than a complete executable rules AST.
- Orientation detection declines pages with too little text instead of guessing.
- The deterministic adapters are optimized for common D&D 5e Monster, Spell, Magic Item, Class/Subclass, and Feat layouts, not arbitrary RPG documents.
- Decorative progression tables can shift OCR cells into adjacent columns and require Review correction.
- Nonstandard homebrew class chapters and highly fragmented features may not be detected or may need manual level/page correction.
- PDF review uses the browser's inline viewer; there is no custom annotation layer.
- Character building, level-up automation, arbitrary complex tables, and executable rules remain out of scope.

For a failed or interrupted job, start with the UI message, then inspect the shared `logs/pdf-worker.log`, the private job `error.json`, and—only when debug mode was explicitly enabled—the private debug directory. Never attach private artifacts to a public report without reviewing their content.
