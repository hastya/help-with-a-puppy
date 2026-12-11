# kotlinx.serialization: сохраняем сгенерированные сериализаторы моделей API
-keepattributes *Annotation*, InnerClasses, Signature, Exceptions
-keep,includedescriptorclasses class ru.helpwithapet.app.**$$serializer { *; }
-keepclassmembers class ru.helpwithapet.app.** { *** Companion; }
-keepclasseswithmembers class ru.helpwithapet.app.** { kotlinx.serialization.KSerializer serializer(...); }
# Retrofit
-keep,allowobfuscation interface ru.helpwithapet.app.data.HwpApi
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**

# Tink (security-crypto) ссылается на аннотации errorprone, которых нет в рантайме
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
