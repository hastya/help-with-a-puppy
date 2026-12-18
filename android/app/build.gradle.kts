import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

/*
 * ДЛЯ РАЗРАБОТЧИКА
 *  - API_BASE_URL — адрес сервера по умолчанию. На этапе разработки сервер = локальный ПК:
 *      эмулятор Android → http://10.0.2.2:3001/api/v1/
 *      телефон в той же Wi‑Fi сети → http://<IP_ПК>:3001/api/v1/  (адрес можно сменить на экране входа)
 *    После переноса в облако: -PapiBaseUrl=https://api.<домен>/api/v1/ (или правка defaultApiUrl ниже).
 *  - Подпись release: файл keystore.properties в папке android/ (см. docs/RUSTORE_PUBLISHING.md).
 *    Если файла нет — release подписывается debug-ключом (только для внутренних тестов!).
 *  - Флейворы: rustore (RuStore Push) и play (FCM, на будущее). Различаются BuildConfig.STORE.
 */
val defaultApiUrl = (project.findProperty("apiBaseUrl") as String?) ?: "http://10.0.2.2:3001/api/v1/"
val prodApiUrl = (project.findProperty("prodApiUrl") as String?) ?: "https://api.helpwithapet.ru/api/v1/"
val rustorePushProjectId = (project.findProperty("rustorePushProjectId") as String?) ?: ""

val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "ru.helpwithapet.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "ru.helpwithapet.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 2           // [v0.2.0] было 1
        versionName = "0.2.0"    // [v0.2.0] было "0.1.0"
        buildConfigField("String", "RUSTORE_PUSH_PROJECT_ID", "\"$rustorePushProjectId\"")
        resourceConfigurations += listOf("ru", "en")
    }

    signingConfigs {
        if (keystoreProps.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            buildConfigField("String", "API_BASE_URL", "\"$defaultApiUrl\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            buildConfigField("String", "API_BASE_URL", "\"$prodApiUrl\"")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    flavorDimensions += "store"
    productFlavors {
        create("rustore") { dimension = "store"; buildConfigField("String", "STORE", "\"rustore\"") }
        create("play") { dimension = "store"; buildConfigField("String", "STORE", "\"play\"") }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation("androidx.core:core-splashscreen:1.0.1")

    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-kotlinx-serialization:2.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")

    testImplementation("junit:junit:4.13.2")
}
