import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import RobotAvatar from "@/components/chat/RobotAvatar";
import { fileDownloadUrl, formatBytes, MAX_AVATAR_BYTES, uploadFile, UploadError, uploadMessage } from "@/lib/upload";

type Language = "fa" | "en" | "tr";

export type AccountProfile = {
  id: string;
  displayName: string | null;
  role: string | null;
  preferredLanguage: string | null;
  avatarFileId: string | null;
};

type Text = {
  change: string; choose: string; remove: string;
  tooLarge: string; notImage: string; failed: string; saved: string; uploading: string; hint: string;
  notSaved: string; noFile: string;
  reasons: Record<string, string>;
};

const TEXT: Record<Language, Text> = {
  fa: {
    change: "تغییر عکس پروفایل", choose: "انتخاب از گالری یا دوربین", remove: "حذف عکس",
    tooLarge: "عکس باید کمتر از ۵ مگابایت باشد. عکس کوچک‌تری انتخاب کن.",
    notImage: "فقط فایل تصویری (عکس) انتخاب کن.",
    failed: "ذخیرهٔ عکس انجام نشد. دوباره تلاش کن.",
    saved: "عکس پروفایل ذخیره شد و در هدر دیده می‌شود.",
    uploading: "عکس انتخاب شد؛ در حال بارگذاری…",
    notSaved: "بارگذاری انجام شد ولی عکس روی پروفایل ذخیره نشد. دوباره تلاش کن.",
    noFile: "فایلی انتخاب نشد. یک عکس از گالری یا دوربین انتخاب کن.",
    hint: "عکس در فضای خصوصی حساب شما می‌ماند و برای دیگران عمومی نمی‌شود.",
    reasons: {
      FILE_NOT_FOUND: "فایل عکس روی سرور پیدا نشد. دوباره انتخاب کن.",
      FILE_NOT_OWNED: "این فایل به حساب شما تعلق ندارد. دوباره از گالری انتخاب کن.",
      NOT_AN_IMAGE: "این فایل عکس نیست. یک عکس انتخاب کن.",
      IMAGE_TOO_LARGE: "حجم عکس بیشتر از حد مجاز است. عکس کوچک‌تری انتخاب کن.",
      AVATAR_SAVE_FAILED: "سرور نتوانست عکس را روی پروفایل ذخیره کند. به مدیر اطلاع بده.",
      SERVER_NOT_CONFIGURED: "ذخیره‌سازی روی سرور تنظیم نشده است. به مدیر اطلاع بده.",
    },
  },
  en: {
    change: "Change profile picture", choose: "Pick from gallery or camera", remove: "Remove picture",
    tooLarge: "The picture must be smaller than 5 MB. Pick a smaller picture.",
    notImage: "Pick an image file only.",
    failed: "The picture was not saved. Try again.",
    saved: "The profile picture was saved and now shows in the header.",
    uploading: "Picture selected; uploading…",
    notSaved: "The upload finished but the picture was not stored on the profile. Try again.",
    noFile: "No file was picked. Pick a picture from the gallery or camera.",
    hint: "The picture stays in your private account space and is never public.",
    reasons: {
      FILE_NOT_FOUND: "The picture file was not found on the server. Pick it again.",
      FILE_NOT_OWNED: "This file does not belong to your account. Pick it again from the gallery.",
      NOT_AN_IMAGE: "This file is not a picture. Pick a picture.",
      IMAGE_TOO_LARGE: "The picture is larger than the limit. Pick a smaller one.",
      AVATAR_SAVE_FAILED: "The server could not store the picture on the profile. Tell the admin.",
      SERVER_NOT_CONFIGURED: "Storage is not configured on the server. Tell the admin.",
    },
  },
  tr: {
    change: "Profil resmini değiştir", choose: "Galeriden veya kameradan seç", remove: "Resmi kaldır",
    tooLarge: "Resim 5 MB'tan küçük olmalı. Daha küçük bir resim seçin.",
    notImage: "Yalnızca resim dosyası seçin.",
    failed: "Resim kaydedilemedi. Tekrar deneyin.",
    saved: "Profil resmi kaydedildi ve başlıkta görünüyor.",
    uploading: "Resim seçildi; yükleniyor…",
    notSaved: "Yükleme bitti ama resim profile kaydedilmedi. Tekrar deneyin.",
    noFile: "Dosya seçilmedi. Galeriden veya kameradan bir resim seçin.",
    hint: "Resim özel hesap alanınızda kalır, herkese açık olmaz.",
    reasons: {
      FILE_NOT_FOUND: "Resim dosyası sunucuda bulunamadı. Yeniden seçin.",
      FILE_NOT_OWNED: "Bu dosya hesabınıza ait değil. Galeriden yeniden seçin.",
      NOT_AN_IMAGE: "Bu dosya bir resim değil. Bir resim seçin.",
      IMAGE_TOO_LARGE: "Resim sınırden büyük. Daha küçük bir resim seçin.",
      AVATAR_SAVE_FAILED: "Sunucu resmi profile kaydedemedi. Yöneticiye bildirin.",
      SERVER_NOT_CONFIGURED: "Depolama sunucuda yapılandırılmadı. Yöneticiye bildirin.",
    },
  },
};

/**
 * The avatar shown for one account: the private picture when there is one, else the panel robot.
 * The old purple letter circle is gone everywhere; a real picture is never replaced.
 */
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
      {/* The robot stays as the base, so a loading picture never shows an empty coloured circle. */}
      {!url && <RobotAvatar size={size} />}
      {url && <img src={url} alt={name ?? ""} />}
    </span>
  );
}

/** Loads the signed-in account: its name, picture and role. */
export function useAccountProfile(enabled = true) {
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

  // Guests have no account: skip /api/profile until a real session exists.
  useEffect(() => {
    if (!enabled) { setProfile(null); setError(null); return; }
    void reload();
  }, [reload, enabled]);
  return { profile, error, reload, setProfile };
}

/**
 * One button that opens the phone gallery or camera, uploads the picture through the same private
 * upload path and stores it on the account. No URL field, no public bucket.
 *
 * The input is a real label target (not display:none), because some phone browsers do not deliver a
 * change event from a hidden input. Every failure ends in a readable line, never in silence.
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
  const t = TEXT[language] ?? TEXT.fa;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const inputId = `sk-avatar-input-${userId ?? "me"}`;

  const fail = (code?: string) => {
    const reason = code ? t.reasons[code] : undefined;
    setNotice({ text: reason ?? `${t.failed}${code ? ` (${code})` : ""}`, ok: false });
  };

  const pick = async (file: File | undefined) => {
    if (!file) { setNotice({ text: t.noFile, ok: false }); return; }
    setNotice(null);
    if (!file.type.startsWith("image/")) { setNotice({ text: t.notImage, ok: false }); return; }
    if (file.size > MAX_AVATAR_BYTES) { setNotice({ text: t.tooLarge, ok: false }); return; }
    setBusy(true);
    setNotice({ text: t.uploading, ok: true });
    try {
      const uploaded = await uploadFile(file);
      const response = await authenticatedFetch("/api/profile/avatar", { method: "POST", body: JSON.stringify({ fileId: uploaded.id, userId }) });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        fail(payload.error);
        return;
      }
      // Read the picture back from the server, so a silent save failure is visible here.
      const confirmed = await authenticatedFetch("/api/profile");
      const profile = confirmed.ok ? (await confirmed.json()) as { profile?: { avatar_file_id?: string | null } } : null;
      if ((profile?.profile?.avatar_file_id ?? null) !== uploaded.id) { setNotice({ text: t.notSaved, ok: false }); return; }
      onSaved(uploaded.id);
      setNotice({ text: t.saved, ok: true });
    } catch (error) {
      if (error instanceof UploadError) {
        const reason = t.reasons[error.code];
        setNotice({ text: reason ?? uploadMessage(language, error.code), ok: false });
      } else {
        fail();
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    const response = await authenticatedFetch("/api/profile/avatar", { method: "DELETE" });
    if (response.ok) { onSaved(null); setNotice(null); }
    else fail("AVATAR_SAVE_FAILED");
    setBusy(false);
  };

  const choose = () => { setNotice(null); inputRef.current?.click(); };

  return (
    <div className={`sk-avatar-editor${compact ? " is-compact" : ""}`}>
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sk-avatar-input"
        onChange={event => { const chosen = event.target.files?.[0]; event.target.value = ""; void pick(chosen); }}
      />
      <label htmlFor={inputId} className="sk-avatar-button" role="button" tabIndex={0}
        aria-label={t.change} aria-disabled={busy}
        onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); } }}>
        <Avatar fileId={fileId} name={name} size={compact ? 40 : 64} />
        {busy && <span className="sk-avatar-spin"><Loader2 size={16} className="spin" /></span>}
      </label>
      <div className="sk-avatar-actions">
        <label htmlFor={inputId} className="sk-ghost" role="button" tabIndex={0}>
          {busy ? t.uploading : t.choose}
        </label>
        {fileId && <button type="button" className="sk-ghost" onClick={() => void remove()} disabled={busy}>{t.remove}</button>}
      </div>
      {!compact && <p className="sk-avatar-hint">{t.hint}</p>}
      {notice && <div className={notice.ok ? "provider-wizard-ok" : "provider-wizard-alert"} role="status" dir="auto">{notice.text}</div>}
    </div>
  );
}

export { formatBytes };
