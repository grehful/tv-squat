import com.grehful.memprice.TrendParser;

/**
 * TrendParser 테스트 (안드로이드 없이 실행):
 *   javac -d /tmp/tp memprice-android/src/com/grehful/memprice/TrendParser.java tests/memprice/TrendParserTest.java
 *   java -cp /tmp/tp TrendParserTest
 */
public class TrendParserTest {
    static int fails = 0;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "ok   " : "FAIL ") + what);
        if (!ok) fails++;
    }

    static boolean near(double a, double b) { return Math.abs(a - b) < 1e-9; }

    public static void main(String[] args) {
        String spot = "<html><body><div class=\"price-update\">Last Update 2026-12-11 18:10 (GMT+8)</div>"
            + "<table class=\"table\"><thead><tr><th>Item</th><th>Daily High</th><th>Daily Low</th>"
            + "<th>Session High</th><th>Session Low</th><th>Session Average</th><th>Session Change</th></tr></thead>"
            + "<tbody>"
            + "<tr><td>DDR5 16Gb (2Gx8) 4800/5600</td><td>66.000</td><td>52.000</td><td>66.000</td><td>52.000</td>"
            + "<td>60.233</td><td><span class=\"down\">-0.68 %</span></td></tr>"
            + "<tr><td>DDR4 16Gb (1Gx16) 3200</td><td>80.000</td><td>60.000</td><td>80.000</td><td>60.000</td><td>71.500</td><td>0.00 %</td></tr>"
            + "<tr><td>DDR4 8Gb (1Gx8) 3200</td><td>40.000</td><td>30.000</td><td>40.000</td><td>30.000</td><td>1,034.500</td><td>+1.25 %</td></tr>"
            + "<tr><td>DDR4 8Gb (512Mx16) 3200</td><td>40</td><td>30</td><td>40</td><td>30</td><td>35.1</td><td>+1 %</td></tr>"
            + "<tr><td colspan=7>&nbsp;</td></tr>"
            + "</tbody></table>"
            + "<table><tr><th>Item</th><th>Weekly High</th><th>Weekly Low</th><th>Session Average</th><th>Average Change</th></tr>"
            + "<tr><td>512Gb TLC</td><td>16.00</td><td>10.50</td><td>12.659</td><td>-20.46 %</td></tr></table>"
            + "<table><tr><td>No price here</td><td>1</td></tr></table>"
            + "</body></html>";
        TrendParser.Page p = TrendParser.parse(spot);
        check("2026-12-11".equals(p.updated), "Last Update 날짜");
        check(p.items.size() == 5, "가격 행 5개 (빈 행·표 아닌 것 제외), 실제 " + p.items.size());
        TrendParser.Item d5 = p.items.get(0);
        check("DDR5 16Gb (2Gx8) 4800/5600".equals(d5.name), "품목 이름");
        check(near(d5.avg, 60.233) && near(d5.high, 66) && near(d5.low, 52) && near(d5.changePct, -0.68), "평균·고가·저가·등락");
        check(near(p.items.get(2).avg, 1034.5), "천 단위 쉼표");
        TrendParser.Item w = p.items.get(4);
        check(near(w.avg, 12.659) && near(w.high, 16) && near(w.low, 10.5) && near(w.changePct, -20.46), "주간 고가/저가 머리글");

        check("DDR5 16Gb".equals(TrendParser.alias("DDR5 16Gb (2Gx8) 4800/5600")), "별칭 DDR5");
        check("DDR4 8Gb".equals(TrendParser.alias("DDR4 8Gb (1Gx8) 3200")), "별칭 DDR4 8Gb");
        check("DDR4 16Gb (1Gx16) 3200".equals(TrendParser.alias("DDR4 16Gb (1Gx16) 3200")), "DDR4 16Gb는 그대로");
        check("NAND 512Gb TLC 웨이퍼".equals(TrendParser.alias("512Gb TLC")), "별칭 웨이퍼");
        check("NAND 128Gb MLC".equals(TrendParser.alias("MLC 128Gb 16Gx8")), "별칭 MLC");

        TrendParser.Page none = TrendParser.parse("<html><div id=app></div><script>render()</script></html>");
        check(none.items.isEmpty() && none.updated == null, "표가 없는 페이지");

        if (fails > 0) { System.out.println(fails + " failed"); System.exit(1); }
        System.out.println("all passed");
    }
}
