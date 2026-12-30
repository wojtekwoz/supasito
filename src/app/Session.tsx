import appIcon from "../../src-tauri/icons/128x128.png";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { confirmAction } from "../backend";
import { composer, composerKey, DRAFT, useSession, useSessionsOfCurrentSite, useSite, useStore, usesCodex } from "./store";
import { retryText, type Item, type SessionState } from "../agent/transcript";
import { EFFORT_HINTS, baseModel, codexDefault, effortsFor, isCodexModel, isEffort, modelShort, supportsFast } from "../models";
import { Markdown } from "../ui/Markdown";
import { Bubble, Collapse, Crosshair, Doc, Folder, Globe, Minus, Plus, Pen, Robot, Search, Send, Signal, Sparkle, Stop, Terminal, X } from "../ui/Icons";
import { cx, fmtDuration, relPath } from "../util";
import { PermissionCard, QuestionCard } from "./Approval";
import { Checklist, agentBlocked, claudeUsable, codexUsable, toolsMissing, toolsWarn } from "./Checklist";
import { UsageButton } from "./Usage";
import type { Selection } from "../types";
import { useShown } from "./ui";
import { routeForFile } from "../routes";

export function SessionPane() {
  const site = useSite();
  const session = useSession();
  const currentSessionId = useStore((s) => s.currentSessionId);
  const sessions = useSessionsOfCurrentSite();
  const tools = useStore((s) => s.tools);
  const interrupt = useStore((s) => s.interrupt);
  const running = useStore((s) => (s.currentSessionId ? !!s.running[s.currentSessionId] : false));
  const sync = useStore((s) => (s.currentSiteId ? s.sync[s.currentSiteId] : undefined));
  const mergeFromRemote = useStore((s) => s.mergeFromRemote);
  const answerClaudeTrust = useStore((s) => s.answerClaudeTrust);
  // a draft that continues a conversation on the other agent is still that conversation
  const draftContinues = useStore((s) => (s.currentSessionId === DRAFT ? s.transcripts[DRAFT]?.overrides.continues ?? null : null));
  const shownId = currentSessionId === DRAFT ? draftContinues : currentSessionId;
  // Keep the first prompt out of the header while it is the only exchange in a new chat.
  const chat = sessions.find((s) => s.id === shownId);
  const first = session?.items[0];
  const echoesPrompt = chat && session && !session.resumed && first?.kind === "user" && first.text.startsWith(chat.title)
    && !session.items.some((item) => item.kind === "user" && item !== first);
  const title = echoesPrompt ? null : chat?.title;
  const full = useStore((s) => s.previewFull);
  const panelPos = useStore((s) => s.panelPos);
  const setPanelPos = useStore((s) => s.setPanelPos);
  const panelMin = useStore((s) => s.panelMin);
  const setPanelMin = useStore((s) => s.setPanelMin);
  const setPreviewFull = useStore((s) => s.setPreviewFull);
  const showKnobs = useShown("knobs");
  const pane = useRef<HTMLElement>(null);
  // A dragged panel stays inside the window when it grows (a reply arriving) or the window shrinks.
  useEffect(() => {
    const el = pane.current;
    if (!full || !panelPos || !el) return;
    const keep = () => { const pos = useStore.getState().panelPos; if (pos) setPanelPos(clampPanel(pos, el)); };
    const ro = new ResizeObserver(keep);
    ro.observe(el);
    window.addEventListener("resize", keep);
    return () => { ro.disconnect(); window.removeEventListener("resize", keep); };
  }, [full, !!panelPos, setPanelPos]);
  const onGrip = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = pane.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, left: r.left, bottom: window.innerHeight - r.bottom };
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    // The iframe under the pointer must not swallow the move events.
    document.body.classList.add("panel-drag");
    const move = (ev: PointerEvent) => setPanelPos(clampPanel({ left: start.left + ev.clientX - start.x, bottom: start.bottom - (ev.clientY - start.y) }, el));
    const up = () => { document.body.classList.remove("panel-drag"); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };

  if (!site) return <Welcome />;
  return (
    <section className={cx("pane session", full && panelMin && "min")} ref={pane} style={full && panelPos ? { left: panelPos.left, bottom: panelPos.bottom } : undefined}>
      <div className="titlebar drag" data-tauri-drag-region>
        <span className="title" data-tauri-drag-region>{title}</span>
        {session?.busy && <button className="btn sm ghost" onClick={() => void interrupt()} title="Stop this request"><Stop /> Stop</button>}
      </div>
      {/* In full-width mode the pane floats; this grip along its top edge drags it, a double-click sends it back to the corner. Its
          two buttons minimise the panel to a pill and leave full-width mode. */}
      {full && !panelMin && (
        <div className="grip" title="Drag to move · double-click to put it back" onPointerDown={onGrip} onDoubleClick={() => setPanelPos(null)}>
          <i />
          <span className="tools" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <button className="icon-btn" title="Minimise the conversation" aria-label="Minimise the conversation" onClick={() => setPanelMin(true)}><Minus /></button>
            <button className="icon-btn" title="Back to the sidebar and conversation (⌘\ or Esc)" aria-label="Back to the sidebar and conversation (⌘\ or Esc)" onClick={() => setPreviewFull(false)}><Collapse /></button>
          </span>
        </div>
      )}
      {full && panelMin && (
        <button className="restore" title="Show the conversation" onClick={() => setPanelMin(false)}>
          <Bubble /> Chat
          <span className={cx("status-dot", session?.busy && "busy")} style={session?.items.some((i) => i.kind === "permission" && i.status === "pending") ? { background: "var(--warn)" } : undefined} />
        </button>
      )}
      {/* A pasted repository brought hooks or MCP servers of its own (PLAN §8e.10 D-e1): Claude Code ignores them until this says yes. */}
      {site.claudeTrust === "ask" && site.claudeExtras && !agentBlocked(tools) && !(full && panelMin) && (
        <div className="sync-bar trust-bar">
          <span>This site includes saved instructions. Use them?
            <small>They can {[
              site.claudeExtras.commands && `run ${site.claudeExtras.commands} command${site.claudeExtras.commands === 1 ? "" : "s"} automatically`,
              site.claudeExtras.mcpServers && `connect to ${site.claudeExtras.mcpServers} MCP server${site.claudeExtras.mcpServers === 1 ? "" : "s"}`,
            ].filter(Boolean).join(" and ")}.</small>
          </span>
          <button className="btn sm ghost" onClick={() => void answerClaudeTrust(site.id, false)}>Start without them</button>
          <button className="btn sm" onClick={() => void answerClaudeTrust(site.id, true)}>Use them</button>
        </div>
      )}
      {/* GitHub has commits this copy can't fast-forward to (PLAN §8e.11): Claude merges them, the user approves. */}
      {sync?.state === "behind" && !agentBlocked(tools) && !(full && panelMin) && (
        <div className="sync-bar">
          <span>Newer changes were published elsewhere. Update your copy first?</span>
          <button className="btn sm" disabled={!!session?.busy} onClick={() => void mergeFromRemote(site.id)}>Update copy</button>
        </div>
      )}
      {agentBlocked(tools)
        ? <Setup />
        : <Transcript items={session?.items ?? []} busy={!!session?.busy} root={site.path} sessionId={currentSessionId} />}
      <Composer />
      {/* The session's knobs are the last thing in the pane, under the composer: model, effort, permission mode, fast mode. */}
      {showKnobs && currentSessionId && !agentBlocked(tools) && (
        <div className="knobs">
          <Knobs session={session} mode={currentSessionId !== DRAFT && running ? session?.mode ?? null : undefined} />
        </div>
      )}
    </section>
  );
}

const MODES: { value: string; label: string; hint: string }[] = [
  { value: "acceptEdits", label: "Ask before commands", hint: "Edits files freely; asks before running commands" },
  { value: "bypassPermissions", label: "Don't ask this session", hint: "Runs everything without asking. Use on sites you can restore." },
  { value: "plan", label: "Plan first", hint: "Explores and proposes a plan before changing anything" },
  { value: "default", label: "Ask about everything", hint: "Asks before edits and commands" },
];

/** A chip that opens a native dropdown: an icon (or a word) names the setting, `label` is its current value.
 *  The chip draws itself so it hugs the value; the real select sits invisibly on top and only supplies the menu
 *  (a visible native select would be as wide as its longest option). */
/** Keeps the floating panel inside the window: 16 px from the edges, below the preview toolbar. */
function clampPanel(pos: { left: number; bottom: number }, el: HTMLElement): { left: number; bottom: number } {
  const m = 16;
  const toolbar = document.querySelector(".preview .titlebar")?.getBoundingClientRect().bottom ?? 44;
  const left = Math.round(Math.min(Math.max(m, pos.left), Math.max(m, window.innerWidth - m - el.offsetWidth)));
  const bottom = Math.round(Math.min(Math.max(m, pos.bottom), Math.max(m, window.innerHeight - toolbar - m - el.offsetHeight)));
  return left === pos.left && bottom === pos.bottom ? pos : { left, bottom };
}

function Pick({ icon, word, label, title, value, disabled, onChange, children }: { icon?: ReactNode; word?: string; label: string; title: string; value: string; disabled?: boolean; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className={cx("chip pick", disabled && "disabled")} title={title}>
      {icon ?? <span className="word">{word}</span>}
      <span className="val">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={word ?? title}>{children}</select>
    </label>
  );
}

function ModeSelect({ mode }: { mode: string | null }) {
  const setSessionMode = useStore((s) => s.setSessionMode);
  const current = MODES.find((m) => m.value === mode) ?? MODES[0];
  return (
    <Pick word="Mode" label={current.label} title={`Permissions: ${current.hint}`} value={current.value} onChange={(v) => void setSessionMode(v)}>
      {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
    </Pick>
  );
}

/** Model, effort and fast mode for this session. What the CLI reported (system/init) wins over what Supasito
 *  asked for; a draft shows the defaults it will start with. Changes wait for an idle session. */
function Knobs({ session, mode }: { session: SessionState | null; mode?: string | null }) {
  const settings = useStore((s) => s.settings);
  const tools = useStore((s) => s.tools);
  const defaults = useStore((s) => s.tools?.claude.defaults ?? null);
  const models = useStore((s) => s.models);
  // Only the models whose agent is installed and signed in; with one agent the list is just its models.
  const offered = models.filter((m) => (isCodexModel(m.value) ? codexUsable(tools) : claudeUsable(tools)));
  const claudeDefault = claudeUsable(tools) ? `your Claude Code default${defaults?.model ? ` (${defaults.model})` : ""}` : `Codex's default (${modelShort(codexDefault())})`;
  const setModel = useStore((s) => s.setSessionModel);
  const setEffort = useStore((s) => s.setSessionEffort);
  const setFast = useStore((s) => s.setSessionFast);
  const busy = !!session?.busy;
  const o = session?.overrides ?? {};
  // A running session on one backend must not show the other backend's default (a Claude session while the
  // Settings default is a GPT model): the process ignores that model, so the chip says "default" instead.
  // A draft has no backend yet: it will start on Codex when its model (or the Settings default) is a GPT one, or when
  // Claude Code is not usable — the same rule as start_agent and the rail.
  const codex = useStore(usesCodex);
  const settingsFits = !session?.loaded || !settings.model || isCodexModel(settings.model) === codex;
  const model = session?.model ?? o.model ?? (settingsFits ? settings.model : null) ?? (codex ? null : defaults?.model) ?? null;
  // what the session runs on when no model is chosen, for the effort list and the Fast chip
  const effective = model ?? (codex ? codexDefault() : defaults?.model ?? null);
  const effort = o.effort ?? settings.effort ?? null;
  const fastState = session?.fast?.state ?? null;
  const fastOn = fastState ? fastState !== "off" : !!(o.fastMode ?? settings.fastMode);
  const options = [...(model && !offered.some((m) => m.value === model) ? [{ value: model, label: modelShort(model) }] : []), ...offered];
  const wait = busy ? " Wait for the turn to finish to change it." : "";
  const fastTitle = fastState === "cooldown"
    ? "Fast mode is cooling down after a rate limit; Claude Code returns to it by itself."
    : fastOn
      ? `Fast mode is on: same model, up to 2.5× faster output, about twice the cost. Click to turn it off.${wait}`
      : `Turn on fast mode: same model, up to 2.5× faster output, about twice the cost.${session?.fast?.reason ? ` Claude Code reports: ${session.fast.reason}.` : ""}${wait}`;
  return (
    <>
      <Pick icon={<Robot className="glyph" />} label={model ? modelShort(model) : "default"} title={`Model${model ? `: ${model}` : `: ${claudeDefault}`}.${wait}`} value={model ?? ""} disabled={busy} onChange={(v) => void setModel(v)}>
        {!model && <option value="">default</option>}
        {options.map((m) => <option key={m.value} value={m.value}>{m.value === model ? modelShort(m.value) : `${m.label} · ${m.value}`}</option>)}
      </Pick>
      <Pick icon={<Signal className="glyph" />} label={effort ?? "default"} title={`Effort: how long the model thinks before answering. ${isEffort(effort) ? EFFORT_HINTS[effort] : codex ? "Codex's default for this model." : `Your Claude Code default${defaults?.effort ? ` (${defaults.effort})` : ""}.`}${wait}`} value={effort ?? ""} disabled={busy} onChange={(v) => void setEffort(v || null)}>
        <option value="">default</option>
        {effortsFor(effective).map((l) => <option key={l} value={l}>{l}</option>)}
        {effort && !effortsFor(effective).includes(effort) && <option value={effort}>{effort}</option>}
      </Pick>
      {mode !== undefined && <ModeSelect mode={mode} />}
      {supportsFast(effective) && (
        <button className={cx("chip toggle", fastOn && "ok")} disabled={busy} title={fastTitle} onClick={() => void setFast(!fastOn)}>
          Fast · {fastState === "cooldown" ? "cooling down" : fastOn ? "on" : "off"}
        </button>
      )}
    </>
  );
}

/** Shown instead of the transcript while no agent can run: neither Claude Code nor Codex is installed and signed in. */
function Setup() {
  const tools = useStore((s) => s.tools);
  const installed = [tools?.claude.ok ? "Claude Code" : null, tools?.codex?.ok ? "Codex" : null].filter(Boolean) as string[];
  const signedOut = installed.length > 0;
  return (
    <div className="welcome">
      <div className="box wide" style={{ textAlign: "left" }}>
        <h2>{signedOut ? `Sign in to ${installed.join(" or ")}` : "Supasito needs Claude Code or Codex"}</h2>
        <p>Choose one assistant to edit your website. Sign in with your Claude or ChatGPT account, then click Check again.</p>
        <Checklist />
      </div>
    </div>
  );
}

function Welcome() {
  const addSiteFromFolder = useStore((s) => s.addSiteFromFolder);
  const openAddSite = useStore((s) => s.openAddSite);
  const tools = useStore((s) => s.tools);
  const firstRun = useStore((s) => !s.settings.sitesFolder);
  const missing = toolsMissing(tools);
  const warn = toolsWarn(tools);
  return (
    <section className="pane session start-screen">
      <div className="titlebar drag" data-tauri-drag-region />
      <div className="welcome">
        <div className={cx("box", (missing || warn) && "wide")}>
          <img className="app-mark" src={appIcon} alt="" />
          {missing || warn ? (
            <>
              <h2>Welcome to Supasito</h2>
              <p>Describe what you want to change, then review it before publishing. Let’s get your Mac ready.</p>
              <Checklist />
            </>
          ) : (
            <>
              <h2>{firstRun ? "Welcome to Supasito" : "Add a site to begin"}</h2>
              <p>{firstRun ? "Describe a change and see it on your website. Review the result before you publish." : "Start a new website, use a GitHub link or open a project already on your Mac."}</p>
            </>
          )}
          <div className="actions">
            <button className="btn primary" onClick={() => void addSiteFromFolder()} title="Open a website folder on your Mac"><Folder />Open a website</button>
            <button className="btn" onClick={() => openAddSite(true)} title="Start a new site or paste a GitHub link"><Plus />Start a new site</button>
          </div>
          {firstRun && !missing && !warn && <p className="tip">When you add a site, you’ll choose where to save it.</p>}
          <p className="tip">Paste a GitHub link with <kbd>⌘V</kbd></p>
        </div>
      </div>
    </section>
  );
}

function Transcript({ items, busy, root, sessionId }: { items: Item[]; busy: boolean; root: string; sessionId: string | null }) {
  const retry = useStore((s) => (sessionId ? s.transcripts[sessionId]?.retry ?? null : null));
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // The floating panel in full-width mode is much shorter, and a minimised one hides the transcript (which forgets its scroll
  // position), so its end must be re-stuck when the layout changes.
  const full = useStore((s) => s.previewFull);
  const min = useStore((s) => s.panelMin);
  // Until Developer mode has its own switch, the developer log is the opt-in.
  const advanced = useShown("devLog");
  const showSteps = useShown("steps") && advanced;
  const showThinking = useShown("thinking") && advanced;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => { stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, busy, full, min]);

  // Group consecutive tools only in the detailed view. The result carries the turn summary.
  const groups: (Item | Item[])[] = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (it.kind === "tool") {
      if (!showSteps) continue;
      if (Array.isArray(last)) last.push(it); else groups.push([it]);
    } else groups.push(it);
  }

  const waiting = busy && !items.some((item) =>
    (item.kind === "permission" && item.status === "pending") ||
    (item.kind === "assistant" && item.streaming && (showThinking || item.text || item.phase !== "thinking")));

  return (
    <div className="transcript" ref={ref}>
      {groups.map((g, i) => {
        if (Array.isArray(g)) return <Steps key={"g" + i} items={g} root={root} />;
        if (g.kind === "result") return <TurnEnd key={g.id} item={g} sessionId={sessionId} showSteps={showSteps} />;
        return <Entry key={g.id} item={g} sessionId={sessionId} showThinking={showThinking} />;
      })}
      {waiting && (
        <div className="step" style={{ color: retry ? "var(--warn)" : "var(--ink-3)" }}><span className="st running" /><span className="label">{retry ? retryText(retry) : "Working…"}</span></div>
      )}
    </div>
  );
}

const Entry = memo(function Entry({ item, sessionId, showThinking }: { item: Item; sessionId: string | null; showThinking: boolean }) {
  switch (item.kind) {
    case "user":
      return (
        <div className={cx("msg user", item.queued && "queued")}>
          {item.images && item.images.length > 0 && (
            <div className="thumbs">{item.images.map((im, i) => <img key={i} src={`data:${im.mediaType};base64,${im.data}`} alt="" />)}</div>
          )}
          {item.text}
          {item.queued && <div className="queued-tag">Queued · sends when your assistant finishes</div>}
          {item.selection && <div><SelectionChip sel={item.selection} /></div>}
          {!item.selection && item.selectionSummary && <div className="sel-chip" style={{ marginTop: 8 }}><Crosshair style={{ width: 12, height: 12 }} /><span className="txt">{item.selectionSummary.split("\n")[1]?.replace(/^- /, "") ?? "element"}</span></div>}
        </div>
      );
    case "assistant": {
      // While the reasoning streams it is shown open; once the answer starts it folds into a "Thinking" row.
      const live = item.streaming && !item.text;
      if (!item.text && !showThinking && (!live || item.phase === "thinking")) return null;
      return (
        <div className="msg assistant">
          {!showThinking ? null : live && item.phase === "thinking"
            ? <div className="thinking live"><span className="thinking-label">Thinking…</span>{item.thinking && <div className="thinking-body">{item.thinking}</div>}</div>
            : item.thinking ? <details className="thinking"><summary>Thinking</summary><div className="thinking-body">{item.thinking}</div></details> : null}
          <Markdown text={item.text} />
          {live && item.phase !== "thinking" && <span className="caret" />}
        </div>
      );
    }
    case "permission":
      return item.request.tool_name === "AskUserQuestion"
        ? <QuestionCard item={item} sessionId={sessionId!} />
        : <PermissionCard item={item} sessionId={sessionId!} />;
    case "notice":
      return <div className={cx("notice", item.tone === "error" && "error")}>{item.text}</div>;
    case "handoff":
      return <div className="handoff" title={`The conversation moved from ${item.from === "codex" ? "Codex" : "Claude Code"} to ${item.to === "codex" ? "Codex" : "Claude Code"} here; what was said before was handed over.`}><span>now on {item.model ? modelShort(item.model) : item.to === "codex" ? "Codex" : "Claude Code"}</span></div>;
    default:
      return null;
  }
});

function changeSummary(files: string[], root: string) {
  if (!files.length) return "Done";
  if (files.length === 1) {
    const route = routeForFile(files[0], root);
    if (route === "/") return "Updated the home page";
    if (route && /^\/[a-z0-9_-]+$/i.test(route)) return `Updated the ${route.slice(1).replace(/[-_]+/g, " ")} page`;
    if (/\.(css|scss|less)$/i.test(files[0])) return "Updated site styles";
    const component = files[0].match(/(?:^|\/)components\/([a-z][a-z0-9_-]*)\.(?:tsx|jsx|vue|svelte|astro)$/i)?.[1];
    if (component && component.toLowerCase() !== "index") {
      const name = component.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase();
      return `Updated the ${name}`;
    }
  }
  return "Updated the site";
}

const TurnEnd = memo(function TurnEnd({ item, sessionId, showSteps }: { item: Extract<Item, { kind: "result" }>; sessionId: string | null; showSteps: boolean }) {
  const undoTurn = useStore((s) => s.undoTurn);
  const openDiff = useStore((s) => s.openDiff);
  const isGit = useStore((s) => (s.currentSiteId ? !!s.git[s.currentSiteId]?.isGit : false));
  const root = useStore((s) => s.sites.find((x) => x.id === s.currentSiteId)?.path ?? "");
  const sessionModel = useStore((s) => (sessionId ? s.transcripts[sessionId]?.model ?? null : null));
  const n = item.files.length;
  const turn = useStore((s) => s.currentSiteId ? s.undo[s.currentSiteId] : undefined);
  const canUndo = turn?.sessionId === sessionId && turn?.resultId === item.id && isGit && n > 0 && !item.undone;
  // the model is named when it differs from the session's, or when several ran (subagents); "fast" when the request ran in fast mode
  const modelBit = item.models.length > 1 ? item.models.map(modelShort).join(" + ") : item.models[0] && (!sessionModel || baseModel(item.models[0]) !== baseModel(sessionModel)) ? modelShort(item.models[0]) : null;
  const label = item.isError ? item.text : item.undone ? "Change undone" : item.stopped ? "Stopped" : changeSummary(item.files, root);
  const details = showSteps ? [
    item.durationMs != null && fmtDuration(item.durationMs), item.costUsd != null && item.costUsd > 0 && `$${item.costUsd.toFixed(3)}`, modelBit, item.speed === "fast" && "fast",
  ].filter(Boolean).join(" · ") : "";
  return (
    <div className={cx("turn-end", item.isError && "error", (item.stopped || item.undone) && "muted")}
      title={showSteps ? [details, ...item.files.map((f) => relPath(f, root))].filter(Boolean).join("\n") : undefined}>
      {showSteps && n > 0 && !item.isError
        ? <button className="turn-summary" onClick={() => void openDiff(item.files)} title="Show what changed">{label} · {n} file{n === 1 ? "" : "s"}</button>
        : <span>{label}</span>}
      {canUndo && sessionId && (
        <button className="link-btn" onClick={async () => {
          const files = item.files.map((f) => (item.created.includes(f) ? "Remove " : "Restore ") + relPath(f, root));
          if (await confirmAction("Undo this change?", "These files will return to their state before the request. This includes any edits made to them during the request.\n\n" + files.join("\n"), "Undo change")) void undoTurn(sessionId, item.id);
        }}>Undo</button>
      )}
    </div>
  );
});

function toolGlyph(name: string) {
  switch (name) {
    case "Read": case "Glob": case "LS": return <Doc className="glyph" />;
    case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": return <Pen className="glyph" />;
    case "Bash": return <Terminal className="glyph" />;
    case "Grep": return <Search className="glyph" />;
    case "WebFetch": case "WebSearch": return <Globe className="glyph" />;
    default: return <Sparkle className="glyph" />;
  }
}

const sameItems = (a: { items: Item[]; root: string }, b: { items: Item[]; root: string }) => a.root === b.root && a.items.length === b.items.length && a.items.every((it, i) => it === b.items[i]);

const Steps = memo(function Steps({ items, root }: { items: Item[]; root: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="steps">
      {items.map((it) => {
        if (it.kind !== "tool") return null;
        const label = it.label.replace(root + "/", "");
        const isOpen = open === it.id;
        return (
          <div key={it.id}>
            <button className={cx("step", it.parentToolUseId && "sub")} onClick={() => setOpen(isOpen ? null : it.id)} title={it.name}>
              {toolGlyph(it.name)}
              <span className="label">{label}</span>
              <span className={cx("st", it.status)} />
            </button>
            {isOpen && <StepDetail item={it} root={root} />}
          </div>
        );
      })}
    </div>
  );
}, sameItems);

function StepDetail({ item, root }: { item: Extract<Item, { kind: "tool" }>; root: string }) {
  const i = item.input || {};
  let head: string;
  switch (item.name) {
    case "Bash": head = String(i.command ?? ""); break;
    case "Edit": head = `${relPath(String(i.file_path ?? ""), root)}\n- ${String(i.old_string ?? "").slice(0, 400)}\n+ ${String(i.new_string ?? "").slice(0, 400)}`; break;
    case "Write": head = `${relPath(String(i.file_path ?? ""), root)}\n${String(i.content ?? "").slice(0, 600)}`; break;
    case "Read": head = relPath(String(i.file_path ?? ""), root); break;
    default: head = JSON.stringify(i, null, 1).slice(0, 800);
  }
  const out = item.result ? item.result.slice(0, 1500) : item.status === "running" ? "…" : "";
  return (
    <div className="step-out">
      <span className="k">{item.name}</span> {head}
      {out && <>{"\n"}<span className="k">→</span> {out}</>}
    </div>
  );
}

export function SelectionChip({ sel, onClear }: { sel: Selection; onClear?: () => void }) {
  const labels: Record<string, string> = { a: "Link", p: "Paragraph", img: "Image", button: "Button", nav: "Navigation", section: "Section", input: "Field", li: "List item" };
  const tag = sel.tag.toLowerCase();
  const label = /^h[1-6]$/.test(tag) ? "Heading" : labels[tag] ?? "Element";
  return (
    <span className="sel-chip" title={sel.selector}>
      <Crosshair style={{ width: 12, height: 12, color: "var(--accent)" }} />
      <span className="tag">{label}{sel.text && ":"}</span>
      {sel.text && <span className="txt">{sel.text}</span>}
      {onClear && <button onClick={onClear} title="Remove" aria-label="Remove"><X /></button>}
    </span>
  );
}

function Composer() {
  const { text, sending, attachments, selection } = useStore(composer);
  const setText = useStore((s) => s.setDraftText);
  const scope = useStore(composerKey);
  const loading = !scope;
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const send = useStore((s) => s.send);
  const interrupt = useStore((s) => s.interrupt);
  const session = useSession();
  const setSelection = useStore((s) => s.setSelection);
  const addAttachments = useStore((s) => s.addAttachments);
  const removeAttachment = useStore((s) => s.removeAttachment);
  const claudeOk = useStore((s) => !!s.tools && !agentBlocked(s.tools));
  const advanced = useShown("devLog");
  const showUsage = useShown("usage") && advanced;
  const busy = !!session?.busy;
  const canSend = !loading && !sending && (text.trim().length > 0 || attachments.length > 0) && claudeOk;
  const [cmdIndex, setCmdIndex] = useState(0);
  const [dismissed, setDismissed] = useState("");
  const slashMatch = advanced && /^\/([\w:-]*)$/.exec(text);
  const commands = session?.commands ?? [];
  const suggestions = slashMatch && dismissed !== text ? commands.filter((c) => c.toLowerCase().startsWith(slashMatch[1].toLowerCase())).slice(0, 8) : [];
  const pickCommand = (c: string) => { setText(`/${c} `); setCmdIndex(0); ref.current?.focus(); };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [text]);

  useEffect(() => { if (selection || attachments.length) ref.current?.focus(); }, [selection, attachments.length]);
  // Full-width mode is entered to keep talking, so the composer takes the keyboard; so does restoring a minimised panel.
  const full = useStore((s) => s.previewFull);
  const min = useStore((s) => s.panelMin);
  useEffect(() => { if (full && !min) ref.current?.focus(); }, [full, min]);

  const submit = () => {
    if (!canSend) return;
    void send(text.trim() || (attachments.length ? "Here is an image." : ""), undefined, scope);
  };

  const onFiles = (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []);
    if (files.length) void addAttachments(files);
  };

  return (
    <div className="composer">
      <div
        className={cx("box", dragging && "dragging")}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
      >
        {(selection || attachments.length > 0) && (
          <div className="attach-row">
            {selection && <SelectionChip sel={selection} onClear={() => setSelection(null)} />}
            {attachments.map((a) => (
              <span key={a.id} className="thumb" title={`${a.name} · ${Math.round(a.size / 1024)} KB`}>
                <img src={`data:${a.mediaType};base64,${a.data}`} alt="" />
                <button onClick={() => removeAttachment(a.id)} title="Remove" aria-label="Remove"><X /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          value={text}
          disabled={loading}
          aria-label="Message your assistant"
          placeholder={loading ? "Opening conversation…" : "Describe what you'd like to change…"}
          onChange={(e) => { setDismissed(""); setText(e.target.value); }}
          onPaste={(e) => { const files = Array.from(e.clipboardData.files); if (files.length) { e.preventDefault(); onFiles(files); } }}
          onKeyDown={(e) => {
            if (sending && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); useStore.getState().showToast("Still sending. Your edits will stay here."); return; }
            if (suggestions.length > 0) {
              if (e.key === "ArrowDown") { e.preventDefault(); setCmdIndex((i) => (i + 1) % suggestions.length); return; }
              if (e.key === "ArrowUp") { e.preventDefault(); setCmdIndex((i) => (i - 1 + suggestions.length) % suggestions.length); return; }
              if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); pickCommand(suggestions[Math.min(cmdIndex, suggestions.length - 1)]); return; }
              if (e.key === "Escape") { e.preventDefault(); setDismissed(text); return; }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          }}
          rows={1}
        />
        {suggestions.length > 0 && (
          <div className="suggest" role="listbox">
            {suggestions.map((c, i) => (
              <button key={c} role="option" aria-selected={i === cmdIndex} className={cx("suggest-item", i === cmdIndex && "on")} onMouseDown={(e) => { e.preventDefault(); pickCommand(c); }}>/{c}</button>
            ))}
            <div className="suggest-hint">Skills and commands from your Claude Code · Tab to insert</div>
          </div>
        )}
        <div className="bar">
          {sending && <span role="status" className="hint">Sending…</span>}
          {!sending && dragging && <span className="hint">Drop the image to attach it</span>}
          <span className="sp" />
          {showUsage && <UsageButton />}
          {busy
            ? <button className="send stop" title="Stop" aria-label="Stop" onClick={() => void interrupt()}><Stop /></button>
            : <button className="send" title="Send" aria-label="Send" disabled={!canSend} onClick={submit}><Send /></button>}
        </div>
      </div>
    </div>
  );
}
