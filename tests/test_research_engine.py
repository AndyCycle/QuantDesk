"""Deterministic numerical and boundary tests; no network required."""
import importlib.util
import json
import math
from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("research_engine", Path(__file__).resolve().parents[1] / "tools" / "research_engine.py")
engine = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(engine)


def series(values, start="2020-01-01", available=True):
    rows = []
    for i, value in enumerate(values):
        d = (date.fromisoformat(start) + timedelta(days=i)).isoformat()
        row = {"date": d, "value": value}
        if available:
            row["available_date"] = d
        rows.append(row)
    return {"observations": rows}


class EvidenceTests(unittest.TestCase):
    def run_evidence(self, target, condition=None, **kwargs):
        request = {"series_ids": ["T5YIFR", "DCOILWTICO"], "start_date": "2020-01-01", "as_of": "2020-06-01", "horizon": 2}
        request.update(kwargs)
        return engine.analyze_series(request, {"T5YIFR": target, "DCOILWTICO": condition or {"observations": []}})

    def test_calendar_changes_and_rank(self):
        result = self.run_evidence(series(list(range(61))))
        item = result["indicators"][0]
        self.assertEqual(item["change_20"], 20)
        self.assertEqual(item["change_60"], 60)
        self.assertAlmostEqual(item["percentile"], 100 * 60.5 / 61)
        self.assertAlmostEqual(item["z_score"], 30 / math.sqrt(61 * 62 / 12))

    def test_change_definition_preserves_negative_direction(self):
        result = self.run_evidence(series(list(range(61, 0, -1))))
        self.assertEqual(result["indicators"][0]["change_20"], -20)
        self.assertIn("保留方向", result["settings"]["change_definition"])
        self.assertIn("非百分比变化", result["settings"]["change_definition"])

    def test_missing_not_zero_future_filtered_and_strict_json(self):
        target = series([1, None, float("nan"), 3, float("inf")])
        target["observations"].append({"date": "2021-01-01", "value": 100})
        result = self.run_evidence(target)
        self.assertEqual(result["indicators"][0]["n"], 2)
        self.assertEqual(result["indicators"][0]["value"], 3)
        self.assertIsNone(result["indicators"][1]["value"])
        json.dumps(result, allow_nan=False)

    def test_nonoverlapping_events_and_prior_condition(self):
        # Anchors Jan 1, 3, 5; windows Jan 2-3, 4-5, 6-7.
        # Condition Jan 3 cannot explain anchor Jan 3 (same day excluded).
        result = self.run_evidence(series([1, 4, 1, 1, 1, 4, 1]), series([90, 90, 0, 0, 90, 90, 90]))
        p = result["probabilities"]
        self.assertEqual(p["unconditional"]["n"], 3)
        self.assertEqual(p["unconditional"]["events"], 2)
        self.assertEqual(p["conditional"]["n"], 1)
        self.assertEqual(p["conditional"]["events"], 0)
        self.assertEqual(p["windows"][1]["condition_date"], "2020-01-02")
        self.assertEqual(p["comparable_unconditional"]["n"], 2)

    def test_incomplete_future_window_excluded(self):
        p = self.run_evidence(series([1, 4, 1, 4]), horizon=2)["probabilities"]
        self.assertEqual(p["unconditional"]["n"], 1)

    def test_release_lag_avoids_month_start_lookahead(self):
        request = {"series_ids": ["T5YIFR", "UNRATE"], "condition_id": "UNRATE", "as_of": "2020-02-10", "start_date": "2020-01-01"}
        result = engine.analyze_series(request, {"UNRATE": series([4], available=False), "T5YIFR": series([2])})
        self.assertEqual(result["indicators"][1]["n"], 0)

    def test_explicit_availability_after_anchor_not_used(self):
        condition = series([100] * 7)
        for row in condition["observations"]:
            row["available_date"] = "2020-03-01"
        p = self.run_evidence(series([1] * 7), condition)["probabilities"]
        self.assertEqual(p["conditional"]["n"], 0)

    def test_wilson_bounds_and_missing_denominator(self):
        self.assertIsNone(engine._binomial(0, 0)["probability"])
        self.assertAlmostEqual(engine._binomial(5, 10)["ci_low"], .2365930905)
        self.assertAlmostEqual(engine._binomial(5, 10)["ci_high"], .7634069095)
        self.assertGreater(engine._binomial(0, 10)["ci_high"], 0)

    def test_ols_known_coefficients_and_extrapolation(self):
        # Strict prior-day pairing produces y = 2 * previous_x + 1.
        result = self.run_evidence(series([2 * x - 1 for x in range(50)]), series(list(range(50))), counterfactual_value=100)
        cf = result["counterfactual"]
        self.assertEqual(cf["status"], "extrapolation")
        self.assertEqual(cf["n"], 49)
        self.assertAlmostEqual(cf["slope"], 2)
        self.assertAlmostEqual(cf["intercept"], 1)
        self.assertAlmostEqual(cf["estimate"], 201)
        self.assertAlmostEqual(cf["baseline"], 97)
        self.assertAlmostEqual(cf["delta"], 104)

    def test_constant_condition_and_sparse_pairing(self):
        result = self.run_evidence(series([2] * 50), series([80] * 50))
        self.assertEqual(result["counterfactual"]["status"], "constant_condition")
        self.assertIsNone(result["counterfactual"]["estimate"])

    def test_baseline_dates_explain_latest_indicator_difference(self):
        result = self.run_evidence(series(list(range(50))), series(list(range(51)), available=False), as_of="2020-02-20")
        cf = result["counterfactual"]
        self.assertEqual(cf["baseline_target_date"], "2020-02-19")
        self.assertEqual(cf["baseline_condition_date"], "2020-02-12")
        self.assertEqual(cf["baseline_condition_available_date"], "2020-02-19")
        self.assertEqual(cf["baseline_condition"], 42)
        self.assertEqual(result["indicators"][1]["observation_date"], "2020-02-13")
        self.assertEqual(result["indicators"][1]["value"], 43)

    def test_cpi_yoy_uses_provided_pre_window_base(self):
        request = {"series_ids": ["CPIAUCSL"], "start_date": "2021-01-01", "as_of": "2021-03-05"}
        raw = {"observations": [{"date": "2020-01-01", "value": 100}, {"date": "2021-01-01", "value": 110}]}
        item = engine.analyze_series(request, {"CPIAUCSL": raw})["indicators"][0]
        self.assertEqual(item["n"], 1)
        self.assertAlmostEqual(item["year_over_year"], 10)
        self.assertEqual(item["year_over_year_reference_date"], "2020-01-01")
        self.assertIn("研究起始日前", item["year_over_year_definition"])

    def test_cpi_yoy_missing_invalid_or_unavailable_base_is_null(self):
        request = {"series_ids": ["CPIAUCSL"], "start_date": "2021-01-01", "as_of": "2021-03-05"}
        for base in ([], [{"date": "2020-02-01", "value": 100}], [{"date": "2020-01-01", "value": 0}],
                     [{"date": "2020-01-01", "value": 100, "available_date": "2021-04-01"}]):
            with self.subTest(base=base):
                raw = {"observations": base + [{"date": "2021-01-01", "value": 110}]}
                item = engine.analyze_series(request, {"CPIAUCSL": raw})["indicators"][0]
                self.assertIsNone(item["year_over_year"])
                self.assertIsNone(item["year_over_year_reference_date"])

    def test_duplicate_dates_and_start_filter(self):
        target = series([1, 2, 3])
        target["observations"].append({"date": "2020-01-03", "value": 4, "available_date": "2020-01-03"})
        item = self.run_evidence(target, start_date="2020-01-02")["indicators"][0]
        self.assertEqual(item["n"], 2)
        self.assertEqual(item["value"], 4)
        self.assertTrue(any("重复" in w for w in item["warnings"]))

    def test_validation(self):
        for changes in ({"horizon": 0}, {"horizon": 1.5}, {"event_threshold": float("nan")}, {"series_ids": ["../../bad"]}, {"target_id": []}, {"start_date": "2030-01-01"}, {"as_of": "2999-01-01"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.run_evidence(series([1]), **changes)

    def test_csv_real_format_and_reject_html(self):
        rows = engine._parse_csv("observation_date,T5YIFR\n2020-01-01,.\n2020-01-02,2.3\n", "T5YIFR")
        self.assertEqual(rows, [{"date": "2020-01-02", "value": 2.3}])
        with self.assertRaises(ValueError):
            engine._parse_csv("<html>error</html>", "T5YIFR")

    def test_network_failure_no_demo_fallback_and_stale_cache_label(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(engine, "CACHE_DIR", Path(tmp)), patch.object(engine, "_download", side_effect=OSError("offline")):
            first = engine._load_series("T5YIFR", True)
            self.assertEqual(first["observations"], [])
            self.assertEqual(first["provenance"], "missing")
            (Path(tmp) / "T5YIFR.csv").write_text("DATE,T5YIFR\n2020-01-01,2.3\n", encoding="utf-8")
            second = engine._load_series("T5YIFR", True)
            self.assertEqual(second["provenance"], "fred_csv_stale_cache")
            self.assertTrue(any("非实时" in x for x in second["warnings"]))


if __name__ == "__main__":
    unittest.main()
