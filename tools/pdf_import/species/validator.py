from __future__ import annotations


def validate_species(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if data.get("candidateKind") == "VARIANT":
        variant = data.get("variant") or {}
        if not variant.get("name"):
            add("ERROR", "variant.name", "ENTITY_NAME_MISSING", "Variant name is required.")
        if not data.get("parentSpeciesName"):
            add("WARNING", "parentSpeciesName", "PARENT_NOT_DETECTED", "Parent Species was not detected; select it during review.")
        if not variant.get("traits"):
            add("WARNING", "variant.traits", "NO_TRAITS", "No Variant traits were detected.")
        return issues
    if not data.get("name"):
        add("ERROR", "name", "ENTITY_NAME_MISSING", "Species name is required.")
    if not data.get("traits"):
        add("ERROR", "traits", "SPECIES_TRAITS_MISSING", "No Species traits were detected.")
    if not data.get("size") and not data.get("sizeOptions"):
        add("WARNING", "size", "SIZE_NOT_DETECTED", "Size was not detected.")
    if not data.get("speed"):
        add("WARNING", "speed", "SPEED_NOT_DETECTED", "Speed was not detected.")
    return issues
