// Android-клиент Help with a pet (Kotlin + Jetpack Compose).
// Сборка: ./gradlew assembleRustoreDebug  (APK для теста)  |  ./gradlew bundleRustoreRelease (для RuStore)
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // TODO(RuStore Push): при подключении SDK добавить репозиторий VK/RuStore из документации
        // https://www.rustore.ru/help/sdk/push-notifications — и зависимость ru.rustore.sdk:pushclient
    }
}
rootProject.name = "HelpWithAPet"
include(":app")
