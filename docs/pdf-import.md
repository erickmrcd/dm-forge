# Private compendium PDF import

Version 0.2.1.1 provides a local, deterministic `PDF → MonsterImportCandidate → Monster` workflow hardened for native, scanned, hybrid, rotated, skewed, and multipage source material. It accepts only files supplied by the user, never downloads or scrapes documents, never calls a cloud OCR service, and does not use an LLM.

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
      → statblock detection + continuation detection
      → deterministic parsing, validation, and confidence
  → atomic result.json contract
  → persisted MonsterImportCandidate rows
  → human review and duplicate resolution
  → Monster + MonsterSource provenance
```

The database is the source of truth for queue and lifecycle state. A worker is not held inside an HTTP request and never starts before the completed file has been atomically promoted. Upload and processing are separate UI phases. No Redis, RabbitMQ, Kafka, BullMQ, WebSocket, microservice, or distributed coordinator is involved.

The binary is not sent through a Server Action. The dedicated route consumes neither multipart `request.formData()` nor `File.arrayBuffer()`, never encodes PDF bytes as base64, and never builds a whole-file `Buffer`. It uses stream backpressure from the incoming request to the filesystem while retaining only fixed validation windows and the incremental hash state. Server Actions remain capped at 2 MB for ordinary mutations.

The stable process boundary is JSON. The runner invokes `tools/pdf_import/process.py` with a contained document path, job directory, OCR language, timeout, cooperative cancel file, and optional debug/reuse flags. Normal logs identify document, job, page, and stage but never print full extracted content.

Monster statblocks are parsed region-first. Six-column English (`STR DEX CON INT WIS CHA`) and Spanish (`FUE DES CON INT SAB CAR`) ability grids use word bounding boxes as their primary source, so score/modifier cells do not depend on generic PDF reading order. A deterministic text fallback remains available when coordinates are incomplete. Monster names are selected from headings spatially associated with the classification and core AC/HP/Speed anchors rather than from the largest heading on the page.

All adapters receive a parser-only normalized view. It canonicalizes Unicode minus/dashes, non-breaking spaces, soft hyphens, compatibility ligatures, and spacing inside dice tokens. A split word is rejoined only when adjacent lower-case text stays on the same page/region and the two lines meet the detected column edges. Stored page items, source fragments, and `rawText` retain the original extraction.

## Required local environment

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
├── imports/         per-job JSON, progress, errors, and worker logs
│   └── <job>/debug/ optional development-only images/text/regions
└── pages/           reserved private page artifacts
```

`/storage/private/` and `/data/private/` are ignored by Git. `PRIVATE_STORAGE_PATH` may point elsewhere, but all stored relative paths pass a containment check. Browser access resolves a `SourceDocument.id`; browser-supplied paths and filenames are not trusted.

Rendered working images are removed after OCR by default. With `PDF_IMPORT_DEBUG=true`, the worker retains the original render, preprocessed render, selected OCR text/metadata, and detected regions under the private job directory. Debug artifacts must be reviewed before sharing and must never become fixtures, snapshots, seeds, or Git content.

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

Retry creates a new `ImportJob` for the same `SourceDocument` and stores `retryOfJobId`; the original job remains auditable. Reprocess offers either a full run or `Reuse OCR, rerun parser` when a prior result contains reusable page extraction. PostgreSQL remains authoritative in both cases.

Cancellation sets durable `CANCELLED` state. The TypeScript runner writes a private cancel request and Python checks it between pages, allowing the current OCR call to finish instead of killing it unsafely.

The local queue uses `PDF_IMPORT_MAX_CONCURRENCY=1` by default. One private scheduler lock prevents duplicate local runners, while queued jobs and active states remain in PostgreSQL. A stale scheduler lock expires only beyond the configured job timeout.

The job UI shows current stage/page, elapsed time, heartbeat, native/OCR counts, candidates, and warnings. Versions, retry linkage, extraction reuse, and page OCR metadata live under Technical details.

## Performance and reprocessing

- Native pages never pay OCR cost.
- Original/preprocessed comparison is bounded.
- PSM fallback is quality-triggered and limited.
- Working renders are removed outside debug mode.
- Parser-only reprocessing loads persisted page items and skips rendering, preprocessing, and OCR.
- Full reprocessing creates a traceable new job and never replaces the source document.

## Typed content adapters

The upload form requires an explicit content type: Monsters, Spells, Magic Items, Classes / Subclasses, Feats, Species, or Backgrounds. After normalized layout, the job runs only that adapter. Spell detection requires Casting Time, Range, Components, and Duration (or centralized Spanish equivalents), preventing lists and indexes from becoming candidates. Magic-item detection requires a category/rarity header plus descriptive prose, preventing ordinary tables from becoming entries.

Species detection combines Race/Raza/Species/Especie terminology with Size, Speed, Languages, Traits, layout, and document sequence. It keeps up to eight adjacent pages, starts a new candidate when another anchored Species begins, and treats parent-bearing standalone Variant/Subrace sections as their own candidates. Background detection combines Background/Trasfondo with 2014 and 2024 field anchors, continues through feature and Suggested Characteristics pages, and stops when another anchored Background begins. All English/Spanish vocabulary is centralized in `anchors.py`.

Background characteristic tables reuse the coordinate-based row grouping used by class progression. The Background parser recognizes Personality Traits, Ideals, Bonds, and Flaws, retaining optional die expressions and ordered `{ roll?, text }` entries. OCR row association is conservative; empty or malformed tables generate Review warnings rather than invented entries.

Spell parsing structures level, school, V/S/M, concentration, ritual, higher levels, and optional class-name text. Magic-item parsing structures category, rarity, attunement, optional attunement requirements, and description. Both preserve `rawText`, parser version, field confidence, page geometry, and multipage provenance. Reprocessing can reuse extraction for a different explicit content type.

### Character options

`ClassSectionDetector` detects long document sections rather than independent page blocks. Its maintained state distinguishes a class start, continuation pages, progression, feature prose, embedded subclass sections, standalone subclass sections, and a new consecutive class. It uses several English/Spanish signals together—Hit Points/Puntos de Golpe, Hit Dice/Dados de Golpe, Proficiencies/Competencias, Equipment/Equipo, Features/Rasgos, level headings, and table anchors—rather than one exact heading.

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

Python tests generate only original DM Forge fiction at runtime. Fast deterministic tests retain fake OCR engines for native/scanned/hybrid selection, layout, PSM fallback, parser validation, multipage joining, uncertain continuation, and false-continuation protection.

The integration suite invokes installed Tesseract against raster-only PDFs and covers scanned Monster, Spell, Magic Item, Class progression, and Feat candidates, a hybrid native/OCR document, +3° deskew, and 90°/180° rotation. If Tesseract or required data is absent it reports `SKIPPED: Tesseract unavailable`; on the supported development machine it runs rather than skips. PostgreSQL integration covers provenance, hierarchy transactions, rollback, standalone subclass sources, duplicate decisions, SRD regression, and Global Search.

`tests/pdf-upload-http.integration.test.ts` starts the actual Next HTTP server and dynamically writes an original synthetic 256 MiB PDF outside Git. It verifies success, stored size, SHA-256, `SourceDocument`, `ImportJob`, small-PDF regression, streaming memory bounds, structured 413 with a 1 MB test limit, abort cleanup and subsequent health, malformed data, duplicate SHA-256, Unicode/spaced filenames, and traversal/Windows-path sanitization. The large fixture and private storage are removed after the run.

## Configuration

| Variable                     | Default           | Purpose                             |
| ---------------------------- | ----------------- | ----------------------------------- |
| `PRIVATE_STORAGE_PATH`       | `storage/private` | Contained document/job storage      |
| `MAX_PDF_UPLOAD_MB`          | `500`             | Streaming upload size limit         |
| `PDF_WORKER_PYTHON`          | `python`          | Python executable                   |
| `PDF_PAGE_TIMEOUT_SECONDS`   | `60`              | Per-Tesseract-attempt timeout       |
| `PDF_JOB_TIMEOUT_MINUTES`    | `120`             | Whole worker timeout                |
| `PDF_IMPORT_MAX_CONCURRENCY` | `1`               | Maximum simultaneous heavy PDF jobs |
| `PDF_IMPORT_STALE_MINUTES`   | `5`               | Heartbeat age before interruption   |
| `PDF_IMPORT_DEBUG`           | `false`           | Retain private diagnostic artifacts |

## Remaining limitations

- OCR is not infallible; very low resolution, damaged scans, unusual fonts, or severe backgrounds can fail.
- Extremely ornamented or non-standard layouts can require manual region/text correction.
- Continuation is deliberately conservative and may leave a genuinely related page for review rather than risk combining distinct entries.
- Orientation detection declines pages with too little text instead of guessing.
- The deterministic adapters are optimized for common D&D 5e Monster, Spell, Magic Item, Class/Subclass, and Feat layouts, not arbitrary RPG documents.
- Decorative progression tables can shift OCR cells into adjacent columns and require Review correction.
- Nonstandard homebrew class chapters and highly fragmented features may not be detected or may need manual level/page correction.
- PDF review uses the browser's inline viewer; there is no custom annotation layer.
- Character building, level-up automation, arbitrary complex tables, and executable rules remain out of scope.

For a failed or interrupted job, start with the UI message, then inspect `worker.log`, `error.json`, and—only when debug mode was explicitly enabled—the private debug directory. Never attach private artifacts to a public report without reviewing their content.
