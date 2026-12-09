package cn.zhixingqiao.demo;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private static final String[] ROLES = {"学生端", "辅导员端", "教务处端", "后勤端", "导师端"};
    private static final int FIRST_PORT = 5491;
    private static final int OPEN_FILE = 100;

    private LinearLayout root;
    private String host;
    private WebView portal;
    private ValueCallback<Uri[]> fileSelection;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        host = getPreferences(MODE_PRIVATE).getString("host", "");
        if (!isDemoAddress(host)) host = "";
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xfff7f5ff);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        String savedUrl = state == null ? null : state.getString("portal");
        if (savedUrl != null && allowed(Uri.parse(savedUrl))) {
            openPortal(Uri.parse(savedUrl));
        } else {
            showEntrance();
        }
    }

    private void showEntrance() {
        clearScreen();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout menu = new LinearLayout(this);
        menu.setOrientation(LinearLayout.VERTICAL);
        menu.setPadding(dp(24), dp(26), dp(24), dp(20));
        TextView title = new TextView(this);
        title.setText("知行桥");
        title.setTextColor(0xff211b3a);
        title.setTextSize(29);
        menu.addView(title);
        TextView description = new TextView(this);
        description.setText(host.isEmpty() ? "先在连接设置中填写答辩电脑的地址" : "演示电脑 · " + host);
        description.setTextColor(0xff514765);
        description.setTextSize(15);
        description.setPadding(0, dp(6), 0, dp(14));
        menu.addView(description);
        for (int index = 0; index < ROLES.length; index++) {
            int port = FIRST_PORT + index;
            menu.addView(button(ROLES[index], () -> {
                if (host.isEmpty()) editHost();
                else openPortal(Uri.parse("http://" + host + ":" + port + "/"));
            }));
        }
        menu.addView(button("连接设置", this::editHost));
        scroll.addView(menu);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, -1));
    }

    private Button button(String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setMinHeight(dp(48));
        button.setAllCaps(false);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    private void openPortal(Uri uri) {
        clearScreen();
        LinearLayout bar = new LinearLayout(this);
        bar.addView(button("五端入口", this::showEntrance));
        bar.addView(button("刷新", () -> {
            if (portal != null) portal.reload();
        }));
        root.addView(bar);
        portal = new WebView(this);
        WebSettings settings = portal.getSettings();
        // The shared web portals require JavaScript for their app UI and DOM storage for sessions.
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        portal.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !allowed(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame() || portal != view || isFinishing()) return;
                new AlertDialog.Builder(MainActivity.this)
                    .setTitle("无法打开演示页面")
                    .setMessage("请确认答辩电脑上的演示服务正在运行，手机能访问当前地址。\n" + host)
                    .setPositiveButton("重试", (dialog, which) -> view.loadUrl(request.getUrl().toString()))
                    .setNeutralButton("连接设置", (dialog, which) -> editHost())
                    .setNegativeButton("返回入口", (dialog, which) -> showEntrance())
                    .show();
            }
        });
        portal.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams options) {
                if (fileSelection != null) fileSelection.onReceiveValue(null);
                fileSelection = callback;
                try {
                    startActivityForResult(options.createIntent(), OPEN_FILE);
                } catch (ActivityNotFoundException error) {
                    finishFileSelection(null);
                }
                return true;
            }
        });
        root.addView(portal, new LinearLayout.LayoutParams(-1, 0, 1));
        portal.loadUrl(uri.toString());
    }

    private boolean allowed(Uri uri) {
        int port = uri.getPort();
        return "http".equals(uri.getScheme()) && host.equals(uri.getHost()) && uri.getUserInfo() == null
            && port >= FIRST_PORT && port < FIRST_PORT + ROLES.length;
    }

    private void editHost() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(host);
        input.selectAll();
        LinearLayout field = new LinearLayout(this);
        field.setPadding(dp(20), 0, dp(20), 0);
        field.addView(input, new LinearLayout.LayoutParams(-1, -2));
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("连接地址")
            .setMessage("填写答辩电脑在热点中的 IPv4 地址。模拟器可填写 10.0.2.2。")
            .setView(field)
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String address = input.getText().toString().trim();
            if (!isDemoAddress(address)) {
                input.setError("请输入局域网 IPv4 地址");
                return;
            }
            host = address;
            getPreferences(MODE_PRIVATE).edit().putString("host", host).apply();
            dialog.dismiss();
            showEntrance();
        });
    }

    private static boolean isDemoAddress(String address) {
        if (!address.matches("(0|[1-9][0-9]{0,2})(\\.(0|[1-9][0-9]{0,2})){3}")) return false;
        String[] parts = address.split("\\.");
        int first = Integer.parseInt(parts[0]);
        int second = Integer.parseInt(parts[1]);
        if (second > 255 || Integer.parseInt(parts[2]) > 255 || Integer.parseInt(parts[3]) > 255) return false;
        return first == 10 || (first == 172 && second >= 16 && second <= 31)
            || (first == 100 && second >= 64 && second <= 127)
            || (first == 192 && second == 168) || address.equals("127.0.0.1");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_FILE) finishFileSelection(WebChromeClient.FileChooserParams.parseResult(result, data));
    }

    private void finishFileSelection(Uri[] selected) {
        if (fileSelection == null) return;
        ValueCallback<Uri[]> completed = fileSelection;
        fileSelection = null;
        completed.onReceiveValue(selected);
    }

    private void clearScreen() {
        finishFileSelection(null);
        if (portal != null) {
            if (portal.getParent() instanceof ViewGroup parent) parent.removeView(portal);
            portal.destroy();
            portal = null;
        }
        root.removeAllViews();
    }

    @Override
    public void onBackPressed() {
        if (portal == null) super.onBackPressed();
        else if (portal.canGoBack()) portal.goBack();
        else showEntrance();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (portal != null) out.putString("portal", portal.getUrl());
    }

    @Override
    protected void onDestroy() {
        clearScreen();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
