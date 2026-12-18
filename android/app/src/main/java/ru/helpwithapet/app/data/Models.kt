package ru.helpwithapet.app.data

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.doubleOrNull

/*
 * Модели ответов API (только используемые клиентом поля; лишние игнорируются — ignoreUnknownKeys).
 * ДЛЯ РАЗРАБОТЧИКА: Prisma Decimal сериализуется сервером как строка ("9.3"), поэтому для таких полей
 * используется [Flex] — принимает и число, и строку.
 * v0.2.0 (этап 4.1): в блоке auth добавлены isNewUser (OtpRequestResp), trustToken (TokenResp) и DTO «доверенного устройства».
 */
object FlexDoubleSerializer : KSerializer<Double?> {
    override val descriptor = PrimitiveSerialDescriptor("FlexDouble", PrimitiveKind.DOUBLE)
    override fun deserialize(decoder: Decoder): Double? {
        val el = (decoder as JsonDecoder).decodeJsonElement()
        return if (el is JsonPrimitive && el !is JsonNull) el.doubleOrNull ?: el.content.toDoubleOrNull() else null
    }
    override fun serialize(encoder: Encoder, value: Double?) {
        if (value == null) encoder.encodeNull() else encoder.encodeDouble(value)
    }
}
typealias Flex = @Serializable(with = FlexDoubleSerializer::class) Double?

// ------------------------------------------------------------ auth
@Serializable data class OtpRequest(val email: String, val deviceId: String? = null)
@Serializable data class OtpRequestResp(val ttlSec: Int = 300, val resendSec: Int = 60, val isNewUser: Boolean = true)
@Serializable data class DeviceInfo(val installId: String, val platform: String = "android", val appFlavor: String, val appVersion: String, val model: String, val osVersion: String)
@Serializable data class OtpVerify(val email: String, val code: String, val consents: List<String>, val device: DeviceInfo)
@Serializable data class RecoveryLogin(val email: String, val code: String, val device: DeviceInfo)
@Serializable data class TokenResp(val accessToken: String, val refreshToken: String, val expiresIn: Int = 900, val isNewUser: Boolean = false, val onboardingCompleted: Boolean = false, val trustToken: String? = null)
@Serializable data class RefreshReq(val refreshToken: String)
@Serializable data class TrustReq(val installId: String)
@Serializable data class TrustResp(val trustToken: String, val expiresAt: String? = null)
@Serializable data class TrustedLoginReq(val email: String, val trustToken: String, val device: DeviceInfo)

// ------------------------------------------------------------ профиль
@Serializable data class Settings(
    val activePetId: String? = null, val theme: String = "system", val quietHoursEnabled: Boolean = true,
    val quietHoursStart: String = "22:00", val quietHoursEnd: String = "08:00", val pushEnabled: Boolean = true,
    val marketingPushOptIn: Boolean = false, val analyticsOptIn: Boolean = false,
)
@Serializable data class Me(
    val id: String, val email: String? = null, val displayName: String? = null, val firstName: String? = null, val lastName: String? = null,
    val birthYear: Int? = null, val regionCode: String? = null, val experienceLevel: String? = null, val goals: List<String> = emptyList(),
    val onboardingCompleted: Boolean = false, val settings: Settings? = null,
)
@Serializable data class OnboardingReq(
    val firstName: String, val lastName: String, val birthYear: Int, val experienceLevel: String, val goals: List<String>,
    val regionCode: String?, val sex: String? = null,
)
@Serializable data class OnboardingResp(val ok: Boolean = true, val recoveryCodes: List<String>? = null)
@Serializable data class PushTokenReq(val installId: String, val provider: String, val token: String, val appFlavor: String)

// ------------------------------------------------------------ справочники
@Serializable data class Region(val code: String, val nameRu: String)
@Serializable data class BreedShort(val id: String, val nameRu: String, val nameEn: String? = null, val sizeClass: String = "medium", val isMixed: Boolean = false)
@Serializable data class Food(val id: String, val brand: String = "", val name: String = "", val lifeStage: String? = null, val kcalPer100g: Flex = null)
@Serializable data class Medication(val id: String, val name: String, val defaultDoseUnit: String = "tab", val rxRequired: Boolean = false)
@Serializable data class Clinic(
    val id: String, val name: String, val address: String? = null, val city: String? = null, val phone: String,
    val workingHours: String? = null, val is24h: Boolean = false, val note: String? = null,
)
@Serializable data class ForbiddenFood(val nameRu: String, val dangerLevel: String = "medium", val toxicAgent: String? = null, val symptomsRu: String? = null, val actionRu: String? = null)
@Serializable data class Symptom(val code: String, val nameRu: String, val bodySystem: String? = null, val isRedFlag: Boolean = false, val baseUrgency: String = "green")
@Serializable data class OfflineBundle(val version: String, val clinics: List<Clinic> = emptyList(), val forbiddenFoods: List<ForbiddenFood> = emptyList(), val symptoms: List<Symptom> = emptyList())
@Serializable data class ExpenseCategory(val id: String, val code: String, val nameRu: String, val colorHex: String? = null)
@Serializable data class AppVersion(val minVersionCode: Int = 1, val latestVersionCode: Int = 1, val latestVersionName: String? = null, val storeUrl: String? = null)
@Serializable data class AppConfig(val version: AppVersion? = null, val flags: JsonObject? = null)

// ------------------------------------------------------------ сегодня
@Serializable data class PetShort(val id: String, val name: String, val breed: String? = null, val lifeStage: String = "puppy", val sizeClass: String = "medium", val ageMonths: Int = 0, val currentWeightKg: Flex = null)
@Serializable data class TodayMed(val id: String, val scheduledAt: String, val status: String, val name: String? = null, val dose: String = "", val isCritical: Boolean = false)
@Serializable data class TodayVacc(val id: String, val title: String, val plannedDate: String? = null, val status: String)
@Serializable data class Feeding(val done: Int = 0, val planned: Int = 0, val gramsPerMeal: Flex = null)
@Serializable data class TodayPet(val pet: PetShort, val medications: List<TodayMed> = emptyList(), val vaccinations: List<TodayVacc> = emptyList(), val feeding: Feeding = Feeding(), val weighDue: Boolean = false)
@Serializable data class Today(val date: String, val pets: List<TodayPet> = emptyList())

// ------------------------------------------------------------ питомец
@Serializable data class HealthRisk(val title: String, val problemsRu: String? = null, val risksRu: String? = null, val adviceRu: String? = null)
@Serializable data class BreedRef(val id: String, val nameRu: String, val sizeClass: String = "medium", val healthRisks: List<HealthRisk> = emptyList())
@Serializable data class Norm(val p3: Flex = null, val p25: Flex = null, val p50: Flex = null, val p75: Flex = null, val p97: Flex = null)
@Serializable data class WeightStatus(val deviationPct: Flex = null, val zone: String? = null, val color: String? = null, val rapidLoss: Boolean = false)
@Serializable data class Pet(
    val id: String, val name: String, val breedId: String? = null, val birthDate: String? = null, val sex: String = "male",
    val isNeutered: Boolean = false, val currentWeightKg: Flex = null, val activityLevel: String? = null, val lifeStage: String = "puppy",
    val sizeClass: String = "medium", val chipNumber: String? = null, val color: String? = null, val breed: BreedRef? = null, val ageMonths: Int? = null,
    val norm: Norm? = null, val weightStatus: WeightStatus? = null, val role: String? = null, val archivedAt: String? = null,
)
@Serializable data class PetInput(
    val name: String, val breedId: String, val birthDate: String, val sex: String, val currentWeightKg: Double,
    val isNeutered: Boolean = false, val activityLevel: String = "medium", val regionCode: String? = null,
    val chipNumber: String? = null, val pastVaccinationsDone: Boolean = true,
)
@Serializable data class WeightLog(val id: String, val date: String, val weightKg: Flex = null, val ageMonths: Int? = null, val note: String? = null)
@Serializable data class NormPoint(val ageMonths: Int, val date: String, val p3: Flex = null, val p50: Flex = null, val p97: Flex = null)
@Serializable data class Weights(val logs: List<WeightLog> = emptyList(), val norm: List<NormPoint> = emptyList(), val status: WeightStatus? = null, val reminderEveryDays: Int = 7)
@Serializable data class WeightReq(val weightKg: Double, val note: String? = null)

@Serializable data class Vaccination(
    val id: String, val title: String, val status: String, val plannedDate: String? = null, val performedDate: String? = null,
    val productName: String? = null, val doseNumber: Int? = null, val skipReason: String? = null,
)
@Serializable data class VaccinationUpdate(val status: String, val performedDate: String? = null, val productName: String? = null, val skipReason: String? = null)
@Serializable data class VaccinationCreate(val title: String, val plannedDate: String? = null, val performedDate: String? = null, val productName: String? = null)

@Serializable data class MedRef(val name: String)
@Serializable data class CourseStats(val done: Int = 0, val missed: Int = 0, val total: Int = 0, val adherencePct: Int? = null)
@Serializable data class MedCourse(
    val id: String, val customName: String? = null, val medication: MedRef? = null, val doseValue: Flex = null, val doseUnit: String = "tab",
    val timesLocal: List<String> = emptyList(), val status: String = "active", val isCritical: Boolean = false, val withFood: Boolean = false,
    val startDate: String? = null, val endDate: String? = null, val stats: CourseStats? = null,
) { val title get() = medication?.name ?: customName ?: "Препарат" }
@Serializable data class MedCourseCreate(
    val medicationId: String? = null, val customName: String? = null, val doseValue: Double, val doseUnit: String,
    val timesLocal: List<String>, val durationDays: Int?, val withFood: Boolean, val isCritical: Boolean,
)
@Serializable data class AdmCourse(val customName: String? = null, val medication: MedRef? = null, val isCritical: Boolean = false, val doseUnit: String = "")
@Serializable data class Administration(val id: String, val scheduledAt: String, val status: String, val course: AdmCourse? = null) {
    val title get() = course?.medication?.name ?: course?.customName ?: "Препарат"
}
@Serializable data class AdmMark(val status: String, val skipReason: String? = null, val snoozeMin: Int? = null)

@Serializable data class NutritionCalc(
    val rerKcal: Flex = null, val merKcal: Flex = null, val coefficient: Flex = null, val coefficientReason: String? = null, val mealsPerDay: Int = 2,
    val dailyGrams: Flex = null, val gramsPerMeal: Flex = null, val kcalPer100g: Flex = null, val needsVetConsult: Boolean = false, val disclaimer: String? = null,
)
@Serializable data class FeedingLog(val id: String, val fedAt: String, val grams: Flex = null)
@Serializable data class Nutrition(val calc: NutritionCalc, val feedingsToday: List<FeedingLog> = emptyList())
@Serializable data class NutritionCalcReq(val foodProductId: String? = null, val kcalPer100g: Double? = null, val goal: String = "maintain", val save: Boolean = false)
@Serializable data class FeedingReq(val grams: Double? = null, val appetite: String? = null)

@Serializable data class Skill(val id: String, val code: String, val nameRu: String, val category: String = "basic", val difficulty: Int = 1, val stepsRu: List<String> = emptyList(), val commonMistakesRu: List<String> = emptyList())
@Serializable data class SkillProgress(val status: String = "not_started", val successCount: Int = 0, val sessionsCount: Int = 0)
@Serializable data class PlanItem(val id: String, val weekNumber: Int, val targetReps: Int = 10, val adminNote: String? = null, val skill: Skill, val progress: SkillProgress? = null)
@Serializable data class TrainingPlan(val id: String, val dailyMinutes: Int = 10, val items: List<PlanItem> = emptyList())
@Serializable data class Recommendation(val id: String, val title: String, val body: String, val authorName: String? = null, val createdAt: String)
@Serializable data class Training(val plan: TrainingPlan? = null, val progressPct: Int = 0, val totalMinutes: Int = 0, val sessionsCount: Int = 0, val recommendations: List<Recommendation> = emptyList())
@Serializable data class SessionReq(val skillId: String?, val durationMin: Int, val successLevel: Int, val mood: String? = null, val locationTag: String? = null, val note: String? = null, val clientUuid: String)

@Serializable data class Adherence(val done: Int = 0, val missed: Int = 0, val pct: Int? = null)
@Serializable data class Coverage(val done: Int = 0, val planned: Int = 0, val overdue: Int? = null, val pct: Int? = null)
@Serializable data class TrainingSum(val progressPct: Int = 0, val totalMinutes: Int = 0, val sessions: Int = 0)
@Serializable data class ExpenseSum(val nameRu: String? = null, val colorHex: String? = null, val total: Flex = null)
@Serializable data class Insight(val code: String, val severity: String, val text: String, val deeplink: String? = null, val medical: Boolean = false)
@Serializable data class Report(
    val period: String, val weight: Weights? = null, val medicationAdherence: Adherence = Adherence(), val vaccinationCoverage: Coverage = Coverage(),
    val training: TrainingSum = TrainingSum(), val expenses: List<ExpenseSum> = emptyList(), val insights: List<Insight> = emptyList(),
)

// ------------------------------------------------------------ SOS / симптомы
@Serializable data class SymptomCheckReq(val petId: String?, val symptomCodes: List<String>, val durationDays: Int? = null)
@Serializable data class SymptomResult(val urgency: String, val adviceRu: String, val redFlags: List<String> = emptyList(), val disclaimer: String? = null)
@Serializable data class ClinicCreate(val name: String, val phone: String, val address: String? = null, val is24h: Boolean = false)

// ------------------------------------------------------------ уведомления
@Serializable data class UserNotification(
    val id: String, val type: String = "system", val title: String, val body: String, val deeplink: String? = null,
    val channelId: String = "system", val readAt: String? = null, val deliveredAt: String? = null, val createdAt: String,
)
@Serializable data class Inbox(val items: List<UserNotification> = emptyList(), val unread: Int = 0, val serverTime: String)
@Serializable data class AckReq(val ids: List<String>, val read: Boolean = false)

// ------------------------------------------------------------ прочее
@Serializable data class SupportReq(val subject: String, val message: String)
@Serializable data class DeleteReq(val confirm: String)
@Serializable data class ApiProblem(val code: String? = null, val detail: String? = null, val request_id: String? = null)
