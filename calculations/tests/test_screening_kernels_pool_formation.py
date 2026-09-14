"""Tests for consequence/screening_kernels.py::estimate_pool_formation() --
docs/consequence/POOL_FORMATION_MODEL_SCOPE.md, Decisions 1-2. A fixed-
depth mass-balance model, not a spreading-dynamics model: pool_area_m2 =
released_mass_kg / (density_kg_m3 * depth_m), where depth_m is either
capped by a bund's wall height (bunded mode) or a caller-supplied assumed
spreading depth with no built-in default (unconfined mode).
"""
from __future__ import annotations

import unittest

from app.calculations.consequence.screening_kernels import estimate_pool_formation


class BundedModeTests(unittest.TestCase):
    def test_pool_area_is_the_bund_footprint_when_mass_fits_under_the_wall_height(self):
        result = estimate_pool_formation(
            released_mass_kg=1000.0, density_kg_m3=800.0,
            confinement_mode="bunded", bund_area_m2=50.0, bund_wall_height_m=1.0,
        )
        self.assertEqual(result["pool_area_m2"], 50.0)
        self.assertAlmostEqual(result["pool_depth_m"], 1000.0 / (800.0 * 50.0))
        self.assertFalse(result["bund_overflow"])

    def test_depth_is_capped_and_overflow_flagged_when_mass_exceeds_the_wall_height(self):
        # A huge release into a small, shallow bund -- the mass-balance
        # depth (1000/(800*10) = 0.125 m) exceeds a 0.1 m wall height.
        result = estimate_pool_formation(
            released_mass_kg=1000.0, density_kg_m3=800.0,
            confinement_mode="bunded", bund_area_m2=10.0, bund_wall_height_m=0.1,
        )
        self.assertEqual(result["pool_area_m2"], 10.0)
        self.assertEqual(result["pool_depth_m"], 0.1)
        self.assertTrue(result["bund_overflow"])

    def test_no_wall_height_means_no_cap_and_no_overflow_flag(self):
        result = estimate_pool_formation(
            released_mass_kg=1000.0, density_kg_m3=800.0,
            confinement_mode="bunded", bund_area_m2=10.0,
        )
        self.assertAlmostEqual(result["pool_depth_m"], 1000.0 / (800.0 * 10.0))
        self.assertFalse(result["bund_overflow"])

    def test_missing_bund_area_raises(self):
        with self.assertRaises(ValueError):
            estimate_pool_formation(released_mass_kg=1000.0, density_kg_m3=800.0, confinement_mode="bunded")

    def test_zero_mass_gives_zero_depth_but_still_reports_the_bund_footprint(self):
        result = estimate_pool_formation(
            released_mass_kg=0.0, density_kg_m3=800.0,
            confinement_mode="bunded", bund_area_m2=25.0,
        )
        self.assertEqual(result["pool_area_m2"], 25.0)
        self.assertEqual(result["pool_depth_m"], 0.0)
        self.assertFalse(result["bund_overflow"])


class UnconfinedModeTests(unittest.TestCase):
    def test_pool_area_matches_the_mass_balance_formula(self):
        result = estimate_pool_formation(
            released_mass_kg=500.0, density_kg_m3=700.0,
            confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        expected_area = 500.0 / (700.0 * 0.01)
        self.assertAlmostEqual(result["pool_area_m2"], expected_area)
        self.assertEqual(result["pool_depth_m"], 0.01)

    def test_missing_depth_raises_with_no_silent_default(self):
        # docs/consequence/POOL_FORMATION_MODEL_SCOPE.md's open Decision 2
        # sub-question was resolved as "no default, require the field" --
        # this pins that resolution.
        with self.assertRaises(ValueError):
            estimate_pool_formation(released_mass_kg=500.0, density_kg_m3=700.0, confinement_mode="unconfined")

    def test_zero_depth_raises(self):
        with self.assertRaises(ValueError):
            estimate_pool_formation(
                released_mass_kg=500.0, density_kg_m3=700.0,
                confinement_mode="unconfined", unconfined_depth_m=0.0,
            )


class GeneralValidationTests(unittest.TestCase):
    def test_unknown_confinement_mode_raises(self):
        with self.assertRaises(ValueError):
            estimate_pool_formation(
                released_mass_kg=500.0, density_kg_m3=700.0,
                confinement_mode="floating_roof",
            )

    def test_zero_density_raises(self):
        with self.assertRaises(ValueError):
            estimate_pool_formation(
                released_mass_kg=500.0, density_kg_m3=0.0,
                confinement_mode="unconfined", unconfined_depth_m=0.01,
            )

    def test_negative_released_mass_is_treated_as_zero_not_a_negative_area(self):
        result = estimate_pool_formation(
            released_mass_kg=-10.0, density_kg_m3=700.0,
            confinement_mode="unconfined", unconfined_depth_m=0.01,
        )
        self.assertEqual(result["released_mass_kg"], 0.0)
        self.assertEqual(result["pool_area_m2"], 0.0)


if __name__ == "__main__":
    unittest.main()
