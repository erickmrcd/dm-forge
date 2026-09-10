from __future__ import annotations

import unittest

from tools.pdf_import.normalization import candidate_for_parsing, normalize_token


class TokenNormalizationTests(unittest.TestCase):
    def test_common_pdf_tokens_are_normalized_for_parsing(self):
        self.assertEqual(normalize_token("−2  1 d8  5–6"), "-2 1d8 5-6")
        self.assertEqual(normalize_token("non\u00a0breaking ﬂame"), "non breaking flame")
        self.assertEqual(normalize_token("transfor\u00admación"), "transformación")

    def test_line_wrap_is_joined_only_at_matching_region_edges(self):
        candidate = {
            "rawText": "transfor-\nmación",
            "sourceFragments": [
                {
                    "pageNumber": 1,
                    "text": "transfor-",
                    "x": 40,
                    "y": 100,
                    "width": 500,
                    "height": 12,
                    "regionRole": "MAIN",
                },
                {
                    "pageNumber": 1,
                    "text": "mación",
                    "x": 40,
                    "y": 115,
                    "width": 100,
                    "height": 12,
                    "regionRole": "MAIN",
                },
            ],
        }
        normalized = candidate_for_parsing(candidate)
        self.assertEqual(normalized["rawText"], "transformación")
        self.assertEqual(candidate["rawText"], "transfor-\nmación")
        self.assertEqual(candidate["sourceFragments"][0]["text"], "transfor-")

    def test_hyphen_is_not_joined_across_columns_or_uppercase_headings(self):
        candidate = {
            "rawText": "well-\nKnown",
            "sourceFragments": [
                {
                    "pageNumber": 1,
                    "text": "well-",
                    "x": 40,
                    "y": 100,
                    "width": 200,
                    "height": 12,
                    "regionRole": "MAIN",
                },
                {
                    "pageNumber": 1,
                    "text": "Known",
                    "x": 330,
                    "y": 115,
                    "width": 100,
                    "height": 12,
                    "regionRole": "SECONDARY",
                },
            ],
        }
        self.assertEqual(candidate_for_parsing(candidate)["rawText"], "well-\nKnown")


if __name__ == "__main__":
    unittest.main()
