/** The short notice shown when a visitor stays on the Render backup copy. */
export default function BackupBanner({ retrying = false, onRetry }: { retrying?: boolean; onRetry?: () => void }) {
  return (
    <div className="backup-banner" role="status" dir="rtl">
      <span><strong>نسخهٔ پشتیبان</strong> — ارتباط با نسخهٔ اصلی برقرار نشد.</span>
      <button type="button" onClick={onRetry} disabled={retrying}>
        {retrying ? "در حال بررسی…" : "بررسی دوباره"}
      </button>
    </div>
  );
}
