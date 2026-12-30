// What this Mac has: Claude Code (and its sign-in), Node.js, git, a package manager. One line
// per missing tool saying where to get it and what to run, so a first-time user can follow the
// app's own text. Links go through openExternal — in the Tauri webview a plain anchor opens nothing.
import { useState, type ReactNode } from "react";
import { openExternal } from "../backend";
import { useStore } from "./store";
import type { Toolchain } from "../types";
import { copyText } from "../util";

type Step = { key: "node" | "packages" | "assistant" | "git"; label: string; fix: ReactNode };

/** The bundled starter is Next 16, which needs Node 20 or newer. */
const NODE_MIN = 20;

/** A link that opens in the user's browser instead of navigating the app window. */
function Ext({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} onClick={(e) => { e.preventDefault(); void openExternal(href); }}>{children}</a>;
}

/** Click to copy a Terminal command or the list of folders Supasito checked. */
function Cmd({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button"
      className="cmd"
      title="Click to copy"
      onClick={(e) => {
        const el = e.currentTarget;
        void copyText(children).then((ok) => {
          if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1400); return; }
          // Clipboard refused: select the command so ⌘C still works.
          const sel = window.getSelection();
          if (!sel) return;
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        });
      }}
    >
      {copied ? "Copied" : children}
    </button>
  );
}

/** Leading number of a version string ("24.4.0" → 24), or null when it isn't one. */
function major(version?: string | null): number | null {
  const n = Number.parseInt(String(version ?? "").split(".")[0] ?? "", 10);
  return Number.isFinite(n) ? n : null;
}

/** Node is installed but older than the starter can use. */
export function nodeTooOld(t: Toolchain | null): boolean {
  const m = t?.node.ok ? major(t.node.version) : null;
  return m !== null && m < NODE_MIN;
}

/** Installed and signed in (or too old to say). Either agent on its own is enough to run Supasito. */
export const claudeUsable = (t: Toolchain | null) => !!t && t.claude.ok && t.claude.loggedIn !== false;
export const codexUsable = (t: Toolchain | null) => !!t?.codex?.ok && t.codex.loggedIn !== false;
/** True when no agent can run a session: neither Claude Code nor Codex is installed and signed in. */
export function agentBlocked(t: Toolchain | null): boolean {
  return !!t && !claudeUsable(t) && !codexUsable(t);
}
export function toolsMissing(t: Toolchain | null): boolean {
  return !!t && (agentBlocked(t) || !t.node.ok || nodeTooOld(t) || !t.git.ok || (t.node.ok && !t.packageManager));
}
/** Everything is here, but something will bite later — git has no name to save versions under. */
export function toolsWarn(t: Toolchain | null): boolean {
  return !!t && t.gitIdentity === false;
}

function missingSteps(t: Toolchain): Step[] {
  const steps: Step[] = [];
  if (!t.node.ok || nodeTooOld(t)) {
    steps.push({
      key: "node", label: t.node.ok ? "Update Node.js to preview your site" : "Install Node.js to preview your site",
      fix: <>Download and run the <Ext href="https://nodejs.org/en/download">Node.js LTS installer</Ext>{t.node.ok ? ` (version ${NODE_MIN} or later)` : ""}.</>,
    });
  } else if (!t.packageManager) {
    steps.push({
      key: "packages", label: "Reinstall Node.js",
      fix: <>The tool that installs your site’s packages is missing. Run the <Ext href="https://nodejs.org/en/download">Node.js installer</Ext> again to restore npm.</>,
    });
  }

  // The assistants are alternatives. Never ask someone to install a second one to get started.
  if (agentBlocked(t)) {
    const installCodex = t.packageManager ? "npm install -g @openai/codex" : t.hasBrew ? "brew install codex" : null;
    const installed = [t.claude.ok && "Claude Code", t.codex?.ok && "Codex"].filter(Boolean);
    steps.push({
      key: "assistant", label: installed.length ? "Sign in to " + installed.join(" or ") : "Connect an assistant",
      fix: installed.length ? <>
        In Terminal, run {t.claude.ok && <Cmd>claude auth login</Cmd>}{t.claude.ok && t.codex?.ok && " or "}{t.codex?.ok && <Cmd>codex login</Cmd>} and sign in through your browser.
      </> : <>
        <span>Install <Ext href="https://claude.com/claude-code">Claude Code</Ext>, then run <Cmd>claude</Cmd> in Terminal to sign in.</span>
        <span>Or use Codex with ChatGPT. {installCodex
          ? <>In Terminal, run <Cmd>{installCodex}</Cmd>, then <Cmd>codex login</Cmd>.</>
          : "Install Node.js first, then check again."}</span>
      </>,
    });
  }

  if (!t.git.ok) {
    steps.push({
      key: "git", label: "Install Git to save and undo changes",
      fix: t.git.path === "/usr/bin/git"
        ? <>Run <Cmd>xcode-select --install</Cmd> in Terminal, then click Install when your Mac asks.</>
        : <>Follow the <Ext href="https://git-scm.com/downloads/mac">Git installation steps for Mac</Ext>.</>,
    });
  } else if (toolsWarn(t)) {
    steps.push({
      key: "git", label: "Add your name and email for backups",
      fix: <>In GitHub Desktop, open Settings → Git and enter your name and email.</>,
    });
  }
  return steps;
}

/** Keep diagnostics and the manual Claude path out of the setup steps. */
function Searched({ tools }: { tools: Toolchain }) {
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const manual = agentBlocked(tools) && !tools.claude.ok;
  if (!tools.searched?.length && !manual) return null;
  return (
    <details className="searched">
      <summary>Details</summary>
      {manual && <p>Already installed Claude Code? Open <button className="link-btn" onClick={() => setSettingsOpen(true)}>Settings</button> and choose Advanced to enter its location.</p>}
      {!!tools.searched?.length && <>
        <p>Supasito checked these folders on your Mac.</p>
        <Cmd>{tools.searched.join("\n")}</Cmd>
      </>}
    </details>
  );
}

export function Checklist({ only }: { only?: "assistant" | "git" | "node" }) {
  const tools = useStore((s) => s.tools);
  const recheck = useStore((s) => s.recheckTools);
  const [checking, setChecking] = useState(false);
  if (!tools) return <span role="status">Checking your Mac…</span>;
  const steps = missingSteps(tools).filter((step) => !only || step.key === only);
  const again = () => { setChecking(true); void recheck().finally(() => setChecking(false)); };
  const button = <button className="btn sm" disabled={checking} onClick={again}>{checking ? "Checking…" : "Check again"}</button>;
  if (!steps.length) {
    if (only !== "assistant") return null;
    const connected = [claudeUsable(tools) && "Claude Code", codexUsable(tools) && "Codex"].filter(Boolean);
    return <><h3>Assistant</h3><div className="settings-line"><span role="status">{connected.join(" and ")} connected</span>{button}</div></>;
  }
  return (
    <div className="checklist">
      {steps.map((step) => (
        <div key={step.key} className="check">
          <strong>{step.label}</strong>
          <div className="fix">{step.fix}</div>
        </div>
      ))}
      <div className="actions">{button}</div>
      {!only && toolsMissing(tools) && <Searched tools={tools} />}
    </div>
  );
}
