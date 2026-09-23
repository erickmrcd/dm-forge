from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import tempfile
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tools.pdf_import import (
    CLASS_PARSER_VERSION,
    EXTRACTOR_VERSION,
    FEAT_PARSER_VERSION,
    SPECIES_PARSER_VERSION,
    BACKGROUND_PARSER_VERSION,
    MAGIC_ITEM_PARSER_VERSION,
    PARSER_VERSION,
    SPELL_PARSER_VERSION,
)
from tools.pdf_import.character_classes import ClassSectionDetector, ClassSectionParser, score_character_option, validate_character_option
from tools.pdf_import.feats import FeatBlockDetector, FeatBlockParser, score_feat, validate_feat
from tools.pdf_import.species import SpeciesSectionDetector, SpeciesSectionParser, score_species, validate_species
from tools.pdf_import.backgrounds import BackgroundSectionDetector, BackgroundSectionParser, score_background, validate_background
from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.extraction import JobCancelledError, extract_document
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.markdown_document import (
    candidate_markdown,
    document_metadata,
    extraction_version_from_markdown,
    generate_markdown,
    pages_from_markdown,
)
from tools.pdf_import.monsters import MonsterBlockDetector, MonsterStatBlockParser, score_candidate, validate_monster
from tools.pdf_import.spells import SpellBlockDetector, SpellBlockParser
from tools.pdf_import.spells.confidence import score_spell
from tools.pdf_import.spells.validator import validate_spell
from tools.pdf_import.magic_items import MagicItemBlockDetector, MagicItemBlockParser
from tools.pdf_import.magic_items.confidence import score_magic_item
from tools.pdf_import.magic_items.validator import validate_magic_item
from tools.pdf_import.normalization import candidate_for_parsing
from tools.pdf_import.ocr import ImagePreprocessor, OcrUnavailableError, TesseractOcrEngine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("dm_forge.pdf_import")


def _atomic_json(path: Path, value: dict) -> None:
    _atomic_text(path, json.dumps(value, ensure_ascii=False, indent=2))


def _atomic_text(path: Path, value: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(value, encoding="utf-8")
    for attempt in range(8):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:
            if attempt == 7:
                raise
            # Windows can briefly reject replace while the Node progress poller
            # or an antivirus scanner has the destination open. Keep the write
            # atomic and retry the same completed temporary file.
            time.sleep(min(0.01 * (2**attempt), 0.25))


def check_environment() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    checks: list[tuple[str, bool, str]] = []
    checks.append(("Python", sys.version_info >= (3, 11), sys.version.split()[0]))
    try:
        import pymupdf

        checks.append(("PyMuPDF", True, str(getattr(pymupdf, "VersionBind", "available"))))
    except ImportError:
        checks.append(
            (
                "PyMuPDF",
                False,
                "missing — run: python -m pip install -r tools/pdf_import/requirements.txt",
            )
        )

    try:
        versions = ImagePreprocessor.dependency_versions()
        checks.append(("Pillow", True, versions["pillow"]))
        checks.append(("OpenCV", True, versions["opencv"]))
    except RuntimeError as error:
        checks.append(("Image preprocessing", False, str(error)))

    engine = TesseractOcrEngine()
    try:
        checks.append(("Tesseract", True, str(engine.version())))
        languages = engine.installed_languages()
        checks.extend(
            [
                ("English OCR", "eng" in languages, "eng" if "eng" in languages else "missing eng traineddata"),
                ("Spanish OCR", "spa" in languages, "spa" if "spa" in languages else "missing spa traineddata"),
                ("Orientation data", "osd" in languages, "osd" if "osd" in languages else "missing osd traineddata"),
            ]
        )
    except OcrUnavailableError as error:
        checks.append(("Tesseract", False, str(error)))

    storage = Path(os.environ.get("PRIVATE_STORAGE_PATH", "storage/private"))
    if not storage.is_absolute():
        storage = Path.cwd() / storage
    try:
        storage.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(prefix="dm-forge-check-", dir=storage, delete=True):
            pass
        checks.append(("Private storage", True, str(storage.resolve())))
    except OSError as error:
        checks.append(("Private storage", False, f"not writable: {error}"))

    print("DM Forge PDF Environment\n")
    for name, available, detail in checks:
        print(f"{name:<20} {'✓' if available else '✗'} {detail}")
    ready = all(available for _name, available, _detail in checks)
    print("\nPDF import environment ready." if ready else "\nPDF import environment is incomplete.")
    return 0 if ready else 1


def _load_reusable_pages(result_path: Path) -> list[DocumentPageLayout]:
    value = json.loads(result_path.read_text(encoding="utf-8"))
    pages: list[DocumentPageLayout] = []
    for page in value.get("pages", []):
        pages.append(
            DocumentPageLayout(
                page_number=int(page["pageNumber"]),
                width=float(page["width"]),
                height=float(page["height"]),
                extraction_method=page["extractionMethod"],
                items=[
                    DocumentTextItem(
                        text=item["text"],
                        x=float(item["x"]),
                        y=float(item["y"]),
                        width=float(item["width"]),
                        height=float(item["height"]),
                        confidence=item.get("confidence"),
                        block=item.get("block"),
                        line=item.get("line"),
                    )
                    for item in page.get("items", [])
                ],
                error=page.get("error"),
                regions=page.get("regions", []),
                extraction_metadata=page.get("extractionMetadata", {}),
            )
        )
    if not pages:
        raise ValueError("The selected prior result does not contain reusable page extraction.")
    return pages


def run(
    document: Path,
    job_id: str,
    output_directory: Path,
    language: str,
    timeout: int,
    debug: bool = False,
    cancel_file: Path | None = None,
    reuse_result: Path | None = None,
    content_type: str = "MONSTERS",
    reuse_markdown: Path | None = None,
    title: str | None = None,
    source_document_id: str | None = None,
) -> dict:
    progress_path = output_directory / "progress.json"
    result_path = output_directory / "result.json"
    pages_directory = output_directory / "pages"

    def progress(value: dict) -> None:
        _atomic_json(progress_path, {"jobId": job_id, **value})

    progress({"stage": "ANALYZING", "processedPages": 0})
    engine = TesseractOcrEngine()
    if reuse_markdown:
        markdown = reuse_markdown.read_text(encoding="utf-8")
        hints = None
        if reuse_result and reuse_result.is_file():
            try:
                hints = _load_reusable_pages(reuse_result)
            except (OSError, ValueError, KeyError, TypeError):
                logger.warning("job=%s stage=markdown hint=unavailable", job_id)
        if hints:
            normalize_document_layout(hints)
        pages = pages_from_markdown(markdown, hints)
        progress({"stage": "DETECTING", "totalPages": len(pages), "processedPages": len(pages), "reusedExtraction": True})
    elif reuse_result:
        pages = _load_reusable_pages(reuse_result)
        progress(
            {
                "stage": "DETECTING",
                "totalPages": len(pages),
                "processedPages": len(pages),
                "currentPage": len(pages),
                "reusedExtraction": True,
            }
        )
    else:
        pages = extract_document(
            document_path=document,
            pages_directory=pages_directory,
            language=language,
            ocr_engine=engine,
            timeout_seconds=timeout,
            progress=progress,
            debug_directory=output_directory / "debug" if debug else None,
            cancelled=(lambda: bool(cancel_file and cancel_file.exists())),
        )
    if not reuse_markdown:
        normalize_document_layout(pages)
        markdown = generate_markdown(pages, title or document.stem, source_document_id)
        pages = pages_from_markdown(markdown, pages)
    metadata = document_metadata(
        pages,
        source_document_id,
        extraction_version_from_markdown(markdown),
    )
    _atomic_text(output_directory / "extracted.md", markdown)
    _atomic_json(output_directory / "document.json", metadata)
    logger.info("job=%s source=%s stage=markdown pages=%s status=%s reused=%s", job_id, source_document_id or document.name, len(pages), metadata["extractionStatus"], bool(reuse_markdown))
    if cancel_file and cancel_file.exists():
        raise JobCancelledError("PDF import was cancelled before detection.")
    progress(
        {
            "stage": "DETECTING",
            "totalPages": len(pages),
            "processedPages": len(pages),
            "nativePages": sum(page.extraction_method == "NATIVE" for page in pages),
            "ocrPages": sum(page.extraction_method == "OCR" for page in pages),
            "failedPages": sum(page.error is not None for page in pages),
        }
    )
    processors = {
        "MONSTERS": (MonsterBlockDetector(), MonsterStatBlockParser(), validate_monster, score_candidate, PARSER_VERSION),
        "SPELLS": (SpellBlockDetector(), SpellBlockParser(), validate_spell, score_spell, SPELL_PARSER_VERSION),
        "MAGIC_ITEMS": (MagicItemBlockDetector(), MagicItemBlockParser(), validate_magic_item, score_magic_item, MAGIC_ITEM_PARSER_VERSION),
        "CHARACTER_CLASSES": (ClassSectionDetector(), ClassSectionParser(), validate_character_option, score_character_option, CLASS_PARSER_VERSION),
        "FEATS": (FeatBlockDetector(), FeatBlockParser(), validate_feat, score_feat, FEAT_PARSER_VERSION),
        "SPECIES": (SpeciesSectionDetector(), SpeciesSectionParser(), validate_species, score_species, SPECIES_PARSER_VERSION),
        "BACKGROUNDS": (BackgroundSectionDetector(), BackgroundSectionParser(), validate_background, score_background, BACKGROUND_PARSER_VERSION),
    }
    if content_type not in processors:
        raise ValueError(f"Unsupported content type: {content_type}")
    detector, parser, validator, scorer, parser_version = processors[content_type]
    detected = detector.detect(pages)
    if debug:
        _atomic_json(
            output_directory / "debug" / "detected-regions.json",
            {
                "jobId": job_id,
                "pages": [
                    {"pageNumber": page.page_number, "regions": page.regions} for page in pages
                ],
                "candidates": [
                    {
                        "sourcePageStart": item["sourcePageStart"],
                        "sourcePageEnd": item["sourcePageEnd"],
                        "region": item["region"],
                        "continuationConfidence": item["continuationConfidence"],
                    }
                    for item in detected
                ],
                "diagnostics": getattr(detector, "diagnostics", []),
            },
        )
    progress(
        {
            "stage": "PARSING",
            "totalPages": len(pages),
            "processedPages": len(pages),
            "nativePages": sum(page.extraction_method == "NATIVE" for page in pages),
            "ocrPages": sum(page.extraction_method == "OCR" for page in pages),
            "failedPages": sum(page.error is not None for page in pages),
            "detectedCandidates": len(detected),
        }
    )
    candidates = []
    for detected_candidate in detected:
        raw_markdown = candidate_markdown(markdown, detected_candidate)
        if raw_markdown:
            detected_candidate["rawMarkdown"] = raw_markdown
            detected_candidate["sourceFragments"][0]["rawMarkdown"] = raw_markdown
        try:
            parsing_candidate = candidate_for_parsing(detected_candidate)
            detected_candidate.pop("_parentClassNameHint", None)
            detected_candidate.pop("_subclassNameHint", None)
            parsed = (
                parser.parse_candidate(parsing_candidate)
                if hasattr(parser, "parse_candidate")
                else parser.parse(parsing_candidate["rawText"])
            )
            issues = validator(parsed)
            existing_issues = {(item["field"], item["code"]) for item in issues}
            issues.extend(
                item
                for item in parsed.get("_parserIssues", [])
                if (item["field"], item["code"]) not in existing_issues
            )
            confidence = scorer(
                parsed,
                issues,
                detected_candidate["detectionConfidence"],
                detected_candidate["ocrConfidence"],
            )
            parser_diagnostics = parsed.pop("_parserDiagnostics", None)
            parsed.pop("_parserIssues", None)
            if parser_diagnostics and detected_candidate.get("sourceFragments"):
                detected_candidate["sourceFragments"][0]["parserDiagnostics"] = parser_diagnostics
            errors = [item for item in issues if item["severity"] == "ERROR"]
            warnings = [item for item in issues if item["severity"] == "WARNING"]
            if detected_candidate.get("layoutAmbiguous"):
                warnings.append(
                    {
                        "severity": "WARNING",
                        "field": "layout",
                        "code": "AMBIGUOUS_LAYOUT",
                        "message": "The page segmentation is ambiguous and should be reviewed.",
                    }
                )
            possible = detected_candidate.get("possibleContinuation")
            if possible:
                warnings.append(
                    {
                        "severity": "WARNING",
                        "field": "sourcePages",
                        "code": "POSSIBLE_CONTINUATION",
                        "message": f"Possible continuation on page {possible['pageNumber']} ({round(possible['confidence'] * 100)}% confidence); it was not joined automatically.",
                    }
                )
            candidates.append(
                {
                    **detected_candidate,
                    "parsedData": parsed,
                    "fieldConfidence": confidence["fields"],
                    "confidence": confidence["overall"],
                    "confidenceLevel": confidence["level"],
                    "status": "NEEDS_REVIEW"
                    if errors
                    or warnings
                    or confidence["level"] == "LOW"
                    or detected_candidate.get("forceReview")
                    else "PARSED",
                    "validationErrors": errors,
                    "warnings": warnings,
                }
            )
        except Exception as error:  # one malformed block must not discard other candidates
            logger.warning(
                "job=%s page=%s stage=parse error=%s",
                job_id,
                detected_candidate["sourcePageStart"],
                type(error).__name__,
            )
            candidates.append(
                {
                    **detected_candidate,
                    "parsedData": parser.parse(""),
                    "fieldConfidence": {},
                    "confidence": 0,
                    "confidenceLevel": "LOW",
                    "status": "FAILED",
                    "validationErrors": [
                        {
                            "severity": "ERROR",
                            "field": "candidate",
                            "code": "PARSER_FAILURE",
                            "message": "The deterministic parser could not process this detected block.",
                        }
                    ],
                    "warnings": [],
                }
            )

    if debug and content_type == "MONSTERS":
        _atomic_json(
            output_directory / "debug" / "monster-regions.json",
            {
                "jobId": job_id,
                "candidates": [
                    {
                        "page": candidate["sourcePageStart"],
                        "region": candidate.get("region", {}),
                        "parserDiagnostics": next(
                            (
                                fragment.get("parserDiagnostics")
                                for fragment in candidate.get("sourceFragments", [])
                                if fragment.get("parserDiagnostics")
                            ),
                            {},
                        ),
                        "fieldConfidence": candidate.get("fieldConfidence", {}),
                    }
                    for candidate in candidates
                ],
            },
        )

    progress(
        {
            "stage": "VALIDATING",
            "totalPages": len(pages),
            "processedPages": len(pages),
            "nativePages": sum(page.extraction_method == "NATIVE" for page in pages),
            "ocrPages": sum(page.extraction_method == "OCR" for page in pages),
            "failedPages": sum(page.error is not None for page in pages),
            "detectedCandidates": len(candidates),
        }
    )

    native_pages = sum(page.extraction_method == "NATIVE" for page in pages)
    ocr_pages = sum(page.extraction_method == "OCR" for page in pages)
    failed_pages = sum(page.error is not None for page in pages)
    result = {
        "schemaVersion": 1,
        "jobId": job_id,
        "contentType": content_type,
        "extractorVersion": EXTRACTOR_VERSION,
        "parserVersion": parser_version,
        "ocrEngine": engine.name,
        "ocrVersion": engine.version() if not reuse_markdown and not reuse_result and ocr_pages and failed_pages < ocr_pages else None,
        "document": metadata,
        "stats": {
            "totalPages": len(pages),
            "processedPages": len(pages),
            "nativePages": native_pages,
            "ocrPages": ocr_pages,
            "failedPages": failed_pages,
            "detectedCandidates": len(candidates),
            "validCandidates": sum(
                not item["validationErrors"] and item["status"] != "FAILED" for item in candidates
            ),
            "reviewCandidates": sum(item["status"] == "NEEDS_REVIEW" for item in candidates),
            "failedCandidates": sum(item["status"] == "FAILED" for item in candidates),
            "detectedClasses": sum(item.get("parsedData", {}).get("candidateKind") == "CLASS" for item in candidates),
            "detectedSubclasses": sum(
                1 if item.get("parsedData", {}).get("candidateKind") == "SUBCLASS"
                else len(item.get("parsedData", {}).get("subclasses", []))
                for item in candidates
            ),
            "detectedSpecies": sum(item.get("parsedData", {}).get("candidateKind") == "SPECIES" for item in candidates),
            "detectedVariants": sum(
                1 if item.get("parsedData", {}).get("candidateKind") == "VARIANT"
                else len(item.get("parsedData", {}).get("variants", []))
                for item in candidates
            ),
            "detectedBackgrounds": len(candidates) if content_type == "BACKGROUNDS" else 0,
            "detectedFeatures": sum(
                len(item.get("parsedData", {}).get("features", []))
                + sum(len(subclass.get("features", [])) for subclass in item.get("parsedData", {}).get("subclasses", []))
                + len(item.get("parsedData", {}).get("subclass", {}).get("features", []))
                + len(item.get("parsedData", {}).get("traits", []))
                + sum(len(variant.get("traits", [])) for variant in item.get("parsedData", {}).get("variants", []))
                + len(item.get("parsedData", {}).get("variant", {}).get("traits", []))
                for item in candidates
            ),
            "characteristicTables": sum(len(item.get("parsedData", {}).get("characteristicTables", [])) for item in candidates),
            "progressionRows": sum(len(item.get("parsedData", {}).get("progression", [])) for item in candidates),
            "warningCount": sum(len(item.get("warnings", [])) for item in candidates),
        },
        "pageErrors": [
            {"pageNumber": page.page_number, "message": page.error} for page in pages if page.error
        ],
        "pages": [page.to_dict() for page in pages],
        "candidates": candidates,
    }
    _atomic_json(result_path, result)
    progress({"stage": "REVIEW_REQUIRED", **result["stats"], "complete": True})
    logger.info("job=%s stage=complete pages=%s candidates=%s", job_id, len(pages), len(candidates))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract private compendium entries from a local PDF.")
    parser.add_argument("--check", action="store_true", help="Report local PDF/OCR dependencies.")
    parser.add_argument("--document", type=Path)
    parser.add_argument("--job")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--language", default="AUTO", choices=("AUTO", "ENGLISH", "SPANISH", "ENGLISH_SPANISH"))
    parser.add_argument("--timeout", type=int, default=60)
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--cancel-file", type=Path)
    parser.add_argument("--reuse-result", type=Path)
    parser.add_argument("--reuse-markdown", type=Path)
    parser.add_argument("--title")
    parser.add_argument("--source-document-id")
    parser.add_argument(
        "--content-type",
        default="MONSTERS",
        choices=("MONSTERS", "SPELLS", "MAGIC_ITEMS", "CHARACTER_CLASSES", "FEATS", "SPECIES", "BACKGROUNDS"),
    )
    arguments = parser.parse_args()
    if arguments.check:
        return check_environment()
    if not arguments.job or not arguments.output:
        parser.error("--job and --output are required unless --check is used")
    if not arguments.document and not arguments.reuse_markdown and not arguments.reuse_result:
        parser.error("--document is required for extraction; reparse may use --reuse-markdown or --reuse-result")
    try:
        run(
            arguments.document.resolve() if arguments.document else Path("markdown-source.pdf"),
            arguments.job,
            arguments.output.resolve(),
            arguments.language,
            arguments.timeout,
            arguments.debug,
            arguments.cancel_file.resolve() if arguments.cancel_file else None,
            arguments.reuse_result.resolve() if arguments.reuse_result else None,
            arguments.content_type,
            arguments.reuse_markdown.resolve() if arguments.reuse_markdown else None,
            arguments.title,
            arguments.source_document_id,
        )
    except JobCancelledError:
        logger.info("job=%s stage=cancelled", arguments.job)
        return 2
    except Exception as error:
        logger.exception("job=%s stage=failed error=%s", arguments.job, type(error).__name__)
        _atomic_json(
            arguments.output.resolve() / "error.json",
            {"jobId": arguments.job, "error": str(error), "type": type(error).__name__},
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
