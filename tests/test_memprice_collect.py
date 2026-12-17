"""scripts/memprice_collect.py 파싱 테스트 (네트워크 없이)."""
import importlib.util
import os
import unittest

_spec = importlib.util.spec_from_file_location(
    "memprice_collect", os.path.join(os.path.dirname(__file__), "..", "scripts", "memprice_collect.py"))
mc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mc)

SPOT = (
    '<div>Last Update 2026-12-11 18:10 (GMT+8)</div>'
    '<table><thead><tr><th>Item</th><th>Daily High</th><th>Daily Low</th><th>Session High</th>'
    '<th>Session Low</th><th>Session Average</th><th>Session Change</th></tr></thead><tbody>'
    '<tr><td>DDR5 16Gb (2Gx8) 4800/5600</td><td>66.000</td><td>52.000</td><td>66</td><td>52</td>'
    '<td>60.233</td><td><span>-0.68 %</span></td></tr>'
    '<tr><td>DDR4 8Gb (1Gx8) 3200</td><td>40</td><td>30</td><td>40</td><td>30</td><td>1,034.5</td><td>+1.25 %</td></tr>'
    '<tr><td colspan=7>&nbsp;</td></tr></tbody></table>'
    '<table><tr><th>Item</th><th>Weekly High</th><th>Weekly Low</th><th>Session Average</th><th>Average Change</th></tr>'
    '<tr><td>512Gb TLC</td><td>16.00</td><td>10.50</td><td>12.659</td><td>-20.46 %</td></tr></table>'
)


class ParseTest(unittest.TestCase):
    def test_parse(self):
        updated, items = mc.parse(SPOT)
        self.assertEqual(updated, "2026-12-11")
        self.assertEqual([i["name"] for i in items], ["DDR5 16Gb (2Gx8) 4800/5600", "DDR4 8Gb (1Gx8) 3200", "512Gb TLC"])
        d5 = items[0]
        self.assertEqual((d5["avg"], d5["high"], d5["low"], d5["change"]), (60.233, 66.0, 52.0, -0.68))
        self.assertEqual(items[1]["avg"], 1034.5)
        self.assertEqual((items[2]["high"], items[2]["low"]), (16.0, 10.5))

    def test_alias_and_month(self):
        self.assertEqual(mc.alias("DDR4 8Gb (1Gx8) 3200"), "DDR4 8Gb")
        self.assertEqual(mc.alias("DDR4 16Gb (1Gx16) 3200"), "DDR4 16Gb (1Gx16) 3200")
        self.assertEqual(mc.alias("512Gb TLC"), "NAND 512Gb TLC 웨이퍼")
        self.assertEqual(mc.contract_month("2026-12-01"), "2026-11")
        self.assertEqual(mc.contract_month("2026-11-30"), "2026-11")

    def test_no_table(self):
        self.assertEqual(mc.parse("<div id=app></div>"), (None, []))


if __name__ == "__main__":
    unittest.main()
