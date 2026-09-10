from __future__ import annotations

import re
import unicodedata
from copy import deepcopy


TOKEN_TRANSLATION = str.maketrans(
    {
        "\u00ad": "",  # soft hyphen
        "\u00a0": " ",  # non-breaking space
        "\u2007": " ",  # figure space
        "\u202f": " ",  # narrow non-breaking space
        "\ufeff": "",
        "\u2010": "-",
        "\u2011": "-",
        "\u2012": "-",
        "\u2013": "-",
        "\u2014": "-",
        "\u2015": "-",
        "\u2212": "-",
    }
)


def normalize_token(value: str) -> str:
    """Return parser text without mutating the source/provenance text."""

    normalized = unicodedata.normalize("NFKC", value).translate(TOKEN_TRANSLATION)
    normalized = re.sub(r"\b(\d+)\s+d\s*(\d+)\b", r"\1d\2", normalized, flags=re.IGNORECASE)
    return re.sub(r"[\t \v\f]+", " ", normalized)


def _is_conservative_wrap(
    current: dict,
    following: dict,
    bounds: tuple[float, float],
) -> bool:
    current_text = current.get("text", "").rstrip()
    following_text = following.get("text", "").lstrip()
    if not re.search(r"[A-Za-zÀ-ÖØ-öø-ÿ]-$", current_text):
        return False
    if not following_text or not following_text[0].islower():
        return False
    if current.get("pageNumber") != following.get("pageNumber"):
        return False
    if current.get("regionRole") != following.get("regionRole"):
        return False
    current_y = float(current.get("y", 0))
    following_y = float(following.get("y", 0))
    height = max(float(current.get("height", 0)), float(following.get("height", 0)), 1.0)
    if following_y <= current_y or following_y - current_y > height * 2.6:
        return False

    left, right = bounds
    width = max(1.0, right - left)
    edge_tolerance = max(12.0, width * 0.04)
    current_right = float(current.get("x", 0)) + float(current.get("width", 0))
    return current_right >= right - edge_tolerance and float(following.get("x", 0)) <= left + edge_tolerance


def candidate_for_parsing(candidate: dict) -> dict:
    """Build a normalized parser-only view while retaining the original candidate."""

    normalized = deepcopy(candidate)
    fragments = normalized.get("sourceFragments", [])
    for fragment in fragments:
        fragment["text"] = normalize_token(str(fragment.get("text", "")))
        for item in fragment.get("items", []):
            item["text"] = normalize_token(str(item.get("text", "")))

    bounds_by_region: dict[tuple[object, object], tuple[float, float]] = {}
    for fragment in fragments:
        key = (fragment.get("pageNumber"), fragment.get("regionRole"))
        x = float(fragment.get("x", 0))
        right = x + float(fragment.get("width", 0))
        previous = bounds_by_region.get(key)
        bounds_by_region[key] = (
            min(previous[0], x) if previous else x,
            max(previous[1], right) if previous else right,
        )

    for index in range(len(fragments) - 1):
        current = fragments[index]
        following = fragments[index + 1]
        key = (current.get("pageNumber"), current.get("regionRole"))
        if _is_conservative_wrap(current, following, bounds_by_region.get(key, (0.0, 0.0))):
            current["text"] = current["text"].rstrip()[:-1] + following["text"].lstrip()
            following["text"] = ""

    normalized["rawText"] = "\n".join(
        fragment["text"] for fragment in fragments if fragment.get("text", "").strip()
    ) or normalize_token(str(candidate.get("rawText", "")))
    return normalized
