"""Tests for consequence/canonical_variables.py (Integrated QRA programme,
Phase 2). Unit-conversion functions are checked both for round-trip
correctness and for exact numerical agreement with the equivalent inline
arithmetic already used by real, existing modules (release_flow_rates.py,
jet_fire_radiation.py, gas_dispersion_screening.py) -- proving these are
genuinely the same conversions, not a second, subtly different one.
"""
from __future__ import annotations

import unittest

from app.calculations.consequence.canonical_variables import (
    CANONICAL_VARIABLES,
    CanonicalVariable,
    bar_absolute_to_pa,
    bar_gauge_to_pa_absolute,
    celsius_to_kelvin,
    g_per_mol_to_kg_per_mol,
    get_canonical_variable,
    kelvin_to_celsius,
    kg_per_mol_to_g_per_mol,
    m_to_mm,
    mm_to_m,
    pa_absolute_to_bar_gauge,
    pa_to_bar_absolute,
)


class ConversionRoundTripTests(unittest.TestCase):
    def test_pressure_gauge_absolute_round_trip(self):
        self.assertAlmostEqual(pa_absolute_to_bar_gauge(bar_gauge_to_pa_absolute(12.0)), 12.0)

    def test_pressure_bar_pa_round_trip(self):
        self.assertAlmostEqual(pa_to_bar_absolute(bar_absolute_to_pa(5.5)), 5.5)

    def test_temperature_round_trip(self):
        self.assertAlmostEqual(kelvin_to_celsius(celsius_to_kelvin(45.0)), 45.0)

    def test_length_round_trip(self):
        self.assertAlmostEqual(mm_to_m(m_to_mm(0.0123)), 0.0123)

    def test_molecular_weight_round_trip(self):
        self.assertAlmostEqual(kg_per_mol_to_g_per_mol(g_per_mol_to_kg_per_mol(16.043)), 16.043)


class ConversionMatchesExistingModuleArithmeticTests(unittest.TestCase):
    """These pin the exact numbers already duplicated across real modules
    (confirmed by grep before writing canonical_variables.py) -- proving
    this is the same conversion, not a second implementation."""

    def test_bar_gauge_to_pa_matches_jet_fire_radiation_inline_arithmetic(self):
        pressure_bar_g = 8.0
        # jet_fire_radiation.py:966 -- pressure_abs_pa = (pressure_bar_g + 1.01325) * 1.0e5
        inline = (pressure_bar_g + 1.01325) * 1.0e5
        self.assertEqual(bar_gauge_to_pa_absolute(pressure_bar_g), inline)

    def test_celsius_to_kelvin_matches_gas_dispersion_screening_inline_arithmetic(self):
        temp_c = 25.0
        # gas_dispersion_screening.py:619 -- ambient_temp_k = validated["ambient_temp_c"] + 273.15
        inline = temp_c + 273.15
        self.assertEqual(celsius_to_kelvin(temp_c), inline)

    def test_mm_to_m_matches_release_flow_rates_inline_arithmetic(self):
        d_mm = 10.0
        # release_flow_rates.py:538 -- d_m = inputs["d_mm"] / 1000.0
        inline = d_mm / 1000.0
        self.assertEqual(mm_to_m(d_mm), inline)

    def test_bar_absolute_to_pa_matches_release_flow_rates_inline_arithmetic(self):
        p_bar_a = 13.01325
        # release_flow_rates.py:535 -- P1 = inputs["P1_bar_a"] * 1e5
        inline = p_bar_a * 1e5
        self.assertEqual(bar_absolute_to_pa(p_bar_a), inline)


class RegistryTests(unittest.TestCase):
    def test_every_entry_key_matches_its_own_name_field(self):
        for key, variable in CANONICAL_VARIABLES.items():
            self.assertEqual(key, variable.name)

    def test_every_entry_has_a_non_empty_si_unit_and_dimension(self):
        for variable in CANONICAL_VARIABLES.values():
            self.assertTrue(variable.si_unit)
            self.assertTrue(variable.dimension)

    def test_minimum_variable_list_from_the_development_prompt_is_present(self):
        # MASTER_CODING_PROMPT.md section 15 / MATERIAL_UNITS_PROPERTY_SPEC.md
        # section 2's minimum list.
        required = {
            "pressureAbsolute", "pressureGauge", "temperature", "mass",
            "massFlowRate", "volumetricFlowRate", "releaseDuration",
            "holeDiameter", "releaseArea", "density", "molecularWeight",
            "windSpeed", "windDirection", "stabilityClass", "surfaceRoughness",
            "LFL", "UFL", "concentrationVolume", "poolArea", "poolDepth",
            "heatFlux", "thermalDose", "overpressure", "impulse", "toxicDose",
            "probability", "annualFrequency", "xCoordinate", "yCoordinate", "elevation",
        }
        missing = required - set(CANONICAL_VARIABLES.keys())
        self.assertEqual(missing, set())

    def test_producer_consumer_claims_are_only_made_for_the_two_real_mapped_edges(self):
        # Honesty check: every other variable must have empty
        # producer/consumer lists (see module docstring -- do not assert a
        # false cross-module connection).
        wired = {name for name, v in CANONICAL_VARIABLES.items() if v.producer_modules or v.consumer_modules}
        self.assertEqual(wired, {"massFlowRate", "poolArea"})

    def test_get_canonical_variable_returns_the_registered_entry(self):
        variable = get_canonical_variable("massFlowRate")
        self.assertIsInstance(variable, CanonicalVariable)
        self.assertEqual(variable.si_unit, "kg/s")

    def test_get_canonical_variable_raises_a_clear_error_for_an_unknown_name(self):
        with self.assertRaises(KeyError):
            get_canonical_variable("notARealVariable")


if __name__ == "__main__":
    unittest.main()
