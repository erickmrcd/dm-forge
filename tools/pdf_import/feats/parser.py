from __future__ import annotations

import re

from tools.pdf_import.anchors import FEAT_FIELD_ANCHORS, plain, starts_with_anchor


class FeatBlockParser:
    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        prerequisite_index = next((index for index, line in enumerate(lines) if starts_with_anchor(line, FEAT_FIELD_ANCHORS["prerequisite"])), -1)
        name = lines[max(0, prerequisite_index - 1)] if lines else ""
        prerequisite = None
        if prerequisite_index >= 0:
            line = lines[prerequisite_index]
            prerequisite = re.sub(r"^[^:\-]+[:\-]\s*", "", line).strip() or None
        description_start = prerequisite_index + 1 if prerequisite_index >= 0 else 1
        description = " ".join(lines[description_start:]).strip()
        normalized = plain(raw_text)
        if re.search(r"\b(?:not repeatable|no es repetible)\b", normalized):
            repeatable = False
        elif any(anchor in normalized for anchor in FEAT_FIELD_ANCHORS["repeatable"]):
            repeatable = True
        else:
            repeatable = None
        return {"name": name, "prerequisiteText": prerequisite, "repeatable": repeatable, "description": description}
