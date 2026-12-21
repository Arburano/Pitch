import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.lifeos.ytdlp"
    // Same SDK levels as apps/archive/src-tauri/gen/android/app (Service.onTimeout(int, int) needs 35+).
    compileSdk = 37

    defaultConfig {
        minSdk = 24
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.1")
    // NotificationCompat, ServiceCompat.startForeground with a service type (1.12+).
    implementation("androidx.core:core:1.13.1")
    // yt-dlp + Python + ffmpeg, the same version as the Flutter app. GPL-3.0: see
    // docs/port/DECISIONS.md before giving the APK to anyone. The app must set
    // packaging.jniLibs.useLegacyPackaging = true: they run from the native library folder.
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation("io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1")
    implementation(project(":tauri-android"))
}
