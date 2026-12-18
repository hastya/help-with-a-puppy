package ru.helpwithapet.app.data

import kotlinx.serialization.json.JsonObject
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Контракт REST API (backend NestJS, префикс /api/v1, Swagger: <сервер>/api/docs).
 * При изменении API на сервере синхронизируйте этот интерфейс и Models.kt.
 * v0.2.0 (этап 4.1): добавлены trust / trustedLogin / untrust («доверенное устройство», backend: auth-trust.controller.ts).
 * v0.2.0 (этап 4.2): добавлены legalCurrent / consentsRequired / acceptConsents (версионные соглашения, backend: legal.controller.ts; DTO — LegalModels.kt).
 * v0.2.0 (этап 4.3): добавлены contacts / setPhone / addContact / updateContact / deleteContact (me-contacts.controller.ts)
 *   и tickets / ticket / createTicket / editTicket / archiveTicket (me-support.controller.ts); DTO — ProfileModels.kt. Старый support() оставлен.
 * v0.2.0 (этап 4.4): добавлены nutritionDicts / nutritionPlan / saveNutritionPlan / deleteNutritionPlan / feedings / cancelFeeding
 *   (nutrition.controller.ts); DTO — NutritionModels.kt. Старые nutrition(), nutritionCalc(), feeding() оставлены.
 * v0.2.0 (этап 4.5): добавлены sessions / session / cancelSession / addSessionMedia / deleteSessionMedia, customSkills / createCustomSkill /
 *   updateCustomSkill / deleteCustomSkill, addPlanItem / removePlanItem (training.controller.ts, pets.controller.ts); DTO — TrainingModels.kt.
 * v0.2.0 (этап 4.6): добавлены expenses / addExpense / editExpense / deleteExpense (me.controller.ts, me-expenses.controller.ts)
 *   и trustedDevices / revokeAllTrusted (auth-trust.controller.ts); DTO — ExpenseModels.kt. Отзыв одного устройства — существующий untrust().
 * v0.2.0 (этап 4.7): добавлены setMyAvatar / deleteMyAvatar / setPetAvatar / deletePetAvatar (user-avatars.controller.ts) и лёгкие чтения
 *   meAvatar / petAvatar / petsAvatars (те же маршруты, что me() / pet() / pets(), но с моделью из одного поля avatarUrl); DTO — AvatarModels.kt.
 */
interface HwpApi {
    // --- auth (без токена)
    @POST("auth/otp/request") suspend fun otpRequest(@Body b: OtpRequest): OtpRequestResp
    @POST("auth/otp/verify") suspend fun otpVerify(@Body b: OtpVerify): TokenResp
    @POST("auth/recovery/login") suspend fun recoveryLogin(@Body b: RecoveryLogin): TokenResp
    @POST("auth/logout") suspend fun logout(@Body b: RefreshReq): JsonObject
    @POST("auth/trusted/login") suspend fun trustedLogin(@Body b: TrustedLoginReq): TokenResp

    // --- доверенное устройство (с токеном): пометить устройство / отозвать доверие / список / отозвать все
    @POST("auth/trust") suspend fun trust(@Body b: TrustReq): TrustResp
    @DELETE("me/trusted-devices/{id}") suspend fun untrust(@Path("id") id: String): JsonObject
    @GET("me/trusted-devices") suspend fun trustedDevices(): List<TrustedDeviceDto>
    @POST("me/trusted-devices/revoke-all") suspend fun revokeAllTrusted(): JsonObject

    // --- версионные соглашения: актуальные версии (без токена) / что нужно подтвердить снова / подтвердить (с токеном)
    @GET("legal/current") suspend fun legalCurrent(): LegalList
    @GET("me/consents/required") suspend fun consentsRequired(): LegalList
    @POST("me/consents/accept") suspend fun acceptConsents(@Body b: LegalAcceptReq): LegalList

    // --- публичные справочники
    @GET("catalog/app-config") suspend fun appConfig(@Query("flavor") flavor: String): AppConfig
    @GET("catalog/offline-bundle") suspend fun offlineBundle(): OfflineBundle
    @GET("catalog/regions") suspend fun regions(): List<Region>
    @GET("catalog/breeds") suspend fun breeds(@Query("q") q: String?): List<BreedShort>
    @GET("catalog/foods") suspend fun foods(@Query("q") q: String?): List<Food>
    @GET("catalog/medications") suspend fun medications(@Query("q") q: String?): List<Medication>
    @GET("catalog/expense-categories") suspend fun expenseCategories(): List<ExpenseCategory>

    // --- профиль
    @GET("me") suspend fun me(): Me
    @POST("me/onboarding") suspend fun onboarding(@Body b: OnboardingReq): OnboardingResp
    @GET("me/settings") suspend fun settings(): Settings
    @PATCH("me/settings") suspend fun updateSettings(@Body b: Map<String, @JvmSuppressWildcards kotlinx.serialization.json.JsonElement>): Settings
    @POST("me/devices/push-token") suspend fun pushToken(@Body b: PushTokenReq): JsonObject
    @GET("me/notifications") suspend fun notifications(@Query("since") since: String?, @Query("limit") limit: Int = 50): Inbox
    @POST("me/notifications/ack") suspend fun ack(@Body b: AckReq): JsonObject
    @GET("me/today") suspend fun today(): Today
    @GET("me/clinics") suspend fun myClinics(): List<Clinic>
    @POST("me/clinics") suspend fun addClinic(@Body b: ClinicCreate): Clinic
    @DELETE("me/clinics/{id}") suspend fun deleteClinic(@Path("id") id: String): JsonObject
    @POST("me/symptom-check") suspend fun symptomCheck(@Body b: SymptomCheckReq): SymptomResult
    @POST("me/support") suspend fun support(@Body b: SupportReq): JsonObject
    @POST("me/delete") suspend fun requestDeletion(@Body b: DeleteReq): JsonObject

    // --- аватары (этап 4.7): загрузка (multipart, поле file) и удаление; чтение только поля avatarUrl
    @Multipart @POST("me/avatar") suspend fun setMyAvatar(@Part file: MultipartBody.Part): AvatarResp
    @DELETE("me/avatar") suspend fun deleteMyAvatar(): JsonObject
    @Multipart @POST("pets/{id}/avatar") suspend fun setPetAvatar(@Path("id") id: String, @Part file: MultipartBody.Part): AvatarResp
    @DELETE("pets/{id}/avatar") suspend fun deletePetAvatar(@Path("id") id: String): JsonObject
    @GET("me") suspend fun meAvatar(): AvatarHolder
    @GET("pets/{id}") suspend fun petAvatar(@Path("id") id: String): AvatarHolder
    @GET("pets") suspend fun petsAvatars(): List<PetAvatarItem>

    // --- расходы (этап 4.6): список с фильтрами, добавление, правка, удаление
    @GET("me/expenses") suspend fun expenses(@Query("petId") petId: String? = null, @Query("from") from: String? = null): ExpensesResp
    @POST("me/expenses") suspend fun addExpense(@Body b: ExpenseCreate): ExpenseDto
    @PATCH("me/expenses/{eid}") suspend fun editExpense(@Path("eid") eid: String, @Body b: ExpenseEdit): ExpenseDto
    @DELETE("me/expenses/{eid}") suspend fun deleteExpense(@Path("eid") eid: String): JsonObject

    // --- контакты пользователя (основной телефон + блок контактов)
    @GET("me/contacts") suspend fun contacts(): ContactsResp
    @PATCH("me/phone") suspend fun setPhone(@Body b: PhoneReq): JsonObject
    @POST("me/contacts") suspend fun addContact(@Body b: ContactReq): UserContactDto
    @PATCH("me/contacts/{id}") suspend fun updateContact(@Path("id") id: String, @Body b: ContactReq): UserContactDto
    @DELETE("me/contacts/{id}") suspend fun deleteContact(@Path("id") id: String): JsonObject

    // --- обращения в поддержку: список (активные / архив), история, создание, правка, архив
    @GET("me/support-tickets") suspend fun tickets(@Query("archived") archived: Boolean): List<TicketDto>
    @GET("me/support-tickets/{id}") suspend fun ticket(@Path("id") id: String): TicketDetail
    @POST("me/support-tickets") suspend fun createTicket(@Body b: TicketCreate): TicketDto
    @PATCH("me/support-tickets/{id}") suspend fun editTicket(@Path("id") id: String, @Body b: TicketEdit): TicketDto
    @POST("me/support-tickets/{id}/archive") suspend fun archiveTicket(@Path("id") id: String, @Body b: ArchiveReq): TicketDto

    // --- питомцы
    @GET("pets") suspend fun pets(): List<Pet>
    @POST("pets") suspend fun createPet(@Body b: PetInput): Pet
    @GET("pets/{id}") suspend fun pet(@Path("id") id: String): Pet
    @GET("pets/{id}/weights") suspend fun weights(@Path("id") id: String): Weights
    @POST("pets/{id}/weights") suspend fun addWeight(@Path("id") id: String, @Body b: WeightReq): JsonObject
    @GET("pets/{id}/vaccinations") suspend fun vaccinations(@Path("id") id: String): List<Vaccination>
    @POST("pets/{id}/vaccinations") suspend fun addVaccination(@Path("id") id: String, @Body b: VaccinationCreate): Vaccination
    @PATCH("pets/{id}/vaccinations/{vid}") suspend fun updateVaccination(@Path("id") id: String, @Path("vid") vid: String, @Body b: VaccinationUpdate): Vaccination
    @GET("pets/{id}/medications") suspend fun medCourses(@Path("id") id: String): List<MedCourse>
    @POST("pets/{id}/medications") suspend fun addCourse(@Path("id") id: String, @Body b: MedCourseCreate): JsonObject
    @PATCH("pets/{id}/medications/{cid}") suspend fun updateCourse(@Path("id") id: String, @Path("cid") cid: String, @Body b: Map<String, String>): JsonObject
    @GET("pets/{id}/administrations") suspend fun administrations(@Path("id") id: String, @Query("from") from: String? = null, @Query("to") to: String? = null): List<Administration>
    @POST("pets/{id}/administrations/{aid}") suspend fun markAdministration(@Path("id") id: String, @Path("aid") aid: String, @Body b: AdmMark): JsonObject
    @GET("pets/{id}/nutrition") suspend fun nutrition(@Path("id") id: String): Nutrition
    @POST("pets/{id}/nutrition/calc") suspend fun nutritionCalc(@Path("id") id: String, @Body b: NutritionCalcReq): NutritionCalc
    @POST("pets/{id}/feedings") suspend fun feeding(@Path("id") id: String, @Body b: FeedingReq): JsonObject

    // --- питание (этап 4.4): справочники, ручной план, журнал кормлений, отмена кормления
    @GET("nutrition/dictionaries") suspend fun nutritionDicts(): NutritionDicts
    @GET("pets/{id}/nutrition/plan") suspend fun nutritionPlan(@Path("id") id: String): NutritionPlanResp
    @PUT("pets/{id}/nutrition/plan") suspend fun saveNutritionPlan(@Path("id") id: String, @Body b: PlanReq): NutritionPlanResp
    @DELETE("pets/{id}/nutrition/plan") suspend fun deleteNutritionPlan(@Path("id") id: String): JsonObject
    @GET("pets/{id}/feedings") suspend fun feedings(@Path("id") id: String, @Query("from") from: String? = null, @Query("to") to: String? = null): List<FeedingEntry>
    @POST("pets/{id}/feedings/{fid}/cancel") suspend fun cancelFeeding(@Path("id") id: String, @Path("fid") fid: String): JsonObject

    @GET("pets/{id}/training") suspend fun training(@Path("id") id: String): Training
    @POST("pets/{id}/training/rebuild") suspend fun rebuildTraining(@Path("id") id: String): Training
    @POST("pets/{id}/training/sessions") suspend fun logSession(@Path("id") id: String, @Body b: SessionReq): JsonObject

    // --- дрессировка (этап 4.5): история и отмена занятий, файлы занятий, свои навыки, пункты плана
    @GET("pets/{id}/training/sessions") suspend fun sessions(@Path("id") id: String): List<SessionDto>
    @GET("pets/{id}/training/sessions/{sid}") suspend fun session(@Path("id") id: String, @Path("sid") sid: String): SessionDetail
    @POST("pets/{id}/training/sessions/{sid}/cancel") suspend fun cancelSession(@Path("id") id: String, @Path("sid") sid: String, @Body b: CancelReq): SessionDetail
    @Multipart @POST("pets/{id}/training/sessions/{sid}/media")
    suspend fun addSessionMedia(@Path("id") id: String, @Path("sid") sid: String, @Part file: MultipartBody.Part, @Part("durationSec") durationSec: RequestBody?): MediaDto
    @DELETE("pets/{id}/training/sessions/{sid}/media/{mid}") suspend fun deleteSessionMedia(@Path("id") id: String, @Path("sid") sid: String, @Path("mid") mid: String): JsonObject
    @GET("training/skills/custom") suspend fun customSkills(): List<CustomSkillDto>
    @POST("training/skills/custom") suspend fun createCustomSkill(@Body b: CustomSkillReq): CustomSkillDto
    @PATCH("training/skills/custom/{skillId}") suspend fun updateCustomSkill(@Path("skillId") skillId: String, @Body b: CustomSkillReq): CustomSkillDto
    @DELETE("training/skills/custom/{skillId}") suspend fun deleteCustomSkill(@Path("skillId") skillId: String): JsonObject
    @POST("pets/{id}/training/plan/items") suspend fun addPlanItem(@Path("id") id: String, @Body b: AddPlanItemReq): JsonObject
    @DELETE("pets/{id}/training/plan/items/{itemId}") suspend fun removePlanItem(@Path("id") id: String, @Path("itemId") itemId: String): JsonObject

    @GET("pets/{id}/report") suspend fun report(@Path("id") id: String, @Query("period") period: String): Report
}
