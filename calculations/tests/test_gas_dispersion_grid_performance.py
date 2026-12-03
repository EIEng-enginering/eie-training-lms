"""Regression tests for gas_dispersion_screening.py's
_ground_concentration_grid() performance fix (Integrated QRA programme,
Phase 8 -- docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

Profiling a real QRA run (calculations/tests/... via the demo project)
found 703,248 calls to _pasquill_gifford_sigmas(), the large majority
from this function recomputing sigma_y/sigma_z once per (x, y) grid cell
even though _pasquill_gifford_sigmas() takes no y argument at all -- the
value is constant across every y row for a given x. No test previously
exercised this function's output directly (confirmed by grepping
tests/ before writing this file), so the fix (precompute once per x,
reuse across y rows) had no regression coverage guarding it. These tests
are that coverage: correctness (output must match a plain, unoptimized
reference implementation cell-by-cell) and the actual performance
property (sigma must be computed exactly once per x value, not once per
grid cell).
"""
from __future__ import annotations

import math
import unittest
from unittest import mock

from app.calculations.gas_dispersion_screening import (
    _gaussian_concentration,
    _ground_concentration_grid,
    _mass_concentration_to_ppm,
    _pasquill_gifford_sigmas,
)


def _reference_ground_concentration_grid(
    x_grid, y_grid, stability_class, wind_speed_m_s, mass_rate_kg_s,
    release_height_m, ambient_temp_k, ambient_pressure_pa, mixture_mw_kg_mol,
    slice_height_m=1.0,
):
    """The plain, unoptimized nested-loop reference implementation
    _ground_concentration_grid() used before this phase -- recomputes
    sigma for every cell. Kept here only as an independent correctness
    oracle for the optimized version, not as production code."""
    rows = []
    for y_val in y_grid:
        row = []
        for x_val in x_grid:
            sigma_y, sigma_z = _pasquill_gifford_sigmas(max(x_val, 1.0), stability_class)
            c_mass = _gaussian_concentration(
                q_kg_s=mass_rate_kg_s, u_m_s=wind_speed_m_s, sigma_y_m=sigma_y, sigma_z_m=sigma_z,
                y_m=y_val, z_m=slice_height_m, height_m=release_height_m,
            )
            row.append(_mass_concentration_to_ppm(c_mass, ambient_temp_k, ambient_pressure_pa, mixture_mw_kg_mol))
        rows.append(row)
    return rows


class GroundConcentrationGridCorrectnessTests(unittest.TestCase):
    def test_matches_the_unoptimized_reference_implementation_cell_by_cell(self):
        x_grid = [1.0, 10.0, 25.0, 50.0, 100.0, 200.0]
        y_grid = [-30.0, -10.0, 0.0, 10.0, 30.0]
        kwargs = dict(
            stability_class="D", wind_speed_m_s=3.5, mass_rate_kg_s=2.2,
            release_height_m=1.5, ambient_temp_k=288.15, ambient_pressure_pa=101325.0,
            mixture_mw_kg_mol=0.016043,
        )
        actual = _ground_concentration_grid(x_grid, y_grid, **kwargs)
        expected = _reference_ground_concentration_grid(x_grid, y_grid, **kwargs)
        self.assertEqual(actual, expected)

    def test_matches_for_every_stability_class(self):
        x_grid = [5.0, 50.0, 500.0]
        y_grid = [-5.0, 0.0, 5.0]
        for stability_class in ["A", "B", "C", "D", "E", "F"]:
            kwargs = dict(
                stability_class=stability_class, wind_speed_m_s=2.0, mass_rate_kg_s=1.0,
                release_height_m=0.5, ambient_temp_k=298.0, ambient_pressure_pa=101325.0,
                mixture_mw_kg_mol=0.02897,
            )
            actual = _ground_concentration_grid(x_grid, y_grid, **kwargs)
            expected = _reference_ground_concentration_grid(x_grid, y_grid, **kwargs)
            self.assertEqual(actual, expected, f"mismatch for stability class {stability_class}")

    def test_a_negative_or_zero_x_value_is_clamped_to_one_metre_same_as_before(self):
        # max(x_val, 1.0) clamping must survive the refactor unchanged.
        x_grid = [-10.0, 0.0, 1.0]
        y_grid = [0.0]
        kwargs = dict(
            stability_class="D", wind_speed_m_s=3.0, mass_rate_kg_s=1.0,
            release_height_m=1.0, ambient_temp_k=288.15, ambient_pressure_pa=101325.0,
            mixture_mw_kg_mol=0.016043,
        )
        actual = _ground_concentration_grid(x_grid, y_grid, **kwargs)
        # All three x values clamp to the same effective x=1.0 -> identical row values.
        self.assertEqual(actual[0][0], actual[0][1])
        self.assertEqual(actual[0][1], actual[0][2])


class GroundConcentrationGridPerformanceTests(unittest.TestCase):
    def test_sigma_is_computed_exactly_once_per_x_value_not_once_per_grid_cell(self):
        x_grid = [1.0, 10.0, 50.0, 100.0]
        y_grid = [-20.0, -10.0, 0.0, 10.0, 20.0]
        with mock.patch(
            "app.calculations.gas_dispersion_screening._pasquill_gifford_sigmas",
            wraps=_pasquill_gifford_sigmas,
        ) as spy:
            _ground_concentration_grid(
                x_grid, y_grid, stability_class="D", wind_speed_m_s=3.0, mass_rate_kg_s=1.0,
                release_height_m=1.0, ambient_temp_k=288.15, ambient_pressure_pa=101325.0,
                mixture_mw_kg_mol=0.016043,
            )
        # Before this phase, this was len(x_grid) * len(y_grid) = 20 calls;
        # the fix makes it len(x_grid) = 4, independent of grid height.
        self.assertEqual(spy.call_count, len(x_grid))


if __name__ == "__main__":
    unittest.main()
