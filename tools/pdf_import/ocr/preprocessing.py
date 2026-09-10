from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True, slots=True)
class PreprocessedImage:
    path: Path
    rotation_applied: int
    deskew_angle: float
    layout_hint: str

    def metadata(self) -> dict:
        return {
            "preprocessed": True,
            "rotationApplied": self.rotation_applied,
            "deskewAngle": round(self.deskew_angle, 3),
            "layoutHint": self.layout_hint,
        }


class ImagePreprocessor:
    """Conservative scan cleanup kept separate from OCR and statblock parsing."""

    @staticmethod
    def dependency_versions() -> dict[str, str]:
        try:
            import cv2
            from PIL import __version__ as pillow_version
        except ImportError as error:
            raise RuntimeError(
                "Image preprocessing dependencies are missing. Run: "
                "python -m pip install -r tools/pdf_import/requirements.txt"
            ) from error
        return {"pillow": pillow_version, "opencv": cv2.__version__}

    @staticmethod
    def _orientation(image) -> int:
        try:
            import pytesseract

            output = pytesseract.image_to_osd(
                image,
                lang="osd",
                config="--psm 0",
                output_type=pytesseract.Output.DICT,
            )
            rotation = int(output.get("rotate", 0)) % 360
            return rotation if rotation in (0, 90, 180, 270) else 0
        except Exception:
            # OSD legitimately declines sparse pages. Leaving the page unchanged is safer
            # than guessing an orientation from too little evidence.
            return 0

    @staticmethod
    def _deskew(gray) -> tuple[object, float]:
        import cv2
        import numpy as np

        blurred = cv2.GaussianBlur(gray, (3, 3), 0)
        binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
        coordinates = np.column_stack(np.where(binary > 0))
        if len(coordinates) < 80:
            return gray, 0.0
        angle = float(cv2.minAreaRect(coordinates)[-1])
        if angle > 45:
            angle -= 90
        if abs(angle) < 0.25 or abs(angle) > 8:
            return gray, 0.0
        height, width = gray.shape[:2]
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1.0)
        corrected = cv2.warpAffine(
            gray,
            matrix,
            (width, height),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=255,
        )
        return corrected, angle

    @staticmethod
    def _layout_hint(gray) -> str:
        import cv2
        import numpy as np

        sample = cv2.resize(gray, (min(gray.shape[1], 1000), min(gray.shape[0], 1400)))
        foreground = cv2.threshold(sample, 0, 1, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
        density = float(foreground.mean())
        if density < 0.008:
            return "SPARSE"
        projection = foreground.sum(axis=0)
        active = projection > max(2, foreground.shape[0] * 0.008)
        middle_start = int(len(active) * 0.42)
        middle_end = int(len(active) * 0.58)
        middle_density = float(np.mean(active[middle_start:middle_end])) if middle_end > middle_start else 1
        if middle_density < 0.22:
            return "MULTI_COLUMN"
        if density > 0.16:
            return "DENSE_BLOCK"
        return "SINGLE_COLUMN"

    def preprocess(self, image_path: Path) -> PreprocessedImage:
        try:
            import cv2
            import numpy as np
            from PIL import Image, ImageOps
        except ImportError as error:
            raise RuntimeError(
                "Image preprocessing dependencies are missing. Run: "
                "python -m pip install -r tools/pdf_import/requirements.txt"
            ) from error

        output_path = image_path.with_name(f"{image_path.stem}-preprocessed.png")
        with Image.open(image_path) as source:
            oriented = ImageOps.exif_transpose(source).convert("RGB")
            rotation = self._orientation(oriented)
            if rotation:
                oriented = oriented.rotate(-rotation, expand=True, fillcolor="white")
            rgb = np.array(oriented)

        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        corrected, deskew_angle = self._deskew(gray)
        normalized = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(corrected)
        normalized = cv2.medianBlur(normalized, 3)

        # Binarize only when the page has weak contrast; normal scans retain antialiasing.
        low, high = np.percentile(normalized, (10, 90))
        if high - low < 105:
            normalized = cv2.adaptiveThreshold(
                normalized,
                255,
                cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                cv2.THRESH_BINARY,
                31,
                12,
            )
        if normalized.shape[1] < 1500:
            scale = min(2.0, 1500 / normalized.shape[1])
            normalized = cv2.resize(
                normalized,
                None,
                fx=scale,
                fy=scale,
                interpolation=cv2.INTER_CUBIC,
            )
        cv2.imwrite(str(output_path), normalized)
        return PreprocessedImage(
            path=output_path,
            rotation_applied=rotation,
            deskew_angle=deskew_angle,
            layout_hint=self._layout_hint(normalized),
        )


def parse_osd_rotation(value: str) -> int:
    """Small pure helper used by fixtures and diagnostics."""

    match = re.search(r"Rotate:\s*(0|90|180|270)", value)
    return int(match.group(1)) if match else 0
