package com.quiverlauncher.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps Quiver running while a GitHub or Discord sign-in waits in the browser.
 * The sign-in comes back to an address Quiver listens on (browser.rs), and
 * Android pauses an app in the background after a few seconds: the browser
 * then waits on Quiver until it gives up ("The connection has timed out"). A
 * foreground service, with its notification, is what Android leaves running.
 * Started and stopped by android.rs; nothing to approve, and with
 * notifications off it still runs, the notification just isn't shown.
 */
class SignInService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private val giveUp = Runnable { finish() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // First, always: Android closes an app whose service, started this way, doesn't do this within seconds.
    try {
      ServiceCompat.startForeground(this, NOTIFICATION, notification(), TYPE)
    } catch (e: Exception) {
      stopSelf()
      return START_NOT_STICKY
    }
    running = this
    main.removeCallbacks(giveUp)
    if (wanted) main.postDelayed(giveUp, LONGEST) else finish()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    main.removeCallbacks(giveUp)
    if (running === this) running = null
    super.onDestroy()
  }

  private fun finish() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun notification() = NotificationCompat.Builder(this, channel())
    .setSmallIcon(android.R.drawable.stat_notify_sync)
    .setContentTitle("Signing in to Quiver")
    .setContentText("Finish in your browser. Tap to go back to Quiver.")
    .setOngoing(true)
    .setSilent(true)
    .setCategory(NotificationCompat.CATEGORY_PROGRESS)
    .setContentIntent(backToQuiver())
    .build()

  private fun channel(): String {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Signing in", NotificationManager.IMPORTANCE_LOW))
    }
    return CHANNEL
  }

  private fun backToQuiver(): PendingIntent? {
    val open = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    return PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  companion object {
    private const val CHANNEL = "sign_in"
    private const val NOTIFICATION = 1
    /** The longest a sign-in waits (browser.rs), and a little more. */
    private const val LONGEST = 11 * 60 * 1000L
    private val TYPE = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0

    @Volatile private var wanted = false
    @Volatile private var running: SignInService? = null

    fun start(context: Context) {
      wanted = true
      ContextCompat.startForegroundService(context, Intent(context, SignInService::class.java))
    }

    /**
     * On the main thread, as the service starts: one not started yet sees `wanted` is false once it has,
     * and goes. Never stopService, which before the service has called startForeground ends the app.
     */
    fun stop() {
      wanted = false
      Handler(Looper.getMainLooper()).post { if (!wanted) running?.finish() }
    }
  }
}
