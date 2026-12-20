package io.github.sculiujiacheng.albumatlas;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;

class LocalSite extends WebViewClient {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final String HOME = ORIGIN + "/index.html";
    private final AssetManager assets;

    LocalSite(AssetManager assets) { this.assets = assets; }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
        // In-page anchors are the only navigation in the packaged workbench.
        return !HOME.equals(req.getUrl().buildUpon().fragment(null).build().toString());
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
        Uri uri = req.getUrl();
        String path = uri.getPath();
        if ("GET".equals(req.getMethod()) && "https".equals(uri.getScheme())
                && "appassets.androidplatform.net".equals(uri.getAuthority())
                && path != null && path.matches("/[a-zA-Z0-9_./-]+") && !path.contains("..")) {
            try {
                InputStream data = assets.open("site" + path, AssetManager.ACCESS_STREAMING);
                String mime = mimeType(path);
                WebResourceResponse response = new WebResourceResponse(mime,
                        mime.startsWith("text/") ? "utf-8" : null, data);
                HashMap<String, String> headers = new HashMap<>();
                headers.put(
                        "Content-Security-Policy", "default-src 'none'; script-src 'self'; "
                        + "worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; "
                        + "style-src 'self' 'unsafe-inline'; manifest-src 'self'; "
                        + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
                headers.put(
                        "X-Content-Type-Options", "nosniff");
                response.setResponseHeaders(headers);
                return response;
            } catch (IOException unavailable) {
                // Fall through to a closed response. Never fall back to the network.
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
    }

    private static String mimeType(String path) {
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".jpg")) return "image/jpeg";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".bin")) return "application/octet-stream";
        return "text/plain";
    }
}
