/**
 * The model may only say "this is fixed" after it really looked at the page.
 * A run without an opened page, a picture and a clean console is not proof.
 * The live preview iframe reports its console errors, title and visible text to the panel.
 */
import type { Language } from "./codingChat";

export type PreviewReport = {
  /** The page was opened in a real browser. */
  opened: boolean;
  /** A picture of the page was taken. */
  screenshot: boolean;
  url: string | null;
  consoleErrors: string[];
  title?: string;
  text?: string;
};

export const EMPTY_PREVIEW: PreviewReport = { opened: false, screenshot: false, url: null, consoleErrors: [] };

/** True only with an opened page, a picture and zero console errors. */
export function canClaimFixed(report: PreviewReport): boolean {
  return report.opened && report.screenshot && report.consoleErrors.length === 0;
}

export type LivePreviewMessage = {
  reportId: string;
  report: PreviewReport;
};

/**
 * Reads the postMessage sent by the preview document injected by buildPreviewDocument.
 * Anything with another shape is ignored, so a random window message never becomes a result.
 */
export function previewReportFromMessage(data: unknown, expectedReportId?: string): LivePreviewMessage | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  if (row.type !== "sk-preview-report") return null;
  const reportId = typeof row.reportId === "string" ? row.reportId : "";
  if (expectedReportId && reportId !== expectedReportId) return null;
  if (typeof row.opened !== "boolean") return null;
  const consoleErrors = Array.isArray(row.consoleErrors)
    ? row.consoleErrors.filter((item): item is string => typeof item === "string").slice(0, 20)
    : [];
  return {
    reportId,
    report: {
      opened: row.opened,
      // The preview is a sandboxed iframe; no picture of it is claimed here.
      screenshot: false,
      url: typeof row.url === "string" ? row.url : null,
      consoleErrors,
      title: typeof row.title === "string" ? row.title.slice(0, 200) : "",
      text: typeof row.text === "string" ? row.text.slice(0, 4_000) : "",
    },
  };
}

const TEXT: Record<Language, Record<string, string>> = {
  fa: {
    notOpened: "صفحه باز نشده است؛ ادعای «درست شد» پذیرفته نیست.",
    noShot: "صفحه باز شده ولی تصویری از آن دیده نشده است.",
    errors: "خطای کنسول هست؛ هنوز درست نشده است.",
    ok: "صفحه دیده شد و خطای کنسول نیست.",
  },
  en: {
    notOpened: "The page was not opened; a claim that it works is not accepted.",
    noShot: "The page opened but no picture of it was seen.",
    errors: "There are console errors; it is not fixed yet.",
    ok: "The page was seen and the console is clean.",
  },
  tr: {
    notOpened: "Sayfa açılmadı; \"düzeldi\" iddiası kabul edilmez.",
    noShot: "Sayfa açıldı ama resmi görülmedi.",
    errors: "Konsolda hata var; henüz düzelmedi.",
    ok: "Sayfa görüldü ve konsolda hata yok.",
  },
};

/** One clear line for the panel and for the model. */
export function previewMessage(report: PreviewReport, language: Language = "fa"): string {
  const text = TEXT[language] ?? TEXT.fa;
  if (!report.opened) return text.notOpened;
  if (report.consoleErrors.length > 0) return `${text.errors} (${report.consoleErrors.length})`;
  return text.ok;
}
