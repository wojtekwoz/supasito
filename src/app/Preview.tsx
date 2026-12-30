import { useEffect, useRef, useState } from "react";
import { siteBusy as isEditing, useDev, useDevLogOfCurrentSite, useSite, useStore, type Device } from "./store";
import { cx } from "../util";
import { Camera, Collapse, Crosshair, Desktop, Expand, External, Phone, Reload, Tablet, Terminal } from "../ui/Icons";
import { Pins, ReviewFooter, ReviewTools } from "./Review";
import { isTauri } from "../backend";
import type { DevProblem } from "../types";
import { useShown, type UiKey } from "./ui";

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
  const full = useStore((s) => s.previewFull);
  const setPreviewFull = useStore((s) => s.setPreviewFull);
  const picking = useStore((s) => s.picking);
  const setPicking = useStore((s) => s.setPicking);
  const setSelection = useStore((s) => s.setSelection);
  const previewPath = useStore((s) => s.previewPath);
  const setPreviewInfo = useStore((s) => s.setPreviewInfo);
  const setPreviewPath = useStore((s) => s.setPreviewPath);
  const nonce = useStore((s) => s.previewNonce);
  const reloadPreview = useStore((s) => s.reloadPreview);
  const openInBrowser = useStore((s) => s.openInBrowser);
  const git = useStore((s) => (s.currentSiteId ? s.git[s.currentSiteId] : null));
  const openPublish = useStore((s) => s.openPublish);
  const devLogOpen = useStore((s) => s.devLogOpen);
  const toggleDevLog = useStore((s) => s.toggleDevLog);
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
  const capturePreview = useStore((s) => s.capturePreview);
  const openEnv = useStore((s) => s.openEnv);
  const dismissEnv = useStore((s) => s.dismissEnv);
  const envDismissed = useStore((s) => (s.currentSiteId ? !!s.envDismissed[s.currentSiteId] : false));
  // Toolbar buttons the user switched off in Settings → Interface.
  const shown: Record<Extract<UiKey, "fullWidth" | "devices" | "previewPick" | "reload" | "openBrowser" | "screenshot" | "devLog" | "devStatus">, boolean> = {
    fullWidth: useShown("fullWidth"), devices: useShown("devices"), previewPick: useShown("previewPick"), reload: useShown("reload"),
    openBrowser: useShown("openBrowser"), screenshot: useShown("screenshot"), devLog: useShown("devLog"), devStatus: useShown("devStatus"),
  };

  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState<HTMLIFrameElement | null>(null);
  const [pathDraft, setPathDraft] = useState(previewPath);
  useEffect(() => setPathDraft(previewPath), [previewPath]);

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

  if (!site) return null;

  return (
    <section className="pane preview">
      <div className="titlebar drag" data-tauri-drag-region>
        {shown.fullWidth && <button className={cx("icon-btn", full && "on")} title={full ? "Back to the sidebar and conversation (⌘\\ or Esc)" : "Preview at full width (⌘\\)"} aria-label={full ? "Back to the sidebar and conversation (⌘\\ or Esc)" : "Preview at full width (⌘\\)"} onClick={() => setPreviewFull(!full)}>{full ? <Collapse /> : <Expand />}</button>}
        {shown.devices && <div className="seg">
          {(["desktop", "tablet", "phone"] as Device[]).map((d) => (
            <button key={d} className={cx("icon-btn", device === d && "on")} title={d === "phone" ? "Mobile" : d === "tablet" ? "Tablet" : "Desktop"} aria-label={d === "phone" ? "Mobile" : d === "tablet" ? "Tablet" : "Desktop"} aria-pressed={device === d} onClick={() => { setDevice(d); if (loaded === frame.current && loaded) recordView(d); }}>
              {d === "desktop" ? <Desktop /> : d === "tablet" ? <Tablet /> : <Phone />}
            </button>
          ))}
        </div>}
        <div className="path">
          <span className="host">{dev?.url && !isMock ? dev.url.replace(/^https?:\/\//, "") : "localhost"}</span>
          <input aria-label="Preview path" value={pathDraft} onChange={(e) => setPathDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") navigate(pathDraft); }} onBlur={() => setPathDraft(previewPath)} spellCheck={false} />
        </div>
        {shown.previewPick && <button className={cx("icon-btn", picking && "on")} title="Pick an element (⌘⇧E)" aria-pressed={picking} aria-label="Pick an element" disabled={!ready} onClick={() => setPicking(!picking)}><Crosshair /></button>}
        {shown.reload && <button className="icon-btn" title="Reload" aria-label="Reload" disabled={!ready} onClick={() => { if ((window as any).__openPickerSeen) post({ type: "reload" }); else { mountPath.current = previewPath; reloadPreview(); } }}><Reload /></button>}
        {shown.openBrowser && <button className="icon-btn" title="Open in browser" aria-label="Open in browser" disabled={!ready || isMock} onClick={() => void openInBrowser()}><External /></button>}
        {shown.screenshot && <button className="icon-btn" title="Attach a screenshot of the preview to your next message" aria-label="Attach a screenshot of the preview to your next message" disabled={!ready} onClick={() => void capturePreview()}><Camera /></button>}
        {shown.devLog && <button className={cx("icon-btn", devLogOpen && "on")} aria-pressed={devLogOpen} title="Dev server log" aria-label="Dev server log" onClick={toggleDevLog}><Terminal /></button>}
        {shown.devStatus && <DevChip />}
        <div className="review-tools">
          <ReviewTools key={site.id} ready={ready} />
          <button className="publish" onClick={openPublish} disabled={siteBusy} title={siteBusy ? "Wait for the assistant to finish editing" : git?.changed ? git.changed + " unpublished change" + (git.changed === 1 ? "" : "s") : "Review and publish"}>
            Publish{git && git.changed > 0 && <span className="n">{git.changed}</span>}
          </button>
        </div>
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
            <div className="box">
              {site.needsInstall ? (
                <>
                  <h3 style={newSite.running ? { display: "flex", alignItems: "center", gap: 10 } : undefined}>{newSite.running && <span className="spinner" />}{newSite.running ? "Getting this site ready" : "This site needs a few pieces first"}</h3>
                  <p>Websites are built from parts made by other people, and this one's parts aren't on your Mac yet. Supasito can fetch them — it usually takes a minute.</p>
                  {noNode && <p className="danger">One thing first: this needs Node.js, which isn't on this Mac yet. Install the LTS version from nodejs.org, then come back here.</p>}
                  {newSite.running && <div className="log">{newSite.log.slice(-12).join("\n") || "Fetching…"}</div>}
                  {newSite.error && <><p className="danger">That didn't work: {newSite.error}</p><p>Your assistant can look at the folder and sort it out for you.</p></>}
                  {siteBusy && <p>Your assistant is working. The preview will start when it finishes.</p>}
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn primary" disabled={newSite.running || noNode || siteBusy} onClick={() => void prepareSite(site.id)}>{newSite.running ? "Getting ready…" : newSite.error ? "Try again" : "Get this site ready"}</button>
                    {newSite.error && <button className="btn" disabled={siteBusy} onClick={() => void fixPreview(site.id, "installing what the site needs failed")}>Ask assistant to fix it</button>}
                  </div>
                  <p style={{ fontSize: 12 }}>Under the hood this runs <code>{site.packageManager ?? "npm"} install</code> in the site folder.</p>
                </>
              ) : !site.dev ? (
                <>
                  <h3 style={siteBusy ? { display: "flex", alignItems: "center", gap: 10 } : undefined}>{siteBusy && <span className="spinner" />}{siteBusy ? "Setting up the preview" : "This site can't be previewed yet"}</h3>
                  <p>Your assistant can set up a local preview by adding a preview command to this folder and installing the tools it needs.</p>
                  {siteBusy
                    ? <p>Your assistant is working. The preview will start when it finishes.</p>
                    : <div><button className="btn primary" onClick={() => void setupPreview(site.id)}>Set up the preview</button></div>}
                  <p style={{ fontSize: 12 }}>Or add a <code>dev</code> script to package.json yourself, or a <code>supasito.json</code> with a <code>dev</code> command (<code>{"{port}"}</code> where the port goes).</p>
                </>
              ) : dev?.status === "error" && dev.problem?.kind === "port" ? (
                <>
                  <h3>The preview address is in use</h3>
                  <PortTakenNote problem={dev.problem} otherSite={siteName(dev.problem.holder?.siteId)} />
                  <details><summary>Preview log</summary><div className="log">{devLog.slice(-6).join("\n") || dev.command}</div></details>
                  <div style={{ display: "flex", gap: 8 }}>
                    {dev.problem.holder && <button className="btn" onClick={() => void freePortAndRestart(site.id)}>{dev.problem.holder.siteId ? `Stop ${siteName(dev.problem.holder.siteId) ?? "it"} and try again` : "Stop it and try again"}</button>}
                    <button className="btn primary" onClick={() => void restartDev(site.id)}>Try again</button>
                  </div>
                </>
              ) : dev?.status === "error" || dev?.status === "stopped" ? (
                <>
                  <h3>{dev.status === "error" ? "The preview couldn't start" : "The preview stopped"}</h3>
                  <p>{dev.status === "error" ? "Try again, or ask your assistant to diagnose the problem using the preview log." : "The command that serves this site locally is no longer running."}</p>
                  {noNode && <p className="danger">Node.js isn't on this Mac, so the site can't be served. Install the LTS version from nodejs.org, then try again.</p>}
                  <details><summary>Preview log</summary><div className="log">{devLog.slice(-14).join("\n") || dev.command}</div></details>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn primary" onClick={() => void restartDev(site.id)}>Try again</button>
                    <button className="btn" disabled={siteBusy} onClick={() => void fixPreview(site.id, `the dev command \`${dev.command || site.dev}\` ${dev.status === "error" ? "does not start" : "stopped on its own"}`)}>Ask assistant to fix it</button>
                  </div>
                </>
              ) : (
                <>
                  <h3 style={{ display: "flex", alignItems: "center", gap: 10 }}><span className="spinner" />Starting your preview…</h3>
                  <details><summary>Preview details</summary><div className="log">{devLog.slice(-8).join("\n") || dev?.command || site.dev}</div></details>
                  {!dev && <div><button className="btn primary" onClick={() => void startDev(site.id)}>Start</button></div>}
                </>
              )}
              {!site.isGit && !site.needsInstall && (
                <p>This folder isn't a git repository yet, so Supasito can't count changes. <button className="btn sm" onClick={() => void gitInit(site.id)}>Initialise git</button></p>
              )}
            </div>
          </div>
        )}
      </div>
      <ReviewFooter key={site.id} ready={ready} notes={notes} />
      {devLogOpen && <div className="devlog">{devLog.length ? devLog.join("\n") : "No output yet."}</div>}
    </section>
  );
}

/** What holds the port and why that blocks this site: the command names the port itself, so no other port would do. */
function PortTakenNote({ problem, otherSite }: { problem: DevProblem; otherSite?: string }) {
  const h = problem.holder;
  const folder = h?.cwd ? h.cwd.replace(/^\/Users\/[^/]+/, "~") : null;
  if (h?.siteId) return <p>Your site <b>{otherSite ?? "another site"}</b> is using port {problem.port}. Both sites' dev commands ask for that port, so only one can run at a time.</p>;
  if (h) return <p><b>{h.name}</b> (pid {h.pid}){folder ? <> started in <code>{folder}</code></> : null} is listening on port {problem.port}, and this site's dev command uses that port. Stopping it ends that program.</p>;
  return <p>Something else is listening on port {problem.port}, and this site's dev command uses that port. Quit whatever runs there, or put <code>{"{port}"}</code> in the dev command so Supasito can pick a free one.</p>;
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
