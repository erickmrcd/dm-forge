from __future__ import annotations


def validate_feat(data: dict) -> list[dict]:
    issues: list[dict] = []
    if not data.get("name"):
        issues.append({"severity": "INVALID", "field": "name", "code": "REQUIRED", "message": "Feat name is required."})
    if not data.get("description"):
        issues.append({"severity": "INVALID", "field": "description", "code": "REQUIRED", "message": "Feat description is required."})
    return issues
