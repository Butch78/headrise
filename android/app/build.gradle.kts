plugins {
    id("com.android.application")
}

android {
    namespace = "cards.fruit.headrise"
    compileSdk = 37
    defaultConfig {
        applicationId = "cards.fruit.headrise"
        minSdk = 29
        targetSdk = 36
        // Each release on GitHub has the number of its run, so the next one is always higher.
        val number = providers.gradleProperty("number").getOrElse("1").toInt()
        versionCode = number
        versionName = "1.0.$number"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    // The release comes out unsigned. Its key is never in this repository: see README.md.
    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint {
        warningsAsErrors = false
        abortOnError = true
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.work:work-runtime:2.11.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    // Android has it built in, and the tests on a computer do not.
    testImplementation("org.json:json:20250517")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("androidx.work:work-testing:2.11.0")
}
