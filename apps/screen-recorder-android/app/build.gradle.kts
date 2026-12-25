plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Personal, sideloaded tool: plain Android framework only (no AndroidX, no third-party SDKs, no INTERNET permission).
android {
    namespace = "uz.ds.recorder"
    compileSdk = 34

    defaultConfig {
        applicationId = "uz.ds.recorder"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        // The debug build (debug key) is the one to install on the owner's phone.
        debug {
            isDebuggable = true
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
