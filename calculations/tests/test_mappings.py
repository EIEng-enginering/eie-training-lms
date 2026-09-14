from __future__ import annotations

import unittest

from app.calculations.consequence.mappings import CHAIN_MAPPINGS, apply_mapping, mapping_for, resolve_path


class MappingTests(unittest.TestCase):
    def test_resolve_path_walks_nested_dicts(self):
        data = {"module_result": {"outputs": {"mass_flow_kg_s": 1.23}}}
        self.assertEqual(resolve_path(data, "module_result.outputs.mass_flow_kg_s"), 1.23)

    def test_resolve_path_returns_none_for_missing_key(self):
        self.assertIsNone(resolve_path({"a": {}}, "a.b.c"))

    def test_resolve_path_returns_none_when_a_segment_is_not_a_dict(self):
        self.assertIsNone(resolve_path({"a": 5}, "a.b"))

    def test_apply_mapping_sets_a_flat_key(self):
        payload = {}
        apply_mapping(payload, "mass_rate_kg_s", 2.5)
        self.assertEqual(payload, {"mass_rate_kg_s": 2.5})

    def test_apply_mapping_creates_nested_path(self):
        payload = {}
        apply_mapping(payload, "release.mass_rate_kg_s", 2.5)
        self.assertEqual(payload, {"release": {"mass_rate_kg_s": 2.5}})

    def test_chain_mappings_are_the_two_documented_phase1_edges(self):
        self.assertEqual(len(CHAIN_MAPPINGS), 2)
        targets = {(m.from_module, m.to_module) for m in CHAIN_MAPPINGS}
        self.assertEqual(
            targets,
            {("release-flow-rates", "gas-dispersion-screening"), ("release-flow-rates", "jet-fire-radiation")},
        )
        for mapping in CHAIN_MAPPINGS:
            self.assertEqual(mapping.from_path, "module_result.outputs.mass_flow_kg_s")

    def test_mapping_for_returns_none_for_an_unmapped_pair(self):
        self.assertIsNone(mapping_for("qra", "jet-fire-radiation"))

    def test_mapping_for_finds_the_right_edge(self):
        mapping = mapping_for("release-flow-rates", "jet-fire-radiation")
        self.assertIsNotNone(mapping)
        self.assertEqual(mapping.to_path, "mass_flow_kg_s")


if __name__ == "__main__":
    unittest.main()
