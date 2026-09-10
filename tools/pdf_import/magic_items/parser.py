from __future__ import annotations

import re

from tools.pdf_import.anchors import ATTUNEMENT_ANCHORS, MAGIC_ITEM_CATEGORIES, MAGIC_ITEM_RARITIES, plain


class MagicItemBlockParser:
    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        header_index = next(
            (
                index
                for index, line in enumerate(lines)
                if any(label in plain(line) for label in MAGIC_ITEM_CATEGORIES)
                and any(label in plain(line) for label in MAGIC_ITEM_RARITIES)
            ),
            1 if len(lines) > 1 else 0,
        )
        header = lines[header_index] if lines else ""
        normalized = plain(header)
        category = next((value for label, value in MAGIC_ITEM_CATEGORIES.items() if label in normalized), "OTHER")
        rarity = next((value for label, value in sorted(MAGIC_ITEM_RARITIES.items(), key=lambda item: -len(item[0])) if label in normalized), "UNKNOWN")
        attunement_anchor = next((anchor for anchor in ATTUNEMENT_ANCHORS if anchor in normalized), None)
        requires_attunement = attunement_anchor is not None
        requirements = None
        if attunement_anchor:
            tail = normalized.split(attunement_anchor, 1)[1].strip(" )(-:,.")
            # Preserve source spelling by locating the parenthetical when possible.
            parenthetical = re.search(r"\(([^)]+)\)", header)
            source_tail = parenthetical.group(1) if parenthetical else tail
            source_tail = re.sub(
                r"^(?:requires? attunement|requiere (?:vinculacion|sintonizacion|armonizacion))\s*",
                "",
                source_tail,
                flags=re.IGNORECASE,
            ).strip(" :-")
            requirements = source_tail or None
        description = " ".join(lines[header_index + 1 :]).strip()
        return {
            "name": lines[max(0, header_index - 1)] if lines else "",
            "category": category,
            "rarity": rarity,
            "requiresAttunement": requires_attunement,
            "attunementRequirements": requirements,
            "description": description,
        }

