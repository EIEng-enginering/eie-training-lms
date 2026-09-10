from __future__ import annotations


CONFINEMENT_CATEGORIES = ["open", "partially confined", "confined", "highly confined"]


def confinement_score(label: str) -> int:
    lookup = {
        "open": 1,
        "partially confined": 2,
        "confined": 3,
        "highly confined": 4,
    }
    return lookup.get(label.strip().lower(), 2)

