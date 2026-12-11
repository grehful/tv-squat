package com.grehful.memprice;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * TrendForce 가격 페이지 4곳을 받아 표를 읽고, 날짜별로 auto-prices.json 에 쌓는다.
 * 현물가는 페이지의 갱신 날짜(YYYY-MM-DD), 고정거래가는 그 달(YYYY-MM)로 저장한다.
 */
public final class PriceUpdater {
    private PriceUpdater() {}

    static final String[][] PAGES = {
        {"https://www.trendforce.com/price/dram/dram_spot", "현물가"},
        {"https://www.trendforce.com/price/flash/flash_spot", "현물가"},
        {"https://www.trendforce.com/price/dram/dram_contract", "고정거래가"},
        {"https://www.trendforce.com/price/flash/flash_contract", "고정거래가"},
    };
    private static final String FILE = "auto-prices.json";
    private static final String PREFS = "updater";
    private static final Object LOCK = new Object();

    /** 모든 페이지를 갱신하고 상태 JSON을 돌려준다. 네트워크를 쓰므로 메인 스레드에서 부르지 말 것. */
    public static String run(Context ctx) {
        synchronized (LOCK) {
            JSONObject status = new JSONObject();
            int added = 0, found = 0;
            StringBuilder errors = new StringBuilder();
            Map<String, JSONObject> rows = loadMap(ctx);
            for (String[] page : PAGES) {
                String url = page[0], kind = page[1];
                try {
                    TrendParser.Page p = TrendParser.parse(fetch(url));
                    if (p.items.isEmpty()) { errors.append(short_(url)).append(": 가격 표를 찾지 못함\n"); continue; }
                    String date = p.updated != null ? p.updated : today();
                    String key = "고정거래가".equals(kind) ? contractMonth(date) : date;
                    Set<String> used = new HashSet<>();
                    for (TrendParser.Item it : p.items) {
                        String product = TrendParser.alias(it.name);
                        if (!product.equals(it.name) && !used.add(product)) product = it.name; // 같은 이름은 표에서 먼저 나온 것만
                        JSONObject r = new JSONObject();
                        r.put("month", key);
                        r.put("product", product);
                        r.put("kind", kind);
                        r.put("price", it.avg);
                        if (!Double.isNaN(it.high)) r.put("high", it.high);
                        if (!Double.isNaN(it.low)) r.put("low", it.low);
                        if (!Double.isNaN(it.changePct)) r.put("changePct", it.changePct);
                        r.put("item", it.name);
                        r.put("source", url);
                        String k = key + "|" + product + "|" + kind;
                        if (!rows.containsKey(k)) added++;
                        rows.put(k, r);
                        found++;
                    }
                } catch (Exception e) {
                    errors.append(short_(url)).append(": ").append(e.getClass().getSimpleName())
                          .append(e.getMessage() != null ? " " + e.getMessage() : "").append('\n');
                }
            }
            try {
                save(ctx, rows);
                status.put("at", System.currentTimeMillis());
                status.put("found", found);
                status.put("added", added);
                status.put("errors", errors.toString().trim());
                status.put("ok", found > 0);
            } catch (Exception e) {
                try { status.put("ok", false); status.put("errors", "저장 실패: " + e); } catch (JSONException ignored) { }
            }
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            sp.edit().putString("status", status.toString()).apply();
            return status.toString();
        }
    }

    public static String status(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("status", "{}");
    }

    public static String rowsJson(Context ctx) {
        synchronized (LOCK) {
            File f = new File(ctx.getFilesDir(), FILE);
            if (!f.exists()) return "[]";
            try { return new String(readAll(new FileInputStream(f)), StandardCharsets.UTF_8); } catch (IOException e) { return "[]"; }
        }
    }

    private static Map<String, JSONObject> loadMap(Context ctx) {
        Map<String, JSONObject> map = new LinkedHashMap<>();
        try {
            JSONArray a = new JSONArray(rowsJson(ctx));
            for (int i = 0; i < a.length(); i++) {
                JSONObject r = a.getJSONObject(i);
                map.put(r.optString("month") + "|" + r.optString("product") + "|" + r.optString("kind"), r);
            }
        } catch (JSONException ignored) { }
        return map;
    }

    private static void save(Context ctx, Map<String, JSONObject> rows) throws IOException {
        JSONArray a = new JSONArray();
        for (JSONObject r : rows.values()) a.put(r);
        File tmp = new File(ctx.getFilesDir(), FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(a.toString().getBytes(StandardCharsets.UTF_8)); }
        if (!tmp.renameTo(new File(ctx.getFilesDir(), FILE))) throw new IOException("rename failed");
    }

    static String fetch(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36");
        c.setRequestProperty("Accept", "text/html,application/xhtml+xml");
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.8");
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code);
            return new String(readAll(c.getInputStream()), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try (InputStream is = in) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toByteArray();
        }
    }

    private static String today() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("GMT+8")); // TrendForce 기준 시간대
        return f.format(new Date());
    }

    /** 고정거래가는 월말~다음 달 초에 발표되므로 갱신일에서 10일을 뺀 달로 본다. */
    static String contractMonth(String date) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.setTime(f.parse(date));
            cal.add(Calendar.DAY_OF_MONTH, -10);
            return String.format(Locale.US, "%04d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1);
        } catch (Exception e) {
            return date.substring(0, 7);
        }
    }

    private static String short_(String url) { return url.substring(url.lastIndexOf('/') + 1); }
}
