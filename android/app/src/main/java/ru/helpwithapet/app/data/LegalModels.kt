package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.2). ДЛЯ РАЗРАБОТЧИКА: DTO версионных соглашений (backend: legal.controller.ts).
 * fileUrl — относительный путь к PDF (/api/v1/legal/<type>/file) или null, если PDF ещё не загружен (версия-заглушка 1.0).
 */
@Serializable data class LegalDoc(val type: String, val titleRu: String = "", val versionLabel: String = "", val hasFile: Boolean = false, val fileUrl: String? = null)
@Serializable data class LegalList(val items: List<LegalDoc> = emptyList())
@Serializable data class LegalAcceptReq(val types: List<String>, val source: String = "android")
