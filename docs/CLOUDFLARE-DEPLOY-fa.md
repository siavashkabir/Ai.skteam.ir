# راه‌اندازی روی Cloudflare (بدون Docker و بدون سرور جدا)

یک Worker هم سایت (React) و هم API (Hono) را سرو می‌کند. فایل‌های سایت از Static Assets می‌آیند (رایگان و بدون سقف)؛ فقط `/api/*` Worker را بیدار می‌کند.

## ۱) Supabase (مرورگر گوشی؛ در صورت نیاز حالت Desktop site)
1. در SQL Editor به‌ترتیب اجرا کنید: `20261206_0016_release_fixes.sql`، `20261207_0017_vault_and_ai_keys.sql` و `20261207_0018_personas_and_signed_uploads.sql` (اگر ۰۰۰۱ تا ۰۰۱۵ قبلاً اجرا شده‌اند).
2. Authentication ← URL Configuration:
   * **Site URL** را آدرس واقعی سایت بگذارید (مثلاً `https://sk-assistant.<حساب-شما>.workers.dev` یا دامنهٔ خودتان). اگر اینجا `localhost:3000` مانده باشد، لینک تأیید ایمیل به آن می‌رود. علت مشکل فعلی شما همین است.
   * در **Redirect URLs** همان آدرس و `https://…/**` را اضافه کنید.
3. Confirm email روشن باشد؛ برای تولید SMTP اختصاصی بگذارید و MFA را فعال کنید.

## ۲) GitHub (از Codespaces)
1. زیپ را در ریشهٔ مخزن باز کنید و جایگزین کنید (روی یک شاخهٔ جدید)، سپس فایل قفل قدیمی را پاک و دوباره بسازید:
   ```
   unzip -o skassistant-cloudflare.zip -d /tmp/new && cp -r /tmp/new/skassistant/. . 
   rm -f pnpm-lock.yaml && pnpm install
   pnpm check && pnpm test
   ```
2. فایل `wrangler.toml` را باز کنید و `SUPABASE_PUBLISHABLE_KEY` را با کلید publishable پروژهٔ Supabase خودتان عوض کنید (این کلید عمومی است).
3. `pnpm-lock.yaml` تازه را هم کامیت کنید (بدون آن، ساخت روی Cloudflare خطا می‌دهد) و پوش کنید.

## ۳) Cloudflare (داشبورد)
1. Workers & Pages ← Create ← **Import a repository** (اتصال به GitHub) ← مخزن را انتخاب کنید.
2. نام Worker باید همان `name` داخل `wrangler.toml` باشد: `ai-skteamir-cloud`.
3. Build command: `pnpm build`  —  Deploy command: `pnpm exec wrangler deploy`  (نام فیلدها ممکن است کمی فرق کند).
4. **Build variables** (جدا از متغیرهای اجرا): `VITE_SUPABASE_URL` و `VITE_SUPABASE_PUBLISHABLE_KEY`. بدون این دو ساخت عمداً متوقف می‌شود و پیام روشن می‌دهد.
5. آدرس و کلید Supabase در Build variables (`VITE_SUPABASE_URL` و `VITE_SUPABASE_PUBLISHABLE_KEY`) و در Worker runtime (`SUPABASE_URL` و `SUPABASE_PUBLISHABLE_KEY`) باید متعلق به یک پروژه باشند.
6. در Settings ← Variables and Secrets این‌ها را با نوع **Secret** اضافه کنید:
   `SUPABASE_SERVICE_ROLE_KEY` و `SK_PROVIDER_ENCRYPTION_KEY` (۶۴ کاراکتر هگز)، و اختیاری `SK_RUNNER_SECRET`.
   بدون دو Secret اول، ثبت امن کلید Provider و برخی عملیات سرور کار نمی‌کنند. کلید service_role هرگز در کد مرورگر یا مخزن نمی‌رود.

## ۳٫۵) Turso (اختیاری؛ لاگ مصرف توکن و کش)
1. در Turso یک دیتابیس بسازید (مثلاً `sk-logs`) و آدرس آن (`libsql://…`) و یک توکن دسترسی بگیرید.
2. آدرس را در `wrangler.toml` برای `TURSO_DATABASE_URL` بنویسید و توکن را به‌صورت **Secret** با نام `TURSO_AUTH_TOKEN` اضافه کنید.
3. جدول‌ها در اولین استفاده خودکار ساخته می‌شوند (فایل `turso/schema.sql` فقط برای ساخت دستی است). اگر Turso تنظیم نباشد، لاگ و کش فقط کنار گذاشته می‌شوند و چت کار می‌کند.

## ۴) بعد از دیپلوی
* `https://<آدرس-شما>/api/health` باید `{"status":"ok"}` بدهد.
* ثبت‌نام و تأیید ایمیل؛ سپس اولین مدیر (SQL Editor):
  ```sql
  update public.profiles set role = 'admin'
  where id = (select id from auth.users where email = 'EMAIL-SHOMA@example.com');
  ```
* از پنل مدیر: provider (آدرس پایهٔ OpenAI-سازگار مثل Apinex را خودتان وارد می‌کنید؛ فقط https)، تنظیمات صورت‌حساب (`/api/admin/billing`) و بسته‌ها (`/api/admin/packages`).
* **چند کلید برای هر provider:** `POST /api/admin/provider-keys` با `{ "providerId": "…", "apiKeys": ["کلید۱", "کلید۲"] }` (حداکثر ۲۰ تا در هر درخواست). روتر کلیدها را نوبتی (Round-Robin) می‌دهد، با خطای 429 کلید را موقتاً کنار می‌گذارد و کلید بعدی و سپس مدل بعدی را امتحان می‌کند. فعلاً رابط گرافیکی برای این بخش در پنل نیست؛ فقط API دارد.
* **ترتیب مدل‌های جایگزین (fallback):** `PUT /api/admin/route-targets` با `{ "category": "chat", "modelIds": ["…", "…"] }`.
* مصرف توکن‌ها: `GET /api/admin/usage/summary?days=7` (از Turso).

## سقف‌های پلن رایگان (طبق مستندات Cloudflare)
۱۰۰٬۰۰۰ درخواست در روز به Worker (فایل‌های سایت شامل نمی‌شوند)، ۱۰ میلی‌ثانیه زمان CPU در هر درخواست (انتظار برای پاسخ مدل یا Supabase حساب نمی‌شود)، ۵۰ درخواست خروجی در هر فراخوانی. استریم چت برای همین سقف بهینه شده است (پارس سبک و ارسال دسته‌ای)؛ اگر پاسخ‌های بسیار طولانی با خطای «Exceeded Resources» قطع شدند، `SK_MAX_OUTPUT_TOKENS` را کم کنید یا به پلن Paid بروید.
محدودیت نرخ درون‌حافظه‌ای فقط برای هر نمونهٔ Worker است؛ برای محدودیت سراسری یک قانون Rate Limiting در داشبورد Cloudflare اضافه کنید.

## رفع اشکال
* رنگ و قالب به‌هم‌ریخته: ساخت ناقص یا مسیر اشتباه است؛ لاگ Build را بررسی کنید و مطمئن شوید `pnpm build` موفق بوده و پوشهٔ `dist/public` ساخته شده است.
* `INTERNAL_ERROR` یا `SERVER_NOT_CONFIGURED`: یکی از Secretها یا متغیرهای Supabase تنظیم نشده است.
