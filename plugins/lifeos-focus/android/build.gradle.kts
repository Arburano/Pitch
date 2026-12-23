import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.lifeos.focus"
    // Same SDK levels as apps/workspace/src-tauri/gen/android/app.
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
    // NotificationCompat for the «Remind» mode.
    implementation("androidx.core:core:1.13.1")
    implementation(project(":tauri-android"))
    // The current task: ShadeState. tauri-build names the Gradle project after the crate's `links`.
    implementation(project(":tauri-plugin-lifeos-notify"))
    testImplementation("junit:junit:4.13.2")
    // android.jar has only stubs of org.json in local tests.
    testImplementation("org.json:json:20240303")
}
