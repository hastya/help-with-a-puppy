package ru.helpwithapet.app.notify

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import ru.helpwithapet.app.HwpApp
import ru.helpwithapet.app.data.AckReq
import ru.helpwithapet.app.data.AdmMark
import java.time.Duration
import java.time.Instant
import java.util.concurrent.TimeUnit

/**
 * Периодический опрос центра уведомлений (контур доставки №1, см. PushRegistrar).
 * Минимальный интервал WorkManager — 15 минут. Новые уведомления показываются локально и подтверждаются (ACK),
 * чтобы в админке считалась статистика «доставлено». Заодно перепланируются напоминания о лекарствах.
 */
class PollWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val app = HwpApp.instance
        if (!app.prefs.isLoggedIn) return Result.success()
        return try {
            val inbox = app.api.notifications(app.prefs.notificationsSince)
            val fresh = inbox.items.filter { it.deliveredAt == null }
            // При самом первом опросе не «засыпаем» пользователя старыми сообщениями — показываем максимум 3
            fresh.take(if (app.prefs.notificationsSince == null) 3 else 20).forEach { n ->
                Notifier.show(applicationContext, n.id.hashCode(), n.channelId, n.title, n.body, n.deeplink)
            }
            if (fresh.isNotEmpty()) app.api.ack(AckReq(fresh.map { it.id }))
            app.prefs.notificationsSince = inbox.serverTime
            MedReminders.scheduleAll(applicationContext)
            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<PollWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("hwp_poll", ExistingPeriodicWorkPolicy.KEEP, req)
        }
        fun runNow(ctx: Context) {
            WorkManager.getInstance(ctx).enqueueUniqueWork("hwp_poll_now", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<PollWorker>().build())
        }
        fun cancel(ctx: Context) { WorkManager.getInstance(ctx).cancelAllWork() }
    }
}

/**
 * Локальные напоминания о приёмах лекарств (работают без сети — ТЗ §2.6.4).
 * Берём приёмы на ближайшие 36 ч по всем питомцам и ставим OneTimeWork на время приёма.
 * Уникальное имя = id приёма, поэтому повторное планирование не дублирует уведомления.
 */
object MedReminders {
    suspend fun scheduleAll(ctx: Context) {
        val app = HwpApp.instance
        val wm = WorkManager.getInstance(ctx)
        val now = Instant.now()
        runCatching {
            for (pet in app.api.pets()) {
                for (a in app.api.administrations(pet.id)) {
                    if (a.status != "pending" && a.status != "snoozed") continue
                    val at = Instant.parse(a.scheduledAt)
                    val delay = Duration.between(now, at)
                    if (delay.isNegative || delay.toHours() > 36) continue
                    val req = OneTimeWorkRequestBuilder<MedReminderWorker>()
                        .setInitialDelay(delay.toMillis(), TimeUnit.MILLISECONDS)
                        .setInputData(workDataOf("petId" to pet.id, "aid" to a.id, "title" to a.title, "pet" to pet.name, "critical" to (a.course?.isCritical == true)))
                        .build()
                    wm.enqueueUniqueWork("med_${a.id}_${at.epochSecond}", ExistingWorkPolicy.KEEP, req)
                }
            }
        }
    }
}

class MedReminderWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val petId = inputData.getString("petId") ?: return Result.success()
        val aid = inputData.getString("aid") ?: return Result.success()
        val critical = inputData.getBoolean("critical", false)
        val nid = aid.hashCode()
        fun action(label: String, status: String) = NotificationCompat.Action(0, label,
            PendingIntent.getBroadcast(applicationContext, (aid + status).hashCode(),
                Intent(applicationContext, MedActionReceiver::class.java).putExtra("petId", petId).putExtra("aid", aid).putExtra("status", status).putExtra("nid", nid),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        Notifier.show(
            applicationContext, nid, if (critical) "health_critical" else "health_reminder",
            "Время дать лекарство: ${inputData.getString("pet")}", inputData.getString("title") ?: "", "hwp://health/meds",
            listOf(action("Дано", "done"), action("Через 30 мин", "snoozed")),
        )
        return Result.success()
    }
}

/** Кнопки «Дано» / «Отложить» прямо в уведомлении */
class MedActionReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val petId = intent.getStringExtra("petId") ?: return
        val aid = intent.getStringExtra("aid") ?: return
        val status = intent.getStringExtra("status") ?: "done"
        NotificationManagerCompat.from(ctx).cancel(intent.getIntExtra("nid", 0))
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                HwpApp.instance.api.markAdministration(petId, aid, AdmMark(status, snoozeMin = if (status == "snoozed") 30 else null))
                if (status == "snoozed") MedReminders.scheduleAll(ctx)
            } catch (_: Exception) {
                // TODO(offline-очередь): сохранить отметку и отправить при появлении сети
            } finally { pending.finish() }
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (HwpApp.instance.prefs.isLoggedIn) { PollWorker.schedule(ctx); PollWorker.runNow(ctx) }
    }
}
