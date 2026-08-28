from __future__ import annotations


def score_magic_item(data: dict, issues: list[dict], detection_confidence: float, ocr_confidence: float | None) -> dict:
    fields = {
        "name": 1.0 if data.get("name") else 0.0,
        "category": 0.98 if data.get("category") and data.get("category") != "OTHER" else 0.55,
        "rarity": 0.98 if data.get("rarity") and data.get("rarity") != "UNKNOWN" else 0.4,
        "attunement": 0.96,
        "description": 0.94 if data.get("description") else 0.0,
    }
    overall = sum(fields.values()) / len(fields)
    overall = overall * 0.75 + detection_confidence * 0.15 + (ocr_confidence if ocr_confidence is not None else 1.0) * 0.10
    if any(issue["severity"] == "INVALID" for issue in issues):
        overall = min(overall, 0.69)
    elif issues:
        overall = min(overall, 0.89)
    overall = round(max(0.0, min(1.0, overall)), 4)
    return {"fields": fields, "overall": overall, "level": "HIGH" if overall >= 0.9 else "MEDIUM" if overall >= 0.72 else "LOW"}
