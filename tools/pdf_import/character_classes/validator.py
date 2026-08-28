from __future__ import annotations


def validate_character_option(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if data.get("candidateKind") == "SUBCLASS":
        subclass = data.get("subclass") or {}
        if not subclass.get("name"):
            add("INVALID", "subclass.name", "REQUIRED", "Subclass name is required.")
        if not data.get("parentClassName"):
            add("WARNING", "parentClassName", "PARENT_NOT_DETECTED", "Parent class was not detected; select it during review.")
        if not subclass.get("features"):
            add("WARNING", "subclass.features", "NO_FEATURES", "No subclass features were detected.")
        return issues

    if not data.get("name"):
        add("INVALID", "name", "REQUIRED", "Class name is required.")
    if data.get("hitDie") not in (6, 8, 10, 12):
        add("INVALID", "hitDie", "INVALID_HIT_DIE", "Hit die must be d6, d8, d10, or d12.")
    progression = data.get("progression") or []
    levels = [row.get("level") for row in progression if isinstance(row.get("level"), int)]
    if not levels:
        add("WARNING", "progression", "TABLE_NOT_FOUND", "No class progression rows were detected.")
    elif levels != sorted(levels) or len(levels) != len(set(levels)):
        add("INVALID", "progression", "LEVEL_ORDER", "Progression levels must be unique and increasing.")
    elif any(not 1 <= level <= 20 for level in levels):
        add("INVALID", "progression", "LEVEL_RANGE", "Progression levels must be between 1 and 20.")
    elif len(levels) > 1:
        missing = sorted(set(range(levels[0], levels[-1] + 1)) - set(levels))
        if missing:
            add("WARNING", "progression", "MISSING_LEVELS", f"Progression may be missing levels: {', '.join(map(str, missing))}.")
    for feature in [*data.get("features", []), *(feature for subclass in data.get("subclasses", []) for feature in subclass.get("features", []))]:
        level = feature.get("level")
        if not isinstance(level, int) or not 1 <= level <= 20:
            add("WARNING", "features.level", "UNKNOWN_LEVEL", f"Feature {feature.get('name') or '(unnamed)'} needs a valid level.")
    return issues
