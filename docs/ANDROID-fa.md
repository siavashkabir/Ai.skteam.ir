# اپ اندروید SK Team

اپ اندروید همان کلاینت React است که با Capacitor 6 در WebView اجرا می‌شود.
فایل‌های وب داخل اپ هستند. فقط API از `https://ai.skteam.ir` می‌آید.

## پیش‌نیازها

- Android Studio با SDK 34
- JDK 17
- `ANDROID_HOME` تنظیم‌شده

## ساخت پروژه

```bash
pnpm install
pnpm mobile:sync      # build با VITE_PLATFORM=android و سپس cap sync
pnpm mobile:open      # باز کردن پروژه در Android Studio
```

`pnpm mobile:check` وضعیت JDK، SDK و پوشه `android/` را بررسی می‌کند.

## ساخت keystore

```bash
keytool -genkey -v -keystore skteam-release.jks -keyalg RSA -keysize 2048 \
  -validity 10000 -alias skteam
```

فایل `android/keystore.properties` بسازید. این فایل در git نیست.

```properties
storeFile=../skteam-release.jks
storePassword=...
keyAlias=skteam
keyPassword=...
```

اگر این فایل نباشد، build release با امضای debug ساخته می‌شود و هشدار می‌دهد.

## خروجی

```bash
pnpm mobile:apk   # android/app/build/outputs/apk/release/app-release.apk
pnpm mobile:aab   # android/app/build/outputs/bundle/release/app-release.aab
```

`versionCode` از متغیر `SK_ANDROID_VERSION_CODE` می‌آید (پیش‌فرض ۱).
`versionName` از نسخه `package.json` می‌آید.

## نصب و تست روی گوشی

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
adb shell am start -a android.intent.action.VIEW -d "skteam://auth/callback"
```

## Deep link

طرح `skteam://` برای بازگشت از ورود و پرداخت است. صفحه بازگشت پرداخت
`https://ai.skteam.ir/app/payment/return` است. وضعیت پرداخت فقط از سرور خوانده
می‌شود، نه از URL.

## Push

اپ بعد از ورود، اجازه اعلان می‌گیرد و توکن FCM را در `POST /api/push/register`
ثبت می‌کند. برای فعال‌کردن FCM:

1. در Firebase Console یک اپ اندروید با `ir.skteam.ai` بسازید.
2. `google-services.json` را در `android/app/` بگذارید.
3. فایل در `.gitignore` است و نباید commit شود.

ارسال Push از سرور در این بسته پیاده نشده است. فقط توکن ثبت می‌شود.

## آیکون و splash

اگر `assets/icon.png` و `assets/splash.png` را گذاشتید:

```bash
npx @capacitor/assets generate --android
```

در غیر این صورت آیکون ساده SK استفاده می‌شود. آن را جایگزین کنید.

## انتشار

- کافه‌بازار و مایکت: فایل APK یا AAB را آپلود کنید.
- Google Play: برای فروش اعتبار دیجیتال باید Google Play Billing استفاده شود.
  پرداخت زرین‌پال داخل اپ برای Play مناسب نیست.

## محدودیت‌ها

- میکروفون و آپلود فایل به مجوز اندروید نیاز دارند.
- صوت زنده تا وصل‌شدن provider پیام `VOICE_PROVIDER_NOT_CONNECTED` می‌دهد.
