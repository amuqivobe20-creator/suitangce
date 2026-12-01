package com.suitangce.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 随堂测：原生壳 + 本地 WebView。
 * 资源不走 file://（localStorage 在 file:// 下不可靠），
 * 而是把 assets/www 映射到 https://app.local，保证存储、origin、媒体播放都正常。
 */
public class MainActivity extends Activity {

    private static final String HOST = "app.local";
    private static final String BASE = "https://" + HOST + "/";
    private static final String BG = "#0B0D11";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor(BG));
        w.setNavigationBarColor(Color.parseColor(BG));

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);

        web.setBackgroundColor(Color.parseColor(BG));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serveLocal(request);
            }
        });

        setContentView(web);
        web.loadUrl(BASE + "index.html");
    }

    /** 把 https://app.local/xxx 映射到 assets/www/xxx，并支持 Range 请求（音频播放需要）。 */
    private WebResourceResponse serveLocal(WebResourceRequest request) {
        if (!HOST.equals(request.getUrl().getHost())) return null;
        String path = request.getUrl().getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";

        try {
            InputStream raw = getAssets().open("www" + path);
            byte[] data = readAll(raw);
            String mime = mimeOf(path);
            Map<String, String> headers = new HashMap<String, String>();
            headers.put("Cache-Control", "no-store");
            headers.put("Accept-Ranges", "bytes");

            String range = request.getRequestHeaders().get("Range");
            if (range != null && range.startsWith("bytes=")) {
                int dash = range.indexOf('-');
                if (dash > 0) {
                    String startStr = range.substring(6, dash).trim();
                    String endStr = range.substring(dash + 1).trim();
                    int start = startStr.isEmpty() ? 0 : Integer.parseInt(startStr);
                    int end = data.length - 1;
                    if (!endStr.isEmpty()) end = Math.min(Integer.parseInt(endStr), end);
                    if (start <= end && start < data.length) {
                        byte[] part = new byte[end - start + 1];
                        System.arraycopy(data, start, part, 0, part.length);
                        headers.put("Content-Range", "bytes " + start + "-" + end + "/" + data.length);
                        headers.put("Content-Length", String.valueOf(part.length));
                        return new WebResourceResponse(mime, "UTF-8", 206, "Partial Content", headers,
                                new ByteArrayInputStream(part));
                    }
                }
            }

            headers.put("Content-Length", String.valueOf(data.length));
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers,
                    new ByteArrayInputStream(data));
        } catch (IOException e) {
            return null;
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    /** 答题中途按返回：先确认，避免误触丢失进度。 */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
                "(function(){try{return (typeof S!=='undefined'&&S.on)?'1':'0'}catch(e){return '0'}})()",
                new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if ("\"1\"".equals(value)) confirmExit();
                        else finish();
                    }
                });
    }

    private void confirmExit() {
        new AlertDialog.Builder(this)
                .setTitle("退出答题")
                .setMessage("本组进度不会保留，确定退出吗？")
                .setNegativeButton("继续答题", null)
                .setPositiveButton("退出", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface dialog, int which) {
                        finish();
                    }
                })
                .show();
    }
}
