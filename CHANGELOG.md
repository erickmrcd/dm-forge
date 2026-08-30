# Changelog

All notable changes to DM Forge are documented here. The format is based on Keep a Changelog. v0.3.0 remains unreleased.

## [Unreleased]

### Fixed

- Improved Spanish D&D 5e ability-score grid parsing with native PDF geometry and modifier validation.
- Improved monster statblock name detection by associating headings with classification, Armor Class, Hit Points, and Speed.
- Reduced false association with lore, chapter, and unrelated page headings.

### Added

- Windows x64 standalone distribution build with a self-contained .NET launcher.
- Bundled, pinned Node.js, PostgreSQL, PyInstaller PDF worker, Tesseract OCR, and `eng`/`spa`/`osd` language data.
- Private Local AppData layout, generated PostgreSQL credentials, saved dynamic ports, first-run cluster initialization, production migrations, and idempotent SRD bootstrap.
- Single-instance, health-gated browser launch, child-process monitoring, clean shutdown, bounded logs, and packaged runtime diagnostics.
- Distribution structure/cleanliness checks and first-run, second-run, persistence, native-PDF, and scanned-PDF smoke coverage.
- Windows Sandbox clean-machine validation procedure and expanded third-party runtime notices.
- Dedicated Node streaming endpoint for large private PDFs, XHR upload progress/cancellation, temporary-file cleanup, inline SHA-256, structured upload errors, and 256 MiB HTTP integration coverage.
- Bounded retry for transient Windows sharing violations while atomically replacing PDF-worker progress files.

### Changed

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
