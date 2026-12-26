"""Check presentation fields without making research calls or opening a ledger."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from backend import core
from backend.routers import nonfiction, predict


class PredictionTiers(unittest.TestCase):
    def setUp(self):
        self.books = SimpleNamespace(attrs={"category_components": {}})
        self.result = dict(title="Example", author="Writer", genre="Fantasy",
                           scores={}, wa=9.6, rank=1, n_author=0, n_genre=0)

    def test_fiction_uses_wa_without_inventing_a_range(self):
        research = Mock()
        research.correct_and_predict.return_value = dict(self.result, total=12, conf="low")
        with patch.multiple(core, _rp=research, _RESIDUALS=None,
                            _correction_pool=Mock(), _corr_statics=Mock(return_value=(None, None)),
                            _get_cold_term=Mock(return_value={})), patch.object(predict.sa, "remap_for_user", return_value={}):
            result = predict._build_research_response(
                "reader", "Example", "Writer", "Fantasy", False, {}, "low", "", "",
                None, True, "memory", False, (self.books,) + (None,) * 7, {}, {})
        self.assertEqual(result["tier"], core.views_mod.tier_for(self.result["wa"]))
        self.assertNotIn("wa_low", result)
        self.assertNotIn("wa_high", result)

    def test_nonfiction_uses_total_average_even_when_wa_is_higher(self):
        research = Mock()
        research.research_and_predict.return_value = dict(
            self.result, total_average=6.5, cat_avgs={}, n=12, confidence="low", from_cache=True)
        with patch.multiple(core, _rp=Mock(), _nr=research, _rate_limit=Mock(),
                            _get_nf_engine=Mock(return_value=(self.books,))), \
                patch.object(nonfiction.sa, "load_anchors", return_value={}):
            result = nonfiction.predict_nf_research(
                nonfiction.NonfictionResearchRequest(title="Example", author="Writer"), None, "reader")
        self.assertEqual(result["tier"], core.views_mod.tier_for(result["total_average"]))
        self.assertNotEqual(result["tier"], core.views_mod.tier_for(result["wa"]))
        self.assertNotIn("wa_low", result)
        self.assertNotIn("wa_high", result)


if __name__ == "__main__":
    unittest.main()
