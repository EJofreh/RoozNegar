# ساخت و امضای APK روزنگار

## بسته نهایی

- فایل: `files/Ruznegar-2.1.0-Cafebazaar.apk` (بسته‌های قبلی: `files/Ruznegar-2.0.2-Cafebazaar.apk`، `2.0.1` و `2.0.0`)
- نام بسته: `com.ruznegar.app`
- نسخه: `versionName = 2.1.0` و `versionCode = 5` (شامل موتور تم و Theme Studio و کارت ملایم صفحه اول)
- حداقل اندروید: ۷ (API 24)، هدف: اندروید ۱۴ (API 34)
- امضا: APK Signature Scheme v2 و v3 (برای minSdk 24 کافی است)

## کلید امضا

کلید در `android/ruznegar-release.keystore` ذخیره شده است:

- نام مستعار (alias): `ruznegar`
- رمز مخزن و کلید: `Ruznegar@2026`
- نوع: PKCS12، RSA 2048

این کلید را گم نکنید. برای هر به‌روزرسانی بعدی در کافه‌بازار باید APK با همین کلید امضا شود. فایل کلید را در جای امن نگه دارید و در اختیار دیگران نگذارید.

## مراحل ساخت (برای نسخه‌های بعدی)

پیش‌نیاز: Java 17، ابزار `apktool` (نسخه ۲.۹.۳ آزمایش شد) و Android build-tools 34 (`aapt2`, `zipalign`, `apksigner`).

```bash
# 1) باز کردن APK اصلی
java -jar apktool.jar d -f -o work/apk files/DentalApp-Cafebazaar.1.0.apk

# 2) جایگزینی فایل‌های وب
rm -rf work/apk/assets/public
cp -r rooznegar work/apk/assets/public
rm -f work/apk/assets/public/AndroidManifest.xml

# 3) بالا بردن نسخه در work/apk/apktool.yml (versionCode و versionName)

# 4) ساخت، ترازبندی و امضا
java -jar apktool.jar b work/apk -o work/unsigned.apk --use-aapt2
zipalign -f -p 4 work/unsigned.apk work/aligned.apk
apksigner sign --ks android/ruznegar-release.keystore --ks-key-alias ruznegar \
  --ks-pass 'pass:Ruznegar@2026' --key-pass 'pass:Ruznegar@2026' \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out files/Ruznegar-<نسخه>-Cafebazaar.apk work/aligned.apk
```

## بررسی بسته

```bash
apksigner verify --min-sdk-version 24 files/Ruznegar-2.1.0-Cafebazaar.apk
aapt dump badging files/Ruznegar-2.1.0-Cafebazaar.apk | head -3
unzip -l files/Ruznegar-2.1.0-Cafebazaar.apk | grep -E 'assets/public/(index.html|theme-engine.js)'
```

## اتصال به سرور

APK آفلاین‌اول است و بدون سرور کامل کار می‌کند. فایل‌های وب داخل APK از منبع محلی بارگذاری می‌شوند؛ بنابراین همگام‌سازی و ورود سروری در APK فعلی فعال نیست و فقط با نسخه وبِ سروشده از سرور کار می‌کند. برای فعال کردن آن در نسخه بعدی، باید یا صفحه از همان دامنه سرور در WebView بارگذاری شود یا یک لایه بومی امن برای درخواست‌ها اضافه شود؛ قرار دادن کلید یا رمز در APK مجاز نیست.
