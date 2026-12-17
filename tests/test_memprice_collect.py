"""scripts/memprice_collect.py 파싱 테스트 (네트워크 없이).

HTML 조각은 2026-12-17 실제 TrendForce 페이지 구조(로그로 확인)를 줄여서 흉내 낸 것.
"""
import importlib.util
import os
import unittest

_spec = importlib.util.spec_from_file_location(
    "memprice_collect", os.path.join(os.path.dirname(__file__), "..", "scripts", "memprice_collect.py"))
mc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mc)

HEAD7 = ('<tr><th>Item</th><th>Daily High</th><th>Daily Low</th><th>Session High</th><th>Session Low</th>'
         '<th>Session Average</th><th>Session Change</th><th>History</th></tr>')

DRAM = (
    '<nav><a>DRAM Contract Price</a> <a>DRAM Spot Price</a></nav>'
    '<p>Early notice was announced at 10:50, next session will start at 14:20.</p>'
    '<div>Last Update 2026-12-17 11:00 (GMT+8)</div>'
    '<table>' + HEAD7 +
    '<tr><td>DDR5 16Gb (2Gx8) 4800/5600</td><td>66</td><td>36</td><td>66</td><td>36</td><td>52</td><td><span>-0.95 %</span></td><td></td></tr>'
    '<tr><td>DDR5 16Gb (2Gx8) eTT</td><td>32</td><td>29</td><td>32</td><td>29</td><td>30.25</td><td>-0.82 %</td><td></td></tr>'
    '<tr><td>DDR4 8Gb (1Gx8) 3200</td><td>66</td><td>23.6</td><td>66</td><td>23.6</td><td>39.36</td><td>-1.11 %</td><td></td></tr>'
    '</table>'
    '<h3>DRAM Contract Price (2H Oct)</h3><p>Nov. DRAM contract price updated on 11/30/2026. Gold+ Members please click here.</p>'
    '<div>Last Update 2026-10-30 15:00 (GMT+8)</div>'
    '<table><tr><th>Item</th><th>Session High</th><th>Session Low</th><th>Session Average</th><th>Average Change</th><th>Low Change</th><th>History</th></tr>'
    '<tr><td>DDR4 8GB SO-DIMM</td><td>175</td><td>160</td><td>170</td><td>14.87 %</td><td></td><td></td></tr>'
    '<tr><td>DDR4 8Gb 1Gx8</td><td>36</td><td>25</td><td>27.5</td><td>5.77 %</td><td></td><td></td></tr>'
    '</table>'
    '<h3>Module Spot Price</h3><div>Last Update 2026-12-07 14:40 (GMT+8)</div>'
    '<table><tr><th>Item</th><th>Weekly High</th><th>Weekly Low</th><th>Session High</th><th>Session Low</th><th>Session Average</th><th>Average Change</th></tr>'
    '<tr><td>DDR5 UDIMM 16GB 4800/5600</td><td>279</td><td>225</td><td>270</td><td>230</td><td>243.667</td><td>-0.14 %</td></tr></table>'
    '<h3>LPDDR Spot Price</h3><table><tr><th>LPDDR 3 32Gb</th><th>LPDDR 3 16Gb</th></tr><tr><td>-</td><td>-</td></tr></table>'
)

FLASH = (
    '<h3>NAND Flash Contract Price</h3><h3>NAND Flash Spot Price</h3><div>Last Update 2026-12-16 14:40 (GMT+8)</div>'
    '<table>' + HEAD7 + '<tr><td>MLC 64Gb 8GBx8</td><td>55</td><td>42.3</td><td>55</td><td>42.3</td><td>45.087</td><td>0.41 %</td><td></td></tr></table>'
    '<h3>NAND Flash Contract Price (2H Oct)</h3><div>Last Update 2026-10-30 10:00 (GMT+8)</div>'
    '<table><tr><th>Item</th><th>High</th><th>Low</th><th>Average</th><th>Average Change</th></tr>'
    '<tr><td>MLC 128Gb 16Gx8</td><td>30.8</td><td>30.3</td><td>30.608</td><td>0 %</td></tr></table>'
    '<h3>Wafer Spot Price</h3><div>Last Update 2026-12-07 14:40 (GMT+8)</div>'
    '<table><tr><th>Item</th><th>Weekly High</th><th>Weekly Low</th><th>Session High</th><th>Session Low</th><th>Session Average</th><th>Session Change</th></tr>'
    '<tr><td>TLC 512Gb</td><td>15</td><td>8</td><td>15</td><td>8</td><td>10.069</td><td>-20.46 %</td></tr></table>'
    "<h3>PC-Client OEM SSD Contract Price (4Q'26)</h3><div>Last Update 2026-10-29 10:00 (GMT+8)</div>"
    '<table><tr><th>Item</th><th>High</th><th>Low</th><th>Average</th></tr><tr><td>512GB</td><td>1</td><td>1</td><td>1</td></tr></table>'
)


class ParseTest(unittest.TestCase):
    def test_dram_tables(self):
        tables = mc.parse(DRAM)
        self.assertEqual([(t["title"], t["kind"], t["updated"], t["month"]) for t in tables], [
            ("DRAM Spot Price", "현물가", "2026-12-17", None),
            ("DRAM Contract Price", "고정거래가", "2026-10-30", "2026-10"),
            ("Module Spot Price", "현물가", "2026-12-07", None),
        ])
        d5 = tables[0]["items"][0]
        self.assertEqual((d5["avg"], d5["high"], d5["low"], d5["change"]), (52.0, 66.0, 36.0, -0.95))
        self.assertEqual(tables[1]["items"][1]["avg"], 27.5)
        self.assertEqual((tables[2]["items"][0]["high"], tables[2]["items"][0]["low"]), (279.0, 225.0))

    def test_flash_tables(self):
        tables = mc.parse(FLASH)
        self.assertEqual([(t["title"], t["kind"], t["updated"]) for t in tables], [
            ("NAND Flash Spot Price", "현물가", "2026-12-16"),
            ("NAND Flash Contract Price", "고정거래가", "2026-10-30"),
            ("Wafer Spot Price", "현물가", "2026-12-07"),
        ])  # SSD 표는 제외

    def test_alias(self):
        self.assertEqual(mc.alias("DDR4 8Gb (1Gx8) 3200"), "DDR4 8Gb")
        self.assertEqual(mc.alias("DDR4 8Gb 1Gx8"), "DDR4 8Gb")
        self.assertEqual(mc.alias("DDR4 8GB SO-DIMM"), "DDR4 8GB SO-DIMM")
        self.assertEqual(mc.alias("DDR5 16Gb (2Gx8) eTT"), "DDR5 16Gb (2Gx8) eTT")
        self.assertEqual(mc.alias("TLC 512Gb", "Wafer Spot Price"), "NAND 512Gb TLC 웨이퍼")
        self.assertEqual(mc.alias("MLC 128Gb 16Gx8", "NAND Flash Contract Price"), "NAND 128Gb MLC")

    def test_contract_month_fallback(self):
        self.assertEqual(mc.contract_month("2026-12-01"), "2026-11")
        tables = mc.parse('<h3>DRAM Contract Price (2H Dec)</h3>Last Update 2027-01-02 10:00'
                          '<table><tr><th>Item</th><th>Average</th></tr><tr><td>X</td><td>1</td></tr></table>')
        self.assertEqual(tables[0]["month"], "2026-12")

    def test_no_table(self):
        self.assertEqual(mc.parse("<div id=app></div>"), [])


if __name__ == "__main__":
    unittest.main()
