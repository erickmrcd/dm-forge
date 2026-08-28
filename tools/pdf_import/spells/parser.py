from __future__ import annotations

import re

from tools.pdf_import.anchors import SPELL_FIELD_ANCHORS, SPELL_SCHOOLS, plain, starts_with_anchor


def _value(line: str, anchors: tuple[str, ...]) -> str:
    normalized = plain(line).strip()
    for anchor in anchors:
        if normalized.startswith(anchor):
            colon = line.find(":")
            if colon >= 0:
                return line[colon + 1 :].strip()
            return line[len(line) - len(normalized) + len(anchor) :].lstrip(" :-")
    return ""


class SpellBlockParser:
    def _level_school(self, descriptor: str) -> tuple[int | None, str | None]:
        value = plain(descriptor)
        level = 0 if re.search(r"\b(cantrip|truco)\b", value) else None
        if level is None:
            match = re.search(r"\b([0-9])(?:st|nd|rd|th)?\s*[- ]?level\b|\bnivel\s*([0-9])\b|\b([0-9])\.?(?:er|o)?\s*nivel\b", value)
            if match:
                level = int(next(group for group in match.groups() if group is not None))
        school = next((school for label, school in SPELL_SCHOOLS.items() if re.search(rf"\b{re.escape(label)}\b", value)), None)
        return level, school

    def parse(self, raw_text: str) -> dict:
        lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
        descriptor_index = 1 if len(lines) > 1 else 0
        level, school = self._level_school(lines[descriptor_index] if lines else "")
        if (level is None or school is None) and len(lines) > 2:
            for index in range(min(4, len(lines))):
                candidate_level, candidate_school = self._level_school(lines[index])
                if candidate_level is not None and candidate_school is not None:
                    descriptor_index, level, school = index, candidate_level, candidate_school
                    break
        name = lines[max(0, descriptor_index - 1)] if lines else ""

        field_indices: dict[str, int] = {}
        values: dict[str, str] = {}
        for field in ("castingTime", "range", "components", "duration"):
            index = next((i for i, line in enumerate(lines) if starts_with_anchor(line, SPELL_FIELD_ANCHORS[field])), -1)
            field_indices[field] = index
            values[field] = _value(lines[index], SPELL_FIELD_ANCHORS[field]) if index >= 0 else ""

        components = values["components"]
        component_head = components.split("(", 1)[0]
        tokens = {token.strip().upper().rstrip(".") for token in re.split(r"[,;/]", component_head)}
        material_match = re.search(r"\((.+)\)", components)
        material_description = material_match.group(1).strip() if material_match else None

        duration = values["duration"]
        duration_plain = plain(duration)
        concentration = bool(re.search(r"\b(concentration|concentracion|concentrarse)\b", duration_plain))
        descriptor = plain(lines[descriptor_index]) if lines else ""
        ritual = bool(re.search(r"\britual\b", descriptor))

        description_start = field_indices["duration"] + 1 if field_indices["duration"] >= 0 else descriptor_index + 1
        higher_index = next((i for i, line in enumerate(lines) if starts_with_anchor(line, SPELL_FIELD_ANCHORS["higherLevels"])), -1)
        classes_index = next((i for i, line in enumerate(lines) if starts_with_anchor(line, SPELL_FIELD_ANCHORS["classes"])), -1)
        section_ends = [index for index in (higher_index, classes_index) if index >= description_start]
        description_end = min(section_ends) if section_ends else len(lines)
        description = " ".join(lines[description_start:description_end]).strip()

        higher_end = classes_index if classes_index > higher_index >= 0 else len(lines)
        higher_levels = None
        if higher_index >= 0:
            heading_value = _value(lines[higher_index], SPELL_FIELD_ANCHORS["higherLevels"])
            higher_levels = " ".join([heading_value, *lines[higher_index + 1 : higher_end]]).strip() or None
        class_names: list[str] = []
        if classes_index >= 0:
            class_text = _value(lines[classes_index], SPELL_FIELD_ANCHORS["classes"])
            class_names = [part.strip() for part in re.split(r"[,;/]", class_text) if part.strip()]

        return {
            "name": name,
            "level": level,
            "school": school,
            "castingTime": values["castingTime"],
            "range": values["range"],
            "verbal": "V" in tokens,
            "somatic": "S" in tokens,
            "material": "M" in tokens,
            "materialDescription": material_description,
            "componentSourceText": components or None,
            "duration": duration,
            "concentration": concentration,
            "ritual": ritual,
            "description": description,
            "higherLevels": higher_levels,
            "classNames": class_names,
        }

