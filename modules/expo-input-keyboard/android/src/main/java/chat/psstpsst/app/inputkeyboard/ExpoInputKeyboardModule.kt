package chat.psstpsst.app.inputkeyboard

import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExpoInputKeyboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExpoInputKeyboard")

    AsyncFunction("showIfFocusedAsync") { viewTag: Int ->
      val input = appContext.currentActivity?.currentFocus as? EditText ?: return@AsyncFunction
      if (input.id != viewTag || !input.isAttachedToWindow || !input.hasWindowFocus() ||
        !input.showSoftInputOnFocus
      ) {
        return@AsyncFunction
      }

      val insets = ViewCompat.getRootWindowInsets(input)
      if (insets?.isVisible(WindowInsetsCompat.Type.ime()) == true) return@AsyncFunction

      // Preserve the native focus. The request is valid only for this specific input.
      input.context.getSystemService(InputMethodManager::class.java)?.showSoftInput(input, 0)
      Unit
    }.runOnQueue(Queues.MAIN)
  }
}
