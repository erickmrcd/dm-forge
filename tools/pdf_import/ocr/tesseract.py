from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path

from tools.pdf_import.contracts import DocumentTextItem, OcrPageResult
from tools.pdf_import.ocr.base import OcrEngine, OcrLanguageError, OcrUnavailableError
from tools.pdf_import.ocr.preprocessing import ImagePreprocessor


LANGUAGE_MAP = {
    "AUTO": None,
    "ENGLISH": "eng",
    "SPANISH": "spa",
    "ENGLISH_SPANISH": "eng+spa",
}

ANCHOR_PATTERNS = (
    r"\b(?:armor class|clase de armadura)\b",
    r"\b(?:hit points|puntos de golpe)\b",
    r"\b(?:speed|velocidad)\b",
    r"\b(?:challenge|desaf[ií]o)\b",
    r"\b(?:actions|acciones|legendary actions|acciones legendarias)\b",
    r"\b(?:str|fue)\b.*\b(?:dex|des)\b.*\bcon\b",
)


def select_initial_psm(layout_hint: str) -> int:
    return {
        "MULTI_COLUMN": 3,
        "SINGLE_COLUMN": 4,
        "DENSE_BLOCK": 6,
        "SPARSE": 11,
    }.get(layout_hint, 3)


def score_ocr_items(items: list[DocumentTextItem]) -> float:
    if not items:
        return 0.0
    confidences = [item.confidence for item in items if item.confidence is not None]
    average_confidence = sum(confidences) / len(confidences) if confidences else 0
    token_score = min(1.0, len(items) / 75)
    text = " ".join(item.text for item in items).lower()
    anchor_score = sum(bool(re.search(pattern, text, re.I | re.S)) for pattern in ANCHOR_PATTERNS) / len(
        ANCHOR_PATTERNS
    )
    return round(average_confidence * 0.55 + token_score * 0.15 + anchor_score * 0.30, 4)


class TesseractOcrEngine(OcrEngine):
    name = "Tesseract"

    def __init__(self, preprocessor: ImagePreprocessor | None = None):
        self.preprocessor = preprocessor or ImagePreprocessor()

    @staticmethod
    def _module():
        try:
            import pytesseract
        except ImportError as error:
            raise OcrUnavailableError(
                "OCR is unavailable because the Python package pytesseract is not installed."
            ) from error
        configured = os.environ.get("DMFORGE_TESSERACT_EXE", "").strip()
        if configured:
            executable = Path(configured)
            if not executable.is_file():
                raise OcrUnavailableError(
                    "OCR is unavailable because the configured bundled Tesseract executable is missing."
                )
            pytesseract.pytesseract.tesseract_cmd = str(executable)
        return pytesseract

    def availability(self) -> tuple[bool, str | None]:
        try:
            self.version()
        except OcrUnavailableError as error:
            return False, str(error)
        return True, None

    def version(self) -> str | None:
        pytesseract = self._module()
        try:
            return str(pytesseract.get_tesseract_version())
        except (pytesseract.TesseractNotFoundError, OSError) as error:
            raise OcrUnavailableError(
                "OCR is unavailable because Tesseract is not installed or is not on PATH. "
                "Install Tesseract 5 and ensure its executable directory is on PATH."
            ) from error

    def installed_languages(self) -> list[str]:
        pytesseract = self._module()
        try:
            return sorted(pytesseract.get_languages(config=""))
        except (pytesseract.TesseractNotFoundError, OSError) as error:
            raise OcrUnavailableError(
                "OCR is unavailable because Tesseract is not installed or is not on PATH."
            ) from error

    def resolve_language(self, requested: str) -> str:
        if requested not in LANGUAGE_MAP:
            raise OcrLanguageError(f"Unsupported OCR language selection: {requested}")
        available = set(self.installed_languages())
        selected = LANGUAGE_MAP[requested]
        if selected is None:
            if {"eng", "spa"}.issubset(available):
                return "eng+spa"
            if "eng" in available:
                return "eng"
            if "spa" in available:
                return "spa"
            raise OcrLanguageError(
                "OCR Auto requires at least the English (eng) or Spanish (spa) language pack."
            )
        missing = [language for language in selected.split("+") if language not in available]
        if missing:
            raise OcrLanguageError(
                "Tesseract is installed, but the requested language pack is missing: "
                + ", ".join(missing)
                + ". Install the missing traineddata file(s) in Tesseract's tessdata directory."
            )
        return selected

    def _attempt(
        self,
        image_path: Path,
        language: str,
        psm: int,
        page_width: float,
        page_height: float,
        timeout_seconds: int,
    ) -> tuple[list[DocumentTextItem], float]:
        pytesseract = self._module()
        try:
            from PIL import Image
        except ImportError as error:
            raise OcrUnavailableError(
                "OCR is unavailable because the Python package Pillow is not installed."
            ) from error

        try:
            with Image.open(image_path) as image:
                data = pytesseract.image_to_data(
                    image,
                    lang=language,
                    config=f"--psm {psm}",
                    output_type=pytesseract.Output.DICT,
                    timeout=timeout_seconds,
                )
                x_scale = page_width / image.width
                y_scale = page_height / image.height
        except pytesseract.TesseractNotFoundError as error:
            raise OcrUnavailableError(
                "OCR is unavailable because Tesseract is not installed or is not on PATH."
            ) from error
        except RuntimeError as error:
            raise RuntimeError(f"Tesseract failed or timed out: {error}") from error

        items: list[DocumentTextItem] = []
        for index, raw_text in enumerate(data.get("text", [])):
            text = str(raw_text).strip()
            if not text:
                continue
            confidence = float(data["conf"][index])
            if confidence < 0:
                continue
            items.append(
                DocumentTextItem(
                    text=text,
                    x=float(data["left"][index]) * x_scale,
                    y=float(data["top"][index]) * y_scale,
                    width=float(data["width"][index]) * x_scale,
                    height=float(data["height"][index]) * y_scale,
                    confidence=confidence / 100,
                    block=int(data.get("block_num", [0])[index]),
                    line=int(data.get("par_num", [0])[index]) * 1000
                    + int(data.get("line_num", [0])[index]),
                )
            )
        return items, score_ocr_items(items)

    def analyze_page(
        self,
        image_path: Path,
        requested_language: str,
        page_width: float,
        page_height: float,
        timeout_seconds: int,
        debug_directory: Path | None = None,
    ) -> OcrPageResult:
        language = self.resolve_language(requested_language)
        processed = self.preprocessor.preprocess(image_path)
        initial_psm = select_initial_psm(processed.layout_hint)
        attempts: list[dict] = []

        def attempt(path: Path, psm: int, preprocessed: bool) -> None:
            items, quality = self._attempt(
                path,
                language,
                psm,
                page_width,
                page_height,
                timeout_seconds,
            )
            confidences = [item.confidence for item in items if item.confidence is not None]
            attempts.append(
                {
                    "items": items,
                    "quality": quality,
                    "psm": psm,
                    "preprocessed": preprocessed,
                    "meanConfidence": round(sum(confidences) / len(confidences), 4)
                    if confidences
                    else 0,
                    "tokens": len(items),
                }
            )

        attempt(image_path, initial_psm, False)
        attempt(processed.path, initial_psm, True)
        best = max(attempts, key=lambda value: value["quality"])

        if best["quality"] < 0.76:
            alternatives = {
                3: (4, 6),
                4: (6, 11),
                6: (4, 11),
                11: (4, 6),
            }[initial_psm]
            for psm in alternatives:
                attempt(processed.path, psm, True)
                best = max(attempts, key=lambda value: value["quality"])
                if best["quality"] >= 0.82:
                    break

        metadata_attempts = [
            {
                "psm": value["psm"],
                "preprocessed": value["preprocessed"],
                "quality": value["quality"],
                "meanConfidence": value["meanConfidence"],
                "tokens": value["tokens"],
            }
            for value in attempts
        ]
        metadata = {
            "ocrEngine": self.name,
            "ocrVersion": self.version(),
            "ocrLanguage": language,
            "psm": best["psm"],
            "ocrConfidence": best["meanConfidence"],
            "ocrQuality": best["quality"],
            "psmFallback": best["psm"] != initial_psm,
            **processed.metadata(),
            "preprocessed": best["preprocessed"],
            "rotationApplied": processed.rotation_applied if best["preprocessed"] else 0,
            "deskewAngle": round(processed.deskew_angle, 3) if best["preprocessed"] else 0,
            "detectedRotation": processed.rotation_applied,
            "detectedDeskewAngle": round(processed.deskew_angle, 3),
            "attempts": metadata_attempts,
        }

        if debug_directory:
            debug_directory.mkdir(parents=True, exist_ok=True)
            shutil.copy2(image_path, debug_directory / f"{image_path.stem}-original.png")
            shutil.copy2(processed.path, debug_directory / f"{image_path.stem}-preprocessed.png")
            (debug_directory / f"{image_path.stem}-ocr.json").write_text(
                json.dumps(
                    {
                        "metadata": metadata,
                        "text": " ".join(item.text for item in best["items"]),
                    },
                    ensure_ascii=False,
                    indent=2,
                ),
                encoding="utf-8",
            )

        return OcrPageResult(items=best["items"], metadata=metadata)
