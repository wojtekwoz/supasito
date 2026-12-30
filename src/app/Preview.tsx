import { useEffect, useRef, useState } from "react";
import { siteBusy as isEditing, useDev, useDevLogOfCurrentSite, useSite, useStore, type Device } from "./store";
import { cx } from "../util";
import { Book, Bubble, Camera, Collapse, Desktop, Doc, Expand, External, More, Phone, Reload, Signal, Terminal } from "../ui/Icons";
import type { Annotation } from "../annotations";
import { Pins, ReviewDialog, type ReviewPanel } from "./Review";
import { isTauri } from "../backend";
import type { DevProblem } from "../types";
import { useShown } from "./ui";

const widths: Record<Device, string> = { desktop: "100%", tablet: "834px", phone: "390px" };

export function Preview() {
  const site = useSite();
  const dev = useDev();
  const annotations = useStore((s) => s.annotations);
  const notes = annotations.filter((a) => a.siteId === site?.id);
  const annotating = useStore((s) => s.annotating);
  const recordView = useStore((s) => s.recordView);
  const device = useStore((s) => s.device);
  const setDevice = useStore((s) => s.setDevice);
  const setPreviewFull = useStore((s) => s.setPreviewFull);
  const picking = useStore((s) => s.picking);
  const setPicking = useStore((s) => s.setPicking);
  const setSelection = useStore((s) => s.setSelection);
  const previewPath = useStore((s) => s.previewPath);
  const setPreviewInfo = useStore((s) => s.setPreviewInfo);
  const setPreviewPath = useStore((s) => s.setPreviewPath);
  const nonce = useStore((s) => s.previewNonce);
  const reloadPreview = useStore((s) => s.reloadPreview);
  const git = useStore((s) => (s.currentSiteId ? s.git[s.currentSiteId] : null));
  const openPublish = useStore((s) => s.openPublish);
  const devLogOpen = useStore((s) => s.devLogOpen);
  const devLog = useDevLogOfCurrentSite();
  const startDev = useStore((s) => s.startDev);
  const restartDev = useStore((s) => s.restartDev);
  const freePortAndRestart = useStore((s) => s.freePortAndRestart);
  const setupPreview = useStore((s) => s.setupPreview);
  const siteBusy = useStore((s) => !!s.currentSiteId && isEditing(s, s.currentSiteId));
  const sites = useStore((s) => s.sites);
  const siteName = (id: string | null | undefined) => sites.find((x) => x.id === id)?.name;
  const prepareSite = useStore((s) => s.prepareSite);
  const fixPreview = useStore((s) => s.fixPreview);
  const noNode = useStore((s) => !!s.tools && !s.tools.node.ok);
  const newSite = useStore((s) => s.newSite);
  const gitInit = useStore((s) => s.gitInit);
  const refreshGit = useStore((s) => s.refreshGit);
  const previewEvent = useStore((s) => s.previewEvent);
  const navigateRequest = useStore((s) => s.navigateRequest);
  const setPreviewRect = useStore((s) => s.setPreviewRect);
  const openEnv = useStore((s) => s.openEnv);
  const dismissEnv = useStore((s) => s.dismissEnv);
  const envDismissed = useStore((s) => (s.currentSiteId ? !!s.envDismissed[s.currentSiteId] : false));
  const showDevices = useShown("devices");
  const showPoint = useShown("previewPick");
  const showLog = useShown("devLog");

  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<HTMLIFrameElement | null>(null);
  const post = (msg: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ source: "open-host", ...msg }, "*");

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== frame.current?.contentWindow || !d || d.source !== "open-picker") return;
      (window as any).__openPickerSeen = true;
      if (d.type === "selected") setSelection(d.selection);
      else if (d.type === "pick") setPicking(!!d.active);
      else if (d.type === "ready") { setPreviewInfo(String(d.page ?? "/"), String(d.title ?? "")); previewEvent("ready", `${d.page ?? "/"} "${d.title ?? ""}"`); }
      // Escape from the iframe dismisses the active tool first.
      else if (d.type === "key" && d.key === "Escape") window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [setSelection, setPicking, setPreviewInfo, previewEvent, setPreviewFull]);

  useEffect(() => { post({ type: "pick", active: picking }); }, [picking]);

  // Keep the iframe's position on record so a screenshot can be cropped to it.
  useEffect(() => {
    const update = () => {
      const el = frame.current;
      if (!el) { setPreviewRect(null); return; }
      const r = el.getBoundingClientRect();
      setPreviewRect({ x: r.left, y: r.top, w: r.width, h: r.height });
    };
    update();
    const ro = frame.current ? new ResizeObserver(update) : null;
    if (frame.current && ro) ro.observe(frame.current);
    window.addEventListener("resize", update);
    return () => { ro?.disconnect(); window.removeEventListener("resize", update); };
  }, [dev?.status, device, nonce, setPreviewRect]);

  // Follow the page Claude is editing.
  useEffect(() => {
    if (!navigateRequest) return;
    setPreviewPath(navigateRequest.path);
    if (dev?.status === "ready" && dev.url !== "mock:") post({ type: "navigate", path: navigateRequest.path });
  }, [navigateRequest?.seq]);

  useEffect(() => {
    if (!site) return;
    const t = setInterval(() => void refreshGit(site.id), 8000);
    return () => clearInterval(t);
  }, [site?.id, refreshGit]);

  const ready = dev?.status === "ready";
  const isMock = dev?.url === "mock:";
  useEffect(() => {
    if (ready && loaded && loaded === frame.current) recordView(device);
  }, [loaded, ready, device, site?.id, recordView]);
  // The iframe's src is fixed for the life of the mount; in-page navigation is reported back by the
  // picker script and never re-sets src (that would reload the page the user just navigated to).
  const mountPath = useRef("/");
  const mountSite = useRef<string | null>(null);
  // A new site always starts at its root (reset during render so the first frame is right);
  // a manual reload remounts at the page currently shown.
  if (mountSite.current !== (site?.id ?? null)) { mountSite.current = site?.id ?? null; mountPath.current = "/"; }
  const src = ready && !isMock ? `${dev!.url}${mountPath.current === "/" ? "/" : mountPath.current}` : undefined;
  const navigate = (p: string) => {
    const path = p.startsWith("/") ? p : "/" + p;
    setPreviewPath(path);
    const w = frame.current?.contentWindow;
    if (isMock) return;
    if (w && (window as any).__openPickerSeen) post({ type: "navigate", path });
    else if (frame.current && dev?.url && !isMock) frame.current.src = `${dev.url}${path}`;
  };

  const reload = () => {
    if ((window as any).__openPickerSeen) post({ type: "reload" });
    else { mountPath.current = previewPath; reloadPreview(); }
  };

  if (!site) return null;

  return (
    <section className="pane preview">
      <div className="titlebar drag" data-tauri-drag-region>
        {showDevices && <div className="seg" role="group" aria-label="Preview width">
          {(["desktop", "phone"] as const).map((d) => (
            <button key={d} className={cx("icon-btn", device === d && "on")} title={d === "phone" ? "Mobile" : "Desktop"}
              aria-label={d === "phone" ? "Mobile" : "Desktop"} aria-pressed={device === d}
              onClick={() => { setDevice(d); if (loaded === frame.current && loaded) recordView(d); }}>
              {d === "desktop" ? <Desktop /> : <Phone />}
            </button>
          ))}
        </div>}
        <PagePill key={"path-" + site.id} path={previewPath} navigate={navigate} />
        {showPoint && <button className="point" title="Point to an element for chat (⌘⇧E)" aria-pressed={picking}
          aria-keyshortcuts="Meta+Shift+e" disabled={!ready} onClick={() => setPicking(!picking)}>
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M3 2.5 13 7.4 8.6 9 7 13.5Z" />
          </svg>
          Point
        </button>}
        <PreviewMenu key={site.id} ready={ready} isMock={isMock} notes={notes} reload={reload} showLog={showLog} />
        <button className="publish" onClick={openPublish} disabled={siteBusy}
          title={siteBusy ? "Wait for the assistant to finish editing" : git?.changed ? "Unpublished changes" : "Review and publish"}>
          {git && git.changed > 0 && <span className="change-dot" aria-hidden="true" />}Publish
        </button>
      </div>
      {/* An example env file lists secrets this Mac doesn't have (PLAN §8e.11). */}
      {!!site.envMissing?.length && !envDismissed && (
        <div className="env-bar">
          <span title={site.envMissing.join(", ")}>This site expects {site.envMissing.length === 1 ? "a private setting that isn't" : `${site.envMissing.length} private settings that aren't`} on this Mac: <b>{site.envMissing.slice(0, 3).join(", ")}{site.envMissing.length > 3 ? "…" : ""}</b></span>
          <button className="btn sm primary" onClick={() => void openEnv(site.id)}>Add them</button>
          <button className="btn sm ghost" onClick={() => dismissEnv(site.id)}>Not now</button>
        </div>
      )}
      <div className={cx("stage", device !== "desktop" && "device", picking && "picking")}>
        {ready && (
          <div className="frame-wrap" style={{ width: widths[device] }} key={site.id + dev?.url + nonce}>
            <iframe
              ref={frame}
              className="frame"
              name={isMock ? "open-mock-preview" : "open-preview"}
              title="Site preview"
              src={src}
              srcDoc={isMock ? mockDoc(site.id) : undefined}
              onLoad={() => {
                setLoaded(frame.current);
                recordView(device);
                previewEvent("iframe-load", src ?? "srcdoc");
                post({ type: "ping" });
                if (annotating || notes.length) post({ type: "review", active: true });
                if (picking) post({ type: "pick", active: true });
              }}
            />
            <Pins key={JSON.stringify([previewPath, device, annotating])} frame={frame} notes={notes} />
          </div>
        )}
        {!ready && (
          <div className="overlay" role="status">
            <div className="box" key={site.id + ":" + (site.needsInstall ? "install" : !site.dev ? "setup" : dev?.status)}>
              {site.needsInstall ? (
                <>
                  <h3 style={newSite.running ? { display: "flex", alignItems: "center", gap: 10 } : undefined}>{newSite.running && <span className="spinner" />}{newSite.running ? "Getting this site ready" : "This site needs a few pieces first"}</h3>
                  <p>Supasito can install the tools this site needs. It usually takes a minute.</p>
                  {noNode && <p className="danger">Install Node.js LTS from nodejs.org, then try again.</p>}
                  {newSite.error && <p className="danger">Installation failed. Try again or let your assistant fix it.</p>}
                  {siteBusy && <p>Your assistant is working. The preview will start when it finishes.</p>}
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn primary" disabled={newSite.running || noNode || siteBusy} onClick={() => void prepareSite(site.id)}>{newSite.running ? "Getting ready…" : newSite.error ? "Try again" : "Get this site ready"}</button>
                    {newSite.error && <button className="btn" disabled={siteBusy} onClick={() => void fixPreview(site.id, "installing what the site needs failed")}>Fix automatically</button>}
                  </div>
                  <details>
                    <summary>Technical details</summary>
                    <p>Supasito runs <code>{site.packageManager ?? "npm"} install</code> in the site folder.</p>
                    {newSite.error && <p>{newSite.error}</p>}
                    {newSite.running && <div className="log">{newSite.log.slice(-12).join("\n") || "Fetching…"}</div>}
                  </details>
                </>
              ) : !site.dev ? (
                <>
                  <h3 style={siteBusy ? { display: "flex", alignItems: "center", gap: 10 } : undefined}>{siteBusy && <span className="spinner" />}{siteBusy ? "Setting up the preview" : "This site can't be previewed yet"}</h3>
                  <p>Your assistant can set up a local preview by adding a preview command to this folder and installing the tools it needs.</p>
                  {siteBusy
                    ? <p>Your assistant is working. The preview will start when it finishes.</p>
                    : <div><button className="btn primary" onClick={() => void setupPreview(site.id)}>Set up the preview</button></div>}
                  <details>
                    <summary>Technical details</summary>
                    <p>Add a <code>dev</code> script to package.json or a <code>dev</code> command to supasito.json. Use <code>{"{port}"}</code> for a free port.</p>
                  </details>
                </>
              ) : dev?.status === "error" && dev.problem?.kind === "port" ? (
                <>
                  <h3>The preview address is in use</h3>
                  <PortTakenNote problem={dev.problem} otherSite={siteName(dev.problem.holder?.siteId)} log={devLog.slice(-6).join("\n") || dev.command} />
                  <div style={{ display: "flex", gap: 8 }}>
                    {dev.problem.holder && <button className="btn" onClick={() => void freePortAndRestart(site.id)}>{dev.problem.holder.siteId ? `Stop ${siteName(dev.problem.holder.siteId) ?? "it"} and try again` : "Stop it and try again"}</button>}
                    <button className="btn primary" onClick={() => void restartDev(site.id)}>Try again</button>
                  </div>
                </>
              ) : dev?.status === "error" || dev?.status === "stopped" ? (
                <>
                  <h3>{dev.status === "error" ? "The preview couldn't start" : "The preview stopped"}</h3>
                  <p>{dev.status === "error" ? "Try again or let your assistant check the preview log and fix the problem." : "Restart the preview to see your site again."}</p>
                  {noNode && <p className="danger">Node.js isn't on this Mac, so the site can't be served. Install the LTS version from nodejs.org, then try again.</p>}
                  <details><summary>Technical details</summary><p>Preview log</p><div className="log">{devLog.slice(-14).join("\n") || dev.command}</div></details>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn primary" onClick={() => void restartDev(site.id)}>Try again</button>
                    <button className="btn" disabled={siteBusy} onClick={() => void fixPreview(site.id, `the dev command \`${dev.command || site.dev}\` ${dev.status === "error" ? "does not start" : "stopped on its own"}`)}>Fix automatically</button>
                  </div>
                </>
              ) : (
                <>
                  <h3 style={{ display: "flex", alignItems: "center", gap: 10 }}><span className="spinner" />Starting your preview…</h3>
                  {showLog && <details><summary>Technical details</summary><div className="log">{devLog.slice(-8).join("\n") || dev?.command || site.dev}</div></details>}
                  {!dev && <div><button className="btn primary" onClick={() => void startDev(site.id)}>Start</button></div>}
                </>
              )}
              {!site.isGit && !site.needsInstall && (
                <div><button className="btn sm" onClick={() => void gitInit(site.id)}>Enable change history</button></div>
              )}
            </div>
          </div>
        )}
      </div>
      {showLog && devLogOpen && <div className="devlog">{devLog.length ? devLog.join("\n") : "No output yet."}</div>}
    </section>
  );
}

function PagePill({ path, navigate }: { path: string; navigate: (path: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing) return (
    <input className="path" aria-label="Preview path" autoFocus defaultValue={path} spellCheck={false}
      onFocus={(e) => e.currentTarget.select()} onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        if (e.key === "Enter") navigate(e.currentTarget.value.trim().replace(/^(?:https?:\/\/)?localhost(?::\d+)?(?=\/|$)/i, ""));
        setEditing(false);
      }} />
  );
  const slug = path.split(/[?#]/)[0].split("/").filter(Boolean).pop();
  const name = slug ? slug.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "Home";
  return (
    <button className="path" title="Edit preview path" onClick={() => setEditing(true)}>
      <span>{name}</span> <span>{path}</span>
    </button>
  );
}

function PreviewMenu({ ready, isMock, notes, reload, showLog }: {
  ready: boolean; isMock: boolean; notes: Annotation[]; reload: () => void; showLog: boolean;
}) {
  const full = useStore((s) => s.previewFull);
  const setPreviewFull = useStore((s) => s.setPreviewFull);
  const openInBrowser = useStore((s) => s.openInBrowser);
  const capturePreview = useStore((s) => s.capturePreview);
  const openRules = useStore((s) => s.openRules);
  const devLogOpen = useStore((s) => s.devLogOpen);
  const toggleDevLog = useStore((s) => s.toggleDevLog);
  const showReload = useShown("reload");
  const showBrowser = useShown("openBrowser");
  const showFull = useShown("fullWidth");
  const showScreenshot = useShown("screenshot");
  const showStatus = useShown("devStatus");
  const pending = notes.filter((note) => note.status === "pending").length;
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<ReviewPanel | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const attachScreenshot = () => {
    // Let the menu disappear before capturing, unless the user has left this conversation.
    const { currentSiteId, currentSessionId } = useStore.getState();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const st = useStore.getState();
      if (!st.boardOpen && st.currentSiteId === currentSiteId && st.currentSessionId === currentSessionId) void capturePreview();
    }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "r") return;
      if (useStore.getState().boardOpen || document.querySelector(".backdrop, .audit-shade, dialog[open]")) return;
      e.preventDefault();
      if (ready) reload();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, reload]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    const dismiss = () => setOpen(false);
    const outside = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) dismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dismiss();
        trigger.current?.focus();
      } else if (e.metaKey || e.ctrlKey) dismiss();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    window.addEventListener("blur", dismiss);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} className="icon-btn preview-more" title="More preview options" aria-label="More preview options"
      aria-expanded={open} aria-controls="preview-menu" onClick={() => setOpen(!open)}>
      <More />{pending > 0 && <span className="note-dot" aria-hidden="true" />}
    </button>
    {/* Keep the readiness action mounted for the command palette's visibility-trigger shortcut. */}
    <div ref={menu} className="preview-menu" id="preview-menu" hidden={!open} role="group" aria-label="Preview options"
      onClick={(e) => {
        if (!(e.target as Element).closest("button")) return;
        setOpen(false);
        trigger.current?.focus();
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const next = items.indexOf(e.target as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1);
        items[(next + items.length) % items.length]?.focus();
      }}>
      {showReload && <button disabled={!ready} onClick={reload}><Reload />Reload preview<kbd>⌘R</kbd></button>}
      {showBrowser && <button disabled={!ready || isMock} onClick={() => void openInBrowser()}><External />Open in browser</button>}
      {showFull && <button onClick={() => setPreviewFull(!full)}>{full ? <Collapse /> : <Expand />}{full ? "Exit full-width preview" : "Full-width preview"}<kbd>⌘\</kbd></button>}
      {showScreenshot && <button disabled={!ready} onClick={attachScreenshot}><Camera />Attach screenshot</button>}
      {(showReload || showBrowser || showFull || showScreenshot) && <hr />}
      <button onClick={() => setPanel("notes")}><Bubble />Review notes{pending > 0 && <span>{pending} open</span>}</button>
      <button onClick={() => setPanel("summary")}><Doc />Copy summary for client</button>
      <hr />
      <button onClick={() => void openRules()}><Book />Site instructions</button>
      <button id="visibility-trigger" onClick={() => setPanel("audit")}><Signal />Search &amp; AI readiness</button>
      {(showLog || showStatus) && <hr />}
      {showLog && <button aria-pressed={devLogOpen} onClick={toggleDevLog}><Terminal />Preview log</button>}
      {showStatus && <DevChip />}
    </div>
    {panel && <ReviewDialog panel={panel} notes={notes} ready={ready} close={() => setPanel(null)} />}
  </>;
}

function PortTakenNote({ problem, otherSite, log }: { problem: DevProblem; otherSite?: string; log: string }) {
  const h = problem.holder;
  const folder = h?.cwd?.replace(/^\/Users\/[^/]+/, "~");
  return <>
    {h?.siteId ? <p><b>{otherSite ?? "Another site"}</b> is using this address. Only one preview can run here at a time.</p>
      : h ? <p><b>{h.name}</b> is using this address. Stopping it ends that program.</p>
      : <p>Close the other app using this address, then try again.</p>}
    <details>
      <summary>Technical details</summary>
      <p>Port {problem.port}{h && <> · {h.name} (pid {h.pid})</>}{folder && <> · <code>{folder}</code></>}</p>
      <p>Use <code>{"{port}"}</code> in the dev command to let Supasito choose a free port.</p>
      <p>Preview log</p>
      <div className="log">{log}</div>
    </details>
  </>;
}

function DevChip() {
  const dev = useDev();
  if (!dev) return <span className="chip">Preview off</span>;
  const cls = dev.status === "ready" ? "ok" : dev.status === "starting" ? "warn" : "err";
  const label = dev.status === "ready" ? `Ready · :${dev.port}` : dev.status === "starting" ? "Starting…" : dev.status === "error" ? (dev.problem?.kind === "port" ? "Port taken" : "Error") : "Stopped";
  return <span className={cx("chip", cls)}><span className="status-dot" style={{ background: "currentColor" }} />{label}</span>;
}

function mockDoc(siteId: string): string {
  return isTauri ? "" : (window as any).__openMockDoc?.(siteId) ?? "";
}
