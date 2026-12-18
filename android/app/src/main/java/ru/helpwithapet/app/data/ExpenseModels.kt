package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.6). ДЛЯ РАЗРАБОТЧИКА: DTO расходов (backend: me.controller.ts GET/POST/DELETE me/expenses, me-expenses.controller.ts PATCH me/expenses/:eid)
 * и доверенных устройств (auth-trust.controller.ts GET me/trusted-devices). У ExpenseCreate и ExpenseEdit нет значений по умолчанию намеренно:
 * petId = null в ExpenseEdit кодируется явно и переводит расход в «общий» (сервер проверяет наличие ключа).
 */
@Serializable data class ExpensePet(val id: String, val name: String = "")
@Serializable data class ExpenseDto(
    val id: String, val amount: Flex = null, val title: String? = null, val spentOn: String, val petId: String? = null, val categoryId: String? = null,
    val category: ExpenseCategory? = null, val pet: ExpensePet? = null,
)
@Serializable data class ExpensesResp(val items: List<ExpenseDto> = emptyList(), val total: Flex = null)
@Serializable data class ExpenseCreate(val petId: String?, val categoryId: String, val amount: Double, val spentOn: String?, val title: String?)
@Serializable data class ExpenseEdit(val categoryId: String, val amount: Double, val spentOn: String, val title: String?, val petId: String?)
@Serializable data class TrustedDeviceDto(
    val id: String, val installId: String = "", val platform: String? = null, val model: String? = null,
    val lastSeenAt: String? = null, val trustedAt: String? = null, val expiresAt: String? = null,
)
