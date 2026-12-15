import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.lifeos.notify"
    // Same SDK levels as apps/workspace/src-tauri/gen/android/app (POST_NOTIFICATIONS needs 33+,
    // canScheduleExactAlarms 31+).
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
    // Plugin.onResume(AppCompatActivity) is overridden, so AppCompat must be on the compile classpath.
    implementation("androidx.appcompat:appcompat:1.7.1")
    // NotificationCompat (MessagingStyle, InboxStyle, chronometer), RemoteInput, Person, channels.
    implementation("androidx.core:core:1.13.1")
    implementation(project(":tauri-android"))
}
