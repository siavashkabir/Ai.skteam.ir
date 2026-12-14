import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { SHORTCUTS, runShortcut, shortcutFor, type ShortcutAction } from "@/lib/codingShortcuts";

const KEY = "sk-shortcut-bar";
const EXTRA_KEY = "sk-shortcut-extra";

/** The bar is on by default: the shortcuts must work, not only live in the help list. */
export function shortcutBarEnabled(): boolean {
  return localStorage.getItem(KEY) !== "0";
}

/** The bar and the keyboard use the same action ids; each page listens for the matching event. */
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
      const action = shortcutFor(event);
      if (!action) return;
      // Every combination belongs to the panel; the browser default is never the answer here.
      event.preventDefault();
      setLast(runShortcut(action) ? actionLabel(action) : `${action} — این صفحه آن را ندارد`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div className="shortcut-bar" dir="ltr">
        {SHORTCUTS.map(shortcut => (
          <button key={shortcut.action} title={shortcut.label} onClick={() => { runShortcut(shortcut.action); setLast(actionLabel(shortcut.action)); }}>
            {shortcut.keys}
          </button>
        ))}
        {last && <span className="shortcut-last">{last}</span>}
      </div>
      {help && (
        <div className="shortcut-help" onClick={() => setHelp(false)}>
          <div>
            <h3>میان‌برها</h3>
            <ul>{SHORTCUTS.map(shortcut => <li key={shortcut.action}><kbd>{shortcut.keys}</kbd> {shortcut.label}</li>)}</ul>
            <p>همهٔ این کلیدها کار می‌کنند. نوار پایین صفحه هم همان کارها را انجام می‌دهد.</p>
          </div>
        </div>
      )}
    </>
  );
}

function actionLabel(action: ShortcutAction): string {
  const found = SHORTCUTS.find(item => item.action === action);
  return found ? `${found.keys} — ${found.label}` : action;
}

/** Settings card: one switch keeps the bar on or off for this browser. */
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
        <p>مجموعهٔ میان‌برها در پایین صفحه می‌نشیند و با کیبورد هم کار می‌کند. انتخاب هر عضو در همین مرورگر ذخیره می‌ماند.</p>
        <button className="shortcut-plus" onClick={() => setOpen(value => !value)} aria-expanded={open}><Plus size={16} /> {open ? "بستن" : "تنظیم نوار"}</button>
        {open && (
          <div className="shortcut-menu">
            <label className="switch-line"><input type="checkbox" checked={on} onChange={event => apply(event.target.checked)} /> نوار میان‌بر روشن باشد</label>
            <label className="switch-line"><input type="checkbox" checked={extra} onChange={event => {
              localStorage.setItem(EXTRA_KEY, event.target.checked ? "1" : "0");
              setExtra(event.target.checked);
            }} /> کلیدهای اضافی (Shift، Esc، فلش‌ها) هم فعال باشند</label>
            <ul className="shortcut-list">{SHORTCUTS.map(shortcut => <li key={shortcut.action}><kbd>{shortcut.keys}</kbd> {shortcut.label}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}
