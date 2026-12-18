package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.3). ДЛЯ РАЗРАБОТЧИКА: DTO контактов пользователя (backend: me-contacts.controller.ts)
 * и обращений в поддержку (backend: me-support.controller.ts).
 * ВАЖНО: у ContactReq, PhoneReq, TicketEdit, ArchiveReq нет значений по умолчанию намеренно: поля со значением по умолчанию
 * не кодируются kotlinx.serialization, а сервер очищает поле только если ключ пришёл со значением null.
 */
@Serializable data class Messenger(val code: String, val nameRu: String = "")
@Serializable data class UserContactDto(val id: String, val messenger: String? = null, val nick: String? = null, val phone: String? = null, val email: String? = null, val comment: String? = null)
@Serializable data class ContactsResp(val phoneMain: String? = null, val contacts: List<UserContactDto> = emptyList(), val messengers: List<Messenger> = emptyList())
@Serializable data class ContactReq(val messenger: String?, val nick: String?, val phone: String?, val email: String?, val comment: String?)
@Serializable data class PhoneReq(val phone: String?)

@Serializable data class TicketDto(
    val id: String, val subject: String, val message: String, val status: String = "open", val reply: String? = null, val repliedAt: String? = null,
    val editedAt: String? = null, val createdAt: String, val archived: Boolean = false, val answered: Boolean = false, val canEdit: Boolean = false,
)
@Serializable data class TicketEvent(val id: String, val actor: String = "user", val action: String, val fromStatus: String? = null, val toStatus: String? = null, val text: String? = null, val createdAt: String)
@Serializable data class TicketDetail(
    val id: String, val subject: String, val message: String, val status: String = "open", val reply: String? = null, val repliedAt: String? = null,
    val editedAt: String? = null, val createdAt: String, val archived: Boolean = false, val answered: Boolean = false, val canEdit: Boolean = false,
    val events: List<TicketEvent> = emptyList(),
)
@Serializable data class TicketCreate(val subject: String, val message: String)
@Serializable data class TicketEdit(val subject: String?, val message: String?)
@Serializable data class ArchiveReq(val archived: Boolean)
