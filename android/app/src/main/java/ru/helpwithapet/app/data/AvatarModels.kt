package ru.helpwithapet.app.data

import kotlinx.serialization.Serializable

/*
 * v0.2.0 ДОБАВЛЕН ФАЙЛ (этап 4.7). ДЛЯ РАЗРАБОТЧИКА: DTO аватаров (backend: user-avatars.controller.ts). Сервер отдаёт подписанную ссылку avatarUrl
 * (стабильна в течение часа) в GET me, GET pets, GET pets/:id и после загрузки. В основные модели (Models.kt: Me, Pet) поле не добавлялось:
 * для аватаров есть отдельные лёгкие методы API (meAvatar, petAvatar, petsAvatars) с теми же маршрутами, которые читают только это поле.
 */
@Serializable data class AvatarResp(val avatarUrl: String? = null)
@Serializable data class AvatarHolder(val avatarUrl: String? = null)
@Serializable data class PetAvatarItem(val id: String, val avatarUrl: String? = null)
