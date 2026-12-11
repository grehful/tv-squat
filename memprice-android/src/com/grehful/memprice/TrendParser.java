package com.grehful.memprice;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * TrendForce 가격 페이지 HTML에서 가격 표를 뽑는다. 안드로이드 API를 쓰지 않아 PC의 java로도 테스트할 수 있다.
 *
 * 페이지 구조가 바뀌어도 버틸 수 있게 열 위치를 고정하지 않고 머리글 글자로 찾는다:
 *   평균 = "Average" (Change 제외), 고가/저가 = "Daily High/Low" → "Session High/Low" → "High/Low", 등락 = "Change"
 * 데이터 날짜는 페이지의 "Last Update 2026-12-11 18:10" 문구에서 읽는다.
 */
public final class TrendParser {
    private TrendParser() {}

    public static final class Item {
        public final String name;
        public final double avg;
        public final double high; // 없으면 NaN
        public final double low;  // 없으면 NaN
        public final double changePct; // 없으면 NaN

        Item(String name, double avg, double high, double low, double changePct) {
            this.name = name; this.avg = avg; this.high = high; this.low = low; this.changePct = changePct;
        }
    }

    public static final class Page {
        public final String updated; // "2026-12-11" 또는 null
        public final List<Item> items;

        Page(String updated, List<Item> items) { this.updated = updated; this.items = items; }
    }

    private static final Pattern TABLE = Pattern.compile("<table\\b[^>]*>(.*?)</table>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern ROW = Pattern.compile("<tr\\b[^>]*>(.*?)</tr>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern CELL = Pattern.compile("<t([hd])\\b[^>]*>(.*?)</t\\1>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern UPDATED = Pattern.compile("Last\\s*Update[^0-9]{0,40}(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})", Pattern.CASE_INSENSITIVE);
    private static final Pattern NUMBER = Pattern.compile("[-+]?\\d[\\d,]*(?:\\.\\d+)?");

    public static Page parse(String html) {
        String updated = null;
        Matcher um = UPDATED.matcher(html);
        if (um.find()) {
            updated = String.format(Locale.US, "%s-%02d-%02d", um.group(1), Integer.parseInt(um.group(2)), Integer.parseInt(um.group(3)));
        }
        List<Item> items = new ArrayList<>();
        Matcher tm = TABLE.matcher(html);
        while (tm.find()) parseTable(tm.group(1), items);
        return new Page(updated, items);
    }

    private static void parseTable(String table, List<Item> out) {
        int avgCol = -1, highCol = -1, lowCol = -1, chgCol = -1;
        int highRank = 99, lowRank = 99;
        boolean haveHeader = false;
        Matcher rm = ROW.matcher(table);
        while (rm.find()) {
            List<String> cells = cells(rm.group(1));
            if (cells.isEmpty()) continue;
            if (!haveHeader) {
                for (int i = 0; i < cells.size(); i++) {
                    String h = cells.get(i).toLowerCase(Locale.US);
                    boolean change = h.contains("change");
                    if (change) { if (chgCol < 0) chgCol = i; continue; }
                    if (h.contains("average") || h.equals("avg")) avgCol = i;
                    int rank = h.contains("daily") ? 0 : h.contains("session") ? 1 : 2;
                    if (h.contains("high") && rank < highRank) { highCol = i; highRank = rank; }
                    if (h.contains("low") && rank < lowRank) { lowCol = i; lowRank = rank; }
                }
                haveHeader = avgCol > 0;
                continue;
            }
            if (cells.size() <= avgCol) continue;
            String name = cells.get(0).trim();
            double avg = number(cells.get(avgCol));
            if (name.isEmpty() || Double.isNaN(avg) || avg <= 0) continue;
            out.add(new Item(name, avg, at(cells, highCol), at(cells, lowCol), at(cells, chgCol)));
        }
    }

    private static double at(List<String> cells, int i) {
        return i >= 0 && i < cells.size() ? number(cells.get(i)) : Double.NaN;
    }

    private static List<String> cells(String row) {
        List<String> out = new ArrayList<>();
        Matcher cm = CELL.matcher(row);
        while (cm.find()) out.add(text(cm.group(2)));
        return out;
    }

    static String text(String html) {
        String s = TAG.matcher(html).replaceAll(" ");
        s = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
             .replace("&quot;", "\"").replace("&#39;", "'");
        return s.replaceAll("\\s+", " ").trim();
    }

    static double number(String s) {
        Matcher m = NUMBER.matcher(s);
        if (!m.find()) return Double.NaN;
        try { return Double.parseDouble(m.group().replace(",", "")); } catch (NumberFormatException e) { return Double.NaN; }
    }

    /** 앱의 기본 품목 이름으로 맞춘다. 맞는 게 없으면 TrendForce 이름 그대로. */
    public static String alias(String name) {
        String n = name.toUpperCase(Locale.US).replace(" ", "");
        if (n.startsWith("DDR4") && (n.contains("8GB") || n.contains("8G(")) && !n.contains("16G")) return "DDR4 8Gb";
        if (n.startsWith("DDR5") && (n.contains("16GB") || n.contains("16G("))) return "DDR5 16Gb";
        if (n.contains("512GB") && n.contains("TLC")) return "NAND 512Gb TLC 웨이퍼";
        if (n.contains("128GB") && n.contains("MLC")) return "NAND 128Gb MLC";
        return name;
    }
}
