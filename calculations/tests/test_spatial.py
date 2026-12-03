"""Tests for consequence/spatial.py (Integrated QRA programme, Phase 2)."""
from __future__ import annotations

import unittest

from app.calculations.consequence.spatial import (
    COORDINATE_SPACE_TYPES,
    GEOMETRY_TYPES,
    LOCAL_XY,
    CoordinateSpace,
    SpatialGeometry,
)


class CoordinateSpaceTests(unittest.TestCase):
    def test_rejects_an_unknown_type(self):
        with self.assertRaises(ValueError):
            CoordinateSpace(type="MOON_BASE_FRAME")

    def test_accepts_each_declared_type_with_a_crs_where_required(self):
        for space_type in COORDINATE_SPACE_TYPES:
            crs = "EPSG:32756" if space_type == "PROJECTED_CRS" else None
            CoordinateSpace(type=space_type, crs=crs)  # must not raise

    def test_projected_crs_without_a_crs_string_is_rejected(self):
        # GEOSPATIAL_RISK_MAPPING_SPEC.md: "Never guess a CRS from raw numbers."
        with self.assertRaises(ValueError):
            CoordinateSpace(type="PROJECTED_CRS")

    def test_local_xy_constant_round_trips_through_to_dict(self):
        self.assertEqual(LOCAL_XY.to_dict(), {"type": "LOCAL_XY", "crs": None, "origin": None, "plantNorthDegrees": None})


class SpatialGeometryTests(unittest.TestCase):
    def test_rejects_an_unknown_geometry_type(self):
        with self.assertRaises(ValueError):
            SpatialGeometry(
                geometry_id="g1", geometry_type="HYPERCUBE", coordinate_space=LOCAL_XY,
                geometry={}, metric="radius_m", value=10.0,
            )

    def test_accepts_each_declared_geometry_type(self):
        for geometry_type in GEOMETRY_TYPES:
            SpatialGeometry(
                geometry_id="g1", geometry_type=geometry_type, coordinate_space=LOCAL_XY,
                geometry={}, metric="radius_m", value=10.0,
            )  # must not raise

    def test_a_realistic_radial_contour_round_trips_through_to_dict(self):
        # A shape this programme's future phases could plausibly use to
        # carry a jet-fire threshold radius once directional footprints
        # exist (not produced by any module today -- see module docstring).
        geometry = SpatialGeometry(
            geometry_id="jetFire-thresholdRadius-12.5kWm2",
            geometry_type="RADIAL_CONTOUR",
            coordinate_space=LOCAL_XY,
            geometry={"origin": {"x": 0.0, "y": 0.0}, "radiusM": 59.792789},
            metric="heatFlux",
            value=12.5,
            unit="kW/m2",
            metadata={"sourceNodeId": "jetFire"},
        )
        as_dict = geometry.to_dict()
        self.assertEqual(as_dict["geometryType"], "RADIAL_CONTOUR")
        self.assertEqual(as_dict["coordinateSpace"]["type"], "LOCAL_XY")
        self.assertEqual(as_dict["value"], 12.5)
        self.assertEqual(as_dict["unit"], "kW/m2")
        self.assertEqual(as_dict["metadata"]["sourceNodeId"], "jetFire")


if __name__ == "__main__":
    unittest.main()
