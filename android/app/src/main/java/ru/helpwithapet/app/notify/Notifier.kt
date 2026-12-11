package ru.helpwithapet.app.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import ru.helpwithapet.app.MainActivity
import ru.helpwithapet.app.R

/**
 * Каналы уведомлений (ТЗ §2.11.2). Пользователь может отключить любой канал в настройках Android,
 * критичные напоминания о лекарствах (health_critical) идут с высоким приоритетом.
 */
object Notifier {
    data class Ch(val id: String, val name: String, val desc: String, val importance: Int)

    val channels = listOf(
        Ch("health_critical", "Критичные лекарства", "Приёмы лекарств, которые нельзя пропускать", NotificationManager.IMPORTANCE_HIGH),
        Ch("health_reminder", "Здоровье", "Прививки, обработки от паразитов, взвешивания", NotificationManager.IMPORTANCE_DEFAULT),
        Ch("feeding", "Кормление", "Напоминания о кормлении", NotificationManager.IMPORTANCE_DEFAULT),
        Ch("training", "Дрессировка", "Напоминания о тренировках и рекомендации кинолога", NotificationManager.IMPORTANCE_DEFAULT),
        Ch("achievements", "Достижения", "Прогресс и освоенные навыки", NotificationManager.IMPORTANCE_LOW),
        Ch("marketing", "Новости и советы", "Сезонные советы и новости сервиса", NotificationManager.IMPORTANCE_LOW),
        Ch("system", "Системные", "Безопасность аккаунта и важные сообщения", NotificationManager.IMPORTANCE_DEFAULT),
    )

    fun createChannels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        channels.forEach { c -> nm.createNotificationChannel(NotificationChannel(c.id, c.name, c.importance).apply { description = c.desc }) }
    }

    fun canNotify(ctx: Context) = android.os.Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun show(ctx: Context, id: Int, channel: String, title: String, body: String, deeplink: String? = null, actions: List<NotificationCompat.Action> = emptyList()) {
        if (!canNotify(ctx)) return
        val ch = channels.firstOrNull { it.id == channel }?.id ?: "system"
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (deeplink != null) data = Uri.parse(deeplink) else putExtra("open", "notifications")
        }
        val pi = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, ch)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFFE27D60.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(if (ch == "health_critical") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .apply { actions.forEach { addAction(it) } }
            .build()
        try { NotificationManagerCompat.from(ctx).notify(id, n) } catch (_: SecurityException) { }
    }
}
