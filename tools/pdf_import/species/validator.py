from __future__ import annotations


def validate_species(data: dict) -> list[dict]:
    issues: list[dict] = []

    def add(severity: str, field: str, code: str, message: str) -> None:
        issues.append({"severity": severity, "field": field, "code": code, "message": message})

    if data.get("candidateKind") == "VARIANT":
        variant = data.get("variant") or {}
        if not variant.get("name"):
            add("INVALID", "variant.name", "REQUIRED", "Variant name is required.")
        if not data.get("parentSpeciesName"):
            add("WARNING", "parentSpeciesName", "PARENT_NOT_DETECTED", "Parent Species was not detected; select it during review.")
        if not variant.get("traits"):
            add("WARNING", "variant.traits", "NO_TRAITS", "No Variant traits were detected.")
        return issues
    if not data.get("name"):
        add("INVALID", "name", "REQUIRED", "Species name is required.")
    if not data.get("traits"):
        add("WARNING", "traits", "NO_TRAITS", "No Species traits were detected.")
    if not data.get("size") and not data.get("sizeOptions"):
        add("WARNING", "size", "SIZE_NOT_DETECTED", "Size was not detected.")
    if not data.get("speed"):
        add("WARNING", "speed", "SPEED_NOT_DETECTED", "Speed was not detected.")
    return issues
