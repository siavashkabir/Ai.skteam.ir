import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ExternalLink, KeyRound, Loader2, RefreshCw, ServerCog, Sparkles, Zap } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { clearProviderDraft, readProviderDraft, saveProviderDraft } from "@/lib/providerDraft";

type Language = "fa" | "en" | "tr";

type Preset = {
  slug: string;
  name: string;
  displayName: string;
  endpoint: string;
  apiType: string;
  authType: string;
  docsUrl: string;
  chatCompatible: boolean;
  note: string | null;
};

type ModelRow = { id: string; category: string };

type Draft = {
  apiKey: string;
  slug: string;
  providerName: string;
  displayName: string;
  endpoint: string;
  apiType: string;
  defaultModel: string;
  manual: boolean;
};

const EMPTY: Draft = { apiKey: "", slug: "", providerName: "", displayName: "", endpoint: "", apiType: "openai-compatible", defaultModel: "", manual: false };

const STRINGS: Record<Language, Record<string, string>> = {
  fa: {
    title: "افزودن ارائه‌دهنده", lead: "کلید را بچسبانید؛ پنل خودش ارائه‌دهنده و مدل‌ها را پیدا می‌کند.",
    keyLabel: "کلید API", keyPlaceholder: "sk-… یا gsk_… یا AIza…",
    detect: "تشخیص خودکار", detecting: "در حال شناسایی…", testing: "در حال تست کلید…", test: "تست کلید",
    hintMatched: "شکل کلید با یک ارائه‌دهنده شناخته‌شده می‌خواند. دکمهٔ تشخیص خودکار را بزنید.",
    hintAmbiguous: "این شکل کلید میان چند ارائه‌دهنده مشترک است. برای اینکه کلید جای اشتباه نرود، ارائه‌دهنده را از فهرست انتخاب کنید.",
    hintUnknown: "شکل این کلید شناخته‌شده نیست. ارائه‌دهنده را از فهرست انتخاب کنید یا حالت دستی را باز کنید.",
    chooseProvider: "انتخاب ارائه‌دهنده از فهرست", choosePlaceholder: "— انتخاب کنید —",
    models: "مدل‌ها", model: "مدل پیش‌فرض", modelHint: "همین مدل برای چت استفاده می‌شود.",
    noModels: "مدل‌ها هنوز خوانده نشده‌اند.", loadModels: "خواندن مدل‌ها", docs: "صفحهٔ دریافت کلید",
    detected: "شناسایی شد", notDetected: "شناسایی خودکار ممکن نشد", testOk: "کلید سالم است", testFail: "کلید یا دسترسی درست نیست.",
    save: "ذخیره", saving: "در حال ذخیره…", cancel: "لغو", saved: "ارائه‌دهنده و کلید ذخیره شد.", saveFailed: "ذخیره انجام نشد.",
    manualToggle: "حالت دستی (ارائه‌دهندهٔ ناشناس)", providerName: "نام داخلی", displayName: "نام نمایشی",
    endpoint: "آدرس base URL", apiType: "نوع API", modelId: "شناسهٔ مدل (اختیاری)",
    draftNote: "پیش‌نویس در همین مرورگر می‌ماند تا رفت و برگشت صفحه داده را پاک نکند؛ بعد از ذخیره پاک می‌شود. کلید فقط به همان ارائه‌دهنده فرستاده می‌شود.",
    needKey: "اول کلید را وارد کنید.", needProvider: "ارائه‌دهنده را انتخاب کنید یا حالت دستی را باز کنید.",
    discovered: "مدل در کاتالوگ ثبت شد.", identity: "کلید رمزنگاری‌شده ذخیره می‌شود و دیگر نمایش داده نمی‌شود.",
  },
  en: {
    title: "Add a provider", lead: "Paste the key; the panel finds the provider and its models.",
    keyLabel: "API key", keyPlaceholder: "sk-… or gsk_… or AIza…",
    detect: "Auto-detect", detecting: "Detecting…", testing: "Testing the key…", test: "Test key",
    hintMatched: "The key shape matches a known provider. Press Auto-detect.",
    hintAmbiguous: "This key shape is shared by several providers. Pick one from the list so the key is never sent to a wrong host.",
    hintUnknown: "The key shape is not known. Pick a provider from the list or open manual mode.",
    chooseProvider: "Choose a provider from the list", choosePlaceholder: "— choose —",
    models: "Models", model: "Default model", modelHint: "This model is used for chat.",
    noModels: "Models are not loaded yet.", loadModels: "Load models", docs: "Get a key",
    detected: "Detected", notDetected: "Auto-detection did not succeed", testOk: "The key works", testFail: "The key or access is not valid.",
    save: "Save", saving: "Saving…", cancel: "Cancel", saved: "Provider and key saved.", saveFailed: "Saving failed.",
    manualToggle: "Manual mode (unknown provider)", providerName: "Internal name", displayName: "Display name",
    endpoint: "Base URL", apiType: "API type", modelId: "Model id (optional)",
    draftNote: "The draft stays in this browser so moving between pages does not lose data; it is cleared after saving. The key goes only to the chosen provider.",
    needKey: "Enter the key first.", needProvider: "Choose a provider or open manual mode.",
    discovered: "models were added to the catalog.", identity: "The key is stored encrypted and is never shown again.",
  },
  tr: {
    title: "Sağlayıcı ekle", lead: "Anahtarı yapıştırın; panel sağlayıcıyı ve modelleri bulur.",
    keyLabel: "API anahtarı", keyPlaceholder: "sk-… veya gsk_… veya AIza…",
    detect: "Otomatik algıla", detecting: "Algılanıyor…", testing: "Anahtar test ediliyor…", test: "Anahtarı test et",
    hintMatched: "Anahtar şekli bilinen bir sağlayıcıyla eşleşiyor. Otomatik algıla'ya basın.",
    hintAmbiguous: "Bu anahtar şekli birkaç sağlayıcıda ortak. Anahtarın yanlış yere gitmemesi için listeden seçin.",
    hintUnknown: "Anahtar şekli bilinmiyor. Listedən bir sağlayıcı seçin veya manuel modu açın.",
    chooseProvider: "Listeden sağlayıcı seç", choosePlaceholder: "— seçin —",
    models: "Modeller", model: "Varsayılan model", modelHint: "Sohbette bu model kullanılır.",
    noModels: "Modeller henüz okunmadı.", loadModels: "Modelleri oku", docs: "Anahtar al",
    detected: "Algılandı", notDetected: "Otomatik algılama başarısız", testOk: "Anahtar çalışıyor", testFail: "Anahtar veya erişim geçerli değil.",
    save: "Kaydet", saving: "Kaydediliyor…", cancel: "İptal", saved: "Sağlayıcı ve anahtar kaydedildi.", saveFailed: "Kaydetme başarısız.",
    manualToggle: "Manuel mod (bilinmeyen sağlayıcı)", providerName: "Dahili ad", displayName: "Görünen ad",
    endpoint: "Base URL", apiType: "API türü", modelId: "Model kimliği (isteğe bağlı)",
    draftNote: "Taslak bu tarayıcıda kalır; sayfalar arasında geçiş veriyi silmez ve kayıttan sonra temizlenir. Anahtar yalnızca seçilen sağlayıcıya gider.",
    needKey: "Önce anahtarı girin.", needProvider: "Bir sağlayıcı seçin veya manuel modu açın.",
    discovered: "model kataloğa eklendi.", identity: "Anahtar şifreli saklanır ve bir daha gösterilmez.",
  },
};

type DetectResult = {
  detected?: boolean;
  reason?: string;
  hint?: string;
  provider?: Preset;
  models?: ModelRow[];
  defaultModel?: string | null;
  presets?: Preset[];
  candidates?: Preset[];
};

type TestResult = { ok: boolean; provider?: Preset; models?: ModelRow[]; defaultModel?: string | null; message?: string };

interface Props {
  onDone: (providerId: string, autoChatModel: string | null) => void;
  onCancel: () => void;
  language?: Language;
}

export default function ProviderWizard({ onDone, onCancel, language = "fa" }: Props) {
  const t = (key: string) => STRINGS[language][key] ?? STRINGS.fa[key] ?? key;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = readProviderDraft<Partial<Draft>>(localStorage);
      return saved ? { ...EMPTY, ...saved, apiKey: "" } : EMPTY;
    } catch { return EMPTY; }
  });
  const [presets, setPresets] = useState<Preset[]>([]);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [detectReason, setDetectReason] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "detecting" | "testing" | "saving">("idle");
  const [saved, setSaved] = useState<{ id: string; model: string | null; discovered: number } | null>(null);
  const keyRef = useRef<HTMLInputElement | null>(null);

  // Draft survives a trip to the vendor page (back/forward or a reload) and is cleared after saving.
  useEffect(() => {
    saveProviderDraft(localStorage, draft as unknown as Record<string, unknown>);
  }, [draft]);

  const loadPresets = useCallback(async () => {
    const response = await authenticatedFetch("/api/admin/providers/presets");
    if (!response.ok) return;
    const payload = (await response.json()) as { presets: Preset[] };
    setPresets(payload.presets);
  }, []);

  useEffect(() => { void loadPresets(); }, [loadPresets]);

  const update = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }));

  const hint = useMemo(() => {
    const key = draft.apiKey.trim();
    if (!key) return null;
    if (key.startsWith("sk-proj-") || key.startsWith("sk-ant-") || key.startsWith("sk-or-") || key.startsWith("gsk_") || key.startsWith("xai-") || key.startsWith("csk-") || key.startsWith("fw_") || key.startsWith("hf_") || key.startsWith("pplx-") || key.startsWith("AIza")) return "hintMatched";
    if (key.startsWith("sk-")) return "hintAmbiguous";
    return "hintUnknown";
  }, [draft.apiKey]);

  const applyProvider = (provider: Preset, rows: ModelRow[], defaultModel?: string | null) => {
    update({
      slug: provider.slug,
      providerName: provider.name,
      displayName: provider.displayName,
      endpoint: provider.endpoint,
      apiType: provider.apiType,
      defaultModel: defaultModel ?? draft.defaultModel,
    });
    setModels(rows);
  };

  const detect = async () => {
    const apiKey = draft.apiKey.trim();
    if (!apiKey) { setError(t("needKey")); return; }
    setError(null);
    setNotice(null);
    setDetectReason(null);
    setPhase("detecting");
    try {
      const response = await authenticatedFetch("/api/admin/providers/detect", { method: "POST", body: JSON.stringify({ apiKey }) });
      const payload = (await response.json().catch(() => ({}))) as DetectResult & { error?: string };
      if (!response.ok) {
        setError(payload.error === "INVALID_API_KEY" ? t("needKey") : t("testFail"));
        return;
      }
      if (payload.presets?.length) setPresets(payload.presets);
      if (payload.detected && payload.provider) {
        applyProvider(payload.provider, payload.models ?? [], payload.defaultModel);
        setNotice(`${t("detected")}: ${payload.provider.displayName}`);
      } else {
        setDetectReason(payload.hint ?? t("notDetected"));
        setModels([]);
      }
    } catch {
      setError(t("testFail"));
    } finally {
      setPhase("idle");
    }
  };

  // Tests and lists models for the chosen provider (or the custom endpoint). Only that host is called.
  const testKey = async (slugOverride?: string) => {
    const apiKey = draft.apiKey.trim();
    if (!apiKey) { setError(t("needKey")); return; }
    const slug = slugOverride ?? draft.slug;
    if (!slug && !draft.endpoint.trim()) { setError(t("needProvider")); return; }
    setError(null);
    setNotice(null);
    setPhase("testing");
    try {
      const endpoint = draft.manual ? draft.endpoint.trim() : "";
      const response = await authenticatedFetch("/api/admin/providers/test-key", {
        method: "POST",
        body: JSON.stringify(endpoint && !slug ? { apiKey, endpoint, authType: "bearer" } : { apiKey, slug }),
      });
      const payload = (await response.json().catch(() => ({}))) as TestResult & { error?: string };
      if (!response.ok) {
        setError(payload.error === "INVALID_ENDPOINT" ? t("endpoint") : t("testFail"));
        return;
      }
      if (payload.provider) applyProvider(payload.provider, payload.models ?? [], payload.defaultModel);
      else if (payload.models) setModels(payload.models);
      if (payload.ok) {
        setNotice(payload.message && language === "fa" ? payload.message : `${t("testOk")} · ${payload.models?.length ?? 0}`);
      } else {
        setDetectReason(payload.message ?? t("testFail"));
        setModels([]);
      }
    } catch {
      setError(t("testFail"));
    } finally {
      setPhase("idle");
    }
  };

  const pickProvider = async (slug: string) => {
    const provider = presets.find(item => item.slug === slug);
    if (!provider) { update({ slug: "", providerName: "", displayName: "", endpoint: "" }); return; }
    update({ slug, providerName: provider.name, displayName: provider.displayName, endpoint: provider.endpoint, apiType: provider.apiType, manual: false });
    setDetectReason(null);
    setModels([]);
    setPhase("idle");
    if (draft.apiKey.trim()) {
      // Fill the model list at once; the admin still sees the test result before saving.
      setTimeout(() => void testKey(slug), 0);
    }
  };

  const save = async () => {
    const apiKey = draft.apiKey.trim();
    if (!apiKey) { setError(t("needKey")); return; }
    if (!draft.manual && !draft.slug) { setError(t("needProvider")); return; }
    if (draft.manual && !draft.endpoint.trim()) { setError(t("needProvider")); return; }
    setError(null);
    setPhase("saving");
    try {
      const response = await authenticatedFetch("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({
          providerName: (draft.providerName || "custom").trim(),
          displayName: (draft.displayName || draft.providerName || "provider").trim(),
          endpoint: draft.endpoint.trim(),
          apiType: draft.apiType || "openai-compatible",
          defaultModel: draft.defaultModel.trim() || undefined,
          apiKey,
          enabled: true,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { provider?: { id: string }; error?: string };
      if (!response.ok || !payload.provider) {
        setError(payload.error === "PROVIDER_ENCRYPTION_NOT_CONFIGURED"
          ? t("identity")
          : payload.error === "SERVICE_ROLE_NOT_CONFIGURED" ? t("saveFailed") : t("saveFailed"));
        return;
      }
      clearProviderDraft(localStorage);
      // Fill the catalog for the new provider; a failure here must not undo the save.
      const discovered = await authenticatedFetch(`/api/admin/providers/${payload.provider.id}/discover`, { method: "POST" })
        .then(async res => (res.ok ? ((await res.json()) as { discovered?: number }).discovered ?? 0 : 0))
        .catch(() => 0);
      setSaved({ id: payload.provider.id, model: draft.defaultModel || null, discovered });
    } catch {
      setError(t("saveFailed"));
    } finally {
      setPhase("idle");
    }
  };

  const busy = phase !== "idle";
  const selectedProvider = presets.find(item => item.slug === draft.slug) ?? null;

  if (saved) {
    return (
      <div className="provider-wizard" role="dialog" aria-label={t("title")}>
        <div className="provider-wizard-head">
          <span className="provider-wizard-done"><Check size={16} /></span>
          <div><strong>{t("saved")}</strong><small>{draft.displayName || draft.providerName}</small></div>
        </div>
        <p className="provider-wizard-note">
          {saved.discovered > 0 ? `${saved.discovered} ${t("discovered")}` : t("identity")}
        </p>
        {saved.model && <p className="provider-wizard-note">{t("model")}: <code>{saved.model}</code></p>}
        <div className="provider-wizard-actions">
          <button className="sk-primary" onClick={() => onDone(saved.id, saved.model)}>{t("cancel") === "لغو" ? "بستن" : "Close"}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="provider-wizard" role="dialog" aria-label={t("title")}>
      <div className="provider-wizard-head">
        <ServerCog size={19} />
        <div><strong>{t("title")}</strong><small>{t("lead")}</small></div>
      </div>

      <label className="provider-wizard-field">
        <span>{t("keyLabel")}</span>
        <input
          ref={keyRef}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("keyPlaceholder")}
          value={draft.apiKey}
          onChange={event => update({ apiKey: event.target.value, slug: "", providerName: "", displayName: "", endpoint: "", defaultModel: "" })}
        />
      </label>
      {hint && <p className="provider-wizard-hint">{t(hint)}</p>}

      <div className="provider-wizard-actions">
        <button className="sk-primary" onClick={() => void detect()} disabled={busy || !draft.apiKey.trim()}>
          {phase === "detecting" ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
          {phase === "detecting" ? t("detecting") : t("detect")}
        </button>
        <button className="sk-ghost" onClick={() => void testKey()} disabled={busy || !draft.apiKey.trim() || (!draft.slug && !draft.manual)}>
          {phase === "testing" ? <Loader2 size={15} className="spin" /> : <Zap size={15} />}
          {phase === "testing" ? t("testing") : t("test")}
        </button>
      </div>

      {detectReason && <div className="provider-wizard-alert" role="status"><AlertTriangle size={15} /><span>{detectReason}</span></div>}

      <div className="provider-wizard-field">
        <span>{t("chooseProvider")}</span>
        <select value={draft.slug} onChange={event => void pickProvider(event.target.value)} disabled={busy}>
          <option value="">{t("choosePlaceholder")}</option>
          {presets.map(preset => (
            <option key={preset.slug} value={preset.slug}>
              {preset.displayName}{preset.chatCompatible ? "" : " ·"}
            </option>
          ))}
        </select>
      </div>

      {(selectedProvider || draft.endpoint) && (
        <div className="provider-wizard-summary">
          <div><span>{t("endpoint")}</span><code>{draft.endpoint || "—"}</code></div>
          {selectedProvider?.docsUrl && (
            <a href={selectedProvider.docsUrl} target="_blank" rel="noopener noreferrer">
              {t("docs")} <ExternalLink size={13} />
            </a>
          )}
          {selectedProvider?.note && <p className="provider-wizard-note">{selectedProvider.note}</p>}
        </div>
      )}

      {draft.slug || models.length > 0 ? (
        <div className="provider-wizard-models">
          <div className="provider-wizard-models-head">
            <strong>{t("models")} ({models.length})</strong>
            <button className="sk-ghost" onClick={() => void testKey()} disabled={busy}>
              {busy ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}{t("loadModels")}
            </button>
          </div>
          {models.length === 0 && <p className="provider-wizard-note">{t("noModels")}</p>}
          {models.length > 0 && (
            <>
              <label className="provider-wizard-field">
                <span>{t("model")}</span>
                <select value={draft.defaultModel} onChange={event => update({ defaultModel: event.target.value })} disabled={busy}>
                  <option value="">{t("choosePlaceholder")}</option>
                  {models.map(model => <option key={model.id} value={model.id}>{model.id}</option>)}
                </select>
              </label>
              <p className="provider-wizard-note">{t("modelHint")}</p>
              <div className="provider-wizard-model-list">
                {models.slice(0, 40).map(model => <span className="sk-chip" key={model.id}>{model.id}</span>)}
              </div>
            </>
          )}
        </div>
      ) : null}

      <details className="provider-wizard-manual" open={draft.manual}>
        <summary onClick={event => { event.preventDefault(); update({ manual: !draft.manual }); }}>
          <ChevronDown size={14} />{t("manualToggle")}
        </summary>
        {draft.manual && (
          <div className="provider-wizard-grid">
            <label className="provider-wizard-field">
              <span>{t("providerName")}</span>
              <input value={draft.providerName} onChange={event => update({ providerName: event.target.value, slug: "" })} autoComplete="off" />
            </label>
            <label className="provider-wizard-field">
              <span>{t("displayName")}</span>
              <input value={draft.displayName} onChange={event => update({ displayName: event.target.value })} autoComplete="off" />
            </label>
            <label className="provider-wizard-field">
              <span>{t("endpoint")}</span>
              <input value={draft.endpoint} onChange={event => update({ endpoint: event.target.value, slug: "" })} placeholder="https://host/v1" inputMode="url" autoComplete="off" />
            </label>
            <label className="provider-wizard-field">
              <span>{t("apiType")}</span>
              <select value={draft.apiType} onChange={event => update({ apiType: event.target.value })}>
                <option value="openai-compatible">openai-compatible</option>
                <option value="anthropic">anthropic</option>
                <option value="gemini">gemini</option>
                <option value="custom">custom</option>
              </select>
            </label>
            <label className="provider-wizard-field">
              <span>{t("modelId")}</span>
              <input value={draft.defaultModel} onChange={event => update({ defaultModel: event.target.value })} autoComplete="off" />
            </label>
          </div>
        )}
      </details>

      {notice && <div className="provider-wizard-ok" role="status"><Check size={15} /><span>{notice}</span></div>}
      {error && <div className="provider-wizard-alert" role="alert"><AlertTriangle size={15} /><span>{error}</span></div>}
      <p className="provider-wizard-note"><KeyRound size={12} /> {t("draftNote")}</p>

      <div className="provider-wizard-actions">
        <button className="sk-primary" onClick={() => void save()} disabled={busy || !draft.apiKey.trim()}>
          {phase === "saving" ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
          {phase === "saving" ? t("saving") : t("save")}
        </button>
        <button className="sk-ghost" onClick={() => { clearProviderDraft(localStorage); onCancel(); }} disabled={phase === "saving"}>
          {t("cancel")}
        </button>
      </div>
    </div>
  );
}
