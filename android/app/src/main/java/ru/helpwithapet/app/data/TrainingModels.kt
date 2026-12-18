package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.5). ДЛЯ РАЗРАБОТЧИКА: DTO занятий, файлов занятий и своих навыков (backend: training.controller.ts, training.service.ts,
 * pets.controller.ts GET :id/training/sessions). У CancelReq, CustomSkillReq и AddPlanItemReq нет значений по умолчанию намеренно: null кодируется явно.
 * stepsRu в CustomSkillReq обязателен (сервер отвергает null), пустой список допустим.
 */
@Serializable data class SessionDto(
    val id: String, val skillId: String? = null, val startedAt: String? = null, val createdAt: String? = null, val durationMin: Int = 0,
    val successLevel: Int = 3, val locationTag: String? = null, val note: String? = null, val status: String = "completed", val cancelledAt: String? = null,
)
@Serializable data class MediaDto(val id: String, val kind: String, val fileName: String = "", val mimeType: String = "", val sizeBytes: Long = 0, val durationSec: Int? = null, val url: String = "")
@Serializable data class SessionDetail(
    val id: String, val skillId: String? = null, val startedAt: String? = null, val createdAt: String? = null, val durationMin: Int = 0,
    val successLevel: Int = 3, val locationTag: String? = null, val note: String? = null, val status: String = "completed", val cancelledAt: String? = null,
    val media: List<MediaDto> = emptyList(),
)
@Serializable data class CancelReq(val reason: String?)
@Serializable data class CustomSkillDto(val id: String, val nameRu: String, val category: String = "custom", val descriptionRu: String? = null, val stepsRu: List<String> = emptyList(), val videoUrl: String? = null)
@Serializable data class CustomSkillReq(val nameRu: String, val descriptionRu: String?, val stepsRu: List<String>, val videoUrl: String?)
@Serializable data class AddPlanItemReq(val skillId: String, val weekNumber: Int?, val targetReps: Int?)
