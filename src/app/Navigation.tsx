import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Site } from "../types";
import { Book, Check, Chevron, Code, Columns, Expand, Folder, Gear, Globe, More, Pen, Plus, Search, Signal, Star, Switch, Trash } from "../ui/Icons";
import { cx } from "../util";
import { siteBusy, useStore } from "./store";
import { FEATURE_BOARD } from "../features";
import { newConversation, useShown } from "./ui";

// Keep the numeric shortcuts stable as sites are opened. Only starring or changing the library moves them.
function orderedSites(sites: Site[]) {
  return [...sites.filter((s) => s.favorite), ...sites.filter((s) => !s.favorite)];
}

function SiteMark({ site }: { site: Site }) {
  const name = site.name.trim();
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + letter.codePointAt(0)!) >>> 0;
  return <span aria-hidden className="site-mark" data-tone={hash % 5}>{Array.from(name)[0]?.toUpperCase() || "·"}</span>;
}

function useSiteStatus(id?: string) {
  return useStore((s) => {
    if (!id) return "";
    if (siteBusy(s, id)) return "Agent working";
    if (s.git[id]?.changed) return "Unpublished changes";
    const p = s.publish;
    if (p.siteId === id && p.target === "production" && p.done && p.url) return "Live";
    return "";
  });
}

function SiteDetails({ site, duplicate }: { site: Site; duplicate: boolean }) {
  const status = useSiteStatus(site.id);
  return <>
    <span className="t">{site.name}{duplicate && <small>{site.path}</small>}</span>
    {status && <span className="site-status" data-status={status} role="img" aria-label={status} title={status} />}
  </>;
}

type Mode = "sites" | "commands";
type Entry = { label: string; icon: ReactNode; hint?: string; run: () => void; site?: Site };

function switchTo(site: Site) {
  const st = useStore.getState();
  if (st.boardOpen || site.id !== st.currentSiteId) void st.selectSite(site.id);
}

export function Navigation({ shortcutsOnly = false }: { shortcutsOnly?: boolean }) {
  const current = useStore((s) => !s.boardOpen && s.sites.find((site) => site.id === s.currentSiteId));
  const status = useSiteStatus(current ? current.id : undefined);
  const triggerLabel = current ? ["Switch site", current.name, status].filter(Boolean).join(", ") : "Switch site";
  const board = useStore((s) => FEATURE_BOARD && s.boardOpen);
  const sitesOpen = useStore((s) => s.siteMenuOpen);
  const [commands, setCommands] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const mode = sitesOpen ? "sites" : commands ? "commands" : null;
  const show = (next: Mode | null) => {
    setCommands(next === "commands");
    useStore.getState().setSiteMenuOpen(next === "sites");
  };
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !(e.metaKey || e.ctrlKey) || e.altKey ||
          document.querySelector(".backdrop, .audit-shade, dialog[open]:not(.navigator)")) return;
      const key = e.key.toLowerCase();
      const next = e.shiftKey && key === "o" ? "sites" : !e.shiftKey && key === "k" ? "commands" : null;
      if (next) {
        e.preventDefault();
        show(mode === next ? null : next);
      } else if (!e.shiftKey && /^[1-9]$/.test(key)) {
        const site = orderedSites(useStore.getState().sites)[Number(key) - 1];
        if (!site) return;
        e.preventDefault();
        show(null);
        switchTo(site);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [mode]);

  return <div className={cx("navigation", shortcutsOnly && "shortcuts-only")}>
    {!shortcutsOnly && <button className="site-trigger row" ref={trigger} title={status ? status + " · Switch site (⌘⇧O)" : "Switch site (⌘⇧O)"} aria-label={triggerLabel} aria-keyshortcuts="Meta+Shift+o" aria-haspopup="dialog"
      aria-expanded={sitesOpen} aria-controls={sitesOpen ? "navigator" : undefined} onClick={() => show("sites")}>
      {current ? <SiteMark site={current} /> : board ? <Columns /> : <Globe />}
      <span className="t">{current ? current.name : board ? "Changes Board" : "Sites"}</span>
      <Switch className="switch-icon" />
    </button>}
    {mode && <Navigator key={mode} mode={mode} show={show} trigger={trigger.current} />}
  </div>;
}

function Navigator({ mode, show, trigger }: { mode: Mode; show: (mode: Mode | null) => void; trigger: HTMLButtonElement | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<number | null>(null);
  const [actions, setActions] = useState<Site | null>(null);
  const sites = useStore((s) => s.sites);
  const ordered = useMemo(() => orderedSites(sites), [sites]);
  const duplicateNames = useMemo(() => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const site of sites) {
      const name = site.name.trim().toLowerCase();
      if (seen.has(name)) duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  }, [sites]);
  const current = useStore((s) => s.boardOpen ? null : s.currentSiteId);
  const full = useStore((s) => s.previewFull);
  const palette = mode === "commands";
  const close = () => show(null);
  const st = useStore.getState();
  const add = () => st.openAddSite(true);
  const folder = () => void st.addSiteFromFolder();
  const commands: Entry[] = [
    { label: "Switch site", icon: <Switch />, hint: "⌘⇧O", run: () => show("sites") },
    ...(current ? [
      { label: "New chat", icon: <Pen />, hint: "⌘N", run: newConversation },
      { label: "Review and publish…", icon: <Globe />, run: st.openPublish },
      { label: "Site instructions", icon: <Book />, run: st.openRules },
      { label: "AI visibility", icon: <Signal />, run: () => document.getElementById("visibility-trigger")?.click() },
      { label: full ? "Exit full-width preview" : "Full-width preview", icon: <Expand />, hint: "⌘\\", run: () => st.setPreviewFull(!full) },
    ] : []),
    { label: "Add site or GitHub link…", icon: <Plus />, run: add },
    { label: "Open folder…", icon: <Folder />, run: folder },
    { label: "Settings", icon: <Gear />, hint: "⌘,", run: () => st.setSettingsOpen(true) },
  ];
  const needle = query.trim().toLowerCase();
  const entries: Entry[] = palette ? [...commands] : [];
  if (!palette || needle) ordered.forEach((site, i) => {
    entries.push({ site, label: site.name, icon: <SiteMark site={site} />, hint: i < 9 ? "⌘" + (i + 1) : undefined, run: () => switchTo(site) });
  });
  const words = needle.split(/\s+/);
  const rows = entries.filter((row) => {
    const text = (row.label + " " + (row.site?.path ?? "")).toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const active = Math.min(index ?? Math.max(0, rows.findIndex((r) => r.site?.id === current)), rows.length - 1);
  const activeSite = !palette && rows[active]?.site;
  const hasStars = ordered.some((s) => s.favorite);
  const select = (row: Entry) => { close(); row.run(); };

  useLayoutEffect(() => {
    const el = dialog.current!;
    if (!palette && trigger) {
      const rect = trigger.getBoundingClientRect();
      el.style.left = rect.left + "px";
      el.style.setProperty("--anchor", rect.bottom + 8 + "px");
    }
    el.showModal();
    return () => {
      el.close();
      if (!palette) trigger?.focus({ preventScroll: true });
    };
  }, [palette, trigger]);
  useLayoutEffect(() => {
    if (!actions) input.current?.focus();
  }, [actions]);
  useLayoutEffect(() => {
    const option = document.getElementById("choice-" + active);
    if (!option) return;
    option.scrollIntoView({ block: "nearest" });
    // Position one adjacent action button outside the listbox so options never contain interactive controls.
    if (more.current) more.current.style.top = option.offsetTop + option.offsetHeight / 2 + "px";
  }, [active, query, actions, ordered]);

  return <dialog id="navigator" ref={dialog} className={cx("navigator", palette ? "palette" : "site-menu")}
    aria-label={palette ? "Commands" : "Switch site"}
    onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    onCancel={(e) => { e.preventDefault(); if (actions) setActions(null); else close(); }}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (actions) setActions(null);
        else close();
        return;
      }
      if (e.target !== input.current) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (rows.length) setIndex((active + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (e.altKey && activeSite) setActions(activeSite);
        else if (rows[active]) select(rows[active]);
      }
    }}>
    {actions ? <SiteActions site={actions} current={actions.id === current} close={close} back={() => setActions(null)} /> :
      <div className="navigator-body">
        <div className="nav-search">
          <Search />
          <input ref={input} role="combobox" autoComplete="off" spellCheck={false} aria-expanded="true" aria-autocomplete="list"
            aria-label={palette ? "Search commands and sites" : "Filter sites"} aria-controls="choices"
            aria-activedescendant={active >= 0 ? "choice-" + active : undefined}
            placeholder={palette ? "Search commands and sites…" : "Search sites…"} value={query}
            onChange={(e) => { setQuery(e.target.value); setIndex(0); }} />
          <kbd>{palette ? "⌘K" : "⌘⇧O"}</kbd>
        </div>
        <div className="nav-results">
          <div role="listbox" id="choices" aria-label={palette ? "Results" : "Sites"}>
            {rows.map((row, i) => {
              const site = row.site;
              const selected = site && site.id === current;
              const group = site && (!rows[i - 1]?.site || !!rows[i - 1].site?.favorite !== !!site.favorite);
              return <div role="presentation" key={site ? "site-" + site.id : row.label}>
                {group && <div className="group-label" aria-hidden>{site.favorite ? "Starred" : hasStars ? "Other sites" : "Sites"}</div>}
                <div id={"choice-" + i} role="option" aria-selected={palette ? active === i : selected}
                  className={cx("nav-choice row", site && "site-choice", active === i && "active")} onMouseMove={() => { if (i !== active) setIndex(i); }}
                  aria-label={site ? undefined : row.label} onClick={() => select(row)} title={site?.path}>
                    {row.icon}
                    {site ? <SiteDetails site={site} duplicate={duplicateNames.has(site.name.trim().toLowerCase())} /> : <span className="t">{row.label}</span>}
                    {selected && <Check className="current-check" aria-label="Current site" />}
                    {row.hint && <kbd>{row.hint}</kbd>}
                </div>
              </div>;
            })}
          </div>
          {activeSite && <button ref={more} className="icon-btn more"
            aria-label={"Site actions for " + activeSite.name} title="Site actions (⌥↵)" aria-keyshortcuts="Alt+Enter" onClick={() => setActions(activeSite)}><More /></button>}
        </div>
        {!rows.length && <div role="status" className="nav-empty">{!sites.length && !palette ? "Add your first site below." : "No matches. Try a different name."}</div>}
        {palette ? <div className="nav-help">
          <span><kbd>↑ ↓</kbd> Navigate</span>
          <span><kbd>↵</kbd> Select</span>
          <span><kbd>Esc</kbd> Close</span>
        </div> : <div className="nav-foot">
          <button className="row" onClick={() => { close(); add(); }}><Plus />Add site<span>New or from GitHub</span></button>
          <button className="row" onClick={() => { close(); folder(); }}><Folder />Open folder</button>
        </div>}
      </div>}
  </dialog>;
}

function SiteActions({ site, current, close, back }: { site: Site; current: boolean; close: () => void; back: () => void }) {
  const advanced = useShown("devLog");
  const showEditor = useShown("siteTools") && advanced;
  const [name, setName] = useState<string | null>(null);
  const st = useStore.getState();
  return <div className="nav-actions">
    <button className="row" aria-label="Back to sites" autoFocus onClick={back}><Chevron /><SiteMark site={site} /><span className="t">{site.name}</span></button>
    {name !== null ? <form onSubmit={(e) => {
      e.preventDefault();
      if (name.trim() && name.trim() !== site.name) void st.renameSite(site.id, name.trim());
      back();
    }}>
      <input className="text-input" aria-label="Site name" value={name} onChange={(e) => setName(e.target.value)} autoFocus onFocus={(e) => e.target.select()} />
      <button className="btn primary" disabled={!name.trim()}>Rename</button>
    </form> : <>
      <button className="row" onClick={() => setName(site.name)}><Pen />Rename…</button>
      <button className="row" onClick={async () => {
        close();
        // RulesDialog reads and saves the current site only.
        if (!current) await st.selectSite(site.id);
        if (useStore.getState().currentSiteId === site.id) void st.openRules();
      }}><Book />Site instructions</button>
      <button className="row" onClick={() => { close(); void st.revealSite(site.id); }}><Folder />Open folder in Finder</button>
      {showEditor && <button className="row" onClick={() => { close(); void st.openSiteInEditor(site.id); }}><Code />Open in editor</button>}
      <button className="row" onClick={() => { void st.favoriteSite(site.id, !site.favorite); back(); }}><Star filled={site.favorite} />{site.favorite ? "Unstar" : "Star site"}</button>
      <button className="row remove" onClick={() => { close(); st.askRemoveSite(site.id); }}><Trash />Remove…</button>
    </>}
  </div>;
}
