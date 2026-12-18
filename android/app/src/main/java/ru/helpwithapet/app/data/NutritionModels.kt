package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.4). ДЛЯ РАЗРАБОТЧИКА: DTO ручного плана питания и журнала кормлений (backend: nutrition.controller.ts, nutrition.service.ts).
 * Числовые поля ответа объявлены как Flex (число или строка — Prisma Decimal), запросы отправляют обычные Int/Double.
 * У PlanReq и PlanItemReq нет значений по умолчанию намеренно: null кодируется явно, сервер трактует его как «не задано».
 */
@Serializable data class DictItem(val code: String, val nameRu: String = "")
@Serializable data class NutritionDicts(val dietTypes: List<DictItem> = emptyList(), val itemKinds: List<DictItem> = emptyList())
@Serializable data class PlanItemDto(val id: String? = null, val kind: String, val name: String, val foodProductId: String? = null, val gramsPerDay: Flex = null, val kcalPer100g: Flex = null, val timesPerDay: Int = 1, val note: String? = null)
@Serializable data class PlanDto(val id: String? = null, val dietType: String = "kibble", val goal: String = "maintain", val mealsPerDay: Int = 2, val treatsKcalPerDay: Flex = null, val note: String? = null, val items: List<PlanItemDto> = emptyList())
@Serializable data class PlanWarning(val code: String = "", val text: String = "")
@Serializable data class PlanSummary(val kcalFromItems: Flex = null, val kcalTotal: Flex = null, val gramsTotal: Flex = null, val merKcal: Flex = null, val deviationPct: Flex = null, val warnings: List<PlanWarning> = emptyList())
@Serializable data class PlanCalcInfo(val merKcal: Flex = null, val rerKcal: Flex = null, val needsVetConsult: Boolean = false, val disclaimer: String? = null)
@Serializable data class NutritionPlanResp(val plan: PlanDto? = null, val summary: PlanSummary? = null, val calc: PlanCalcInfo? = null)
@Serializable data class PlanItemReq(val kind: String, val name: String, val foodProductId: String?, val gramsPerDay: Int?, val kcalPer100g: Double?, val timesPerDay: Int, val note: String?)
@Serializable data class PlanReq(val dietType: String, val goal: String, val mealsPerDay: Int?, val treatsKcalPerDay: Int?, val note: String?, val items: List<PlanItemReq>)
@Serializable data class FeedingEntry(val id: String, val fedAt: String, val grams: Flex = null, val cancelled: Boolean = false)
