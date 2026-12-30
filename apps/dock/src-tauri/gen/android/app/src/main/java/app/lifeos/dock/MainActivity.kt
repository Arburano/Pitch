package app.lifeos.dock

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  // Викликається до завантаження сторінки, тож міст уже є, коли стартує JS.
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(Access(), "DockAccess")
  }

  /** Дозвіл «Доступ до всіх файлів»: дати його можна лише на системному екрані. */
  private inner class Access {
    @JavascriptInterface
    fun granted(): Boolean = Environment.isExternalStorageManager()

    @JavascriptInterface
    fun request() {
      runOnUiThread {
        val uri = Uri.parse("package:$packageName")
        startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, uri))
      }
    }
  }
}
