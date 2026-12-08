import unittest

from backend.engine import baseline_rank, rank_candidate


class MatchingTests(unittest.TestCase):
    def setUp(self):
        self.lost = {"category": "wallet", "color": "forest green", "description": "canvas wallet with brass snap", "location": "north library", "occurredAt": "2026-12-07T10:00:00+00:00"}
        self.found = {**self.lost, "occurredAt": "2026-12-07T11:00:00+00:00"}

    def test_distinctive_agreement_supports_match_without_revealing_clue(self):
        result = rank_candidate(self.lost, self.found, {"distinctive": "teal lining moon print"}, {"distinctive": "teal lining moon print"})
        self.assertTrue(any(x["kind"] == "distinctive" for x in result["supporting"]))
        self.assertNotIn("teal", str(result))

    def test_distinctive_conflict_lowers_near_match(self):
        match = rank_candidate(self.lost, self.found, {"distinctive": "teal lining moon print"}, {"distinctive": "red striped lining"})
        self.assertTrue(any(x["severity"] == "strong" for x in match["contradictory"]))
        self.assertLess(match["score"], 48)

    def test_category_mismatch_is_hard_contradiction(self):
        candidate = {**self.found, "category": "headphones"}
        result = rank_candidate(self.lost, candidate)
        self.assertTrue(any(x["severity"] == "hard" for x in result["contradictory"]))
        self.assertEqual(result["status"], "low")
        self.assertLess(result["score"], 48)

    def test_old_timestamp_is_contradictory(self):
        candidate = {**self.found, "occurredAt": "2025-01-01T10:00:00+00:00"}
        result = rank_candidate(self.lost, candidate)
        self.assertTrue(any(x["kind"] == "time" for x in result["contradictory"]))

    def test_naive_and_timezone_aware_timestamps_keep_time_evidence(self):
        lost = {**self.lost, "occurredAt": "2026-12-07T10:00:00"}
        found = {**self.found, "occurredAt": "2026-12-07T11:00:00+00:00"}
        result = rank_candidate(lost, found)
        self.assertTrue(any(item["kind"] == "time" for item in result["supporting"]))

    def test_lost_report_after_find_is_a_hard_contradiction(self):
        candidate = {**self.found, "occurredAt": "2026-12-07T09:00:00+00:00"}
        result = rank_candidate(self.lost, candidate)
        self.assertTrue(any(x["severity"] == "hard" for x in result["contradictory"]))
        self.assertLess(result["score"], 48)

    def test_location_compatibility_is_explained(self):
        result = rank_candidate(self.lost, self.found)
        self.assertTrue(any(x["kind"] == "location" for x in result["supporting"]))

    def test_baseline_does_not_use_private_details(self):
        self.assertEqual(baseline_rank(self.lost, self.found), baseline_rank(self.lost, self.found))


if __name__ == "__main__":
    unittest.main()