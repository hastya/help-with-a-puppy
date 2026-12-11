package ru.helpwithapet.app

import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import org.junit.Assume.assumeTrue
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import ru.helpwithapet.app.data.*

/**
 * Контрактный тест клиента против работающего backend (локальный ПК или стенд).
 * Запуск: HWP_API=http://localhost:3001/api/v1/ ./gradlew testRustoreDebugUnitTest
 * Без переменной HWP_API тест пропускается (в CI без сервера).
 * Использует демо-аккаунт модерации (REVIEW_ACCOUNT_EMAIL / REVIEW_ACCOUNT_OTP из backend/.env).
 */
class ApiContractTest {
    private val base = System.getenv("HWP_API")

    private fun api(token: String? = null): HwpApi {
        val http = OkHttpClient.Builder().addInterceptor { c ->
            c.proceed(c.request().newBuilder().apply { token?.let { header("Authorization", "Bearer $it") } }.build())
        }.build()
        return Retrofit.Builder().baseUrl(base!!).client(http).addConverterFactory(AppJson.asConverterFactory("application/json".toMediaType())).build().create(HwpApi::class.java)
    }

    @Test fun fullUserFlow(): Unit = runBlocking {
        assumeTrue("HWP_API не задан — пропуск", base != null)
        val email = System.getenv("HWP_DEMO_EMAIL") ?: "demo@helpwithapet.ru"
        val otp = System.getenv("HWP_DEMO_OTP") ?: "111111"
        val anon = api()
        anon.appConfig("rustore")
        val bundle = anon.offlineBundle()
        assertTrue(bundle.symptoms.isNotEmpty() && bundle.forbiddenFoods.isNotEmpty())
        assertTrue(anon.breeds("корги").isNotEmpty())
        anon.foods("royal"); anon.regions(); anon.medications(null)

        anon.otpRequest(OtpRequest(email))
        val t = anon.otpVerify(OtpVerify(email, otp, listOf("terms", "privacy"), DeviceInfo("test-install", appFlavor = "rustore", appVersion = "test", model = "JVM", osVersion = "test")))
        val a = api(t.accessToken)
        val me = a.me(); println("me: ${me.displayName}")
        val today = a.today(); println("today pets: ${today.pets.size}")
        val pets = a.pets(); assertTrue(pets.isNotEmpty())
        val id = pets.first().id
        val pet = a.pet(id); println("pet ${pet.name} norm=${pet.norm?.p50} zone=${pet.weightStatus?.zone} risks=${pet.breed?.healthRisks?.size}")
        val w = a.weights(id); println("weights ${w.logs.size} norm ${w.norm.size}")
        val v = a.vaccinations(id); println("vacc ${v.size}")
        a.addCourse(id, MedCourseCreate(null, "Тест-препарат", 0.5, "tab", listOf("09:00", "21:00"), 3, true, false))
        val courses = a.medCourses(id); println("courses ${courses.map { it.title + ":" + it.doseValue }}")
        val adm = a.administrations(id); println("adm ${adm.size}")
        adm.firstOrNull { it.status == "pending" }?.let { a.markAdministration(id, it.id, AdmMark("done")) }
        courses.filter { it.title == "Тест-препарат" }.forEach { a.updateCourse(id, it.id, mapOf("status" to "cancelled")) }
        val n = a.nutrition(id); println("MER ${n.calc.merKcal}")
        val food = anon.foods("royal").first()
        val calc = a.nutritionCalc(id, NutritionCalcReq(food.id)); println("grams/day ${calc.dailyGrams} per meal ${calc.gramsPerMeal}")
        val tr = a.training(id); println("training items ${tr.plan?.items?.size} recs ${tr.recommendations.size}")
        tr.plan?.items?.firstOrNull()?.let { a.logSession(id, SessionReq(it.skill.id, 10, 4, locationTag = "home", clientUuid = java.util.UUID.randomUUID().toString())) }
        val r = a.report(id, "month"); println("report adherence ${r.medicationAdherence.pct} insights ${r.insights.size}")
        val s = a.symptomCheck(SymptomCheckReq(id, listOf(bundle.symptoms.first().code))); println("urgency ${s.urgency}")
        val inbox = a.notifications(null); println("inbox ${inbox.items.size} unread ${inbox.unread}")
        a.myClinics(); a.settings()
    }
}
