from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from tools.pdf_import.contracts import DocumentPageLayout, DocumentTextItem
from tools.pdf_import.ocr.base import OcrEngine, OcrUnavailableError

logger = logging.getLogger("dm_forge.pdf_import")


class JobCancelledError(RuntimeError):
    """Raised between pages after the durable job has requested cancellation."""


@dataclass(frozen=True, slots=True)
class NativeTextPolicy:
    minimum_alphanumeric_characters: int = 80
    minimum_words: int = 12

    def is_usable(self, items: list[DocumentTextItem]) -> bool:
        text = " ".join(item.text for item in items)
        alphanumeric = sum(character.isalnum() for character in text)
        return alphanumeric >= self.minimum_alphanumeric_characters and len(items) >= self.minimum_words


def _pymupdf():
    try:
        import pymupdf
    except ImportError:
        try:
            import fitz as pymupdf
        except ImportError as error:
            raise RuntimeError(
                "PyMuPDF is not installed. Run: python -m pip install -r tools/pdf_import/requirements.txt"
            ) from error
    return pymupdf


def _native_items(page) -> list[DocumentTextItem]:
    items: list[DocumentTextItem] = []
    for word in page.get_text("words", sort=False):
        x0, y0, x1, y1, text, block, line, _word = word[:8]
        cleaned = str(text).strip()
        if cleaned:
            items.append(
                DocumentTextItem(
                    text=cleaned,
                    x=float(x0),
                    y=float(y0),
                    width=float(x1 - x0),
                    height=float(y1 - y0),
                    block=int(block),
                    line=int(line),
                )
            )
    return items


def extract_document(
    document_path: Path,
    pages_directory: Path,
    language: str,
    ocr_engine: OcrEngine,
    timeout_seconds: int,
    progress: Callable[[dict], None] | None = None,
    native_policy: NativeTextPolicy | None = None,
    debug_directory: Path | None = None,
    cancelled: Callable[[], bool] | None = None,
) -> list[DocumentPageLayout]:
    pymupdf = _pymupdf()
    policy = native_policy or NativeTextPolicy()
    pages_directory.mkdir(parents=True, exist_ok=True)
    layouts: list[DocumentPageLayout] = []

    with pymupdf.open(document_path) as document:
        total_pages = document.page_count
        for index in range(total_pages):
            if cancelled and cancelled():
                raise JobCancelledError("PDF import was cancelled between pages.")
            page_number = index + 1
            method = "NATIVE"
            items: list[DocumentTextItem] = []
            error_message = None
            width, height = 612.0, 792.0
            extraction_metadata: dict = {"extractionMethod": "NATIVE"}
            image_path = pages_directory / f"page-{page_number:05d}.png"
            try:
                page = document[index]
                width, height = float(page.rect.width), float(page.rect.height)
                items = _native_items(page)
                # Sparse title/blank pages without raster content do not benefit
                # from OCR. A scan or hybrid page still uses the quality policy.
                needs_ocr = not policy.is_usable(items) and (
                    bool(page.get_images()) or (not items and bool(page.get_drawings()))
                )
                if needs_ocr:
                    method = "OCR"
                    extraction_metadata = {"extractionMethod": "OCR"}
                    logger.debug("document=%s page=%s stage=ocr", document_path.name, page_number)
                    pixmap = page.get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
                    pixmap.save(image_path)
                    del pixmap
                    ocr_result = ocr_engine.analyze_page(
                        image_path=image_path,
                        requested_language=language,
                        page_width=width,
                        page_height=height,
                        timeout_seconds=timeout_seconds,
                        debug_directory=debug_directory,
                    )
                    items = ocr_result.items
                    extraction_metadata = {
                        "extractionMethod": "OCR",
                        **ocr_result.metadata,
                    }
                    if not items:
                        error_message = f"OCR produced no usable text on page {page_number}."
            except OcrUnavailableError as error:
                error_message = str(error)
            except Exception as error:  # native extraction, rendering and OCR are page-local
                error_message = f"{method} extraction failed on page {page_number}: {error}"
            finally:
                for temporary in (image_path, image_path.with_name(f"{image_path.stem}-preprocessed.png")):
                    try:
                        temporary.unlink(missing_ok=True)
                    except OSError:
                        logger.warning("document=%s page=%s stage=cleanup error=temporary-image", document_path.name, page_number)

            layout = DocumentPageLayout(
                page_number=page_number,
                width=width,
                height=height,
                extraction_method=method,
                items=items,
                error=error_message,
                extraction_metadata=extraction_metadata,
            )
            layouts.append(layout)
            logger.info(
                "document=%s page=%s stage=extract method=%s items=%s error=%s",
                document_path.name,
                page_number,
                method,
                len(items),
                bool(error_message),
            )
            if progress:
                progress(
                    {
                        "stage": "OCR" if method == "OCR" else "EXTRACTING",
                        "totalPages": total_pages,
                        "processedPages": page_number,
                        "currentPage": page_number,
                        "nativePages": sum(page.extraction_method == "NATIVE" for page in layouts),
                        "ocrPages": sum(page.extraction_method == "OCR" for page in layouts),
                        "failedPages": sum(page.error is not None for page in layouts),
                    }
                )
    return layouts
