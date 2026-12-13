import { useEffect, useState } from "react";
import { Plus } from "lucide-react";

/** Every shortcut runs an action; the bar is the visible memory of them. */
type Shortcut = { keys: string; label: string; run: () => boolean };

const KEY = "sk-shortcut-bar";
const EXTRA_KEY = "sk-shortcut-extra";

function clickText(...words: string[]) {
  const button = [...document.querySelectorAll<HTMLElement>("button, a")].find(node =>
    words.some(word => (node.textContent ?? "").includes(word)));
  button?.click();
  return Boolean(button);
}

function focusSearch() {
  const input = document.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="جستجو"], input[placeholder*="Search"]');
  input?.focus();
  return Boolean(input);
}

const SHORTCUTS: Shortcut[] = [
  { keys: "Ctrl+B", label: "سایدبار", run: () => {
    const aside = document.querySelector<HTMLElement>("aside, .sidebar");
    aside?.classList.toggle("is-hidden");
    return Boolean(aside);
  } },
  { keys: "Ctrl+`", label: "ترمینال", run: () => clickText("ترمینال") || Boolean(document.querySelector(".terminal-panel")) },
  { keys: "Ctrl+K", label: "جستجو", run: focusSearch },
  { keys: "Ctrl+F", label: "جستجو در چت", run: focusSearch },
  { keys: "Ctrl+Shift+E", label: "فایل‌ها", run: () => clickText("فایل‌ها") },
  { keys: "Ctrl+/", label: "راهنما", run: () => window.dispatchEvent(new Event("sk-shortcuts-help")) },
  { keys: "Ctrl+Alt+N", label: "چت جدید", run: () => clickText("گفتگوی جدید", "چت جدید") },
  { keys: "Ctrl+.", label: "توقف عامل", run: () => {
    const stop = [...document.querySelectorAll<HTMLElement>("button")].find(node =>
      (node.getAttribute("aria-label") ?? "").includes("توقف") || (node.textContent ?? "").trim() === "توقف");
    stop?.click();
    return Boolean(stop);
  } },
];

export function shortcutBarEnabled(): boolean {
  return localStorage.getItem(KEY) === "1";
}

/** The bar itself: mounted once, listens for the keys, and shows the last action. */
export default function ShortcutBar() {
  const [enabled, setEnabled] = useState(shortcutBarEnabled);
  const [last, setLast] = useState("");
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onToggle = () => setEnabled(shortcutBarEnabled());
    const onHelp = () => setHelp(value => !value);
    window.addEventListener("sk-shortcut-bar-change", onToggle);
    window.addEventListener("sk-shortcuts-help", onHelp);
    return () => {
      window.removeEventListener("sk-shortcut-bar-change", onToggle);
      window.removeEventListener("sk-shortcuts-help", onHelp);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const extra = localStorage.getItem(EXTRA_KEY) === "1";
      const match = SHORTCUTS.find(shortcut => {
        const parts = shortcut.keys.toLowerCase().split("+");
        const needAlt = parts.includes("alt");
        const needShift = parts.includes("shift");
        const key = parts[parts.length - 1];
        return event.key.toLowerCase() === key
          && event.shiftKey === needShift
          && event.altKey === needAlt
          && (!needShift || extra || event.shiftKey);
      });
      if (!match) return;
      event.preventDefault();
      const worked = match.run();
      setLast(worked ? `${match.keys} — ${match.label}` : `${match.keys} — این صفحه آن را ندارد`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div className="shortcut-bar" dir="ltr">
        {SHORTCUTS.map(shortcut => (
          <button key={shortcut.keys} title={shortcut.label} onClick={() => setLast(`${shortcut.keys} — ${shortcut.label}`)}>{shortcut.keys}</button>
        ))}
        {last && <span className="shortcut-last">{last}</span>}
      </div>
      {help && (
        <div className="shortcut-help" onClick={() => setHelp(false)}>
          <div>
            <h3>میان‌برها</h3>
            <ul>{SHORTCUTS.map(shortcut => <li key={shortcut.keys}><kbd>{shortcut.keys}</kbd> {shortcut.label}</li>)}</ul>
            <p>خاموش و روشن کردن از تنظیمات، دکمهٔ +.</p>
          </div>
        </div>
      )}
    </>
  );
}

/** Settings card: one "+" menu switches the bar on for this member, and stores the choice. */
export function ShortcutSettings() {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(shortcutBarEnabled);
  const [extra, setExtra] = useState(() => localStorage.getItem(EXTRA_KEY) === "1");

  const apply = (value: boolean) => {
    localStorage.setItem(KEY, value ? "1" : "0");
    setOn(value);
    window.dispatchEvent(new Event("sk-shortcut-bar-change"));
  };

  return (
    <div className="settings-panel">
      <div className="panel-icon mint"><Plus size={18} /></div>
      <div className="settings-panel-body">
        <h2>نوار کلید</h2>
        <p>مجموعهٔ میان‌برها در پایین صفحه می‌نشیند. انتخاب هر عضو در همین مرورگر ذخیره می‌ماند.</p>
        <button className="shortcut-plus" onClick={() => setOpen(value => !value)} aria-expanded={open}><Plus size={16} /> {open ? "بستن" : "افزودن نوار"}</button>
        {open && (
          <div className="shortcut-menu">
            <label className="switch-line"><input type="checkbox" checked={on} onChange={event => apply(event.target.checked)} /> نوار میان‌بر روشن باشد</label>
            <label className="switch-line"><input type="checkbox" checked={extra} onChange={event => {
              localStorage.setItem(EXTRA_KEY, event.target.checked ? "1" : "0");
              setExtra(event.target.checked);
            }} /> کلیدهای اضافی (Shift، Esc، فلش‌ها) هم فعال باشند</label>
            <ul className="shortcut-list">{SHORTCUTS.map(shortcut => <li key={shortcut.keys}><kbd>{shortcut.keys}</kbd> {shortcut.label}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
