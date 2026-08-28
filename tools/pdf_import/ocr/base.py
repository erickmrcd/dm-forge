from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path

from tools.pdf_import.contracts import OcrPageResult


class OcrUnavailableError(RuntimeError):
    """Raised when the configured local OCR executable cannot be used."""


class OcrLanguageError(RuntimeError):
    """Raised when a requested Tesseract language pack is missing."""


class OcrEngine(ABC):
    name = "unknown"

    @abstractmethod
    def availability(self) -> tuple[bool, str | None]:
        raise NotImplementedError

    @abstractmethod
    def version(self) -> str | None:
        raise NotImplementedError

    @abstractmethod
    def installed_languages(self) -> list[str]:
        raise NotImplementedError

    @abstractmethod
    def resolve_language(self, requested: str) -> str:
        raise NotImplementedError

    @abstractmethod
    def analyze_page(
        self,
        image_path: Path,
        requested_language: str,
        page_width: float,
        page_height: float,
        timeout_seconds: int,
        debug_directory: Path | None = None,
    ) -> OcrPageResult:
        raise NotImplementedError
