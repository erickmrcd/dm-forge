# Roadmap

DM Forge follows small, reviewable version families. Dates are intentionally not promised here.

## v0.2.x - completed

- v0.2.0: SRD 5.1 Compendium foundation.
- v0.2.1-v0.2.1.1: private local monster PDF/OCR import and recovery hardening.
- v0.2.2: spell and magic-item document imports.
- v0.2.3: classes, subclasses, and feats.
- v0.2.4: ruleset-aware Species, Variants, and Backgrounds.

## v0.3.x - runtime stabilization / bug fixing

- **v0.3.0 Standalone Runtime.** Portable Windows x64 foundation with native launcher, production Next.js, private PostgreSQL, Node.js, PDF worker, Tesseract, lifecycle management, diagnostics, offline smoke tests, and bounded streaming upload hardening for large private manuals.
- **v0.3.1 Monster parser fixes.** Source-only native-layout fixes driven by real runtime imports; no new installer, portable bundle, or binary release.
- **v0.3.4 Import stability (manual review pending).** Cross-adapter audit and regression hardening for normalized parser text, geometric tables, conservative continuations, explainable confidence, duplicate handling, progress counters, and structured pipeline failures. This patch does not produce a packaged artifact.
- **v0.3.5 Import validation and Review hardening.** Shared validation/approval gates, resumable reviewed data, Class aggregate consistency checks, and validation-aware bulk import; source stabilization only, with no packaged artifact.
- Later v0.3.x patches remain focused on runtime stabilization and verified bug fixes rather than producing a binary release for every patch.

macOS, Linux, ARM, auto-update, and a desktop-shell migration are not part of the v0.3.x scope.

## v0.4.0 - next packaged release + Worldbuilding baseline

- Next formal packaged runtime/release, incorporating the stabilized v0.3.x fixes.
- Worldbuilding baseline and the next planned product capabilities.
