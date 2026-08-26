from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tools.pdf_import import EXTRACTOR_VERSION, PARSER_VERSION
from tools.pdf_import.extraction import extract_document
from tools.pdf_import.layout import normalize_document_layout
from tools.pdf_import.monsters import MonsterBlockDetector, MonsterStatBlockParser, score_candidate, validate_monster
from tools.pdf_import.ocr import OcrUnavailableError, TesseractOcrEngine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("dm_forge.pdf_import")


def _atomic_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporary, path)


def check_environment() -> int:
    report: dict = {"python": sys.version.split()[0], "pymupdf": None, "tesseract": None, "languages": []}
    try:
        import pymupdf

        report["pymupdf"] = getattr(pymupdf, "VersionBind", "available")
    except ImportError:
        report["pymupdfError"] = "PyMuPDF is not installed."

    engine = TesseractOcrEngine()
    try:
        report["tesseract"] = engine.version()
        report["languages"] = engine.installed_languages()
    except OcrUnavailableError as error:
        report["ocrError"] = str(error)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["pymupdf"] else 1


def run(document: Path, job_id: str, output_directory: Path, language: str, timeout: int) -> dict:
    progress_path = output_directory / "progress.json"
    result_path = output_directory / "result.json"
    pages_directory = output_directory / "pages"

    def progress(value: dict) -> None:
        _atomic_json(progress_path, {"jobId": job_id, **value})

    progress({"stage": "ANALYZING", "processedPages": 0})
    engine = TesseractOcrEngine()
    pages = extract_document(
        document_path=document,
        pages_directory=pages_directory,
        language=language,
        ocr_engine=engine,
        timeout_seconds=timeout,
        progress=progress,
    )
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
    normalize_document_layout(pages)
    detected = MonsterBlockDetector().detect(pages)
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
    parser = MonsterStatBlockParser()
    candidates = []
    for detected_candidate in detected:
        try:
            parsed = parser.parse(detected_candidate["rawText"])
            issues = validate_monster(parsed)
            confidence = score_candidate(
                parsed,
                issues,
                detected_candidate["detectionConfidence"],
                detected_candidate["ocrConfidence"],
            )
            errors = [item for item in issues if item["severity"] == "INVALID"]
            warnings = [item for item in issues if item["severity"] == "WARNING"]
            candidates.append(
                {
                    **detected_candidate,
                    "parsedData": parsed,
                    "fieldConfidence": confidence["fields"],
                    "confidence": confidence["overall"],
                    "confidenceLevel": confidence["level"],
                    "status": "NEEDS_REVIEW" if errors or warnings or confidence["level"] == "LOW" else "PARSED",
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
                            "severity": "INVALID",
                            "field": "candidate",
                            "code": "PARSER_FAILURE",
                            "message": "The deterministic parser could not process this detected block.",
                        }
                    ],
                    "warnings": [],
                }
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
        "extractorVersion": EXTRACTOR_VERSION,
        "parserVersion": PARSER_VERSION,
        "ocrEngine": engine.name,
        "ocrVersion": engine.version() if ocr_pages and failed_pages < ocr_pages else None,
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
    parser = argparse.ArgumentParser(description="Extract private monster statblocks from a local PDF.")
    parser.add_argument("--check", action="store_true", help="Report local PDF/OCR dependencies.")
    parser.add_argument("--document", type=Path)
    parser.add_argument("--job")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--language", default="AUTO", choices=("AUTO", "ENGLISH", "SPANISH", "ENGLISH_SPANISH"))
    parser.add_argument("--timeout", type=int, default=60)
    arguments = parser.parse_args()
    if arguments.check:
        return check_environment()
    if not arguments.document or not arguments.job or not arguments.output:
        parser.error("--document, --job, and --output are required unless --check is used")
    try:
        run(arguments.document.resolve(), arguments.job, arguments.output.resolve(), arguments.language, arguments.timeout)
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
