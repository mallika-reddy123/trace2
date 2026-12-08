"""Deterministic, explainable candidate ranking used by TRACE's local mode."""

from datetime import datetime, timezone
import re


def _tokens(text):
    return {word for word in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(word) > 2}


def _overlap(left, right):
    a, b = _tokens(left), _tokens(right)
    return len(a & b) / len(a | b) if a and b else 0.0


def _hours_apart(left, right):
    left_time = _parse_time(left)
    right_time = _parse_time(right)
    if left_time is None or right_time is None:
        return None
    return abs((left_time - right_time).total_seconds()) / 3600


def _parse_time(value):
    try:
        parsed = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def rank_candidate(lost, found, lost_private=None, found_private=None):
    """Return a heuristic score (not a probability) and privacy-safe evidence."""
    lost_private = lost_private or {}
    found_private = found_private or {}
    supporting, contradictory, missing = [], [], []
    score = 0.0

    category_equal = (lost.get("category") or "").casefold() == (found.get("category") or "").casefold()
    if category_equal:
        score += 22
        supporting.append({"kind": "category", "label": "Object categories agree", "weight": "strong"})
    else:
        score -= 38
        contradictory.append({"kind": "category", "label": "Object categories conflict", "severity": "hard"})

    color_overlap = _overlap(lost.get("color", ""), found.get("color", ""))
    if color_overlap:
        score += 12 * color_overlap
        supporting.append({"kind": "visual", "label": "Color description is compatible", "weight": "moderate"})
    elif lost.get("color") and found.get("color"):
        score -= 5
        contradictory.append({"kind": "visual", "label": "Color descriptions differ", "severity": "soft"})
    else:
        missing.append({"kind": "visual", "label": "Color evidence is incomplete"})

    description_overlap = _overlap(lost.get("description", ""), found.get("description", ""))
    score += 24 * description_overlap
    if description_overlap >= 0.08:
        supporting.append({"kind": "description", "label": "Descriptions share specific terms", "weight": "moderate"})
    elif not lost.get("description") or not found.get("description"):
        missing.append({"kind": "description", "label": "Description evidence is incomplete"})

    location_overlap = _overlap(lost.get("location", ""), found.get("location", ""))
    if location_overlap:
        score += 13
        supporting.append({"kind": "location", "label": "Locations are compatible", "weight": "moderate"})
    elif lost.get("location") and found.get("location"):
        score += 3
        missing.append({"kind": "location", "label": "Locations are nearby but not identical"})
    else:
        missing.append({"kind": "location", "label": "Location evidence is incomplete"})

    lost_time = _parse_time(lost.get("occurredAt"))
    found_time = _parse_time(found.get("occurredAt"))
    gap = _hours_apart(lost.get("occurredAt"), found.get("occurredAt"))
    if gap is not None:
        if lost_time and found_time and lost_time > found_time:
            score -= 40
            contradictory.append({"kind": "time", "label": "Lost report is dated after the item was found", "severity": "hard"})
        elif gap <= 168:
            score += 12 * max(0.25, 1 - gap / 240)
            supporting.append({"kind": "time", "label": "Reported times are compatible", "weight": "moderate"})
        elif gap > 720:
            score -= 18
            contradictory.append({"kind": "time", "label": "Reported times are far apart", "severity": "soft"})
        else:
            missing.append({"kind": "time", "label": "Timing needs human review"})
    else:
        missing.append({"kind": "time", "label": "Timestamp evidence is incomplete"})

    lost_clue = (lost_private.get("distinctive") or "").strip()
    found_clue = (found_private.get("distinctive") or "").strip()
    if lost_clue and found_clue:
        clue_similarity = _overlap(lost_clue, found_clue)
        if clue_similarity >= 0.25:
            score += 27
            supporting.append({"kind": "distinctive", "label": "Protected identifying detail agrees", "weight": "strong"})
        else:
            score -= 42
            contradictory.append({"kind": "distinctive", "label": "A protected identifying detail conflicts", "severity": "strong"})
    else:
        missing.append({"kind": "distinctive", "label": "No comparable protected detail"})

    # Hard contradictions cannot be promoted to a claimable candidate.
    bounded = max(0, min(100, round(score)))
    if any(item["severity"] == "hard" for item in contradictory):
        bounded = min(bounded, 47)
    return {
        "score": bounded,
        "status": "review" if bounded >= 48 and not any(item["severity"] == "hard" for item in contradictory) else "low",
        "supporting": supporting,
        "contradictory": contradictory,
        "missing": missing,
        "nextStep": "Ask the claimant to verify a private ownership detail." if bounded >= 48 else "Insufficient evidence — human review required.",
    }


def baseline_rank(lost, found):
    """Keyword/category/time/location baseline, intentionally no private clues."""
    score = 0.0
    if (lost.get("category") or "").casefold() == (found.get("category") or "").casefold():
        score += 35
    score += 35 * _overlap(lost.get("description", ""), found.get("description", ""))
    if _overlap(lost.get("location", ""), found.get("location", "")):
        score += 15
    gap = _hours_apart(lost.get("occurredAt"), found.get("occurredAt"))
    if gap is not None and gap <= 168:
        score += 15 * max(0.25, 1 - gap / 240)
    return max(0, min(100, round(score)))