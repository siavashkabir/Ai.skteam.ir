import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, UserRound } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { fileDownloadUrl, formatBytes, MAX_AVATAR_BYTES, uploadFile, UploadError, uploadMessage } from "@/lib/upload";

type Language = "fa" | "en" | "tr";

export type AccountProfile = {
  id: string;
  displayName: string | null;
  role: string | null;
  preferredLanguage: string | null;
  avatarFileId: string | null;
};

const TEXT: Record<Language, Record<string, string>> = {
  fa: {
    change: "تغییر عکس پروفایل", choose: "انتخاب از گالری یا دوربین", remove: "حذف عکس",
    tooLarge: "عکس باید کمتر از ۵ مگابایت باشد.", notImage: "فقط فایل تصویری (عکس) انتخاب کن.",
    failed: "ذخیرهٔ عکس انجام نشد. دوباره تلاش کن.", saved: "عکس پروفایل ذخیره شد.",
    uploading: "در حال بارگذاری عکس…", hint: "عکس در فضای خصوصی حساب شما می‌ماند و برای دیگران عمومی نمی‌شود.",
  },
  en: {
    change: "Change profile picture", choose: "Pick from gallery or camera", remove: "Remove picture",
    tooLarge: "The picture must be smaller than 5 MB.", notImage: "Pick an image file only.",
    failed: "The picture was not saved. Try again.", saved: "Profile picture saved.",
    uploading: "Uploading the picture…", hint: "The picture stays in your private account space and is never public.",
  },
  tr: {
    change: "Profil resmini değiştir", choose: "Galeriden veya kameradan seç", remove: "Resmi kaldır",
    tooLarge: "Resim 5 MB'tan küçük olmalı.", notImage: "Yalnızca resim dosyası seçin.",
    failed: "Resim kaydedilemedi. Tekrar deneyin.", saved: "Profil resmi kaydedildi.",
    uploading: "Resim yükleniyor…", hint: "Resim özel hesap alanınızda kalır, herkese açık olmaz.",
  },
};

const initial = (name: string | null | undefined): string => {
  const value = (name ?? "").trim();
  return value ? [...value][0].toUpperCase() : "؟";
};

/** The avatar shown for one account: the private picture when there is one, else the first letter. */
export function Avatar({ fileId, name, size = 36, className = "" }: { fileId: string | null; name: string | null; size?: number; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setUrl(null);
    if (!fileId) return;
    void fileDownloadUrl(fileId).then(link => { if (active) setUrl(link); });
    return () => { active = false; };
  }, [fileId]);

  return (
    <span className={`sk-avatar ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden={url ? undefined : true}>
      {url ? <img src={url} alt={name ?? ""} /> : (name ? initial(name) : <UserRound size={Math.round(size * 0.45)} />)}
    </span>
  );
}

/** Loads the signed-in account: its name, picture and role. */
export function useAccountProfile() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const response = await authenticatedFetch("/api/profile");
    if (!response.ok) { setError("PROFILE_READ_FAILED"); return; }
    const payload = (await response.json()) as { profile: { id: string; display_name: string | null; role: string | null; preferred_language: string | null; avatar_file_id?: string | null } | null };
    setError(null);
    setProfile(payload.profile ? {
      id: payload.profile.id,
      displayName: payload.profile.display_name,
      role: payload.profile.role,
      preferredLanguage: payload.profile.preferred_language,
      avatarFileId: payload.profile.avatar_file_id ?? null,
    } : null);
  }, []);

  useEffect(() => { void reload(); }, [reload]);
  return { profile, error, reload, setProfile };
}

/**
 * One button that opens the phone gallery or camera, uploads the picture through the same private
 * upload path and stores it on the account. No URL field, no public bucket.
 */
export default function ProfileAvatar({ language = "fa", name, fileId, onSaved, compact = false, userId }: {
  language?: Language;
  name: string | null;
  fileId: string | null;
  onSaved: (fileId: string | null) => void;
  compact?: boolean;
  /** An admin may set the picture of another account. */
  userId?: string;
}) {
  const t = (key: string) => TEXT[language][key] ?? TEXT.fa[key] ?? key;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    if (!file.type.startsWith("image/")) { setNotice({ text: t("notImage"), ok: false }); return; }
    if (file.size > MAX_AVATAR_BYTES) { setNotice({ text: t("tooLarge"), ok: false }); return; }
    setBusy(true);
    try {
      const uploaded = await uploadFile(file);
      const response = await authenticatedFetch("/api/profile/avatar", { method: "POST", body: JSON.stringify({ fileId: uploaded.id, userId }) });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setNotice({ text: payload.error === "NOT_AN_IMAGE" ? t("notImage") : payload.error === "IMAGE_TOO_LARGE" ? t("tooLarge") : t("failed"), ok: false });
        return;
      }
      onSaved(uploaded.id);
      setNotice({ text: t("saved"), ok: true });
    } catch (error) {
      setNotice({ text: error instanceof UploadError ? uploadMessage(language, error.code) : t("failed"), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    const response = await authenticatedFetch("/api/profile/avatar", { method: "DELETE" });
    if (response.ok) onSaved(null);
    else setNotice({ text: t("failed"), ok: false });
    setBusy(false);
  };

  return (
    <div className={`sk-avatar-editor${compact ? " is-compact" : ""}`}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={event => { void pick(event.target.files?.[0]); event.target.value = ""; }}
      />
      <button type="button" className="sk-avatar-button" onClick={() => inputRef.current?.click()} disabled={busy} aria-label={t("change")}>
        <Avatar fileId={fileId} name={name} size={compact ? 40 : 64} />
        {busy && <span className="sk-avatar-spin"><Loader2 size={16} className="spin" /></span>}
      </button>
      <div className="sk-avatar-actions">
        <button type="button" className="sk-ghost" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? t("uploading") : t("choose")}
        </button>
        {fileId && <button type="button" className="sk-ghost" onClick={() => void remove()} disabled={busy}>{t("remove")}</button>}
      </div>
      {!compact && <p className="sk-avatar-hint">{t("hint")}</p>}
      {notice && <div className={notice.ok ? "provider-wizard-ok" : "provider-wizard-alert"} role="status">{notice.text}</div>}
    </div>
  );
}

export { formatBytes };
