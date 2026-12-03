import unittest

from app.calculations.consequence.ai_report_detail import (
    build_ai_consequence_detail,
    build_source_term_report_detail,
)


class AiReportDetailTests(unittest.TestCase):
    def test_source_term_is_preserved_with_model_detail(self):
        source = {
            "mass_rate_kg_s": 1.2,
            "regime": "gas",
            "release_duration_s": 60.0,
            "source_model_detail": {"module_key": "release-flow-rates", "module_version": "1.2.3"},
        }
        detail = build_source_term_report_detail(source)
        self.assertNotIn("source_model_detail", detail["values"])
        self.assertEqual(detail["values"]["mass_rate_kg_s"], 1.2)
        self.assertEqual(detail["source_model_detail"]["module_key"], "release-flow-rates")
        self.assertTrue(detail["deterministic"])

    def test_jet_fire_extracts_flame_and_visualisation(self):
        result = {
            "radius_m": 25.0,
            "max_selected_radiation_kw_m2": 12.5,
            "raw_result": {
                "module_version": "v1",
                "module_result": {
                    "flame_results": {"flame_length_m": 18.2},
                    "threshold_results": [{"threshold_kw_m2": 12.5, "source_radius_m": 25.0}],
                    "visualisation": {"flame_geometry": {"flame_length_m": 18.2}},
                },
            },
        }
        detail = build_ai_consequence_detail("jet_fire", result)
        self.assertEqual(detail["flame_results"]["flame_length_m"], 18.2)
        self.assertEqual(detail["visualisation"]["flame_geometry"]["flame_length_m"], 18.2)
        self.assertNotIn("flux_grid_kw_m2", detail["visualisation"].get("plan_view", {}))
        self.assertNotIn("raw_engine_result", detail)
        self.assertEqual(detail["engine_envelope"]["module_version"], "v1")

    def test_dispersion_preserves_spatial_grid_and_plot_metadata(self):
        result = {
            "distance_m": 70.0,
            "raw_result": {
                "module_version": "v1",
                "module_result": {
                    "spatial_data": {
                        "available": True,
                        "x_grid_m": [0.0, 10.0],
                        "y_grid_m": [-5.0, 5.0],
                        "contour_grids": {
                            "selected_case_concentration_ppm": [[0.0, 0.0], [1.0, 2.0]],
                            "weather_overlay_grids": {"D": [[0.0, 1.0], [2.0, 3.0]]},
                        },
                    },
                    "plot_metadata": {"units": {"concentration": "ppm"}},
                },
            },
        }
        detail = build_ai_consequence_detail("dispersion", result)
        self.assertTrue(detail["spatial_data"]["available"])
        self.assertEqual(detail["plot_metadata"]["units"]["concentration"], "ppm")
        self.assertNotIn("weather_overlay_grids", detail["spatial_data"]["contour_grids"])
        self.assertEqual(detail["spatial_data"]["contour_grids"]["weather_overlay_case_names"], ["D"])
        self.assertNotIn("raw_engine_result", detail)
        self.assertEqual(detail["engine_envelope"]["module_version"], "v1")

    def test_pool_fire_normalizes_top_level_engine_shape(self):
        result = {
            "pool_area_m2": 40.0,
            "pool_depth_m": 0.05,
            "diameter_used_m": 7.136,
            "radius_m": 18.0,
            "confinement_mode": "bunded",
            "bund_overflow": False,
            "raw_result": {
                "module_key": "pool-fire-thermal-radiation",
                "module_version": "v1",
                "pool_area_m2": 40.0,
                "diameter_used_m": 7.136,
                "flame_length_m": 11.2,
                "tilt_from_vertical_deg": 42.0,
                "burning_flux_kg_m2_s": 0.035,
                "plot": {
                    "pool": {"shape": "circular", "polygon_xy_m": [[1.0, 0.0], [0.0, 1.0]]},
                    "flame": {"length_m": 11.2, "tilt_from_vertical_deg": 42.0},
                },
                "contours": [{"level_kW_m2": 12.5, "polyline_xy_m": [[2.0, 0.0], [0.0, 2.0]]}],
            },
        }
        detail = build_ai_consequence_detail("pool_fire", result)
        self.assertEqual(detail["pool"]["pool_area_m2"], 40.0)
        self.assertEqual(detail["flame"]["length_m"], 11.2)
        self.assertEqual(detail["flame"]["tilt_from_vertical_deg"], 42.0)
        self.assertEqual(detail["burning_and_radiation_basis"]["burning_flux_kg_m2_s"], 0.035)
        self.assertEqual(detail["contours"][0]["level_kW_m2"], 12.5)

    def test_unknown_mode_is_preserved_without_invention(self):
        detail = build_ai_consequence_detail("smoke", {"visibility_m": 10.0})
        self.assertEqual(detail["stored_result"]["visibility_m"], 10.0)
        self.assertEqual(detail["kind"], "smoke")


if __name__ == "__main__":
    unittest.main()
