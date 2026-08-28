from __future__ import annotations


def score_background(data: dict, issues: list[dict], detection_confidence: float, ocr_confidence: float | None) -> dict:
    fields = {
        "name": 1.0 if data.get("name") else 0.0,
        "skills": 0.95 if data.get("skillProficiencies") else 0.3,
        "tools": 0.88 if data.get("toolProficiencies") else 0.5,
        "languages": 0.88 if data.get("languages") or data.get("languageChoiceCount") else 0.5,
        "equipment": 0.92 if data.get("equipmentDescription") else 0.4,
        "features": 0.94 if data.get("features") or data.get("originFeatText") else 0.25,
        "characteristicTables": 0.94 if data.get("characteristicTables") else 0.75,
    }
    overall = sum(fields.values()) / len(fields)
    overall = overall * 0.72 + detection_confidence * 0.18 + (ocr_confidence if ocr_confidence is not None else 1.0) * 0.10
    if any(issue["severity"] == "INVALID" for issue in issues):
        overall = min(overall, 0.69)
    elif issues:
        overall = min(overall, 0.89)
    overall = round(max(0.0, min(1.0, overall)), 4)
    return {"fields": fields, "overall": overall, "level": "HIGH" if overall >= 0.9 else "MEDIUM" if overall >= 0.72 else "LOW"}
