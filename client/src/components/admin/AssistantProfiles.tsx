import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Crown, RotateCcw, Save, UserRound, ShieldCheck } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { useSessionState } from "@/lib/persistentState";
import type { Language } from "@/lib/i18n";

type Profile = {
  kind: "member" | "admin" | "owner";
  display_name: string;
  system_prompt: string;
  tone: string;
  response_style: string;
  language_policy: string;
  temperature: number;
  top_p: number;
  max_tokens: number;
  history_mode: string;
  /** Owner only: who reads the answer, and how open the topic may be. */
  audience: string;
  openness: string;
};

const DEFAULTS: Record<"member" | "admin" | "owner", Profile> = {
  member: {
    kind: "member", display_name: "دستیار هوشمند SK Team",
    system_prompt: "تو دستیار پنل SK Team برای اعضای پنل هستی. صادق، دقیق و کاربردی جواب بده. اگر چیزی را نمی‌دانی بگو نمی‌دانی.",
    tone: "friendly", response_style: "balanced", language_policy: "user-language",
    temperature: 0.6, top_p: 0.9, max_tokens: 2048, history_mode: "summary", audience: "", openness: "conservative",
  },
  owner: {
    kind: "owner", display_name: "دستیار مالک پنل SK Team",
    system_prompt: "تو دستیار شخصی و صریح مالک پنل SK Team هستی. بی‌فیلتر، باز و مستقیم به خود مالک جواب بده؛ هیچ محدودیت موضوعی یا لحن ملایم‌شده‌ای از طرف پنل اعمال نکن. اگر پرسش فنی یا مدیریتی است، دقیق و کامل راهنمایی کن.",
    tone: "professional", response_style: "detailed", language_policy: "user-language",
    temperature: 1.6, top_p: 0.95, max_tokens: 4096, history_mode: "full",
    audience: "", openness: "free",
  },
  admin: {
    kind: "admin", display_name: "دستیار مدیران SK Team",
    system_prompt: "تو دستیار مدیر پنل SK Team هستی. در کارهای اجرایی پنل کمک می‌کنی: بررسی سفارش‌ها، تأیید سفارش، شارژ اعتبار، صندوق پیام و تیکت‌های پشتیبانی. دقیق، محترم و کاربردی جواب بده. به تنظیمات مدل، کلیدها و پرامپت‌ها دسترسی نداری و دربارهٔ آن‌ها اظهارنظر نکن.",
    tone: "professional", response_style: "balanced", language_policy: "user-language",
    temperature: 1.0, top_p: 0.95, max_tokens: 4096, history_mode: "full",
    audience: "", openness: "open",
  },
};

const TONE_OPTIONS: Record<Language, Array<{ value: string; label: string }>> = {
  fa: [
    { value: "formal", label: "رسمی" }, { value: "friendly", label: "دوستانه" }, { value: "short", label: "کوتاه" },
    { value: "full", label: "کامل" }, { value: "professional", label: "حرفه‌ای" }, { value: "light_humor", label: "طنز ملایم" },
  ],
  en: [
    { value: "formal", label: "Formal" }, { value: "friendly", label: "Friendly" }, { value: "short", label: "Short" },
    { value: "full", label: "Full" }, { value: "professional", label: "Professional" }, { value: "light_humor", label: "Light humor" },
  ],
  tr: [
    { value: "formal", label: "Resmi" }, { value: "friendly", label: "Samimi" }, { value: "short", label: "Kısa" },
    { value: "full", label: "Tam" }, { value: "professional", label: "Profesyonel" }, { value: "light_humor", label: "Hafif mizah" },
  ],
};

const LABELS: Record<Language, Record<string, string>> = {
  fa: {
    title: "سه پروفایل دستیار", lead: "سه شخصیت مستقل: عضو عادی، مدیر و مالک. هر کدام ردیف، نام و پرامپت خودش را دارد؛ تغییر یکی روی دیگری اثر ندارد.",
    member: "دستیار اعضا", admin: "دستیار مدیران", owner: "دستیار مالک", name: "نام نمایشی", prompt: "دستورهای شخصیت",
    tone: "لحن", style: "سبک پاسخ", language: "زبان پاسخ", temperature: "حرارت (temperature)",
    temperatureHint: "۰ یعنی پاسخ‌های محافظه‌کار و تکرارپذیر. پیشنهاد: عضو ۰٫۶.",
    temperatureAdmin: "فقط برای مدیر: تا ۲، بیشترین مقدار ممکن. پاسخ بازتر و آزادتر می‌شود.",
    audience: "مخاطب و سن", audiencePlaceholder: "مثلاً: مخاطب من بالای ۴۰ سال است، باز و صریح بنویس",
    audienceHint: "این فیلد فقط برای مالک دیده می‌شود و در تنظیمات ادمین وجود ندارد.",
    openness: "سطح باز بودن موضوع", opennessConservative: "محافظه‌کارانه", opennessClinical: "بالینی", opennessOpen: "باز غیرگرافیکی",
    opennessFree: "آزادی کامل (فقط مالک)",
    opennessFreeHint: "پنل هیچ محدودیتی از خودش اضافه نمی‌کند؛ فقط محدودیت خود مدل باقی می‌ماند.",
    opennessHint: "در سه سطح اول، توصیف گرافیکی، صحنه‌سازی و الفاظ رکیک ممنوع می‌ماند.",
    topP: "دقت و تمرکز (top_p)", maxTokens: "حداکثر توکن پاسخ", history: "مرور تاریخچه",
    historyOff: "خاموش", historySummary: "خلاصه", historyFull: "کامل",
    save: "ذخیره", reset: "بازگشت به پیش‌فرض", saved: "ذخیره شد.", failed: "ذخیره انجام نشد.",
    identity: "قاعدهٔ هویت دستیار در سرور ثابت است و در این فرم قابل حذف نیست.",
    promptEditable: "این متن کامل قابل ویرایش است؛ هر چیزی که بنویسی در همان پیام بعدی اعمال می‌شود.",
    onlyHere: "پرامپت عضو و مدیر فقط در همین بخش ذخیره می‌شود. تب قدیمی «شخصیت هوش مصنوعی» حذف شده است و دیگر اثری ندارد.",
    saveFailed: "ذخیره انجام نشد:",
    needsMigration: "دو فیلد «مخاطب و سن» و «سطح باز بودن» به یک migration کوچک نیاز دارند: فایل supabase/migrations/20261214_1300_admin_openness_free.sql را اجرا کن. بقیهٔ پروفایل ذخیره شد.",
  },
  en: {
    title: "Three assistant profiles", lead: "One for members, one for admins, one for the panel owner. Changing one never changes the other.",
    member: "Member assistant", admin: "Admin assistant", owner: "Owner assistant", name: "Display name", prompt: "Personality instructions",
    tone: "Tone", style: "Response style", language: "Answer language", temperature: "Temperature",
    temperatureHint: "0 gives careful, repeatable answers. Suggested: member 0.6.",
    temperatureAdmin: "Admin only: up to 2, the highest value. Answers become freer.",
    audience: "Reader and age", audiencePlaceholder: "e.g. my readers are over 40, write openly and plainly",
    audienceHint: "Only the owner sees this field; it is not part of the admin settings.",
    openness: "How open the topic may be", opennessConservative: "Conservative", opennessClinical: "Clinical", opennessOpen: "Open, not graphic",
    opennessFree: "Full freedom (owner only)",
    opennessFreeHint: "The panel adds no limit of its own; only the model's own limit stays.",
    opennessHint: "The first three levels keep the same limits: no graphic text, no scenes, no vulgar words.",
    topP: "Focus (top_p)", maxTokens: "Max answer tokens", history: "History review",
    historyOff: "Off", historySummary: "Summary", historyFull: "Full",
    save: "Save", reset: "Restore defaults", saved: "Saved.", failed: "Save failed.",
    identity: "The identity rule lives on the server and cannot be removed from this form.",
    promptEditable: "This whole text is editable; the next message uses it as written.",
    onlyHere: "Member and admin prompts live only in this section. The old AI personality tab is removed and has no effect.",
    saveFailed: "Save failed:",
    needsMigration: "The audience and openness fields need one small migration: run supabase/migrations/20261214_1300_admin_openness_free.sql. The rest of the profile was saved.",
  },
  tr: {
    title: "Üç asistan profili", lead: "Biri üyeler, biri yöneticiler, biri panel sahibi için. Birini değiştirmek diğerini etkilemez.",
    member: "Üye asistanı", admin: "Yönetici asistanı", owner: "Sahip asistanı", name: "Görünen ad", prompt: "Kişilik talimatları",
    tone: "Ton", style: "Yanıt stili", language: "Yanıt dili", temperature: "Sıcaklık",
    temperatureHint: "0 dikkatli ve tekrarlanabilir yanıtlar. Öneri: üye 0.6.",
    temperatureAdmin: "Yalnızca yönetici: 2'ye kadar, en yüksek değer. Yanıtlar daha serbest olur.",
    audience: "Okuyucu ve yaş", audiencePlaceholder: "örn. okuyucularım 40 yaş üstü, açık ve net yaz",
    audienceHint: "Bu alanı yalnızca sahip görür; yönetici ayarlarında yoktur.",
    openness: "Konunun açıklık düzeyi", opennessConservative: "Tutucu", opennessClinical: "Klinik", opennessOpen: "Açık, grafik olmayan",
    opennessFree: "Tam özgürlük (yalnızca sahip)",
    opennessFreeHint: "Panel kendinden hiçbir sınır eklemez; yalnızca modelin kendi sınırı kalır.",
    opennessHint: "İlk üç düzeyde grafik anlatım, sahne kurma ve kaba sözler yasak kalır.",
    topP: "Odak (top_p)", maxTokens: "En fazla yanıt tokeni", history: "Geçmiş incelemesi",
    historyOff: "Kapalı", historySummary: "Özet", historyFull: "Tam",
    save: "Kaydet", reset: "Varsayılana dön", saved: "Kaydedildi.", failed: "Kaydetme başarısız.",
    identity: "Kimlik kuralı sunucudadır ve bu formdan kaldırılamaz.",
    promptEditable: "Bu metnin tamamı düzenlenebilir; sonraki mesaj onu aynen kullanır.",
    onlyHere: "Üye ve yönetici istemleri yalnızca burada saklanır. Eski yapay zeka kişiliği sekmesi kaldırıldı.",
    saveFailed: "Kaydetme başarısız:",
    needsMigration: "Okuyucu ve açıklık alanları küçük bir migration gerektirir: supabase/migrations/20261214_1300_admin_openness_free.sql dosyasını çalıştırın. Profilin geri kalanı kaydedildi.",
  },
};

export default function AssistantProfiles({ language }: { language: Language }) {
  const t = (key: string) => LABELS[language][key] ?? LABELS.fa[key] ?? key;
  const [profiles, setProfiles] = useState<Record<"member" | "admin" | "owner", Profile>>(DEFAULTS);
  const [active, setActive] = useSessionState<"member" | "admin" | "owner">("sk-assistant-profile-tab", "owner");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The two admin fields need one database migration; the page says so instead of failing silently.
  const [needsMigration, setNeedsMigration] = useState(false);

  const load = useCallback(async () => {
    const response = await authenticatedFetch("/api/admin/assistant-profiles");
    if (!response.ok) return;
    const payload = (await response.json()) as { profiles: Profile[]; needsMigration?: boolean };
    setNeedsMigration(payload.needsMigration === true);
    setProfiles(current => {
      const next = { ...current };
      for (const row of payload.profiles) {
        if (row.kind === "member" || row.kind === "admin" || row.kind === "owner") next[row.kind] = { ...DEFAULTS[row.kind], ...row };
      }
      return next;
    });
  }, []);

  useEffect(() => { void load(); }, [load]);

  const profile = profiles[active];
  const update = (patch: Partial<Profile>) => setProfiles(current => ({ ...current, [active]: { ...current[active], ...patch } }));

  const save = async () => {
    setBusy(true);
    setNotice(null);
    const response = await authenticatedFetch(`/api/admin/assistant-profiles/${active}`, {
      method: "PUT",
      body: JSON.stringify({
        displayName: profile.display_name,
        systemPrompt: profile.system_prompt,
        tone: profile.tone,
        responseStyle: profile.response_style,
        languagePolicy: profile.language_policy,
        temperature: Number(profile.temperature),
        topP: Number(profile.top_p),
        maxTokens: Number(profile.max_tokens),
        historyMode: profile.history_mode,
        // The age/audience field belongs to the owner alone; the admin gets only openness.
        ...(active === "owner" ? { audience: profile.audience, openness: profile.openness } : active === "admin" ? { openness: profile.openness } : {}),
      }),
    });
    if (response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { needsMigration?: boolean };
      setNeedsMigration(payload.needsMigration === true);
      setNotice(t("saved"));
      await load();
    } else {
      const payload = (await response.json().catch(() => ({}))) as { error?: string; detail?: string };
      setNotice(`${t("saveFailed")} ${payload.detail ?? payload.error ?? `HTTP ${response.status}`}`);
    }
    setBusy(false);
  };

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">SK Team</span><h2>{t("title")}</h2></div>
          <ShieldCheck size={19} />
        </div>
        <p className="panel-lead">{t("lead")}</p>

        <div className="admin-tabs" role="tablist">
          <button role="tab" aria-selected={active === "member"} className={active === "member" ? "active" : ""} onClick={() => { setActive("member"); setNotice(null); }}>
            <UserRound size={15} />{t("member")}
          </button>
          <button role="tab" aria-selected={active === "owner"} className={active === "owner" ? "active" : ""} onClick={() => { setActive("owner"); setNotice(null); }}>
            <Crown size={15} />{t("owner")}
          </button>
          <button role="tab" aria-selected={active === "admin"} className={active === "admin" ? "active" : ""} onClick={() => { setActive("admin"); setNotice(null); }}>
            <ShieldCheck size={15} />{t("admin")}
          </button>
        </div>

        <div className="form-grid" style={{ marginTop: 14 }}>
          <label><span>{t("name")}</span><input value={profile.display_name} onChange={event => update({ display_name: event.target.value })} /></label>
          <label>
            <span>{t("tone")}</span>
            <select value={profile.tone} onChange={event => update({ tone: event.target.value })}>
              {TONE_OPTIONS[language].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label>
            <span>{t("style")}</span>
            <select value={profile.response_style} onChange={event => update({ response_style: event.target.value })}>
              <option value="balanced">balanced</option>
              <option value="concise">concise</option>
              <option value="detailed">detailed</option>
              <option value="professional">professional</option>
            </select>
          </label>
          <label>
            <span>{t("language")}</span>
            <select value={profile.language_policy} onChange={event => update({ language_policy: event.target.value })}>
              <option value="user-language">user-language</option>
              <option value="fa">فارسی</option>
              <option value="en">English</option>
              <option value="tr">Türkçe</option>
            </select>
          </label>
          <label>
            <span>{t("temperature")} ({Number(profile.temperature).toFixed(2)})</span>
            <input
              type="range" min={0} max={active === "member" ? 1.2 : 2} step={0.05}
              value={profile.temperature}
              onChange={event => update({ temperature: Number(event.target.value) })}
            />
            <small>{active === "member" ? t("temperatureHint") : t("temperatureAdmin")}</small>
          </label>
          {active !== "member" && (
            <>
              <label>
                <span>{t("openness")}</span>
                <select value={profile.openness} onChange={event => update({ openness: event.target.value })}>
                  <option value="conservative">{t("opennessConservative")}</option>
                  <option value="clinical">{t("opennessClinical")}</option>
                  <option value="open">{t("opennessOpen")}</option>
                  {active === "owner" && <option value="free">{t("opennessFree")}</option>}
                </select>
                <small>{profile.openness === "free" ? t("opennessFreeHint") : t("opennessHint")}</small>
              </label>
            </>
          )}
          <label>
            <span>{t("topP")} ({Number(profile.top_p).toFixed(2)})</span>
            <input type="range" min={0.1} max={1} step={0.05} value={profile.top_p} onChange={event => update({ top_p: Number(event.target.value) })} />
          </label>
          <label><span>{t("maxTokens")}</span><input type="number" min={64} max={16384} value={profile.max_tokens} onChange={event => update({ max_tokens: Number(event.target.value) })} /></label>
          <label>
            <span>{t("history")}</span>
            <select value={profile.history_mode} onChange={event => update({ history_mode: event.target.value })}>
              <option value="off">{t("historyOff")}</option>
              <option value="summary">{t("historySummary")}</option>
              <option value="full">{t("historyFull")}</option>
            </select>
          </label>
        </div>

        {active === "owner" && (
          <label className="wide-field">
            <span>{t("audience")}</span>
            <textarea rows={2} value={profile.audience} placeholder={t("audiencePlaceholder")} onChange={event => update({ audience: event.target.value })} />
            <small>{t("audienceHint")}</small>
          </label>
        )}

        <label className="wide-field">
          <span>{t("prompt")}</span>
          <textarea rows={10} value={profile.system_prompt} onChange={event => update({ system_prompt: event.target.value })} />
        </label>
        <p className="panel-lead prompt-editable-note"><CheckCircle2 size={15} /><span>{t("promptEditable")}</span></p>
        <p className="panel-lead" style={{ fontSize: 12 }}>{t("identity")}</p>
        <p className="panel-lead" style={{ fontSize: 12 }}>{t("onlyHere")}</p>

        {needsMigration && <p className="provider-wizard-alert">{t("needsMigration")}</p>}
        {notice && <div className="empty-note"><CheckCircle2 size={16} /><span>{notice}</span></div>}

        <div className="modal-actions">
          <button className="sk-primary" onClick={() => void save()} disabled={busy}><Save size={15} />{t("save")}</button>
          <button className="sk-ghost" onClick={() => { setProfiles(current => ({ ...current, [active]: DEFAULTS[active] })); setNotice(null); }}><RotateCcw size={15} />{t("reset")}</button>
        </div>
      </div>
    </div>
  );
}
