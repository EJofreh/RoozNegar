# ROOZNEGAR 2.0 — سرور امن (مرحله چهارم)

این سرور بدون هیچ وابستگی خارجی با Node.js (نسخه ۲۲ یا بالاتر) کار می‌کند و هم فایل‌های برنامه را سرو می‌کند و هم API امن را ارائه می‌دهد.

## اجرا

```bash
# حالت عادی (کلید AI روی سرور است، نه در مرورگر)
OPENROUTER_API_KEY="sk-or-v1-..." node server/server.mjs
```

اگر کلید تنظیم نشود، برنامه و تحلیل محلی کار می‌کنند و فقط درخواست‌های AI پاسخ `503 ai_not_configured` می‌گیرند.

آدرس پیش‌فرض: `http://0.0.0.0:3000` — همین سرور `rooznegar/index.html` را در `/` سرو می‌کند، بنابراین Frontend و API هم‌مبدأ (same-origin) هستند.

## متغیرهای محیطی

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `PORT` | `3000` | پورت سرور |
| `HOST` | `0.0.0.0` | آدرس شنود |
| `RUZNEGAR_DB_PATH` | `server/data/ruznegar.sqlite` | مسیر پایگاه‌داده SQLite |
| `OPENROUTER_API_KEY` | خالی | کلید محرمانه؛ فقط روی سرور می‌ماند |
| `OPENROUTER_ALLOWED_MODELS` | ۴ مدل پیش‌فرض UI | فهرست مدل‌های مجاز با ویرگول |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | برای آزمون یا درگاه واسط |
| `OPENROUTER_SITE_URL` | `https://rooznegar.app` | هدر `HTTP-Referer` اوپن‌راوتر |
| `RUZNEGAR_AI_HOURLY_LIMIT` | `30` | سقف درخواست AI برای هر کاربر در ساعت |
| `COOKIE_SECURE` | خاموش | با `1` کوکی نشست همیشه `Secure` می‌شود (پشت HTTPS) |
| `RUZNEGAR_PUBLIC_ORIGINS` | خالی | فهرست مبدأهای مجاز با ویرگول (مثل `https://app.example.com`) برای وقتی سرور پشت پراکسی معکوس است؛ مبدأهای هم‌مبدأ خودکار پذیرفته می‌شوند |

## API

| متد و مسیر | احراز هویت | کار |
|---|---|---|
| `GET /api/health` | خیر | سلامت سرور، نسخه و اینکه کلید AI تنظیم است یا نه (بدون افشای کلید) |
| `POST /api/auth/register` | خیر | ثبت‌نام؛ رمز با `scrypt` (N=16384,r=8,p=1) هش و نشست با کوکی HttpOnly ساخته می‌شود |
| `POST /api/auth/login` | خیر | ورود؛ محدودیت ۱۰ تلاش ناموفق در ۵ دقیقه برای هر IP+نام کاربری |
| `POST /api/auth/demo` | خیر | ورود دمو به حساب سرور `demo` |
| `POST /api/auth/logout` | کوکی | ابطال نشست در پایگاه‌داده و پاک کردن کوکی |
| `GET /api/auth/me` | کوکی | کاربر جاری |
| `GET /api/state` | کوکی | دریافت پوشش داده کاربر (`exists`, `state`, `revision`, `updatedAt`) |
| `PUT /api/state` | کوکی | ذخیره با کنترل تعارض (`baseRevision`)؛ در تعارض `409` و داده سرور برمی‌گردد؛ کلید و PIN متن ساده حذف می‌شوند |
| `GET /api/state/history` | کوکی | نسخه جاری و فهرست ۱۰ نسخه قبلی ذخیره‌شده روی سرور |
| `POST /api/ai/chat` | کوکی | واسط امن AI؛ کلید فقط در هدر سمت سرور به اوپن‌راوتر می‌رود؛ سقف ساعتی و مدل مجاز |
| `POST /api/errors` | اختیاری | ثبت خطای Frontend (حداکثر ۱۰۰۰ کاراکتر، نگهداری ۵۰۰۰ رکورد آخر) |

نکات امنیتی:

- توکن نشست ۳۲ بایت تصادفی است؛ فقط SHA-256 آن در جدول `sessions` ذخیره می‌شود و توکن خام در کوکی `HttpOnly; SameSite=Strict; Path=/` می‌ماند.
- درخواست‌های تغییردهنده با هدر `Origin` ناسازگار رد می‌شوند (`403 bad_origin`).
- داده‌های کاربران با `user_id` جدا می‌شوند و هر کاربر فقط به داده خودش دسترسی دارد.
- پیش از جایگزینی نسخه سرور، نسخه قبلی در `state_history` نگه داشته می‌شود (۱۰ نسخه آخر).
- هدرهای امنیتی روی فایل‌های ایستا: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`.

## آزمون‌ها

- آزمون API با `curl` و پایگاه‌داده موقت.
- آزمون Frontend با `tests/phase4/phase4_test.cjs` (jsdom + سرور واقعی) — نیاز به نصب `jsdom` در محیط آزمون دارد:

```bash
NODE_PATH=/tmp/pwtest/node_modules node tests/phase4/phase4_test.cjs
```

- نگاشت PostgreSQL در `server/schema.postgres.sql` آمده است. پیاده‌سازی فعلی SQLite است تا بدون سرویس بیرونی و بدون وابستگی قابل اجرا باشد.
