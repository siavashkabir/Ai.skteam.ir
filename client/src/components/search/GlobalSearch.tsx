import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { targetOf, type SearchGroup as Group, type SearchItem as Item } from "@/lib/searchTarget";

type Result = { query: string; groups: Group[] };

/**
 * One search for the whole panel (Ctrl+K). The server filters and limits every group, so a short
 * query never loads a table. Enter opens the highlighted result.
 */
export default function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [busy, setBusy] = useState(false);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const flat = groups.flatMap(group => group.items);

  const close = useCallback(() => { setOpen(false); setQuery(""); setGroups([]); setIndex(0); }, []);

  useEffect(() => {
    const openIt = () => setOpen(true);
    window.addEventListener("sk-open-global-search", openIt);
    return () => window.removeEventListener("sk-open-global-search", openIt);
  }, []);

  useEffect(() => { if (open) window.setTimeout(() => inputRef.current?.focus(), 20); }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (term.length < 2) { setGroups([]); setBusy(false); return; }
    setBusy(true);
    setFailed(false);
    const timer = window.setTimeout(async () => {
      const response = await authenticatedFetch(`/api/search?q=${encodeURIComponent(term)}`);
      if (!response.ok) { setBusy(false); setFailed(true); return; }
      const payload = (await response.json()) as Result;
      setGroups(payload.groups ?? []);
      setIndex(0);
      setBusy(false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  const choose = (item: Item) => {
    const target = targetOf(item);
    close();
    window.dispatchEvent(new CustomEvent("sk-open-view", { detail: target }));
  };

  if (!open) return null;
  return (
    <div className="global-search-backdrop" role="dialog" aria-modal="true" aria-label="جستجوی سراسری" onClick={close}>
      <div className="global-search" onClick={event => event.stopPropagation()}>
        <div className="global-search-input">
          <Search size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="جستجو در گفتگوها، مدل‌ها، رویدادها و اعضا…"
            aria-label="جستجوی سراسری"
            onKeyDown={event => {
              if (event.key === "Escape") { event.preventDefault(); close(); }
              if (event.key === "ArrowDown") { event.preventDefault(); setIndex(value => Math.min(value + 1, Math.max(flat.length - 1, 0))); }
              if (event.key === "ArrowUp") { event.preventDefault(); setIndex(value => Math.max(value - 1, 0)); }
              if (event.key === "Enter" && flat[index]) { event.preventDefault(); choose(flat[index]); }
            }}
          />
          {busy ? <Loader2 size={15} className="spin" /> : <button aria-label="بستن" onClick={close}><X size={15} /></button>}
        </div>
        <div className="global-search-body">
          {query.trim().length < 2 && <p className="pane-hint">دو حرف یا بیشتر بنویس. Enter نتیجهٔ انتخاب‌شده را باز می‌کند.</p>}
          {failed && <p className="pane-hint is-warn">جستجو انجام نشد؛ اتصال را بررسی کن.</p>}
          {!busy && query.trim().length >= 2 && flat.length === 0 && !failed && <p className="pane-hint">نتیجه‌ای پیدا نشد.</p>}
          {groups.map(group => (
            <section className="global-search-group" key={group.id} aria-label={group.title}>
              <h3>{group.title}</h3>
              {group.items.map(item => {
                const position = flat.indexOf(item);
                return (
                  <button
                    key={`${group.id}-${item.id}`}
                    className={`global-search-item${position === index ? " is-active" : ""}`}
                    onMouseEnter={() => setIndex(position)}
                    onClick={() => choose(item)}
                  >
                    <span className="global-search-title" dir="auto">{item.title}</span>
                    <span className="global-search-snippet" dir="auto">{item.snippet}</span>
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
