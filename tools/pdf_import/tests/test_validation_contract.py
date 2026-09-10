from __future__ import annotations

import copy
import unittest

from tools.pdf_import.character_classes.validator import validate_character_option
from tools.pdf_import.validation import validation_result


def warden_fixture() -> dict:
    progression = []
    for level in range(1, 21):
        names = ["Guardian Mark"] if level == 1 else ["Earthen Step"] if level == 5 else []
        progression.append(
            {
                "level": level,
                "proficiencyBonus": 2 + (level - 1) // 4,
                "featureNames": names,
                "progressionData": {},
                "sourcePage": 3,
                "tableConfidence": 0.98,
            }
        )
    return {
        "candidateKind": "CLASS",
        "name": "WARDEN",
        "description": "A wholly fictional guardian class.",
        "hitDie": 10,
        "progression": progression,
        "features": [
            {
                "name": "Guardian Mark",
                "level": 1,
                "description": "A ward alerts nearby allies.",
                "pageStart": 4,
                "pageEnd": 4,
            },
            {
                "name": "Earthen Step",
                "level": 5,
                "description": "Rocky ground does not slow you.",
                "pageStart": 5,
                "pageEnd": 5,
            },
        ],
        "subclasses": [
            {
                "name": "Stone Sentinel",
                "parentClassName": "WARDEN",
                "pageStart": 7,
                "pageEnd": 8,
                "features": [
                    {
                        "name": "Granite Guard",
                        "level": 3,
                        "description": "Take a steady defensive stance.",
                        "pageStart": 8,
                        "pageEnd": 8,
                    }
                ],
            },
            {
                "name": "River Watcher",
                "parentClassName": "WARDEN",
                "pageStart": 9,
                "pageEnd": 10,
                "features": [
                    {
                        "name": "Current Sense",
                        "level": 3,
                        "description": "Read subtle changes in nearby currents.",
                        "pageStart": 10,
                        "pageEnd": 10,
                    }
                ],
            },
        ],
    }


class ValidationContractTests(unittest.TestCase):
    def test_complete_fictional_class_aggregate_is_valid(self):
        result = validation_result(validate_character_option(warden_fixture()))
        self.assertTrue(result["valid"])
        self.assertEqual(result["issues"], [])

    def test_full_progression_missing_level_seven_is_blocking(self):
        candidate = warden_fixture()
        candidate["progression"] = [
            row for row in candidate["progression"] if row["level"] != 7
        ]
        issues = validate_character_option(candidate)
        self.assertIn("CLASS_PROGRESSION_INCOMPLETE", [issue["code"] for issue in issues])
        self.assertFalse(validation_result(issues)["valid"])

    def test_feature_mismatch_is_a_warning(self):
        candidate = warden_fixture()
        candidate["progression"][4]["featureNames"].append("Stone Call")
        issue = next(
            issue
            for issue in validate_character_option(candidate)
            if issue["code"] == "PROGRESSION_FEATURE_NOT_FOUND"
        )
        self.assertEqual(issue["severity"], "WARNING")

    def test_progression_improvement_can_reference_an_existing_feature(self):
        candidate = warden_fixture()
        candidate["progression"][5]["featureNames"] = ["Improvement to Earthen Step"]
        self.assertNotIn(
            "PROGRESSION_FEATURE_NOT_FOUND",
            [issue["code"] for issue in validate_character_option(candidate)],
        )

    def test_strong_feature_level_conflict_is_not_silently_changed(self):
        candidate = warden_fixture()
        candidate["features"][1]["level"] = 7
        issue = next(
            issue
            for issue in validate_character_option(candidate)
            if issue["code"] == "FEATURE_LEVEL_CONFLICT"
        )
        self.assertEqual(issue["severity"], "ERROR")
        self.assertEqual(candidate["features"][1]["level"], 7)

    def test_subclass_features_do_not_cross_physical_boundaries(self):
        candidate = copy.deepcopy(warden_fixture())
        candidate["subclasses"][0]["features"][0].update({"pageStart": 9, "pageEnd": 9})
        self.assertIn(
            "SUBCLASS_FEATURE_OUTSIDE_BOUNDARY",
            [issue["code"] for issue in validate_character_option(candidate)],
        )

    def test_duplicate_levels_are_not_imported_silently(self):
        candidate = warden_fixture()
        candidate["progression"].append(copy.deepcopy(candidate["progression"][4]))
        issue = next(
            issue
            for issue in validate_character_option(candidate)
            if issue["code"] == "CLASS_PROGRESSION_DUPLICATE_LEVEL"
        )
        self.assertEqual(issue["severity"], "ERROR")


if __name__ == "__main__":
    unittest.main()
