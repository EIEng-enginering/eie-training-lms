"""Baseline regression tests for qra_module.py's risk-grid contour and
grid-location helpers (Integrated QRA programme, Phase 5 --
docs/consequence/INTEGRATED_QRA_PROGRAMME.md).

GEOSPATIAL_RISK_MAPPING_SPEC.md section 7: "The current QRA source has
_risk_contour_segments() using a marching-squares-style grid-cell
interpolation. Preserve/regression-test this behavior initially. Refactor
into a dedicated geospatial/risk-contour module only after baseline tests
exist." No such baseline tests existed before this phase (confirmed by
grep across tests/ before writing this file) -- these are that baseline,
pinning the existing, unchanged implementation.
"""
from __future__ import annotations

import unittest

from app.calculations.qra_module import GRID_CONTOUR_LEVELS, _grid_location_of_max_value, _risk_contour_segments


class RiskContourSegmentsTests(unittest.TestCase):
    def test_a_uniform_grid_entirely_above_the_level_has_no_boundary_segments(self):
        # marching-squares index 15 (all four corners above level) is a
        # deliberate no-op case -- the whole cell is inside the contour,
        # not a boundary.
        grid = [[1.0, 1.0], [1.0, 1.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0], [0.0, 1.0], 0.5)
        self.assertEqual(segments, [])

    def test_a_uniform_grid_entirely_below_the_level_has_no_boundary_segments(self):
        # index 0 (all four corners below level) is likewise a no-op.
        grid = [[0.0, 0.0], [0.0, 0.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0], [0.0, 1.0], 0.5)
        self.assertEqual(segments, [])

    def test_a_simple_diagonal_split_produces_one_segment_with_midpoint_interpolation(self):
        # v00=0 (below), v10=1, v11=1, v01=0 -> only the right column is
        # above the level: index = 2|4 = 6 -> case 6: edge0-edge2, a
        # vertical boundary through the midpoints of the top and bottom
        # edges (linear interpolation at level=0.5 with an even 0->1 step
        # lands exactly at the cell midpoint, x=0.5).
        grid = [[0.0, 1.0], [0.0, 1.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0], [0.0, 1.0], 0.5)
        self.assertEqual(len(segments), 1)
        segment = segments[0]
        self.assertAlmostEqual(segment["x1"], 0.5)
        self.assertAlmostEqual(segment["x2"], 0.5)
        self.assertEqual(segment["level"], 0.5)

    def test_a_single_corner_above_level_produces_one_corner_cut_segment(self):
        # Only v11 (top-right) above level -> index = 4 -> case 4: edge1-edge2.
        grid = [[0.0, 0.0], [0.0, 1.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0], [0.0, 1.0], 0.5)
        self.assertEqual(len(segments), 1)

    def test_saddle_case_produces_two_disconnected_segments(self):
        # v00 and v11 above level, v10 and v01 below -> index = 1|4 = 5,
        # a genuine marching-squares saddle ambiguity resolved (as the
        # existing implementation already does, unchanged here) by two
        # separate segments rather than connecting them.
        grid = [[1.0, 0.0], [0.0, 1.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0], [0.0, 1.0], 0.5)
        self.assertEqual(len(segments), 2)

    def test_multiple_grid_cells_produce_independent_segments_per_cell(self):
        # A 1x3 strip of cells, only the middle one straddling the level
        # -> exactly one segment total, not one per cell.
        grid = [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]
        segments = _risk_contour_segments(grid, [0.0, 1.0, 2.0, 3.0], [0.0, 1.0], 0.5)
        self.assertEqual(len(segments), 1)

    def test_default_contour_levels_match_the_geospatial_spec_standard_set(self):
        # GEOSPATIAL_RISK_MAPPING_SPEC.md section 6's default levels.
        self.assertEqual(sorted(GRID_CONTOUR_LEVELS), [1e-7, 1e-6, 1e-5, 1e-4, 1e-3])


class GridLocationOfMaxValueTests(unittest.TestCase):
    def test_finds_the_single_peak_cell(self):
        grid = [[0.0, 0.0, 0.0], [0.0, 5.0, 0.0], [0.0, 0.0, 0.0]]
        location = _grid_location_of_max_value(grid, [10.0, 20.0, 30.0], [100.0, 200.0, 300.0])
        self.assertEqual(location, (20.0, 200.0))

    def test_an_all_zero_grid_still_returns_the_first_cell_location(self):
        grid = [[0.0, 0.0], [0.0, 0.0]]
        location = _grid_location_of_max_value(grid, [1.0, 2.0], [3.0, 4.0])
        self.assertEqual(location, (1.0, 3.0))

    def test_empty_grid_returns_none(self):
        self.assertIsNone(_grid_location_of_max_value([], [], []))


if __name__ == "__main__":
    unittest.main()
