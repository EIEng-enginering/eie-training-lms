"""Tests for consequence/applicability.py (Integrated QRA programme, Phase 2)."""
from __future__ import annotations

import unittest

from app.calculations.consequence.applicability import (
    APPLICABILITY_STATUSES,
    Applicability,
    not_applicable,
    not_implemented,
    valid,
)


class ApplicabilityTests(unittest.TestCase):
    def test_rejects_an_unknown_status(self):
        with self.assertRaises(ValueError):
            Applicability(status="SORT_OF_VALID")

    def test_accepts_each_declared_status(self):
        for status in APPLICABILITY_STATUSES:
            Applicability(status=status)  # must not raise

    def test_valid_helper(self):
        applicability = valid()
        self.assertEqual(applicability.status, "VALID")
        self.assertIsNone(applicability.reason)

    def test_not_applicable_helper_carries_the_reason(self):
        applicability = not_applicable("wrong phase")
        self.assertEqual(applicability.status, "NOT_APPLICABLE")
        self.assertEqual(applicability.reason, "wrong phase")

    def test_not_implemented_helper_carries_the_reason(self):
        applicability = not_implemented("no validated engine exists")
        self.assertEqual(applicability.status, "NOT_IMPLEMENTED")
        self.assertEqual(applicability.reason, "no validated engine exists")


if __name__ == "__main__":
    unittest.main()
