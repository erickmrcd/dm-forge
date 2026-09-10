from __future__ import annotations


def validate_feat(data: dict) -> list[dict]:
    issues: list[dict] = []
    if not data.get("name"):
        issues.append({"severity": "ERROR", "field": "name", "code": "ENTITY_NAME_MISSING", "message": "Feat name is required."})
    if not data.get("description"):
        issues.append({"severity": "ERROR", "field": "description", "code": "FEAT_DESCRIPTION_MISSING", "message": "Feat description is required."})
    return issues
