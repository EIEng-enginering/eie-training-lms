"""Tests for consequence/receptors.py (Integrated QRA programme, Phase 4)."""
from __future__ import annotations

import unittest

from app.calculations.consequence.receptors import (
    PROVENANCE_TYPES,
    RECEPTOR_CLASSES,
    REVIEW_STATES,
    Receptor,
    qra_population_point_to_receptor,
)


class ReceptorTests(unittest.TestCase):
    def test_rejects_an_unknown_receptor_class(self):
        with self.assertRaises(ValueError):
            Receptor(receptor_id="r1", name="n", receptor_class="MOON_BASE", x_m=0.0, y_m=0.0)

    def test_accepts_each_declared_receptor_class(self):
        for receptor_class in RECEPTOR_CLASSES:
            Receptor(receptor_id="r1", name="n", receptor_class=receptor_class, x_m=0.0, y_m=0.0)  # must not raise

    def test_rejects_an_unknown_provenance_type(self):
        with self.assertRaises(ValueError):
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, provenance_type="MADE_UP")

    def test_accepts_each_declared_provenance_type(self):
        for provenance_type in PROVENANCE_TYPES:
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, provenance_type=provenance_type)

    def test_none_provenance_type_is_allowed(self):
        Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, provenance_type=None)  # must not raise

    def test_rejects_an_unknown_review_state(self):
        with self.assertRaises(ValueError):
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, review_state="MADE_UP")

    def test_accepts_each_declared_review_state(self):
        for review_state in REVIEW_STATES:
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, review_state=review_state)

    def test_negative_population_is_rejected(self):
        with self.assertRaises(ValueError):
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, population=-1.0)

    def test_indoor_fraction_out_of_range_is_rejected(self):
        with self.assertRaises(ValueError):
            Receptor(receptor_id="r1", name="n", receptor_class="WORKER_GROUP", x_m=0.0, y_m=0.0, indoor_fraction=1.5)

    def test_to_dict_shape(self):
        receptor = Receptor(
            receptor_id="r1", name="Control room", receptor_class="OCCUPIED_BUILDING",
            x_m=10.0, y_m=20.0, elevation_m=3.0, population=8.0, indoor_fraction=1.0,
            protection_factors={"buildingF": 0.1}, source_ref="doc-1", provenance_type="USER_ENTERED",
            review_state="APPROVED", notes="n",
        )
        as_dict = receptor.to_dict()
        self.assertEqual(as_dict["receptorId"], "r1")
        self.assertEqual(as_dict["receptorClass"], "OCCUPIED_BUILDING")
        self.assertEqual(as_dict["xM"], 10.0)
        self.assertEqual(as_dict["elevationM"], 3.0)
        self.assertEqual(as_dict["coordinateSpace"]["type"], "LOCAL_XY")
        self.assertEqual(as_dict["protectionFactors"], {"buildingF": 0.1})
        self.assertEqual(as_dict["reviewState"], "APPROVED")


class QraPopulationPointToReceptorTests(unittest.TestCase):
    def test_maps_the_real_qra_population_point_fields(self):
        point = {"name": "Muster area", "x_m": 50.0, "y_m": -10.0, "population": 12.0, "vulnerability_multiplier": 1.2, "indoor_fraction": 0.3}
        receptor = qra_population_point_to_receptor(point, receptor_id="pop-1")
        self.assertEqual(receptor.receptor_id, "pop-1")
        self.assertEqual(receptor.name, "Muster area")
        self.assertEqual(receptor.receptor_class, "OUTDOOR_POPULATION_POINT")
        self.assertEqual(receptor.x_m, 50.0)
        self.assertEqual(receptor.y_m, -10.0)
        self.assertEqual(receptor.population, 12.0)
        self.assertEqual(receptor.indoor_fraction, 0.3)
        self.assertEqual(receptor.protection_factors, {"vulnerabilityMultiplier": 1.2})

    def test_provenance_type_is_honestly_left_unknown(self):
        point = {"name": "p", "x_m": 0.0, "y_m": 0.0, "population": 1.0}
        receptor = qra_population_point_to_receptor(point, receptor_id="pop-1")
        self.assertIsNone(receptor.provenance_type)

    def test_review_state_is_calculated_not_draft(self):
        point = {"name": "p", "x_m": 0.0, "y_m": 0.0, "population": 1.0}
        receptor = qra_population_point_to_receptor(point, receptor_id="pop-1")
        self.assertEqual(receptor.review_state, "CALCULATED")

    def test_defaults_are_applied_for_missing_optional_fields(self):
        point = {"name": "p", "x_m": 0.0, "y_m": 0.0}
        receptor = qra_population_point_to_receptor(point, receptor_id="pop-1")
        self.assertEqual(receptor.population, 0.0)
        self.assertEqual(receptor.indoor_fraction, 0.0)
        self.assertEqual(receptor.protection_factors, {"vulnerabilityMultiplier": 1.0})


if __name__ == "__main__":
    unittest.main()
