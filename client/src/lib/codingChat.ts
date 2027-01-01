/**
 * Rules for the coding chat: three modes, one start rule, and the collapsed groups of model work.
 * Pure functions only, so a test can prove the shape without a browser.
 */
export type CodingMode = "solo" | "pair" | "auto";
export type Language = "fa" | "en" | "tr";

export const CODING_MODE_KEY = "sk-coding-mode";

export function readMode(raw: string | null): CodingMode {
  return raw === "solo" || raw === "auto" || raw === "pair" ? raw : "pair";
}

/** Solo means no model at all: the editor and the terminal only. */
export function modelActive(mode: CodingMode): boolean {
  return mode !== "solo";
}

/** The model does nothing until the member sends a message. Sending a message starts the work. */
export function canStart(mode: CodingMode, message: string, workspaceId: string): boolean {
  return modelActive(mode) && Boolean(workspaceId) && message.trim().length > 0;
}

/** The stop button sits above the chat and is always reachable while a run is active. */
export function canStop(running: boolean): boolean {
  return running;
}

export type ToolKind = "read" | "command" | "edit" | "preview" | "think";

/** The unsent message is kept per workspace, so switching sections or a refresh does not lose it. */
export const DRAFT_PREFIX = "sk-coding-draft:";
export function draftKey(workspaceId: string): string {
  return `${DRAFT_PREFIX}${workspaceId}`;
}
export function readDraft(storage: Pick<Storage, "getItem"> | null | undefined, workspaceId: string): string {
  if (!storage || !workspaceId) return "";
  try { return String(storage.getItem(draftKey(workspaceId)) ?? "").slice(0, 4_000); } catch { return ""; }
}
export function writeDraft(storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined, workspaceId: string, text: string): void {
  if (!storage || !workspaceId) return;
  try {
    if (text) storage.setItem(draftKey(workspaceId), text.slice(0, 4_000));
    else storage.removeItem(draftKey(workspaceId));
  } catch { /* private mode or full storage */ }
}
export function clearDraft(storage: Pick<Storage, "removeItem"> | null | undefined, workspaceId: string): void {
  if (!storage || !workspaceId) return;
  try { storage.removeItem(draftKey(workspaceId)); } catch { /* private mode */ }
}
export type ToolStep = {
  id: string;
  kind: ToolKind;
  title: string;
  detail: string;
  /** A command line or its output, shown in two separate mono boxes. */
  command?: string;
  output?: string;
  status: "running" | "done" | "failed";
  at: string;
};

export type ToolGroup = {
  key: string;
  kind: ToolKind;
  title: string;
  summary: string;
  seconds: number;
  steps: ToolStep[];
  finished: boolean;
};

const KIND_TITLES: Record<Language, Record<ToolKind, (count: number) => string>> = {
  fa: {
    command: count => `${count} دستور اجرا شد`,
    edit: count => `${count} فایل تغییر کرد`,
    read: count => `${count} فایل خوانده شد`,
    preview: count => `${count} صفحه بررسی شد`,
    think: () => "در حال فکر کردن",
  },
  en: {
    command: count => `${count} command${count === 1 ? "" : "s"} ran`,
    edit: count => `${count} file${count === 1 ? "" : "s"} changed`,
    read: count => `${count} file${count === 1 ? "" : "s"} read`,
    preview: count => `${count} page${count === 1 ? "" : "s"} checked`,
    think: () => "Thinking",
  },
  tr: {
    command: count => `${count} komut çalıştı`,
    edit: count => `${count} dosya değişti`,
    read: count => `${count} dosya okundu`,
    preview: count => `${count} sayfa kontrol edildi`,
    think: () => "Düşünüyor",
  },
};

/** Persian text uses Persian digits, like the rest of the panel. */
function localNumber(value: number, language: Language): string {
  const text = String(value);
  if (language !== "fa") return text;
  const digits = "۰۱۲۳۴۵۶۷۸۹";
  return text.replace(/\d/gu, digit => digits[Number(digit)]);
}

export function groupTitle(kind: ToolKind, count: number, language: Language): string {
  return KIND_TITLES[language][kind](count).replace(/^\d+/u, value => localNumber(Number(value), language));
}

/** The step kind from the server step key. */
export function kindOf(key: string): ToolKind {
  if (key === "read") return "read";
  if (key === "command" || key === "test" || key === "retry") return "command";
  if (key === "edit" || key === "diff" || key === "commit" || key === "pr" || key === "approval") return "edit";
  if (key === "preview") return "preview";
  return "think";
}

/** Turns the stored agent steps into chat steps. The order is the order they happened. */
export function stepsFromRun(steps: Array<{ key: string; title: string; detail: string; status: "done" | "failed" | "waiting"; at: string; command?: string }>): ToolStep[] {
  return steps.map((step, index) => ({
    id: `${step.key}-${index}`,
    kind: kindOf(step.key),
    title: step.title,
    detail: step.detail,
    output: step.detail,
    command: step.command ?? (step.key === "test" || step.key === "retry" ? "npm test" : undefined),
    status: step.status === "waiting" ? "running" : step.status,
    at: step.at,
  }));
}

/** Neighbouring steps of one kind make one group; a finished group can fold away. */
export function groupSteps(steps: ToolStep[], language: Language): ToolGroup[] {
  const groups: ToolGroup[] = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last && last.kind === step.kind) {
      last.steps.push(step);
      last.finished = last.finished && step.status !== "running";
      last.seconds = secondsBetween(last.steps[0].at, step.at);
      last.title = groupTitle(last.kind, last.steps.length, language);
      continue;
    }
    groups.push({
      key: `${step.kind}-${groups.length}`,
      kind: step.kind,
      title: groupTitle(step.kind, 1, language),
      summary: step.title,
      seconds: 0,
      steps: [step],
      finished: step.status !== "running",
    });
  }
  return groups;
}

function secondsBetween(start: string, end: string): number {
  const from = Date.parse(start);
  const to = Date.parse(end);
  return Number.isFinite(from) && Number.isFinite(to) ? Math.max(0, Math.round((to - from) / 1000)) : 0;
}

/** A finished group starts closed; the running group and anything the member opened stay open. */
export function isGroupOpen(group: ToolGroup, openKeys: string[]): boolean {
  if (!group.finished) return true;
  return openKeys.includes(group.key);
}

export function toggleOpen(openKeys: string[], key: string): string[] {
  return openKeys.includes(key) ? openKeys.filter(item => item !== key) : [...openKeys, key];
}
