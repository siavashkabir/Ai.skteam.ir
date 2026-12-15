import { useEffect, useRef } from "react";
import { needsScrollIntoView } from "@/lib/scroll";
import { X } from "lucide-react";
import UserQuotaForm from "./UserQuotaForm";

type Language = "fa" | "en" | "tr";

const LABELS: Record<Language, { title: string; close: string; hint: string }> = {
  fa: { title: "سهمیهٔ این عضو", close: "بستن سهمیه", hint: "سقف‌ها را بنویس و ذخیره کن." },
  en: { title: "This member's quota", close: "Close the quota", hint: "Write the limits and save." },
  tr: { title: "Bu üyenin kotası", close: "Kotayı kapat", hint: "Sınırları yaz ve kaydet." },
};

/**
 * The quota form of one member, opened right under the row that was tapped.
 *
 * It used to render at the top of the admin page, outside the phone viewport: the first tap looked
 * ignored, so the admin pressed the button again. The panel now sits where the tap happened and
 * brings itself into view, so ONE tap always shows it.
 */
export default function MemberQuotaPanel({ memberId, language = "fa", onClose, onSaved }: {
  memberId: string;
  language?: Language;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const labels = LABELS[language];
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    // Pull the short card into view only when it hangs outside the window; never move the page
    // while the admin is typing in the quota fields.
    const rect = panel.getBoundingClientRect();
    if (needsScrollIntoView(rect, window.innerHeight)) {
      panel.scrollIntoView({ block: "nearest", behavior: "auto" });
    }
  }, [memberId]);

  return (
    <div className="member-quota-panel" ref={panelRef} data-quota-member={memberId}>
      <div className="member-quota-head">
        <strong>{labels.title}</strong>
        <small>{labels.hint}</small>
        <button type="button" onClick={onClose} aria-label={labels.close} title={labels.close}>
          <X size={15} />
        </button>
      </div>
      <UserQuotaForm memberId={memberId} language={language} onSaved={onSaved} />
    </div>
  );
}
