/**
 * The model may only say "this is fixed" after it really looked at the page.
 * A run without an opened page, a picture and a clean console is not proof.
 */
import type { Language } from "./codingChat";

export type PreviewReport = {
  /** The page was opened in a real browser. */
  opened: boolean;
  /** A picture of the page was taken. */
  screenshot: boolean;
  url: string | null;
  consoleErrors: string[];
};

export const EMPTY_PREVIEW: PreviewReport = { opened: false, screenshot: false, url: null, consoleErrors: [] };

/** True only with an opened page, a picture and zero console errors. */
export function canClaimFixed(report: PreviewReport): boolean {
  return report.opened && report.screenshot && report.consoleErrors.length === 0;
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
  if (!report.screenshot) return text.noShot;
  return text.ok;
}
