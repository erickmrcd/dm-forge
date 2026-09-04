from __future__ import annotations


def validate_background(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if not data.get("name"):
        add("ERROR", "name", "ENTITY_NAME_MISSING", "Background name is required.")
    if not data.get("skillProficiencies"):
        add("WARNING", "skillProficiencies", "SKILLS_NOT_DETECTED", "Skill proficiencies were not detected.")
    if not data.get("features") and not data.get("originFeatText"):
        add("WARNING", "features", "FEATURE_NOT_DETECTED", "Neither a Background feature nor an Origin Feat was detected.")
    for table in data.get("characteristicTables", []):
        if not table.get("entries"):
            add("WARNING", "characteristicTables", "EMPTY_TABLE", f"{table.get('title') or 'Characteristic table'} has no parsed entries.")
    return issues
