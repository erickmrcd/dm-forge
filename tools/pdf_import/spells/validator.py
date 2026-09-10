from __future__ import annotations


SCHOOLS = {
    "ABJURATION", "CONJURATION", "DIVINATION", "ENCHANTMENT",
    "EVOCATION", "ILLUSION", "NECROMANCY", "TRANSMUTATION",
}


def validate_spell(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if not data.get("name"):
        add("ERROR", "name", "ENTITY_NAME_MISSING", "Spell name is required.")
    level = data.get("level")
    if not isinstance(level, int) or not 0 <= level <= 9:
        add("ERROR", "level", "SPELL_LEVEL_INVALID", "Spell level must be between 0 and 9.")
    if data.get("school") not in SCHOOLS:
        add("ERROR", "school", "SPELL_SCHOOL_MISSING", "Spell school was not recognized.")
    for field in ("castingTime", "range", "duration", "description"):
        if not data.get(field):
            add("ERROR", field, "SPELL_FIELD_MISSING", f"{field} is required.")
    if not any(data.get(field) for field in ("verbal", "somatic", "material")):
        add("ERROR", "components", "SPELL_COMPONENTS_MISSING", "No V, S, or M component was recognized.")
    if data.get("material") and not data.get("materialDescription"):
        add("WARNING", "materialDescription", "MATERIAL_TEXT_MISSING", "Material component text was not found.")
    return issues

