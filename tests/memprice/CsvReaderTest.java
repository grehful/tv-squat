import com.grehful.memprice.CsvReader;

import java.util.List;

/**
 * CsvReader 테스트 (안드로이드 없이 실행):
 *   javac -d /tmp/cr memprice-android/src/com/grehful/memprice/CsvReader.java tests/memprice/CsvReaderTest.java
 *   java -cp /tmp/cr CsvReaderTest
 */
public class CsvReaderTest {
    static int fails = 0;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "ok   " : "FAIL ") + what);
        if (!ok) fails++;
    }

    public static void main(String[] args) {
        List<List<String>> r = CsvReader.parse(
            "date,product,kind,price\n"
            + "2026-12-17,DDR5 16Gb,현물가,52\r\n"
            + "2026-12-17,\"Foo, \"\"bar\"\"\",현물가,1.5\n"
            + "\n"
            + "2026-10,DDR4 8Gb,고정거래가,27.5");
        check(r.size() == 4, "행 4개 (빈 줄 제외), 실제 " + r.size());
        check(r.get(0).size() == 4 && "price".equals(r.get(0).get(3)), "머리글");
        check("52".equals(r.get(1).get(3)), "CRLF 줄끝");
        check("Foo, \"bar\"".equals(r.get(2).get(1)), "따옴표 안의 쉼표와 \"\"");
        check("27.5".equals(r.get(3).get(3)), "마지막 줄 줄바꿈 없음");
        check(CsvReader.parse("").isEmpty(), "빈 입력");
        if (fails > 0) { System.out.println(fails + " failed"); System.exit(1); }
        System.out.println("all passed");
    }
}
