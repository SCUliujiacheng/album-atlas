package io.github.sculiujiacheng.albumatlas;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.util.LinkedHashSet;
import java.util.Set;

public final class AtlasActivity extends Activity {
    private static final int PICK = 42;
    private WebView browser;
    private ValueCallback<Uri[]> pendingSelection;
    private ExportChannel exports;
    private LibraryChannel library;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(252, 251, 248));
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, wi) -> {
            Insets insets = wi.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return WindowInsets.CONSUMED;
        });
        browser = new WebView(this);
        root.addView(browser);
        setContentView(root);
        browser.setBackgroundColor(Color.TRANSPARENT);
        WebView.setWebContentsDebuggingEnabled(
                (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setGeolocationEnabled(false);
        browser.setWebViewClient(new LocalSite(getAssets()) {
            @Override public void onPageFinished(WebView view, String url) {
                if (exports == null && HOME.equals(url) && HOME.equals(view.getUrl())) {
                    exports = new ExportChannel(view, getContentResolver());
                    library = new LibraryChannel(AtlasActivity.this, view);
                }
            }
        });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (!url.startsWith(LocalSite.HOME)) { result.cancel(); return true; }
                new android.app.AlertDialog.Builder(AtlasActivity.this)
                        .setTitle(getString(R.string.app_name))
                        .setMessage(message)
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                        .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }

            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                        FileChooserParams params) {
                if (pendingSelection != null) {
                    result.onReceiveValue(null);
                    return true;
                }
                pendingSelection = result;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
                        .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, PICK);
                } catch (ActivityNotFoundException | SecurityException error) {
                    completeSelection(null);
                    pickerError();
                }
                return true;
            }
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        browser.loadUrl(LocalSite.HOME);
    }

    private void pickerError() {
        Toast.makeText(this, R.string.picker_error, Toast.LENGTH_LONG).show();
    }

    private void completeSelection(Uri[] selection) {
        ValueCallback<Uri[]> callback = pendingSelection;
        pendingSelection = null;
        if (callback != null) callback.onReceiveValue(selection);
    }

    @Override protected void onActivityResult(int request, int code, Intent result) {
        super.onActivityResult(request, code, result);
        if (request == LibraryChannel.PICK_BACKUP) {
            if (library != null) library.selectedBackup(code == RESULT_OK && result != null ? result.getData() : null);
            return;
        }
        if (request == LibraryChannel.WRITE && library != null) {
            library.resumeWrite(code == RESULT_OK);
            return;
        }
        if (request != PICK || pendingSelection == null) return;
        if (code != RESULT_OK || result == null) {
            completeSelection(null);
            return;
        }
        Set<Uri> images = new LinkedHashSet<>();
        ClipData clip = result.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) images.add(clip.getItemAt(i).getUri());
        } else {
            images.add(result.getData());
        }
        // No raw paths, persistent grants or access to the rest of the library.
        for (Uri uri : images) {
            if (uri == null || !"content".equals(uri.getScheme())) {
                completeSelection(null);
                pickerError();
                return;
            }
        }
        completeSelection(images.toArray(new Uri[0]));
    }

    @Override public void onRequestPermissionsResult(int request, String[] names, int[] status) {
        super.onRequestPermissionsResult(request, names, status);
        if (request == LibraryChannel.READ && library != null) library.resumeScan();
    }

    // API 33+ uses the platform dispatcher registered in onCreate. This fallback
    // handles the system back key for 30–32 without adding an AndroidX runtime.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        browser.evaluateJavascript("window.atlasBack?.() === true", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        completeSelection(null);
        if (exports != null) exports.close();
        if (library != null) library.close();
        browser.destroy();
        super.onDestroy();
    }
}
