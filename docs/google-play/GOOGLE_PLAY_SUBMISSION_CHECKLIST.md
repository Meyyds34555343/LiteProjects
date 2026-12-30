# Google Play Submission Checklist — CoinDuel (`com.shadowcandle.coinduel`)

Everything required for **Google Play Console** is packaged in this repository:

## 1. Ready-to-Upload Store Listing & Policy Files
- **Copy-paste listing (EN + ZH) & questionnaire answers:** `docs/google-play/STORE_LISTING.md`
- **Privacy Policy (live HTTPS URL):** `docs/privacy.html` → `https://meyyds34555343.github.io/LiteProjects/privacy.html`
- **Data Safety CSV (import directly in Play Console):** `docs/google-play/DATA_SAFETY_CSV.csv`
- **App Icon (`512×512` PNG):** `docs/google-play/app_icon_512x512.png`
- **Feature Graphic (`1024×500` PNG):** `docs/google-play/feature_graphic_1024x500.png`
- **Landscape Phone & Tablet Screenshots (`1280×720` PNG):** `docs/google-play/screenshots/01..04_*.png`
- **Android Mipmap Launcher Icons (`mdpi`–`xxxhdpi`):** `CoinDuel2D/settings/icons/google-play/mipmap-*/ic_launcher.png`

## 2. Building the Signed `.aab` (Android App Bundle)
Because this Windows PC does not currently have **JDK 17** or **Android Studio / Android SDK (API 36) / NDK r28c** installed, the final `.aab` binary must be compiled right after installing those tools:

1. Install **Eclipse Temurin JDK 17** (`JAVA_HOME` checked) and **Android Studio** (SDK **API 36**, Build-Tools 36.x, **NDK r28c+**, CMake 3.22+).
2. Generate your private upload keystore (stored outside git):
   ```powershell
   .\CoinDuel2D\tools\make-android-keystore.ps1
   ```
3. Open `CoinDuel2D/` in **Cocos Creator 3.8.8** → **Project → Build → Import Build Configuration** → select `CoinDuel2D/tools/android-build-config.json`.
   - Set **Keystore Path** to your generated `coinduel-upload.jks` and enter your keystore/alias password.
   - Verify **Google Play App Bundle (`.aab`)** is ON, **Debug** is OFF, **Target API** is `36`, **ABI** includes `arm64-v8a`, and **Orientation** is Landscape.
4. Click **Build**, ensure `<uses-permission android:name="android.permission.VIBRATE" />` is in `AndroidManifest.xml`, then click **Make**.
5. Upload `CoinDuel2D/build/android-google-play/proj/build/CoinDuel/outputs/bundle/release/CoinDuel-release.aab` to **Google Play Console → Testing → Internal testing** (or Production).
