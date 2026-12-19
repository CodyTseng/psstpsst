package chat.psstpsst.app.napplet

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Base64
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

const val APPLICATION_SHORTCUT_ACTION = "chat.psstpsst.app.OPEN_SHORTCUT"

internal class ApplicationShortcuts {
  private val pending = AtomicReference<String?>()

  fun request(context: Context, address: String, name: String, image: String?): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val manager = context.getSystemService(ShortcutManager::class.java) ?: return false
    if (!manager.isRequestPinShortcutSupported) return false
    require(address.length in 1..8192 && name.isNotBlank() && name.length <= 80)
    val host = context.packageManager.getLaunchIntentForPackage(context.packageName)?.component ?: return false
    val id = "app-" + UUID.randomUUID()
    val intent = Intent(APPLICATION_SHORTCUT_ACTION).setComponent(host)
      .putExtra(ID, id).putExtra(ADDRESS, address)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val icon = image?.let {
      val bytes = Base64.decode(it, Base64.DEFAULT)
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.let(Icon::createWithBitmap)
    } ?: Icon.createWithResource(context, context.applicationInfo.icon)
    val shortcut = ShortcutInfo.Builder(context, id)
      .setActivity(host)
      .setShortLabel(name)
      .setIcon(icon)
      .setIntent(intent)
      .build()
    return manager.requestPinShortcut(shortcut, null)
  }

  @Synchronized
  fun receive(intent: Intent?): Boolean {
    if (intent?.action != APPLICATION_SHORTCUT_ACTION || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return false
    val id = intent.getStringExtra(ID) ?: return false
    intent.removeExtra(ID)
    pending.set(id)
    return true
  }

  fun consume(context: Context): String? {
    val id = pending.getAndSet(null) ?: return null
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    // MainActivity is exported. Only trust targets from our own pinned shortcuts.
    return context.getSystemService(ShortcutManager::class.java)?.pinnedShortcuts
      ?.firstOrNull { it.id == id }?.intent?.getStringExtra(ADDRESS)
  }

  private companion object {
    const val ID = "shortcutId"
    const val ADDRESS = "shortcutAddress"
  }
}
