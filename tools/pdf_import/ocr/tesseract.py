from __future__ import annotations

from pathlib import Path

from tools.pdf_import.contracts import DocumentTextItem
from tools.pdf_import.ocr.base import OcrEngine, OcrLanguageError, OcrUnavailableError


LANGUAGE_MAP = {
    "AUTO": None,
    "ENGLISH": "eng",
    "SPANISH": "spa",
    "ENGLISH_SPANISH": "eng+spa",
}


class TesseractOcrEngine(OcrEngine):
    name = "Tesseract"

    @staticmethod
    def _module():
        try:
            import pytesseract
        except ImportError as error:
            raise OcrUnavailableError(
                "OCR is unavailable because the Python package pytesseract is not installed."
            ) from error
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
                "Native-text PDFs can still be processed."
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
            )
        return selected

    def analyze_page(
        self,
        image_path: Path,
        requested_language: str,
        page_width: float,
        page_height: float,
        timeout_seconds: int,
    ) -> list[DocumentTextItem]:
        pytesseract = self._module()
        try:
            from PIL import Image
        except ImportError as error:
            raise OcrUnavailableError(
                "OCR is unavailable because the Python package Pillow is not installed."
            ) from error

        language = self.resolve_language(requested_language)
        try:
            with Image.open(image_path) as image:
                data = pytesseract.image_to_data(
                    image,
                    lang=language,
                    config="--psm 3",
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
                    line=int(data.get("line_num", [0])[index]),
                )
            )
        return items
