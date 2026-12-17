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
import java.util.List;

/**
 * 저장소에 쌓이는 일별 가격 CSV(data/memprice/daily.csv)를 받아 auto-prices.json 으로 저장한다.
 * CSV 는 GitHub Actions(memprice-collect)가 평일마다 TrendForce 가격 페이지를 읽어 채운다.
 * CSV 가 전체 기록이므로 받을 때마다 통째로 바꾼다.
 */
public final class PriceUpdater {
    private PriceUpdater() {}

    // HEAD = 저장소 기본 브랜치 (매일 수집은 기본 브랜치에서만 돈다)
    static final String CSV_URL = "https://raw.githubusercontent.com/grehful/tv-squat/HEAD/data/memprice/daily.csv";
    private static final String FILE = "auto-prices.json";
    private static final String PREFS = "updater";
    private static final Object LOCK = new Object();

    /** CSV 를 받아 저장하고 상태 JSON을 돌려준다. 네트워크를 쓰므로 메인 스레드에서 부르지 말 것. */
    public static String run(Context ctx) {
        synchronized (LOCK) {
            JSONObject status = new JSONObject();
            try {
                status.put("at", System.currentTimeMillis());
                List<List<String>> rows = CsvReader.parse(fetch(CSV_URL));
                if (rows.isEmpty()) throw new IOException("빈 파일");
                List<String> head = rows.get(0);
                int date = head.indexOf("date"), product = head.indexOf("product"), kind = head.indexOf("kind"),
                    price = head.indexOf("price"), high = head.indexOf("high"), low = head.indexOf("low"),
                    chg = head.indexOf("change_pct"), source = head.indexOf("source");
                if (date < 0 || product < 0 || kind < 0 || price < 0) throw new IOException("CSV 머리글이 다름");
                JSONArray out = new JSONArray();
                String latest = "";
                for (int i = 1; i < rows.size(); i++) {
                    List<String> r = rows.get(i);
                    double p = num(cell(r, price));
                    if (Double.isNaN(p) || p <= 0) continue;
                    JSONObject o = new JSONObject();
                    o.put("month", cell(r, date));
                    o.put("product", cell(r, product));
                    o.put("kind", cell(r, kind));
                    o.put("price", p);
                    putNum(o, "high", cell(r, high));
                    putNum(o, "low", cell(r, low));
                    putNum(o, "changePct", cell(r, chg));
                    o.put("source", cell(r, source));
                    out.put(o);
                    if ("현물가".equals(cell(r, kind)) && cell(r, date).compareTo(latest) > 0) latest = cell(r, date);
                }
                save(ctx, out.toString());
                status.put("ok", true);
                status.put("found", out.length());
                status.put("latest", latest);
                status.put("errors", "");
            } catch (Exception e) {
                try {
                    status.put("ok", false);
                    String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                    status.put("errors", msg.contains("404") ? "아직 저장소에 수집된 가격이 없어요 (HTTP 404)" : "가격 파일을 받지 못함: " + msg);
                } catch (JSONException ignored) { }
            }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("status", status.toString()).apply();
            return status.toString();
        }
    }

    public static String status(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return sp.getString("status", "{}");
    }

    public static String rowsJson(Context ctx) {
        synchronized (LOCK) {
            File f = new File(ctx.getFilesDir(), FILE);
            if (!f.exists()) return "[]";
            try { return new String(readAll(new FileInputStream(f)), StandardCharsets.UTF_8); } catch (IOException e) { return "[]"; }
        }
    }

    private static String cell(List<String> r, int i) { return i >= 0 && i < r.size() ? r.get(i).trim() : ""; }

    private static double num(String s) {
        if (s == null || s.isEmpty()) return Double.NaN;
        try { return Double.parseDouble(s); } catch (NumberFormatException e) { return Double.NaN; }
    }

    private static void putNum(JSONObject o, String k, String s) throws JSONException {
        double v = num(s);
        if (!Double.isNaN(v)) o.put(k, v);
    }

    private static void save(Context ctx, String json) throws IOException {
        File tmp = new File(ctx.getFilesDir(), FILE + ".tmp");
        FileOutputStream out = new FileOutputStream(tmp);
        try { out.write(json.getBytes(StandardCharsets.UTF_8)); } finally { out.close(); }
        if (!tmp.renameTo(new File(ctx.getFilesDir(), FILE))) throw new IOException("rename failed");
    }

    static String fetch(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("Cache-Control", "no-cache");
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code);
            return new String(readAll(c.getInputStream()), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            return bo.toByteArray();
        } finally {
            in.close();
        }
    }
}
