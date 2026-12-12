package app.mestolo;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Mestolo per Android.
 *
 * - Mostra l'app web (ricettario) da SERVER_URL in una WebView.
 * - Riceve i link condivisi (menu "Condividi").
 * - Per i post Instagram apre il post in una seconda WebView, nascosta, che usa
 *   l'accesso a Instagram fatto dall'utente in app, e ne legge il testo.
 *   Il testo passa poi all'app web, che lo manda al server per l'estrazione.
 */
public class MainActivity extends Activity {

    private static final String SERVER = BuildConfig.SERVER_URL;
    private static final Pattern URL_RE = Pattern.compile("https?://\\S+");
    private static final Pattern IG_RE =
            Pattern.compile("instagram\\.com/(?:[\\w.]+/)?(p|reel|reels|tv)/([\\w-]+)");
    private static final int READ_TIMEOUT_MS = 25000;

    private final Handler ui = new Handler(Looper.getMainLooper());

    private WebView app;          // ricettario
    private WebView ig;           // Instagram (nascosta, o visibile per il login)
    private LinearLayout igPanel; // pannello con barra + WebView Instagram
    private TextView igHint;

    private boolean appReady = false;
    private String pendingJs = null;       // comando da eseguire quando l'app web è pronta
    private String readingUrl = null;      // post Instagram in lettura
    private boolean readingDone = false;
    private String pendingAfterLogin = null;

    // ------------------------------------------------------------------ ciclo di vita

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#fbf7f0"));
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        FrameLayout root = new FrameLayout(this);
        app = new WebView(this);
        root.addView(app, match());
        root.addView(buildIgPanel(), match());
        setContentView(root);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(ig, true);

        setupApp();
        app.loadUrl(SERVER + "/");
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    public void onBackPressed() {
        if (igPanel.getVisibility() == View.VISIBLE && igPanel.getAlpha() > 0) {
            closeLoginPanel();
        } else if (app.canGoBack()) {
            app.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    // ------------------------------------------------------------------ WebView del ricettario

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void setupApp() {
        WebSettings s = app.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        app.addJavascriptInterface(new AppBridge(), "MestoloAndroid");
        app.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u.toString().startsWith(SERVER)) return false;
                // link esterni (es. post originale): apri nel browser o nell'app Instagram
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                appReady = true;
                if (pendingJs != null) {
                    String js = pendingJs;
                    pendingJs = null;
                    runInApp(js);
                }
            }
        });
    }

    /** Esegue JS nell'app web; se non è ancora caricata, lo fa appena pronta. */
    private void runInApp(String js) {
        String guarded = "(function(){var go=function(){" + js + "};"
                + "if(window.mestoloNative){go();}else{window.addEventListener('mestolo-ready',go,{once:true});}})();";
        if (appReady) app.evaluateJavascript(guarded, null);
        else pendingJs = js;
    }

    private class AppBridge {
        @JavascriptInterface
        public boolean isNative() { return true; }

        @JavascriptInterface
        public void openInstagramLogin() {
            ui.post(() -> openLoginPanel(null));
        }
    }

    // ------------------------------------------------------------------ condivisione

    private void handleIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        intent.setAction(Intent.ACTION_MAIN); // non rielaborare la stessa condivisione
        if (text == null) text = "";
        Matcher m = URL_RE.matcher(text);
        String url = m.find() ? m.group().replaceAll("[).,]+$", "") : null;

        if (url != null && IG_RE.matcher(url).find()) {
            readInstagram(url);
        } else {
            String all = ((subject != null ? subject + "\n" : "") + text).trim();
            runInApp("mestoloNative.import(" + q(url) + "," + q(url != null && all.equals(url) ? "" : all)
                    + ",null,true);");
        }
    }

    // ------------------------------------------------------------------ lettura Instagram

    private LinearLayout buildIgPanel() {
        igPanel = new LinearLayout(this);
        igPanel.setOrientation(LinearLayout.VERTICAL);
        igPanel.setBackgroundColor(Color.WHITE);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(12), dp(8), dp(8), dp(8));
        bar.setBackgroundColor(Color.parseColor("#2f6b4f"));

        igHint = new TextView(this);
        igHint.setTextColor(Color.WHITE);
        igHint.setText("Accedi a Instagram, poi tocca Fatto");
        bar.addView(igHint, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button done = new Button(this);
        done.setText("Fatto");
        done.setOnClickListener(v -> closeLoginPanel());
        bar.addView(done);

        igPanel.addView(bar);

        ig = new WebView(this);
        setupIg();
        igPanel.addView(ig, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        hideIgPanel();
        return igPanel;
    }

    /** Il pannello resta "visibile" ma trasparente e non toccabile: così la WebView carica e esegue JS. */
    private void hideIgPanel() {
        igPanel.setVisibility(View.VISIBLE);
        igPanel.setAlpha(0f);
        igPanel.setClickable(false);
        igPanel.setFocusable(false);
        igPanel.setTranslationX(100000f); // fuori schermo: nessun tocco intercettato
    }

    private void showIgPanel() {
        igPanel.setTranslationX(0f);
        igPanel.setAlpha(1f);
        igPanel.setClickable(true);
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void setupIg() {
        WebSettings s = ig.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // user agent del normale Chrome per Android (senza il marcatore "wv")
        s.setUserAgentString(s.getUserAgentString().replace("; wv", ""));
        ig.addJavascriptInterface(new IgBridge(), "IGReader");
        ig.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (readingUrl == null || readingDone) return;
                if (url.contains("/accounts/login") || url.contains("/challenge")) {
                    String post = readingUrl;
                    readingUrl = null;
                    readingDone = true;
                    openLoginPanel(post);
                    return;
                }
                // aspetta che la pagina disegni il post, poi leggi il testo
                ui.postDelayed(() -> {
                    if (!readingDone) ig.evaluateJavascript(EXTRACT_JS, null);
                }, 2500);
            }
        });
    }

    private void readInstagram(String url) {
        Matcher m = IG_RE.matcher(url);
        if (!m.find()) return;
        String clean = "https://www.instagram.com/" + ("tv".equals(m.group(1)) ? "p" : m.group(1)) + "/" + m.group(2) + "/";
        readingUrl = clean;
        readingDone = false;
        runInApp("mestoloNative.loading(" + q(clean) + ");");
        ig.loadUrl(clean);
        ui.postDelayed(() -> {
            if (clean.equals(readingUrl) && !readingDone) {
                readingDone = true;
                readingUrl = null;
                runInApp("mestoloNative.error(" + q(clean)
                        + ",'Instagram non ha risposto in tempo. Riprova tra poco.');");
            }
        }, READ_TIMEOUT_MS);
    }

    private class IgBridge {
        @JavascriptInterface
        public void done(String json) {
            ui.post(() -> {
                if (readingDone || readingUrl == null) return;
                readingDone = true;
                String url = readingUrl;
                readingUrl = null;
                try {
                    JSONObject o = new JSONObject(json);
                    String text = o.optString("text", "").trim();
                    String image = o.optString("image", "");
                    if (text.length() < 30) {
                        runInApp("mestoloNative.error(" + q(url) + ",'Non ho trovato testo in questo post.');");
                        return;
                    }
                    runInApp("mestoloNative.import(" + q(url) + "," + q(text) + "," + q(image.isEmpty() ? null : image) + ",false);");
                } catch (Exception e) {
                    runInApp("mestoloNative.error(" + q(url) + ",'Lettura del post non riuscita.');");
                }
            });
        }
    }

    private void openLoginPanel(String postToRetry) {
        pendingAfterLogin = postToRetry;
        igHint.setText(postToRetry != null
                ? "Per leggere il post accedi a Instagram, poi tocca Fatto"
                : "Accedi a Instagram, poi tocca Fatto");
        ig.loadUrl("https://www.instagram.com/accounts/login/");
        showIgPanel();
        if (postToRetry != null) {
            runInApp("mestoloNative.error(" + q(postToRetry) + ",'Serve l\\'accesso a Instagram: fallo nella finestra che si è aperta.');");
        }
    }

    private void closeLoginPanel() {
        CookieManager.getInstance().flush();
        hideIgPanel();
        ig.loadUrl("about:blank");
        if (pendingAfterLogin != null) {
            String post = pendingAfterLogin;
            pendingAfterLogin = null;
            ui.postDelayed(() -> readInstagram(post), 300);
        } else {
            Toast.makeText(this, "Ok! Ora condividi un post da Instagram.", Toast.LENGTH_SHORT).show();
        }
    }

    // ------------------------------------------------------------------ utilità

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /** Stringa JS sicura (o null). */
    private static String q(String s) {
        return s == null ? "null" : JSONObject.quote(s);
    }

    /**
     * Gira nella pagina del post Instagram: espande la didascalia ("altro"/"more")
     * e restituisce il testo visibile del post più l'immagine di copertina.
     * Claude poi isola la ricetta dal resto del testo.
     */
    private static final String EXTRACT_JS =
            "(async function(){"
            + "try{"
            + " var words=['more','altro','… more','…altro','... more','altro...','mehr','plus','más'];"
            + " document.querySelectorAll('span,div[role=button],button').forEach(function(b){"
            + "   var t=(b.innerText||'').trim().toLowerCase(); if(words.indexOf(t)>=0){try{b.click();}catch(e){}}});"
            + " await new Promise(function(r){setTimeout(r,900);});"
            + " var parts=[];"
            + " var og=document.querySelector('meta[property=\"og:description\"]'); if(og&&og.content)parts.push(og.content);"
            + " var h=document.querySelector('h1'); if(h&&h.innerText)parts.push(h.innerText);"
            + " var main=document.querySelector('main')||document.body; parts.push(main.innerText||'');"
            + " var img=document.querySelector('meta[property=\"og:image\"]');"
            + " IGReader.done(JSON.stringify({text:parts.join('\\n\\n').slice(0,20000),image:img?img.content:''}));"
            + "}catch(e){IGReader.done(JSON.stringify({text:'',image:''}));}"
            + "})();";
}
