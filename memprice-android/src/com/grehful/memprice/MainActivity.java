package com.grehful.memprice;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * assets/www 의 화면을 WebView로 띄운다.
 * 자동으로 받은 일별 가격은 네이티브(PriceUpdater)가, 직접 입력한 기록은 화면 쪽(localStorage)이 관리하고,
 * 출처 링크(http/https)는 휴대폰의 기본 브라우저로 연다.
 */
public class MainActivity extends Activity {
    private static final String START_URL = "file:///android_asset/www/index.html";
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        webView.setWebViewClient(new WebViewClient() {
            // 빌드에 쓰는 API 23 android.jar 에는 WebResourceRequest 버전이 없다.
            // API 24+ 의 기본 구현은 이 문자열 버전을 호출하므로 이것만 두면 된다.
            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return openExternal(Uri.parse(url));
            }
        });
        webView.addJavascriptInterface(new Bridge(), "MemNative");
        setContentView(webView);
        RefreshJob.schedule(this);
        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(START_URL);
    }

    private boolean openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if ("http".equals(scheme) || "https".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
                // 브라우저가 없으면 무시
            }
            return true;
        }
        return false;
    }

    /** 화면(JS)에서 window.MemNative 로 부른다. */
    private class Bridge {
        @JavascriptInterface
        public String rows() { return PriceUpdater.rowsJson(getApplicationContext()); }

        @JavascriptInterface
        public String status() { return PriceUpdater.status(getApplicationContext()); }

        /** 백그라운드에서 갱신하고 끝나면 window.onNativeRefresh(status) 를 부른다. */
        @JavascriptInterface
        public void refresh() {
            new Thread(() -> {
                final String st = PriceUpdater.run(getApplicationContext());
                runOnUiThread(() -> webView.evaluateJavascript(
                    "window.onNativeRefresh && window.onNativeRefresh(" + st + ")", null));
            }, "price-refresh-ui").start();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
