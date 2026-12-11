# فهرست تغییرات

## روتر هوش مصنوعی، Turso، فایل‌ها و personas

* **روتر (`server/router.ts`)**: چند کلید برای هر provider (Apinex، Groq، OpenRouter و …)، چرخش نوبتی اتمیک در Postgres، 429/5xx ← کلید بعدی ← مدل بعدی (زنجیرهٔ fallback)، 401/403 ← کلید نامعتبر علامت می‌خورد؛ آدرس پایه از تنظیمات ادمین خوانده می‌شود. جایگزینی مدل فقط پیش از شروع استریم انجام می‌شود (متن تکراری نمی‌آید).
* **Turso (`server/turso.ts`)**: لاگ مصرف و کش تنظیمات اجرا (۶۰ ثانیه) با `@libsql/client/web`؛ اختیاری و بدون خطا اگر تنظیم نباشد.
* **آپلود با Signed URL**: بایت فایل‌ها مستقیم به Supabase می‌رود؛ Worker فقط URL می‌دهد و بعد متادیتا را ثبت می‌کند. آپلود مستقیم با نشست عضو بسته شد (مایگریشن ۰۰۱۸).
* **personas**: جدول و API؛ چت با `personaId` و `category: "coding"` (آمادهٔ WebContainers).
* پایگاه‌داده: مایگریشن ۰۰۱۷ (کلیدهای ادمین، زنجیرهٔ مدل‌ها، Vault) و ۰۰۱۸.
* ۷۰ تست واحد پاس شد (روتر، رمزنگاری، Turso، چت، فایل، persona). تایپ‌چک با stub برای Hono، Supabase و libSQL بدون خطا. اجرا نشده: `pnpm install/build` واقعی، دیپلوی، SQL روی Supabase، و اتصال واقعی به providerها.

## نسخهٔ Cloudflare (مرحلهٔ ۱ و ۲)

* بک‌اند از Express به **Hono روی Cloudflare Workers** منتقل شد (`server/worker.ts`)؛ Express، MySQL/Drizzle، tRPC، AWS SDK، Docker و کدهای Manus حذف شدند.
* رمزنگاری کلید provider با Web Crypto (سازگار با داده‌های قبلی؛ تست شده)، زمان‌بندی کاتالوگ با Cron Trigger، پارس سبک استریم برای سقف CPU پلن رایگان.
* `wrangler.toml` و `package.json` جدید؛ مایگریشن ۰۰۱۷: Vault رمزنگاری‌شده، مخزن کلیدهای ادمین با چرخش round-robin و زنجیرهٔ fallback مدل‌ها.
* راهنما: `docs/CLOUDFLARE-DEPLOY-fa.md`. فایل قفل قدیمی حذف شده؛ باید با `pnpm install` دوباره ساخته و کامیت شود.
* راستی‌آزمایی انجام‌شده: ۳۷ تست واحد، تایپ‌چک Worker با stub برای Hono و Supabase، بررسی import و وابستگی‌ها. اجرا نشده: `pnpm install` و `wrangler deploy` واقعی، و اجرای SQL روی Supabase.

---

## نسخهٔ قبلی (رفع باگ‌ها و چت شبیه ChatGPT)

## ۱. باگ‌های گزارش‌شده و وضعیت هرکدام

| # | مشکل | اصلاح | فایل‌ها |
|---|---|---|---|
| 1 | پاسخ دستیار ذخیره نمی‌شد (RLS اجازهٔ درج `assistant` را نمی‌داد) | پاسخ با کلید سرور ذخیره می‌شود | `server/chat.ts` |
| 2 | بعد از ۴۰ پیام مدل پیام‌های جدید را نمی‌دید | تاریخچه از جدیدترین پیام‌ها ساخته می‌شود (با بودجهٔ توکن) | `server/lib/chatContext.ts` |
| 3 | تأیید سفارش همیشه خطا می‌داد | تابع اتمیک `approve_order` فقط برای سرور؛ مدیر قبل از آن در سرور بررسی می‌شود | migration 0016، `server/admin.ts` |
| 4 | چت بدون اعتبار، سقف نرخ و بررسی تعلیق | بررسی تعلیق، موجودی، ۲۰ پیام در دقیقه، ثبت مصرف در دفتر کل (idempotent) | `server/chat.ts`، `server/lib/*` |
| 5 | عضو می‌توانست نتیجهٔ اجرای کار را جعل کند | ستون‌های وضعیت و شواهد فقط با کلید runner (`SK_RUNNER_SECRET`) نوشته می‌شوند؛ درج مستقیم هم با grant ستونی محدود شد | migration 0016، `server/jobs.ts` |
| 6 | احتمال خطای `permission denied` روی `private.is_admin()` | به `authenticated` اجازهٔ اجرا و استفاده از schema داده شد | migration 0016 |

## ۲. موارد کوچک‌تر که هم اصلاح شد

* OAuth و tRPC مربوط به Manus دیگر ثبت نمی‌شوند (هویت فقط Supabase است).
* سقف بدنهٔ JSON از ۵۰ مگابایت به ۱ مگابایت؛ rate limit سراسری؛ headerهای امنیتی؛ `trust proxy` با `SK_TRUST_PROXY_HOPS`.
* MFA مدیر قابل اجباری با `SK_REQUIRE_ADMIN_MFA=true` (بعد از ثبت اپ احراز هویت).
* `email_verified_at` بعد از تأیید ایمیل به‌روز می‌شود (trigger).
* سفارش فقط از روی بستهٔ تعریف‌شده توسط مدیر ساخته می‌شود (قیمت و اعتبار را مرورگر تعیین نمی‌کند)؛ حداکثر ۵ سفارش در انتظار.
* موجودی از کل دفتر کل حساب می‌شود، نه فقط ۲۰۰ ردیف آخر.
* تعلیق عضو برای مدیر (`POST /api/admin/members/:id/suspend`) و پنل‌های API بسته‌ها و تنظیمات صورت‌حساب.
* سیستم‌پرامپت مدیر و سیاست مسیریابی مدل در چت اعمال می‌شوند؛ مدل جایگزین (fallback) در صورت خطا پیش از شروع استریم.
* ستون‌های `files`، `workspaces`، `service_connections` با grant ستونی از دست‌کاری مستقیم محافظت شدند.

## ۳. قابلیت‌های جدید (شبیه ChatGPT)

استریم پاسخ، دکمهٔ توقف، تولید دوبارهٔ پاسخ، رندر مارک‌داون و کد، فهرست گفت‌وگوها با جست‌وجو، تغییر نام، بایگانی و حذف، نمایش اعتبار، رابط سه‌زبانه و واکنش‌گرا برای موبایل.
برای اندروید: API نسخه‌دار `docs/API-v1.md`، `GET /api/v1/meta`، حذف حساب و خروجی داده.

## ۴. چه چیزی چک شد و چه چیزی نشد

**چک شد:** ۲۳ تست واحد (تاریخچه، صورت‌حساب، پارس استریم، مسیریابی provider، rate limit، پارس سمت کلاینت) پاس شد؛ نحو همهٔ فایل‌های TypeScript درست است؛ نوع‌ها در فایل‌های سرور با stub برای کتابخانه‌های بیرونی بدون خطا بررسی شد؛ کامپوننت چت برای سه زبان رندر می‌شود (با stub برای آیکون‌ها و Supabase).

**چک نشد (به اینترنت و دسترسی نیاز دارد):** `pnpm install` و `pnpm check` و `pnpm build` واقعی؛ اجرای migration روی Supabase واقعی؛ اتصال واقعی به provider هوش مصنوعی؛ ظاهر واقعی رابط در مرورگر. **قبل از انتشار این‌ها را حتماً اجرا کنید** (مراحل در `RELEASE-CHECKLIST-fa.md`).

## ۵. تغییر رفتارهایی که باید بدانید

* `X-Frame-Options: DENY` است؛ سایت داخل iframe باز نمی‌شود.
* `/api/trpc` و `/api/oauth/*` وجود ندارند.
* `/api/ai/chat` همچنان کار می‌کند (برای کلاینت قدیمی) ولی `/api/v1/chat/stream` مسیر اصلی است.
* ساخت سفارش بدون بستهٔ فعال ممکن نیست؛ اول از پنل مدیر بسته تعریف کنید.
* بدون `SUPABASE_SERVICE_ROLE_KEY` چت و تأیید سفارش کار نمی‌کنند (قبلاً فقط برای jobs لازم بود).

---

# دور تعمیر ۲۰۲۶-۱۲-۱۱ (شاخهٔ `fix/ai-panel-sync-seo-android`)

## رفع باگ‌های مسدودکننده
* **آدرس‌های گم‌شده:** `GET/PUT /api/admin/billing/payment-info`، `GET/PUT /api/admin/billing/packages`، `GET /api/billing/payment-info` (برای عضو)، `POST/GET /api/broadcast`، `GET/PATCH /api/admin/inbox` و `POST/GET /api/support/tickets`. همه در `server/adminConsoleRoutes.ts`.
* **کلید GitHub و Supabase:** مقدار با `encryptSecret` و AAD اختصاصی (`workspace|integration|owner|provider`) ذخیره می‌شود؛ دیگر `encrypted_secret` تهی نیست. تست با کلید ذخیره‌شده: `POST /api/workspaces/:id/integrations/:id/test`. حذف اتصال هم اضافه شد. کلید هرگز در پاسخ API برنمی‌گردد.
* **اعتبار هدیه:** هنگام خواندن پروفایل (اولین ورود هر عضو) مقدار `free_grant_credits` با `idempotency_key = free-grant:<userId>` واریز می‌شود. migration پیش‌فرض ۵۰ و پرکردن اعضای قدیمی را انجام می‌دهد.
* **تیکت پشتیبانی:** جدول `support_tickets` در migration ساخته شد و در تب «صندوق پیام و تیکت» پنل مدیر با شمارنده دیده می‌شود.
* **آپلود فایل:** صفحهٔ تکراری و شکستهٔ `components/views` حذف شد. `FileVault` با مراحل سیگنال، درصد پیشرفت، پیام فارسی و حذف/دانلود جای آن آمد. آیکون «+» در چت و استودیو، پیوست را آپلود و به مدل می‌رساند (فایل متنی داخل پیام، فایل دودیویی با نام و نوع).

## هوش مصنوعی
* دو پروفایل مستقل `assistant_profiles` (`member` و `admin`): لحن، سبک، زبان، temperature، top_p، max_tokens و حالت تاریخچه. پروفایل از روی نقش کاربر در زمان اجرا انتخاب می‌شود.
* قاعدهٔ هویت («دستیار هوشمند پنل SK Team هستم») در سرور و بیرون از پرامپت قابل ویرایش است.
* نوشتن persona فقط برای مدیر؛ `personaId` عضو در چت نادیده گرفته می‌شود.
* temperature به درخواست provider می‌رود و در خطای ۴۰۰ یک‌بار با دمای کمتر دوباره تلاش می‌شود. مهلت اولین بایت ۸ ثانیه شد تا جانشینی مدل نامرئی بماند.

## رسانه
* `GET /api/media/estimate`، `GET /api/media/jobs/:id/outputs` (لینک امضاشده)، `POST /api/media/jobs/:id/cancel` (آزادسازی اعتبار) و `POST .../outputs/:outputId/save` برای «ذخیره در فایل‌های من».
* کارت نتیجه با پیش‌نمایش تصویر/ویدیو/صدا، دانلود، حجم و ابعاد واقعی، صف کارهای اخیر و هزینهٔ تخمینی. مشخصات خروجی (فرمت، نسبت، رزولوشن، fps، بیت‌ریت، مدت) از کاربر گرفته و در `params.spec` ذخیره می‌شود.

## سئو و فایل‌های ایستا
* `robots.txt`، `sitemap.xml`، `favicon.ico`، `apple-touch-icon.png`، `og-image.png` و `manifest.webmanifest` واقعی در `client/public`.
* `noindex` برداشته شد؛ canonical، description و og/twitter با تصویر اضافه شد؛ `maximum-scale=1` از viewport حذف شد.

## رابط
* کادر نوشتار چت بزرگ و چندخطی با رشد خودکار، منوی «+» (پیوست، عکس/دوربین، میکروفون، گفتگوی جدید)، پیش‌نمایش پیوست، نشانگر «در حال نوشتن» و وضعیت «ارسال شد/خوانده شد».
* تم روز و شب با ذخیرهٔ انتخاب؛ رنگ حباب کاربر آبی نئون و پاسخ دستیار خاکستری آرام.
* تب‌های «پروفایل اعضا و مدیر» و «صندوق پیام و تیکت» در پنل مدیر.

## اندروید
* بیلد release بدون keystore واقعی متوقف می‌شود (دیگر امضای debug ندارد). مقادیر از `SK_ANDROID_KEYSTORE_PATH`، `SK_ANDROID_KEYSTORE_PASSWORD`، `SK_ANDROID_KEY_ALIAS`، `SK_ANDROID_KEY_PASSWORD` یا `android/keystore.properties`.
* `versionName` پیش‌فرض ۱٫۱٫۰ و `versionCode` ۲ (قابل تنظیم با `SK_ANDROID_VERSION_NAME/CODE`).
