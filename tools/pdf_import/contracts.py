from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal


ExtractionMethod = Literal["NATIVE", "OCR"]


@dataclass(slots=True)
class DocumentTextItem:
    text: str
    x: float
    y: float
    width: float
    height: float
    confidence: float | None = None
    block: int | None = None
    line: int | None = None

    def to_dict(self) -> dict:
        return {key: value for key, value in asdict(self).items() if value is not None}


@dataclass(slots=True)
class DocumentPageLayout:
    page_number: int
    width: float
    height: float
    extraction_method: ExtractionMethod
    items: list[DocumentTextItem]
    error: str | None = None
    regions: list[dict] = field(default_factory=list)
    extraction_metadata: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        value = {
            "pageNumber": self.page_number,
            "width": round(self.width, 3),
            "height": round(self.height, 3),
            "extractionMethod": self.extraction_method,
            "items": [item.to_dict() for item in self.items],
            "regions": self.regions,
            "extractionMetadata": self.extraction_metadata,
        }
        if self.error:
            value["error"] = self.error
        return value


@dataclass(slots=True)
class OcrPageResult:
    items: list[DocumentTextItem]
    metadata: dict = field(default_factory=dict)
