from __future__ import annotations

import re
import unicodedata

from tools.pdf_import.validation import ValidationIssue, validation_issue


def _normalized_name(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    normalized = "".join(character for character in normalized if not unicodedata.combining(character))
    return re.sub(r"[^a-z0-9]+", " ", normalized.lower()).strip()


def _subclass_progression_placeholder(value: str) -> bool:
    return bool(
        re.search(
            r"\b(?:subclass|archetype|path|circle|tradition|domain|oath|"
            r"subclase|arquetipo|senda|circulo|tradicion|dominio|juramento)\b",
            value,
        )
        and re.search(r"\b(?:feature|trait|rasgo)\b", value)
    )


def _progression_feature_references_description(value: str, described: set[str]) -> bool:
    match = re.match(r"^(?:mejoras? de|improvements? to|improved)\s+(.+)$", value)
    if not match:
        return False
    base_name = match.group(1).strip()
    return len(base_name) >= 5 and any(base_name in feature for feature in described)


def validate_character_option(data: dict) -> list[ValidationIssue]:
    issues: list[ValidationIssue] = []

    def add(severity: str, field: str, code: str, message: str, page: int | None = None) -> None:
        issues.append(
            validation_issue(  # type: ignore[arg-type]
                severity,
                code,
                message,
                field=field,
                page=page,
            )
        )

    def validate_feature(feature: dict, field: str) -> None:
        if feature.get("excluded"):
            return
        if not str(feature.get("name") or "").strip():
            add("ERROR", f"{field}.name", "ENTITY_NAME_MISSING", "Feature name is required.")
        if not str(feature.get("description") or "").strip():
            add(
                "ERROR",
                f"{field}.description",
                "CLASS_FEATURE_DESCRIPTION_MISSING",
                f"Feature {feature.get('name') or '(unnamed)'} has no description.",
                feature.get("pageStart"),
            )
        level = feature.get("level")
        if not isinstance(level, int):
            add(
                "ERROR",
                f"{field}.level",
                "CLASS_FEATURE_LEVEL_MISSING",
                f"Feature {feature.get('name') or '(unnamed)'} needs a level or explicit exclusion.",
                feature.get("pageStart"),
            )
        elif not 1 <= level <= 20:
            add(
                "ERROR",
                f"{field}.level",
                "CLASS_FEATURE_LEVEL_INVALID",
                f"Feature {feature.get('name') or '(unnamed)'} has a level outside 1-20; it was not changed.",
                feature.get("pageStart"),
            )

    if data.get("candidateKind") == "SUBCLASS":
        subclass = data.get("subclass") or {}
        if not str(subclass.get("name") or "").strip():
            add("ERROR", "subclass.name", "ENTITY_NAME_MISSING", "Subclass name is required.")
        if not data.get("parentClassName"):
            add(
                "WARNING",
                "parentClassName",
                "SUBCLASS_PARENT_UNRESOLVED",
                "Parent class was not detected; select it during review.",
            )
        if not subclass.get("features"):
            add(
                "WARNING",
                "subclass.features",
                "SUBCLASS_FEATURES_NOT_DETECTED",
                "No subclass features were detected.",
            )
        for index, feature in enumerate(subclass.get("features") or []):
            validate_feature(feature, f"subclass.features.{index}")
            page_start = feature.get("pageStart")
            page_end = feature.get("pageEnd") or page_start
            if (
                isinstance(page_start, int)
                and (
                    page_start < subclass.get("pageStart", page_start)
                    or page_end > subclass.get("pageEnd", page_end)
                )
            ):
                add(
                    "ERROR",
                    f"subclass.features.{index}",
                    "SUBCLASS_FEATURE_OUTSIDE_BOUNDARY",
                    f"Feature {feature.get('name') or '(unnamed)'} falls outside its subclass range.",
                    page_start,
                )
        return issues

    if not str(data.get("name") or "").strip():
        add("ERROR", "name", "ENTITY_NAME_MISSING", "Class name is required.")
    if data.get("hitDie") not in (6, 8, 10, 12):
        add("ERROR", "hitDie", "CLASS_HIT_DIE_INVALID", "Hit die must be d6, d8, d10, or d12.")

    progression = data.get("progression") or []
    levels = [row.get("level") for row in progression if isinstance(row.get("level"), int)]
    duplicates = sorted({level for level in levels if levels.count(level) > 1})
    if duplicates:
        add(
            "ERROR",
            "progression",
            "CLASS_PROGRESSION_DUPLICATE_LEVEL",
            f"Progression contains duplicate level rows: {', '.join(map(str, duplicates))}.",
        )
    if any(not 1 <= level <= 20 for level in levels):
        add(
            "ERROR",
            "progression",
            "CLASS_PROGRESSION_LEVEL_INVALID",
            "Progression levels must be between 1 and 20.",
        )
    if not levels:
        add(
            "WARNING",
            "progression",
            "CLASS_PROGRESSION_NOT_DETECTED",
            "No class progression rows were detected; this may be a partial class document.",
        )
    elif 20 in levels or len(levels) >= 15:
        missing = [level for level in range(1, 21) if level not in levels]
        if missing:
            add(
                "ERROR",
                "progression",
                "CLASS_PROGRESSION_INCOMPLETE",
                f"The detected full progression is missing levels: {', '.join(map(str, missing))}.",
            )
    if any(level < levels[index - 1] for index, level in enumerate(levels) if index):
        add(
            "INFO",
            "progression",
            "CLASS_PROGRESSION_REORDERED",
            "Progression rows will be stored in level order.",
        )

    progression_features: dict[str, list[int]] = {}
    display_names: dict[str, str] = {}
    for row in progression:
        level = row.get("level")
        for name in row.get("featureNames") or []:
            normalized = _normalized_name(str(name))
            if not normalized or normalized == "none":
                continue
            display_names.setdefault(normalized, str(name))
            progression_features.setdefault(normalized, []).append(level)

    class_features = [feature for feature in data.get("features") or [] if not feature.get("excluded")]
    described = {_normalized_name(str(feature.get("name") or "")) for feature in class_features}
    for normalized, feature_levels in progression_features.items():
        if (
            normalized not in described
            and not _subclass_progression_placeholder(normalized)
            and not _progression_feature_references_description(normalized, described)
        ):
            add(
                "WARNING",
                f"progression.level.{feature_levels[0]}",
                "PROGRESSION_FEATURE_NOT_FOUND",
                f"Progression feature {display_names[normalized]} has no detected description.",
            )

    for index, feature in enumerate(data.get("features") or []):
        validate_feature(feature, f"features.{index}")
        if feature.get("excluded"):
            continue
        normalized = _normalized_name(str(feature.get("name") or ""))
        progression_levels = progression_features.get(normalized, [])
        if not progression_levels:
            add(
                "WARNING",
                f"features.{index}",
                "CLASS_FEATURE_NOT_IN_PROGRESSION",
                f"Feature {feature.get('name') or '(unnamed)'} does not appear in progression.",
                feature.get("pageStart"),
            )
        elif isinstance(feature.get("level"), int) and feature["level"] not in progression_levels:
            add(
                "ERROR",
                f"features.{index}.level",
                "FEATURE_LEVEL_CONFLICT",
                f"Feature {feature.get('name')} is level {feature['level']}, but progression places it at {'/'.join(map(str, progression_levels))}.",
                feature.get("pageStart"),
            )

    for subclass_index, subclass in enumerate(data.get("subclasses") or []):
        if subclass.get("excluded"):
            continue
        if not str(subclass.get("name") or "").strip():
            add(
                "ERROR",
                f"subclasses.{subclass_index}.name",
                "ENTITY_NAME_MISSING",
                "Subclass name is required or the subclass must be explicitly excluded.",
            )
        for feature_index, feature in enumerate(subclass.get("features") or []):
            field = f"subclasses.{subclass_index}.features.{feature_index}"
            validate_feature(feature, field)
            page_start = feature.get("pageStart")
            page_end = feature.get("pageEnd") or page_start
            if (
                not feature.get("excluded")
                and isinstance(page_start, int)
                and (
                    page_start < subclass.get("pageStart", page_start)
                    or page_end > subclass.get("pageEnd", page_end)
                )
            ):
                add(
                    "ERROR",
                    field,
                    "SUBCLASS_FEATURE_OUTSIDE_BOUNDARY",
                    f"Feature {feature.get('name') or '(unnamed)'} falls outside {subclass.get('name') or 'its subclass'} range.",
                    page_start,
                )
    return issues
