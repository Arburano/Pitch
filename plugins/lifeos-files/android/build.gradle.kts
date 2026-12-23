import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.lifeos.files"
    // Same SDK levels as apps/workspace/src-tauri/gen/android/app (EXTRA_INITIAL_URI needs 26+,
    // moveDocument 24+).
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
    // ActivityResult of the @ActivityCallback (folder picker); the same version appcompat 1.7.1 pulls in.
    implementation("androidx.activity:activity:1.8.0")
    implementation(project(":tauri-android"))
}
