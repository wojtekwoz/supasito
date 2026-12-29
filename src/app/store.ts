import { readMemory } from "../memory";
import { create } from "zustand";
import type { Audit } from "../agentReady";
import type { Annotation } from "../annotations";
import { backend, confirmAction, isTauri, type Backend, type ReviewTask } from "../backend";
import { FEATURE_BOARD } from "../features";
import type { Attachment, Catalogue, ClaudeStatus, CloneError, CloneProgress, DeviceCode, DevInfo, EnvNeeds, GitStatus, PermissionRequest, PublishTarget, RepoInfo, RepoLookup, RepoRef, Selection, SessionInfo, SessionOverrides, Settings, Site, SyncStatus, Toolchain, UpdateInfo } from "../types";
import { addNotice, addPermission, addUser, applyFs, applyMessage, backendOf, concatSegments, emptySession, expirePermissions, handoffItem, handoffText, markUndone, parseRateLimit, resetProcessCost, settlePermission, type PlanWindow, type Segment, type SessionState } from "../agent/transcript";
import { applyCodexMessage, parseCodexRateLimits } from "../agent/codex";
import { BUILTIN_MODELS, codexDefault, isCodexModel, mergeModels, setModels, type ModelOption } from "../models";
import { routeForFile } from "../routes";
import { parseRepoLink } from "../repo";

export const DRAFT = "draft";

/** Sent by the "Set up the preview" button. Detection reads package.json's `dev` script (a known framework's
 *  binary gets its port flag, an unrecognised script is run as-is on the port it picks) or supasito.json's `dev`. */
export const SETUP_PREVIEW_PROMPT = `Supasito shows this site in a live preview by running its dev server, but this folder has no dev command yet. Set that up without changing the site itself:
1. Look at what is here: plain HTML, a framework without a dev script, or something else.
2. Give the project a "dev" script in package.json that serves the site locally with live reload. For plain HTML use Vite (npm install -D vite, script "dev": "vite"). Supasito runs the script and reads the address the server prints, so a script that picks its own port is fine; to let Supasito choose the port instead, write supasito.json with {"dev": "<command> {port}"} — {port} is replaced at start.
3. Install the dependencies so node_modules exists, and add node_modules to .gitignore if this is a git repository.
4. Reply with one line saying what you set up.`;

/** Sent by "Bring them in" when the remote has commits this copy cannot fast-forward to (PLAN §8e.11). */
export const MERGE_PROMPT = `This site's folder is a copy of a git repository, and its remote (GitHub) has changes this copy doesn't have yet. Bring them in without losing anything:
1. Run git status and git fetch. If there are uncommitted changes, commit them first with a short message that says what they are.
2. Run git pull --no-rebase (a merge, never a rebase). Resolve any conflict so both sides' intent survives; where that isn't possible, keep the remote's version and tell me what of mine was dropped.
3. If the project has a build or type-check script, run it and fix what the merge broke.
4. Don't push. Reply with one line saying what came in and whether anything conflicted.`;

/** Sent when the preview exists on paper but does not work: the install failed, or the dev command errors out. */
export const fixPreviewPrompt = (problem: string, log: string) => `Supasito shows this site in a live preview by running its dev server, and that is not working right now: ${problem}

The last output was:
${log || "(no output)"}

Get this site running locally, without changing how the site looks:
1. Read package.json and any supasito.json here and work out why the command fails.
2. Fix it: install what is missing, correct the "dev" script, or write supasito.json with {"dev": "<command> {port}"} — Supasito replaces {port} when it starts the server, and otherwise runs the command as written and reads the address it prints.
3. Run the command once yourself to check it serves the site, then stop it again.
4. Reply with one line saying what you fixed.`;
/** Resolves after `n` animation frames, i.e. once the DOM changes made so far have been painted; after 250 ms regardless, since
 *  frames stop while the window is occluded and waiting longer would not help the capture. */
const paints = (n: number) => new Promise<void>((resolve) => {
  const step = (k: number) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
  step(n);
  setTimeout(resolve, 250);
});
/** A repair asked for from the preview pane is its own task, so it starts on a clean session rather than
 *  landing at the end of whatever the user was talking about. An untouched draft is already clean. */
function startFreshSession(get: () => Store) {
  const id = get().currentSessionId;
  if (id && (get().transcripts[id]?.items.length ?? 0) > 0) get().newSession();
}

export type Device = "desktop" | "tablet" | "phone";

/** `done`: the command succeeded (a git push has no URL to show); `behind`: Publish stopped because GitHub has newer changes. */
type PublishState = { revision?: string; siteId?: string; open: boolean; running: boolean; log: string[]; url: string | null; error: string | null; cancelled: boolean; target: PublishTarget; step: "" | "check" | "commit" | "push" | "deploy"; done: boolean; behind: boolean };
/** The private settings dialog: secrets an example env file lists that this Mac lacks. */
type EnvState = { open: boolean; siteId: string | null; needs: EnvNeeds | null; saving: boolean; error: string | null };
type DiffState = { open: boolean; loading: boolean; files: string[]; text: string; error: string | null };
type RulesState = { readFailed?: boolean; open: boolean; loading: boolean; saving: boolean; text: string; error: string | null };
/** The preview card's "Get this site ready" (install) run. */
type NewSiteState = { running: boolean; log: string[]; error: string | null };
/** The Add a site dialog (PLAN §8e): one field that takes a name for a new site or a pasted repository link. */
export type AddSiteState = {
  open: boolean;
  value: string;
  /** `value` read as a link, the moment it is one. */
  repo: RepoRef | null;
  /** GitHub's card, whether you already have it and where it would go; null while looking or when the lookup failed. */
  lookup: RepoLookup | null;
  looking: boolean;
  /** GitHub's description and size for the card, fetched beside the lookup so the card never waits for them. */
  info: RepoInfo | null;
  infoLoading: boolean;
  /** The sites folder this dialog uses; saved when a site is added. */
  folder: string;
  /** No sites folder was ever saved: the dialog says where sites will live, once. */
  firstFolder: boolean;
  running: null | "create" | "clone";
  progress: CloneProgress | null;
  log: string[];
  error: CloneError | null;
  /** New site's own failure, as text. */
  message: string | null;
  /** The folder New site will create for the name in the field, as the backend picks it (`-2` when taken). */
  nameDest: string | null;
  note: string | null;
  signIn: null | { stage: "starting" | "code" | "waiting"; code: DeviceCode | null; error: string | null };
};

const emptyAddSite = (settings: Settings): AddSiteState => ({
  open: false, value: "", repo: null, lookup: null, looking: false, info: null, infoLoading: false,
  folder: settings.sitesFolder || settings.defaultSitesFolder || "", firstFolder: !settings.sitesFolder,
  running: null, progress: null, log: [], error: null, message: null, nameDest: null, note: null, signIn: null,
});
type SetFn = (partial: Partial<Store>) => void;
const toCloneError = (e: unknown): CloneError =>
  e && typeof e === "object" && "kind" in e ? (e as CloneError) : { kind: "other", detail: String(e) };

/** Whether you already have the pasted repository and where it would go. The backend only reads files, so this runs on
 *  every change without waiting for typing to settle; an older answer never overwrites a newer link. */
let lookupSeq = 0;
async function runLookup(get: () => Store, set: SetFn) {
  const seq = ++lookupSeq;
  const { value, folder, repo } = get().addSite;
  if (!repo) return;
  const lookup = await api.siteRepoLookup(value, folder || null).catch(() => null);
  if (seq !== lookupSeq) return;
  set({ addSite: { ...get().addSite, lookup, looking: false } });
}

/** GitHub's details for the card, remembered per repository for the app's life. A paste asks at once; typing a link
 *  letter by letter waits for a pause, so it doesn't spend GitHub's hourly allowance on half-typed names. */
const infoCache = new Map<string, RepoInfo>();
let infoSeq = 0;
async function runInfo(get: () => Store, set: SetFn, delay: number) {
  const seq = ++infoSeq;
  const repo = get().addSite.repo;
  if (!repo || repo.host !== "github.com") { set({ addSite: { ...get().addSite, info: null, infoLoading: false } }); return; }
  const key = `${repo.owner}/${repo.repo}`.toLowerCase();
  const hit = infoCache.get(key);
  if (hit) { set({ addSite: { ...get().addSite, info: hit, infoLoading: false } }); return; }
  set({ addSite: { ...get().addSite, info: null, infoLoading: true } });
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (seq !== infoSeq) return;
  const info = await api.siteRepoInfo(get().addSite.value).catch(() => null);
  if (seq !== infoSeq) return;
  if (info) infoCache.set(key, info);
  set({ addSite: { ...get().addSite, info, infoLoading: false } });
}

/** Ask the backend which folder New site would create for the name, once typing settles. */
let destSeq = 0;
async function runNameDest(get: () => Store, set: SetFn, delay = 200) {
  const seq = ++destSeq;
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (seq !== destSeq) return;
  const { value, folder, repo } = get().addSite;
  if (repo || !value.trim() || !folder) return;
  const nameDest = await api.siteNewDest(folder, value).catch(() => null);
  if (seq === destSeq) set({ addSite: { ...get().addSite, nameDest } });
}

async function rememberSitesFolder(get: () => Store, set: SetFn) {
  const folder = get().addSite.folder;
  if (!folder || get().settings.sitesFolder === folder) return;
  set({ settings: { ...get().settings, sitesFolder: folder } });
  await api.settingsSet({ sitesFolder: folder }).catch(() => {});
}

export type Store = {
  ready: boolean;
  fatal: string | null;
  /** Shortcut for `tools.claude`; null until the first check completes. */
  claude: ClaudeStatus | null;
  tools: Toolchain | null;
  /** What the backend fetched (models.rs); null until `init` read the cache. */
  catalogue: Catalogue | null;
  /** The picker's list: the catalogue merged over the built-in floor (`mergeModels`). */
  models: ModelOption[];
  settings: Settings;
  settingsOpen: boolean;
  sites: Site[];
  boardOpen: boolean;
  boardCardId: string;
  openBoard: (cardId?: string) => void;
  currentSiteId: string | null;
  sessions: Record<string, SessionInfo[]>;
  currentSessionId: string | null;
  transcripts: Record<string, SessionState>;
  running: Record<string, boolean>;
  dev: Record<string, DevInfo>;
  devLogs: Record<string, string[]>;
  devLogOpen: boolean;
  git: Record<string, GitStatus>;
  composers: Record<string, ComposerState>;
  setDraftText: (text: string) => void;
  undo: Record<string, { token: string; resultId?: string; sessionId: string } | undefined>;
  audit: Audit | null;
  auditError: boolean;
  memoryActive: boolean;
  annotations: Annotation[];
  annotating: boolean;
  viewed: Partial<Record<Device, boolean>>;
  refreshAudit: () => Promise<void>;
  setAnnotating: (on: boolean) => void;
  addNote: (note: Annotation) => void;
  updateNote: (id: string, status: Annotation["status"] | "delete") => void;
  recordView: (device: Device) => void;
  picking: boolean;
  previewPath: string;
  previewTitle: string;
  device: Device;
  /** The preview covers the window, the rail is hidden and the conversation floats over the bottom-left corner (⌘\). */
  previewFull: boolean;
  /** A capture is about to be taken: the floating conversation hides so it stays out of the picture. */
  capturing: boolean;
  /** Where the floating conversation was dragged to (from the window's left and bottom edges); null = the bottom-left corner. */
  panelPos: { left: number; bottom: number } | null;
  /** The floating conversation is minimised to a small pill; an approval request, a picked element or ⌘N restore it. */
  panelMin: boolean;
  previewNonce: number;
  /** Set to make the preview navigate; the Preview pane consumes it. */
  navigateRequest: { path: string; seq: number } | null;
  publish: PublishState;
  diff: DiffState;
  rules: RulesState;
  newSite: NewSiteState;
  addSite: AddSiteState;
  /** Where each site stands against its remote, from the last check (on open, before Publish, after a turn). */
  sync: Record<string, SyncStatus>;
  env: EnvState;
  /** Sites whose "private settings" bar was dismissed with Not now, until the app restarts. */
  envDismissed: Record<string, boolean>;
  /** Site id the "Remove from the sidebar?" dialog is asking about; null when closed. */
  removing: string | null;
  /** The "All sites" dropdown in the rail (⌘⇧O). */
  siteMenuOpen: boolean;
  toast: string | null;
  /** Plan usage is per account, not per session: the last rate_limit_event any session received, for Settings and new sessions. */
  planUsage: { provider: "Claude" | "Codex"; windows: PlanWindow[]; at: number } | null;
  /** This build's version, for Settings → Updates. */
  version: string;
  /** A newer version the daily check or "Check now" found, until it is installed or dismissed. */
  update: UpdateInfo | null;
  /** Set while a check or an install is running, so the buttons can say which. */
  updateBusy: "checking" | "installing" | null;
  /** Download progress, 0…1, while installing; null when the size is unknown. */
  updateProgress: number | null;

  init: () => Promise<void>;
  selectSite: (id: string) => Promise<void>;
  addSiteFromFolder: () => Promise<void>;
  /** Opens (id) or closes (null) the confirmation before `removeSite`. */
  askRemoveSite: (id: string | null) => void;
  setSiteMenuOpen: (open: boolean) => void;
  favoriteSite: (id: string, on: boolean) => Promise<void>;
  removeSite: (id: string) => Promise<void>;
  /** The preview card's one button: install what the site needs, and hand over to Claude if that is not enough. */
  prepareSite: (id: string) => Promise<void>;
  /** Opens the Add a site dialog, prefilled when a link was pasted; closing is refused while it is adding. */
  openAddSite: (open: boolean, value?: string) => void;
  setAddSiteValue: (value: string) => void;
  chooseSitesFolder: () => Promise<void>;
  createSite: (name: string) => Promise<void>;
  /** Clone the link in the field (or `input`), install, add and select the site. */
  cloneSite: (input?: string, fresh?: boolean) => Promise<void>;
  /** Fetch and compare with GitHub; `apply` fast-forwards when nothing of the user's is in the way. */
  syncSite: (siteId: string, apply?: boolean) => Promise<void>;
  /** A fresh conversation asking Claude to merge the remote's changes. */
  mergeFromRemote: (siteId: string) => Promise<void>;
  /** Opens the private settings dialog for a site, or closes it (null). */
  openEnv: (siteId: string | null) => Promise<void>;
  saveEnv: (values: [string, string][]) => Promise<void>;
  dismissEnv: (siteId: string) => void;
  /** "This project brings its own Claude settings": Use them (true) or Start without them (false). */
  answerClaudeTrust: (siteId: string, accept: boolean) => Promise<void>;
  cancelClone: () => Promise<void>;
  /** "You already have this one": select that site, or add the folder that already is the repository. */
  openExistingSite: () => Promise<void>;
  startGithubSignIn: () => Promise<void>;
  /** Copy the code, open GitHub, wait for approval, then clone again. */
  continueGithubSignIn: () => Promise<void>;
  cancelGithubSignIn: () => void;
  newSession: () => void;
  openSession: (id: string, forSiteId?: string) => Promise<void>;
  send: (text: string, review?: ReviewTask, expectedScope?: string) => Promise<void>;
  respondPermission: (sessionId: string, requestId: string, response: unknown, status: "allowed" | "denied") => Promise<void>;
  interrupt: () => Promise<void>;
  stopSession: (id: string) => Promise<void>;
  startDev: (siteId: string) => Promise<void>;
  stopDev: (siteId: string) => Promise<void>;
  restartDev: (siteId: string) => Promise<void>;
  /** Stop whatever holds the port the site's dev command needs, then start the site again. */
  freePortAndRestart: (siteId: string) => Promise<void>;
  toggleDevLog: () => void;
  refreshGit: (siteId: string) => Promise<void>;
  /** Re-detect the site (dev command, install state) and start its dev server if that made it previewable. */
  redetectSite: (siteId: string) => Promise<void>;
  /** Supasito's first task for a folder with no dev server: ask Claude to set one up. */
  setupPreview: (siteId: string) => Promise<void>;
  /** Hand a broken install or a dev server that will not start to Claude, with the output it failed on. */
  fixPreview: (siteId: string, problem: string) => Promise<void>;
  gitInit: (siteId: string) => Promise<void>;
  undoTurn: (sessionId: string, resultId: string) => Promise<void>;
  previewEvent: (kind: string, detail: string) => void;
  setPicking: (on: boolean) => void;
  setSelection: (sel: Selection | null) => void;
  addAttachments: (files: File[]) => Promise<void>;
  removeAttachment: (id: string) => void;
  setPublishCommand: (command: string, key: "publish" | "preview") => Promise<boolean>;
  setPreviewPath: (path: string) => void;
  setPreviewInfo: (path: string, title: string) => void;
  setDevice: (d: Device) => void;
  setPreviewFull: (on: boolean) => void;
  setPanelPos: (pos: { left: number; bottom: number } | null) => void;
  setPanelMin: (on: boolean) => void;
  reloadPreview: () => void;
  revealSite: (siteId: string) => Promise<void>;
  openSiteInEditor: (siteId: string) => Promise<void>;
  renameSite: (siteId: string, name: string) => Promise<void>;
  openRules: () => Promise<void>;
  closeRules: () => void;
  saveRules: (text: string) => Promise<void>;
  setSessionMode: (mode: string) => Promise<void>;
  /** Model, effort and fast mode for the current session ("" / null / false = back to the Settings default). */
  setSessionModel: (model: string) => Promise<void>;
  setSessionEffort: (effort: string | null) => Promise<void>;
  setSessionFast: (on: boolean) => Promise<void>;
  capturePreview: () => Promise<void>;
  /** The preview pane sets this so captures know where the iframe is. */
  previewRect: { x: number; y: number; w: number; h: number } | null;
  setPreviewRect: (r: { x: number; y: number; w: number; h: number } | null) => void;
  recheckTools: () => Promise<void>;
  /** Read the model catalogue; `refresh` also asks Codex for its list. Never throws: a failed fetch leaves the list as it was. */
  refreshModels: (refresh: boolean) => Promise<void>;
  openInBrowser: () => Promise<void>;
  openPublish: () => void;
  runPublish: (target: PublishTarget, opts: { commit: boolean; message: string; push: boolean }) => Promise<void>;
  cancelPublish: () => Promise<void>;
  openDiff: (files: string[]) => Promise<void>;
  closeDiff: () => void;
  syncBadge: () => void;
  setPublishOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  saveSettings: (patch: Settings) => Promise<void>;
  /** Settings → Interface: the elements to hide (keys from ui.ts). Applies at once and is saved with the other settings. */
  setHidden: (keys: string[]) => Promise<void>;
  showToast: (t: string | null) => void;
  /** Ask now. `manual` also says so when there is nothing to install, which the daily check stays quiet about. */
  checkUpdate: (manual: boolean) => Promise<void>;
  /** Download, verify and restart into the version the last check found. */
  installUpdate: () => Promise<void>;
  /** "Not now": hide the banner until a later version appears. */
  dismissUpdate: () => Promise<void>;
};

let api: Backend;
let initStarted = false;
type ComposerState = { text: string; selection: Selection | null; attachments: Attachment[]; sending: boolean };
const emptyComposer: ComposerState = { text: "", selection: null, attachments: [], sending: false };
const scope = (siteId: string, sessionId: string) => JSON.stringify([siteId, sessionId]);
export const composerKey = (s: Store) => s.currentSiteId && s.currentSessionId ? scope(s.currentSiteId, s.currentSessionId) : "";
export const composer = (s: Store) => s.composers[composerKey(s)] ?? emptyComposer;
function patchComposer(s: Store, key: string, patch: Partial<ComposerState>) {
  if (!key) return {};
  return { composers: { ...s.composers, [key]: { ...(s.composers[key] ?? emptyComposer), ...patch } } };
}
const draftSessions = new Map<string, SessionState>();
const trustFolder = (path: string, download = false) => confirmAction(
  download ? "Download and run this website?" : "Open and run this website?",
  path + "\n\nSupasito will trust this folder, " + (download ? "install its packages, " : "") +
    "start a local preview and let your assistant read and edit its files. Project commands can run on your Mac. Only open projects you trust.",
  "Trust and open",
);


let auditSeq = 0;
const now = () => Date.now();
/** Explain a failed publish command from its output: most first failures are a hosting CLI that isn't signed in or installed. */
function publishFailure(cmd: string, log: string[]): string {
  const tool = cmd.trim().split(/\s+/)[0];
  const text = log.join("\n");
  if (/command not found|No such file or directory|not recognized/i.test(text)) return "Install the " + tool + " hosting tool on this Mac, then try again.";
  if (/log ?in|credentials|not authenticated|unauthori[sz]ed|401|403|token/i.test(text)) return "Sign in to " + (tool === "git" ? "GitHub" : tool) + " on this Mac, then try again.";
  return "Your host didn’t confirm the upload. Check the details and try again.";
}
/** The live Codex list is asked for again when it is an hour old (or was never fetched): on selecting a site, opening Settings, Recheck. */
const modelsStale = (c: Catalogue | null) => !c || Date.now() - c.codexAt > 3600e3;
/** What to call the CLI behind a session in messages ("Codex" or "Claude Code"). */
const agentName = (sessionId: string | null | undefined) => (backendOf(sessionId) === "codex" ? "Codex" : "Claude Code");
const isAuthFailure = (text: unknown) => typeof text === "string" && /not logged in|authentication_failed|invalid api key|please run \/login/i.test(text);

function bump(transcripts: Record<string, SessionState>, id: string): Record<string, SessionState> {
  const s = transcripts[id];
  return { ...transcripts, [id]: { ...s, items: [...s.items] } };
}

/** Control requests in flight whose rejection should fall back to restarting the process, by request id. */
const pendingControl = new Map<string, () => void>();
const waitUntil = async (cond: () => boolean, ms: number) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 100)); return cond(); };
/** Dev servers being killed, by site. The backend forgets a server as soon as its stop begins but reports `stopped`
 *  only once the process is gone, so anything that restarts the same site waits for the kill first — otherwise
 *  the old server's `stopped` event lands on the new one. A second stop while one is in flight is the same stop. */
const devStops = new Map<string, Promise<void>>();
function stopDevServer(siteId: string): Promise<void> {
  const pending = devStops.get(siteId);
  if (pending) return pending;
  const p: Promise<void> = api.devStop(siteId).catch(() => {}).finally(() => { if (devStops.get(siteId) === p) devStops.delete(siteId); });
  devStops.set(siteId, p);
  return p;
}
/** Use the same provider for draft startup, recovery messages and usage. */
export function usesCodex(st: Store): boolean {
  if (st.currentSessionId !== DRAFT) return st.currentSessionId?.startsWith("codex:") ?? false;
  const model = st.transcripts[DRAFT]?.overrides.model ?? st.settings.model;
  if (model) return isCodexModel(model);
  const { claude, codex } = st.tools ?? {};
  return (!claude?.ok || claude.loggedIn === false) && !!codex?.ok && codex.loggedIn !== false;
}

export const siteBusy = (st: Store, siteId: string) =>
  !!st.composers[scope(siteId, DRAFT)]?.sending ||
  (st.sessions[siteId] ?? []).some((x) => st.transcripts[x.id]?.busy || st.composers[scope(siteId, x.id)]?.sending);
/** Bumped by every `selectSite`; a call that resumes from an await and finds a newer one bows out. Several calls for
 *  the same site can wait on one pending stop, and `currentSiteId` alone lets all of them start that site's server. */
let selectGen = 0;

/** Record a model / effort / fast-mode choice for the current session. A running, idle session gets the
 *  control request (`set_model`, `apply_flag_settings`); if the CLI rejects it, or the choice has no request
 *  form, the process is stopped so the next message resumes the session with the new flags. A draft or a
 *  stopped session just remembers the choice for its next start. */
async function changeKnob(get: () => Store, set: (p: Partial<Store>) => void, patch: SessionOverrides, live: ((id: string) => Promise<string>) | null) {
  const id = get().currentSessionId;
  if (!id) return;
  const cur = get().transcripts[id] ?? emptySession();
  if (cur.busy) { get().showToast(`Wait for ${agentName(id)} to finish this turn, then change it.`); return; }
  cur.overrides = { ...cur.overrides, ...patch };
  if (patch.model) cur.model = patch.model; // shown until the next system/init reports the exact id
  if (typeof patch.fastMode === "boolean") cur.fast = { state: patch.fastMode ? "on" : "off", reason: null };
  get().transcripts[id] = cur;
  set({ transcripts: bump(get().transcripts, id) });
  if (id === DRAFT || !get().running[id]) return; // applied when the process starts
  const restart = async () => {
    await api.agentStop(id).catch(() => {});
    if (await waitUntil(() => !get().running[id], 8000)) get().showToast(`${agentName(id)} restarts with the new setting on your next message.`);
  };
  if (!live) { await restart(); return; }
  try {
    const rid = await live(id);
    pendingControl.set(rid, () => { void restart(); });
  } catch { await restart(); }
}

export const useStore = create<Store>((set, get) => ({
  ready: false,
  fatal: null,
  claude: null,
  tools: null,
  catalogue: null,
  models: BUILTIN_MODELS,
  settings: {},
  settingsOpen: false,
  sites: [],
  boardOpen: FEATURE_BOARD && !isTauri && !location.search,
  boardCardId: "",
  openBoard(boardCardId = "") { if (!FEATURE_BOARD) return; set({ boardOpen: true, boardCardId, picking: false, annotating: false, siteMenuOpen: false }); },
  currentSiteId: null,
  sessions: {},
  currentSessionId: null,
  transcripts: {},
  running: {},
  dev: {},
  devLogs: {},
  devLogOpen: false,
  git: {},
  composers: {}, undo: {},
  setDraftText(text) { set(patchComposer(get(), composerKey(get()), { text })); },
  audit: null,
  auditError: false,
  memoryActive: false,
  annotations: [],
  annotating: false,
  viewed: {},
  picking: false,
  previewPath: "/",
  previewTitle: "",
  device: "desktop",
  previewFull: false,
  capturing: false,
  panelPos: null,
  panelMin: false,
  previewNonce: 0,
  navigateRequest: null,
  previewRect: null,
  publish: { open: false, running: false, log: [], url: null, error: null, cancelled: false, target: "preview", step: "", done: false, behind: false },
  diff: { open: false, loading: false, files: [], text: "", error: null },
  rules: { open: false, loading: false, saving: false, text: "", error: null },
  newSite: { running: false, log: [], error: null },
  addSite: emptyAddSite({}),
  sync: {},
  env: { open: false, siteId: null, needs: null, saving: false, error: null },
  envDismissed: {},
  removing: null,
  siteMenuOpen: false,
  toast: null,
  version: "",
  update: null,
  updateBusy: null,
  updateProgress: null,
  planUsage: null,

  async init() {
    // React StrictMode runs effects twice in dev; listeners must only be registered once.
    if (initStarted) return;
    initStarted = true;
    try {
      api = await backend();
      // The toolchain check runs `claude auth status`, `node --version` etc.; don't hold the window on it.
      const toolsP = api.toolchainCheck().then((tools) => set({ tools, claude: tools.claude })).catch((e) => get().showToast(`Could not check the tools on this Mac: ${e}`));
      const [settings, sites, running, annotations] = await Promise.all([api.settingsGet(), api.sitesList(), api.agentRunning(), api.reviewNotes()]);
      set({ settings, sites, annotations, addSite: emptyAddSite(settings), running: Object.fromEntries(running.map((r) => [r.sessionId, true])) });
      // The cached catalogue now (instant); the live `model/list` comes with the first site (through its app-server, so
      // no second Codex process just to list), on Recheck, and whenever the cache is an hour old.
      await get().refreshModels(false);
      void toolsP;
      void api.appVersion().then((version) => set({ version })).catch(() => {});

      // The daily check runs in the backend and announces what it found; the UI never polls.
      await api.on("update://available", (found: UpdateInfo) => set({ update: found }));
      await api.on("update://progress", ({ got, total }: { got: number; total: number | null }) => {
        set({ updateProgress: total ? Math.min(1, got / total) : null });
      });

      await api.on("agent://message", ({ sessionId, message, resolvedNotes }) => {
        const st = get();
        if (message?.type === "control_response") {
          // our own request was answered; an error came first as agent://control_error and has been handled there
          const rid = message.response?.request_id;
          if (typeof rid === "string") pendingControl.delete(rid);
        }
        const codex = backendOf(sessionId) === "codex";
        const cur = st.transcripts[sessionId] ?? { ...emptySession(), backend: codex ? "codex" : "claude" };
        const before = cur.lastWrite?.seq ?? 0;
        const changed = codex ? applyCodexMessage(cur, message) : applyMessage(cur, message);
        if (!st.transcripts[sessionId]) st.transcripts[sessionId] = cur;
        if (changed) set({ transcripts: bump(st.transcripts, sessionId) });
        if (message?.type === "rate_limit_event" || message?.method === "account/rateLimits/updated") {
          const windows = codex ? parseCodexRateLimits(message.params) : parseRateLimit(message.rate_limit_info);
          if (windows.length) set({ planUsage: { provider: codex ? "Codex" : "Claude", windows, at: now() } });
        }
        // Follow the page Claude is editing, for the session that is on screen.
        const owner = st.sites.find((s) => st.sessions[s.id]?.some((x) => x.id === sessionId))?.id;
        if (cur.lastWrite && cur.lastWrite.seq !== before && owner && owner === st.currentSiteId) {
          set({ viewed: {} });
          const site = st.sites.find((x) => x.id === st.currentSiteId);
          const route = routeForFile(cur.lastWrite.file, site?.path);
          if (sessionId === st.currentSessionId && route && route !== st.previewPath) set({ navigateRequest: { path: route, seq: cur.lastWrite.seq } });
        }
        if (message?.type === "result" || message?.method === "turn/completed") {
          const siteId = owner;
          const turn = siteId && st.undo[siteId];
          const result = cur.items[cur.items.length - 1];
          if (siteId && result?.kind === "result" && result.files.length) {
            if (siteId === st.currentSiteId) set({ viewed: {} });
            if (turn && turn.sessionId === sessionId && !turn.resultId && !cur.busy) {
              void api.siteFinishTurn(siteId, turn.token, result.files, result.created).then(() => {
                if (get().undo[siteId] === turn) set({ undo: { ...get().undo, [siteId]: { ...turn, resultId: result.id } } });
              }).catch(() => {}); // Never offer Undo without a verified before and after.
            }
          }
          if (siteId) void get().refreshGit(siteId);
          if (siteId === get().currentSiteId) void get().refreshAudit();
          // Only the browser simulation reports completion of specific notes. Real edits need human review.
          if (resolvedNotes?.length) set({ annotations: get().annotations.map((a) =>
            a.siteId === siteId && resolvedNotes.includes(a.id) ? { ...a, status: "resolved" } : a) });
          // A turn may have made the site previewable (the setup task, or an install Claude ran): look again.
          const site = siteId ? get().sites.find((s) => s.id === siteId) : undefined;
          if (site && (!site.dev || site.needsInstall)) void get().redetectSite(site.id);
          // "Bring them in" ran, or anything else that may have pulled: check again so the bar reflects it
          if (site && get().sync[site.id]?.state === "behind") void get().syncSite(site.id, false);
          get().syncBadge();
          if (!document.hasFocus()) void api.requestAttention().catch(() => {});
          // A sign-out mid-session (token expired, `claude auth logout`) shows up as an auth error; re-check so the checklist takes over.
          if (message.is_error && isAuthFailure(message.result)) void get().recheckTools();
          if (codex && message.params?.turn?.status === "failed" && isAuthFailure(message.params.turn.error?.message)) void get().recheckTools();
        }
      });
      await api.on("agent://permission", (req: PermissionRequest) => {
        const st = get();
        const cur = st.transcripts[req.sessionId] ?? emptySession();
        addPermission(cur, req);
        st.transcripts[req.sessionId] = cur;
        set({ transcripts: bump(st.transcripts, req.sessionId) });
        // An approval card in a minimised panel would stall the turn unseen.
        if (st.previewFull && st.panelMin && req.sessionId === st.currentSessionId) set({ panelMin: false });
        get().syncBadge();
        if (!document.hasFocus()) void api.requestAttention().catch(() => {});
      });
      await api.on("agent://exit", ({ sessionId, code }) => {
        const st = get();
        const running = { ...st.running };
        delete running[sessionId];
        const cur = st.transcripts[sessionId];
        if (cur) {
          resetProcessCost(cur);
          const expired = expirePermissions(cur);
          if (cur.busy) {
            addNotice(cur, code === 0 ? `${agentName(sessionId)} ended the session.` : `${agentName(sessionId)} stopped unexpectedly. Send a message to resume.`, code === 0 ? "info" : "error");
            cur.busy = false;
          }
          set({ running, transcripts: bump(st.transcripts, sessionId) });
          if (expired) get().syncBadge();
        } else set({ running });
      });
      await api.on("agent://fs", ({ sessionId, toolUseId, existed }) => {
        const st = get();
        const cur = st.transcripts[sessionId];
        if (cur && applyFs(cur, toolUseId, !!existed)) set({ transcripts: bump(st.transcripts, sessionId) });
      });
      await api.on("agent://control_error", ({ sessionId, requestId, error }) => {
        const fallback = typeof requestId === "string" ? pendingControl.get(requestId) : undefined;
        if (fallback) { pendingControl.delete(requestId); fallback(); return; }
        const cur = get().transcripts[sessionId];
        console.warn("Assistant settings", error);
        const msg = "couldn’t apply that change. Try again when the assistant is idle.";
        if (cur) { addNotice(cur, `${agentName(sessionId)} ${msg}`, "error"); set({ transcripts: bump(get().transcripts, sessionId) }); }
        else get().showToast(`${agentName(sessionId)} ${msg}`);
      });
      await api.on("agent://stderr", ({ sessionId, line }) => {
        const cur = get().transcripts[sessionId];
        if (cur) { cur.stderr.push(line); if (cur.stderr.length > 100) cur.stderr.shift(); }
        if (import.meta.env.DEV) console.debug("[claude stderr]", sessionId, line);
      });
      await api.on("dev://status", (info: DevInfo) => {
        set({ dev: { ...get().dev, [info.siteId]: info } });
      });
      await api.on("dev://log", ({ siteId, line }) => {
        const logs = get().devLogs[siteId] ?? [];
        set({ devLogs: { ...get().devLogs, [siteId]: [...logs.slice(-400), line] } });
      });
      await api.on("publish://log", ({ siteId, line }) => {
        if (siteId !== get().publish.siteId || !get().publish.running) return;
        set({ publish: { ...get().publish, log: [...get().publish.log, line] } });
      });
      await api.on("install://log", ({ siteId, line }) => {
        // New site's install reports no site id yet; it belongs to the Add a site dialog.
        const a = get().addSite;
        if (siteId == null && a.running === "create") { set({ addSite: { ...a, log: [...a.log.slice(-300), line] } }); return; }
        const ns = get().newSite;
        set({ newSite: { ...ns, log: [...ns.log.slice(-200), line] } });
      });
      await api.on("clone://progress", (p: CloneProgress) => {
        const a = get().addSite;
        if (a.running !== "clone") return;
        const same = a.progress?.phase === p.phase;
        const progress: CloneProgress = { phase: p.phase, percent: p.percent ?? (same ? a.progress?.percent : null), amount: p.amount ?? (same ? a.progress?.amount : null) };
        set({ addSite: { ...a, progress, log: p.line ? [...a.log.slice(-300), p.line] : a.log } });
      });

      set({ ready: true });
      const first = sites[0];
      if (first && !get().boardOpen) await get().selectSite(first.id);
    } catch (e) {
      set({ ready: true, fatal: String(e) });
    }
  },

  async selectSite(id) {
    const site = get().sites.find((s) => s.id === id);
    if (!site || get().publish.running || get().rules.open) return;
    const previous = get().currentSiteId;
    if (get().boardOpen && previous === id) {
      set({ boardOpen: false, siteMenuOpen: false });
      return;
    }
    const gen = ++selectGen;
    if (get().publish.open) get().setPublishOpen(false);
    if (previous && get().currentSessionId === DRAFT) draftSessions.set(previous, get().transcripts[DRAFT]);
    set({ boardOpen: false, currentSiteId: id, currentSessionId: null, navigateRequest: null, picking: false, annotating: false, viewed: {}, audit: null, auditError: false, memoryActive: false, previewPath: "/", previewTitle: "", devLogOpen: false, siteMenuOpen: false, sites: get().sites.map((s) => (s.id === id ? { ...s, lastOpened: Date.now() } : s)) });
    void get().refreshAudit();
    void api.siteReadText(id, "CLAUDE.md").then((text) => {
      if (selectGen === gen) set({ memoryActive: readMemory(text).some(Boolean) });
    }).catch(() => {});
    void api.siteOpened(id).catch(() => {});
    // Stop the dev server of the site we are leaving unless one of its sessions is still working.
    if (previous && previous !== id) {
      const st = get();
      const d = st.dev[previous];
      if (!siteBusy(st, previous) && d && (d.status === "ready" || d.status === "starting")) void stopDevServer(previous);
    }
    const stopping = devStops.get(id);
    const [sessions, devInfo] = await Promise.all([api.sessionsList(id), stopping ? stopping.then(() => api.devStatus(id)) : api.devStatus(id)]);
    if (selectGen !== gen || get().currentSiteId !== id) return; // the user moved on while we were loading
    // A just-started session can be running before the CLI writes its history file.
    const live = (get().sessions[id] ?? []).filter((x) => get().running[x.id] && !sessions.some((row) => row.id === x.id));
    sessions.unshift(...live);
    set({ sessions: { ...get().sessions, [id]: sessions } });
    if (modelsStale(get().catalogue)) void get().refreshModels(true); // after the list, so the two never share the server at once
    if (devInfo) set({ dev: { ...get().dev, [id]: devInfo } });
    void get().refreshGit(id);
    void get().syncSite(id, true);
    // the last session may be the hidden head of a chain now: its row is the tail
    const lastId = site.lastSessionId;
    const last = lastId ? (sessions.find((s) => s.id === lastId) ?? sessions.find((s) => s.chain?.some((c) => c.id === lastId)))?.id ?? sessions[0]?.id : sessions[0]?.id;
    const draft = draftSessions.get(id);
    if (draft) set({ currentSessionId: DRAFT, transcripts: { ...get().transcripts, [DRAFT]: draft } });
    else if (last) await get().openSession(last, id);
    else get().newSession();
    if (selectGen !== gen || get().currentSiteId !== id) return;
    if (!devInfo || devInfo.status === "stopped" || devInfo.status === "error") {
      if (site.dev && !site.needsInstall) void get().startDev(id);
    }
  },

  async addSiteFromFolder() {
    const path = await api.sitePickFolder();
    if (!path || (!get().sites.some((s) => s.path === path) && !await trustFolder(path))) return;
    try {
      const site = await api.siteAdd(path);
      const sites = [site, ...get().sites.filter((s) => s.id !== site.id)];
      set({ sites });
      await get().selectSite(site.id);
    } catch (e) { get().showToast(String(e)); }
  },

  askRemoveSite(id) { set({ removing: id }); },
  setSiteMenuOpen(open) { set({ siteMenuOpen: open }); },

  async favoriteSite(id, on) {
    set({ sites: get().sites.map((s) => (s.id === id ? { ...s, favorite: on } : s)) });
    try {
      const site = await api.siteFavorite(id, on);
      set({ sites: get().sites.map((s) => (s.id === id ? site : s)) });
    } catch (e) { get().showToast(String(e)); }
  },

  async removeSite(id) {
    set({ removing: null });
    if (Object.entries(get().composers).some(([key, c]) => c.sending && JSON.parse(key)[0] === id)) {
      get().showToast("Wait for your message to finish sending before removing this site.");
      return;
    }
    const st = get();
    const ids = new Set((st.sessions[id] ?? []).map((x) => x.id));
    for (const sid of Object.keys(st.running)) if (ids.has(sid)) await api.agentStop(sid).catch(() => {});
    const transcripts = { ...st.transcripts };
    for (const sid of ids) delete transcripts[sid];
    const running = { ...st.running };
    for (const sid of ids) delete running[sid];
    set({ transcripts, running });
    get().syncBadge();
    await stopDevServer(id);
    await api.siteRemove(id);
    const sites = get().sites.filter((s) => s.id !== id);
    set({ sites });
    if (get().currentSiteId === id) {
      if (sites[0]) await get().selectSite(sites[0].id); else set({ currentSiteId: null, currentSessionId: null });
    }
  },

  async prepareSite(id) {
    set({ newSite: { ...get().newSite, running: true, log: [], error: null } });
    let site: Site;
    try {
      site = await api.siteInstall(id);
    } catch (e) {
      set({ newSite: { ...get().newSite, running: false, error: String(e) } });
      return; // the card shows what went wrong and offers Claude as the next step
    }
    set({ sites: get().sites.map((s) => (s.id === id ? site : s)), newSite: { ...get().newSite, running: false } });
    // Installing is only half the job. If the site is previewable now, show it; if the install left it
    // where it was (a manifest with nothing to install, no dev command), Claude takes it from here.
    if (site.dev && !site.needsInstall) { void get().startDev(id); return; }
    await get().setupPreview(id);
  },

  openAddSite(open, value = "") {
    const cur = get().addSite;
    if (cur.running) { if (open && !cur.open) set({ addSite: { ...cur, open: true } }); return; }
    if (cur.signIn?.stage === "waiting") void api.githubSignInCancel();
    lookupSeq++;
    set({ addSite: { ...emptyAddSite(get().settings), open } });
    if (open && value) get().setAddSiteValue(value);
  },

  setAddSiteValue(value) {
    const a = get().addSite;
    if (a.running) return;
    const repo = parseRepoLink(value);
    const same = !!repo && !!a.repo && repo.cloneUrl === a.repo.cloneUrl && repo.treePath === a.repo.treePath;
    set({ addSite: { ...a, value, repo, lookup: same ? a.lookup : null, looking: !!repo && (!same || a.looking), info: same ? a.info : null, infoLoading: same && a.infoLoading, error: null, message: null, nameDest: null, note: null, signIn: null } });
    // a link that appears in one go (a paste) asks GitHub at once; one being edited waits for a pause
    if (repo && !same) { void runLookup(get, set); void runInfo(get, set, a.repo ? 400 : 0); }
    if (!repo) { lookupSeq++; infoSeq++; void runNameDest(get, set); }
  },

  async chooseSitesFolder() {
    const picked = await api.sitePickFolder("Where should your sites live?");
    if (!picked) return;
    const repo = get().addSite.repo;
    set({ addSite: { ...get().addSite, folder: picked, looking: !!repo, nameDest: null } });
    if (repo) void runLookup(get, set); else void runNameDest(get, set, 0);
  },

  async createSite(name) {
    const a = get().addSite;
    if (a.running || !name.trim() || !a.folder) return;
    await rememberSitesFolder(get, set);
    set({ addSite: { ...get().addSite, running: "create", log: [], message: null, error: null, note: null } });
    try {
      const site = await api.siteNew(a.folder, name);
      set({ sites: [site, ...get().sites.filter((s) => s.id !== site.id)], addSite: emptyAddSite(get().settings) });
      await get().selectSite(site.id);
    } catch (e) {
      set({ addSite: { ...get().addSite, running: null, message: String(e) } });
    }
  },

  async cloneSite(input, fresh) {
    const a = get().addSite;
    const value = input ?? a.value;
    const repo = parseRepoLink(value);
    if (a.running || !a.folder || !repo) return;
    if (!await trustFolder(value, true)) return;
    await rememberSitesFolder(get, set);
    set({ addSite: { ...get().addSite, value, repo, running: "clone", progress: { phase: "check" }, log: [], error: null, note: null, signIn: null } });
    try {
      const site = await api.siteClone(value, a.folder, fresh);
      set({ sites: [site, ...get().sites.filter((s) => s.id !== site.id)], addSite: emptyAddSite(get().settings) });
      get().showToast(`Added ${site.name}.`);
      await get().selectSite(site.id);
    } catch (e) {
      const err = toCloneError(e);
      const stopped = err.kind === "cancelled";
      set({ addSite: { ...get().addSite, running: null, progress: null, error: stopped ? null : err, note: stopped ? "Stopped. Nothing was left on disk." : null } });
    }
  },

  async cancelClone() {
    if (get().addSite.running === "clone") await api.siteCloneCancel();
  },

  async openExistingSite() {
    const l = get().addSite.lookup;
    if (!l) return;
    const id = l.existingSiteId;
    if (id && get().sites.some((s) => s.id === id)) {
      set({ addSite: emptyAddSite(get().settings) });
      await get().selectSite(id);
      return;
    }
    if (!l.existingPath || !await trustFolder(l.existingPath)) return;
    try {
      const site = await api.siteAdd(l.existingPath);
      set({ sites: [site, ...get().sites.filter((s) => s.id !== site.id)], addSite: emptyAddSite(get().settings) });
      await get().selectSite(site.id);
    } catch (e) {
      set({ addSite: { ...get().addSite, error: { kind: "other", detail: String(e) } } });
    }
  },

  async startGithubSignIn() {
    set({ addSite: { ...get().addSite, signIn: { stage: "starting", code: null, error: null } } });
    try {
      const code = await api.githubSignInStart();
      if (get().addSite.signIn) set({ addSite: { ...get().addSite, signIn: { stage: "code", code, error: null } } });
    } catch (e) {
      if (get().addSite.signIn) set({ addSite: { ...get().addSite, signIn: { stage: "code", code: null, error: String(e) } } });
    }
  },

  async continueGithubSignIn() {
    const s = get().addSite.signIn;
    if (!s?.code) return;
    void navigator.clipboard?.writeText(s.code.userCode).catch(() => {});
    void api.openExternal(s.code.verificationUri);
    set({ addSite: { ...get().addSite, signIn: { ...s, stage: "waiting", error: null } } });
    try {
      const login = await api.githubSignInWait();
      if (!get().addSite.signIn) return;
      set({ addSite: { ...get().addSite, signIn: null, error: null } });
      get().showToast(`Signed in to GitHub as ${login}.`);
      await get().cloneSite();
    } catch (e) {
      const cur = get().addSite.signIn;
      if (String(e) !== "cancelled" && cur) set({ addSite: { ...get().addSite, signIn: { ...cur, stage: "code", error: String(e) } } });
    }
  },

  cancelGithubSignIn() {
    if (get().addSite.signIn?.stage === "waiting") void api.githubSignInCancel();
    set({ addSite: { ...get().addSite, signIn: null } });
  },

  newSession() {
    const t = get().transcripts;
    const siteId = get().currentSiteId;
    if (!siteId) return;
    const draft = draftSessions.get(siteId) ?? emptySession();
    draftSessions.set(siteId, draft);
    set({ currentSessionId: DRAFT, transcripts: { ...t, [DRAFT]: draft }, picking: false });
  },

  async openSession(id, forSiteId) {
    const siteId = forSiteId ?? get().currentSiteId;
    if (!siteId || get().currentSiteId !== siteId) return;
    if (!get().sessions[siteId]?.some((x) => x.id === id)) return;
    set({ currentSessionId: id, picking: false });
    void api.siteSetLastSession(siteId, id);
    if (get().transcripts[id]?.loaded) return;
    // A conversation that changed agent is a chain of backend sessions (PLAN §8d.2): every segment is replayed with
    // its own reducer and the items are joined under dividers; the tail's state is the live one.
    const info = (get().sessions[siteId] ?? []).find((s) => s.id === id);
    const chain = info?.chain?.length ? info.chain : [{ id }];
    try {
      const results = await Promise.allSettled(chain.map((c) => api.sessionTranscript(siteId, c.id)));
      if (get().currentSiteId !== siteId) return;
      const st = get().transcripts[id] ?? emptySession();
      const tail = results[results.length - 1];
      if (chain.length === 1 && tail.status === "rejected") throw tail.reason;
      const segments: Segment[] = chain.map((c, i) => {
        const r = results[i];
        if (r.status === "rejected") return { id: c.id, state: null, error: r.reason instanceof Error ? r.reason.message : String(r.reason), model: c.model ?? null };
        const s = i === chain.length - 1 ? st : { ...emptySession(), backend: backendOf(c.id) };
        const apply = backendOf(c.id) === "codex" ? applyCodexMessage : applyMessage;
        if (s.items.length === 0) for (const l of r.value) apply(s, l);
        return { id: c.id, state: s, model: c.model ?? null };
      });
      if (chain.length > 1) st.items = concatSegments(segments);
      // a replayed Codex thread does not say which model it ran on; the link does
      if (!st.model && chain[chain.length - 1]?.model) st.model = chain[chain.length - 1].model ?? null;
      st.resumed = st.items.length > 0;
      st.backend = backendOf(id);
      st.loaded = true;
      st.busy = st.busy && !!get().running[id];
      set({ transcripts: { ...get().transcripts, [id]: { ...st, items: [...st.items] } } });
    } catch (e) {
      const st = get().transcripts[id] ?? emptySession();
      st.loaded = true;
      addNotice(st, `Could not load the saved transcript: ${e}`, "error");
      set({ transcripts: { ...get().transcripts, [id]: st } });
    }
  },

  async send(text, review, expectedScope) {
    const st = get();
    if (expectedScope !== undefined && expectedScope !== composerKey(st)) {
      st.showToast("The conversation changed. Your message wasn’t sent.");
      return;
    }
    const siteId = st.currentSiteId;
    if (!siteId || !st.currentSessionId || !text.trim()) { st.showToast("Wait for the conversation to open, then try again."); return; }
    let sessionId = st.currentSessionId;
    if (sessionId !== DRAFT && !st.sessions[siteId]?.some((s) => s.id === sessionId)) return;
    let key = scope(siteId, sessionId);
    const input = composer(st);
    if (input.sending || st.publish.running) { st.showToast("Wait for this step to finish, then send again."); return; }
    const token = siteBusy(st, siteId) ? null : crypto.randomUUID();
    const selection = review ? null : input.selection;
    const attachments = review ? [] : input.attachments;
    set({ ...patchComposer(st, key, { sending: true }), picking: false, ...(review && { annotating: false, panelMin: false }) });
    let pendingId: string | undefined;
    let wasBusy = false;
    try {
      if (sessionId === DRAFT) {
        const draft = st.transcripts[DRAFT] ?? emptySession();
        const overrides = { ...draft.overrides };
        if (!overrides.model && !st.settings.model && usesCodex(st)) {
          overrides.model = codexDefault();
        }
        const id = await api.agentStart(siteId, null, overrides);
        // the backend may have stopped the continued session while we waited (its exit already landed): read again
        const st2 = get();
        const { handoff: _sent, continues, ...kept } = draft.overrides;
        const transcripts = { ...st2.transcripts, [id]: { ...draft, loaded: true, overrides: kept, backend: backendOf(id) } };
        draftSessions.delete(siteId);
        const active = st2.currentSiteId === siteId && st2.currentSessionId === DRAFT;
        if (active) delete transcripts[DRAFT];
        const composers = { ...st2.composers, [scope(siteId, id)]: st2.composers[key] };
        delete composers[key];
        key = scope(siteId, id);
        const list = st2.sessions[siteId] ?? [];
        // Continuing a session on the other agent: the new one takes over its row (the backend hides the continued one).
        const head = continues ? list.find((s) => s.id === continues) : null;
        const info: SessionInfo = continues
          ? { ...(head ?? { title: text.trim().slice(0, 90), createdAt: now() }), id, lastModified: now(), messageCount: (head?.messageCount ?? 0) + 1, chain: [...(head?.chain?.length ? head.chain : [{ id: continues }]), { id, model: kept.model ?? null }] }
          : { id, title: text.trim().slice(0, 90), lastModified: now(), createdAt: now(), messageCount: 1 };
        set({ transcripts, composers, ...(active && { currentSessionId: id }), sessions: { ...st2.sessions, [siteId]: [info, ...list.filter((s) => s.id !== continues)] }, running: { ...st2.running, [id]: true } });
        if (active || st2.currentSiteId !== siteId) void api.siteSetLastSession(siteId, id);
        sessionId = id;
      } else if (!st.running[sessionId]) {
        await api.agentStart(siteId, sessionId, st.transcripts[sessionId]?.overrides ?? null);
        const t = get().transcripts[sessionId];
        if (t) resetProcessCost(t);
        set({ running: { ...get().running, [sessionId]: true } });
      }
      const cur = get().transcripts[sessionId] ?? emptySession();
      wasBusy = cur.busy;
      addUser(cur, text.trim(), selection, attachments);
      pendingId = cur.items[cur.items.length - 1]?.id;
      set({ undo: { ...get().undo, [siteId]: token ? { token, sessionId } : undefined } });
      get().transcripts[sessionId] = cur;
      set({ transcripts: bump(get().transcripts, sessionId) });
      await api.agentSend(siteId, token, sessionId, text.trim(), selection, attachments, review);
      const latest = get().composers[key];
      if (!review && latest) set(patchComposer(get(), key, {
        text: latest.text === input.text ? "" : latest.text,
        selection: latest.selection === selection ? null : latest.selection,
        attachments: latest.attachments.filter((a) => !attachments.includes(a)),
      }));
      const list = (get().sessions[siteId] ?? []).map((s) => (s.id === sessionId ? { ...s, lastModified: now(), messageCount: s.messageCount + 1 } : s));
      set({ sessions: { ...get().sessions, [siteId]: list } });
    } catch (e) {
      const cur = get().transcripts[sessionId] ?? emptySession();
      if (pendingId) {
        cur.items = cur.items.filter((item) => item.id !== pendingId);
        cur.busy = wasBusy;
      }
      const message = isAuthFailure(String(e))
        ? (sessionId.startsWith("codex:") || (sessionId === DRAFT && usesCodex(st))
          ? "Sign in with codex login in Terminal, then send again." : "Sign in to Claude Code, then send again.")
        : "Couldn’t send your message. Check your connection and assistant, then try again.";
      if (import.meta.env.DEV) console.warn("Send failed", e);
      if (sessionId !== DRAFT || get().currentSiteId === siteId) {
        addNotice(cur, message, "error");
        set({ transcripts: { ...get().transcripts, [sessionId]: { ...cur } } });
      }
      get().showToast(message);
    } finally {
      set(patchComposer(get(), key, { sending: false }));
    }
  },

  async respondPermission(sessionId, requestId, response, status) {
    try { await api.agentRespond(sessionId, requestId, response); }
    catch { get().showToast("Couldn’t deliver your decision. Try again."); return; }
    const cur = get().transcripts[sessionId];
    if (cur) { settlePermission(cur, requestId, status); set({ transcripts: bump(get().transcripts, sessionId) }); }
    get().syncBadge();
  },

  async interrupt() {
    const id = get().currentSessionId;
    if (!id || id === DRAFT) return;
    const cur = get().transcripts[id];
    if (cur) cur.interrupting = true;
    try { await api.agentInterrupt(id); } catch (e) { if (cur) cur.interrupting = false; get().showToast(String(e)); }
  },

  async stopSession(id) {
    try { await api.agentStop(id); } catch (e) { get().showToast(String(e)); }
  },

  async startDev(siteId) {
    try {
      const info = await api.devStart(siteId);
      const newer = get().dev[siteId];
      // a status event for this very server may have arrived before the reply; keep it
      if (!(newer && newer.port === info.port && newer.status !== "starting")) set({ dev: { ...get().dev, [siteId]: info } });
      // the user may have left the site while the server was spawning, before a switch could know to stop it
      if (get().currentSiteId !== siteId && !siteBusy(get(), siteId)) void stopDevServer(siteId);
    } catch (e) {
      set({ dev: { ...get().dev, [siteId]: { siteId, port: 0, url: "", status: "error", command: "" } }, devLogs: { ...get().devLogs, [siteId]: [String(e)] } });
    }
  },
  async stopDev(siteId) { await stopDevServer(siteId); },
  async restartDev(siteId) { await stopDevServer(siteId); set({ devLogs: { ...get().devLogs, [siteId]: [] } }); await get().startDev(siteId); },
  async freePortAndRestart(siteId) {
    try {
      const report = await api.devFreePort(siteId);
      set({ devLogs: { ...get().devLogs, [siteId]: [...(get().devLogs[siteId] ?? []), report] } });
    } catch (e) {
      get().showToast(String(e));
      return; // the status event carries the new holder when the port changed hands; the card updates itself
    }
    await get().restartDev(siteId);
  },
  toggleDevLog() { set({ devLogOpen: !get().devLogOpen }); },

  async redetectSite(siteId) {
    try {
      const fresh = await api.siteRefresh(siteId);
      set({ sites: get().sites.map((s) => (s.id === siteId ? fresh : s)) });
      const d = get().dev[siteId];
      if (fresh.dev && !fresh.needsInstall && (!d || d.status === "stopped" || d.status === "error") && get().currentSiteId === siteId) void get().startDev(siteId);
    } catch (e) { get().showToast(String(e)); }
  },
  async setupPreview(siteId) {
    if (get().currentSiteId !== siteId) return;
    startFreshSession(get);
    await get().send(SETUP_PREVIEW_PROMPT, {});
  },
  async fixPreview(siteId, problem) {
    if (get().currentSiteId !== siteId) return;
    const log = [...(get().newSite.error ? [get().newSite.error!] : []), ...(get().devLogs[siteId] ?? [])].slice(-30).join("\n");
    startFreshSession(get);
    await get().send(fixPreviewPrompt(problem, log), {});
  },
  async syncSite(siteId, apply = true) {
    const site = get().sites.find((s) => s.id === siteId);
    if (!site?.isGit) return;
    // never move files under a turn that is running on this site
    const r = await api.siteSync(siteId, apply && !siteBusy(get(), siteId) && !get().publish.open).catch(() => null);
    if (!r) return;
    set({ sync: { ...get().sync, [siteId]: r } });
    if (r.state !== "updated") return;
    if (get().currentSiteId === siteId) { set({ viewed: {} }); void get().refreshAudit(); }
    get().showToast(`Brought in ${r.behind} change${r.behind === 1 ? "" : "s"} from GitHub.`);
    void get().refreshGit(siteId);
    try {
      const fresh = await api.siteRefresh(siteId);
      set({ sites: get().sites.map((s) => (s.id === siteId ? fresh : s)) });
    } catch { /* the old detection stays */ }
    if (!r.depsChanged || get().currentSiteId !== siteId) return;
    get().showToast("Packages changed on GitHub. Updating them…");
    try {
      const installed = await api.siteInstall(siteId);
      set({ sites: get().sites.map((s) => (s.id === siteId ? installed : s)) });
      await get().restartDev(siteId);
      get().showToast("Packages updated. The preview restarted.");
    } catch (e) {
      get().showToast(`Couldn't update the packages: ${e}`);
    }
  },
  async mergeFromRemote(siteId) {
    if (get().currentSiteId !== siteId) return;
    set({ publish: { ...get().publish, open: false } });
    startFreshSession(get);
    await get().send(MERGE_PROMPT, {});
  },
  async openEnv(siteId) {
    if (!siteId) { set({ env: { open: false, siteId: null, needs: null, saving: false, error: null } }); return; }
    set({ env: { open: true, siteId, needs: null, saving: false, error: null } });
    try {
      const needs = await api.siteEnvNeeds(siteId);
      if (get().env.siteId === siteId) set({ env: { ...get().env, needs, error: needs ? null : "Nothing is missing any more." } });
    } catch (e) {
      if (get().env.siteId === siteId) set({ env: { ...get().env, error: String(e) } });
    }
  },
  async saveEnv(values) {
    const { siteId, needs } = get().env;
    if (!siteId || !needs) return;
    set({ env: { ...get().env, saving: true, error: null } });
    try {
      const site = await api.siteEnvSave(siteId, needs.file, values);
      set({ sites: get().sites.map((s) => (s.id === siteId ? site : s)), env: { open: false, siteId: null, needs: null, saving: false, error: null } });
      const d = get().dev[siteId];
      const running = !!d && (d.status === "ready" || d.status === "starting" || d.status === "error");
      if (running) await get().restartDev(siteId);
      const left = site.envMissing?.length ?? 0;
      get().showToast(`Saved to ${needs.file}.${running ? " The preview restarted with them." : ""}${left ? ` ${left} still missing.` : ""}`);
    } catch (e) {
      set({ env: { ...get().env, saving: false, error: String(e) } });
    }
  },
  dismissEnv(siteId) { set({ envDismissed: { ...get().envDismissed, [siteId]: true } }); },
  async answerClaudeTrust(siteId, accept) {
    try {
      const site = await api.siteClaudeTrust(siteId, accept);
      set({ sites: get().sites.map((s) => (s.id === siteId ? site : s)) });
      const running = (get().sessions[siteId] ?? []).some((x) => get().running[x.id]);
      if (accept) get().showToast(running ? "Claude uses them from this site's next conversation." : "Claude will use them in this site's conversations.");
    } catch (e) {
      get().showToast(String(e));
    }
  },
  async refreshGit(siteId) {
    try {
      const g = await api.siteGitStatus(siteId);
      const old = get().git[siteId];
      const changed = get().currentSiteId === siteId && old && old.revision !== g.revision;
      set({ git: { ...get().git, [siteId]: g }, ...(changed && { viewed: {} }) });
      if (changed) void get().refreshAudit();
    } catch { /* Publishing verifies the revision again before any writes. */ }
  },
  async gitInit(siteId) {
    try { await api.siteGitInit(siteId); const site = await api.siteRefresh(siteId); set({ sites: get().sites.map((s) => (s.id === siteId ? site : s)) }); await get().refreshGit(siteId); } catch (e) { get().showToast(String(e)); }
  },

  async undoTurn(sessionId, resultId) {
    const siteId = get().currentSiteId;
    const cur = get().transcripts[sessionId];
    if (!siteId || !cur) return;
    const item = cur.items.find((i) => i.kind === "result" && i.id === resultId);
    if (!item || item.kind !== "result" || item.files.length === 0) return;
    if (!get().git[siteId]?.isGit) { get().showToast("Undo needs git in this folder. Initialise it from the preview pane first."); return; }
    try {
      const turn = get().undo[siteId];
      if (!turn || turn.sessionId !== sessionId || turn.resultId !== resultId || siteBusy(get(), siteId) || get().publish.running) return;
      const r = await api.siteUndoFiles(siteId, turn.token);
      set({ undo: { ...get().undo, [siteId]: undefined } });
      if (get().currentSiteId === siteId) set({ viewed: {} });
      markUndone(cur, resultId);
      set({ transcripts: bump(get().transcripts, sessionId) });
      const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
      const parts = [r.restored.length && `restored ${n(r.restored.length, "file")}`, r.deleted.length && `removed ${n(r.deleted.length, "new file")}`, r.skipped.length && `left ${n(r.skipped.length, "untracked file")} as is`].filter(Boolean);
      get().showToast(parts.length ? parts.join(", ").replace(/^./, (c) => c.toUpperCase()) : "Nothing to restore");
      void get().refreshGit(siteId);
      void get().refreshAudit();
    } catch (e) { get().showToast(String(e)); }
  },
  previewEvent(kind, detail) { void api?.previewEvent(kind, detail).catch(() => {}); },
  async addAttachments(files) {
    const key = composerKey(get());
    const accepted = files.filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
    if (accepted.length === 0) { if (files.length) get().showToast("Only PNG, JPEG, GIF and WebP images can be attached."); return; }
    const read = (f: File) => new Promise<Attachment>((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(r.error);
      r.onload = () => resolve({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: f.name || "image", mediaType: f.type, data: String(r.result).split(",")[1] ?? "", size: f.size });
      r.readAsDataURL(f);
    });
    const out: Attachment[] = [];
    for (const f of accepted) {
      if (f.size > 5 * 1024 * 1024) { get().showToast(`${f.name || "Image"} is larger than 5 MB.`); continue; }
      try { out.push(await read(f)); } catch { get().showToast(`Could not read ${f.name || "image"}.`); }
    }
    if (key !== composerKey(get())) {
      get().showToast("The conversation changed. Attach the image again in the conversation you intended.");
      return;
    }
    if (out.length) set(patchComposer(get(), key, { attachments: [...composer(get()).attachments, ...out].slice(0, 6) }));
  },
  removeAttachment(id) { set(patchComposer(get(), composerKey(get()), { attachments: composer(get()).attachments.filter((a) => a.id !== id) })); },
  async setPublishCommand(command, key) {
    const siteId = get().currentSiteId;
    if (!siteId) return false;
    try {
      const site = await api.siteSetPublish(siteId, command, key);
      set({ sites: get().sites.map((s) => (s.id === siteId ? site : s)) });
      await get().refreshGit(siteId);
      set({ publish: { ...get().publish, revision: get().git[siteId]?.revision } });
      return true;
    } catch { get().showToast("Couldn’t save the publishing settings. Check the folder and try again."); return false; }
  },
  async refreshAudit() {
    const id = get().currentSiteId;
    if (!id) return;
    const seq = ++auditSeq;
    const audit = await api.auditAgentReadiness(id).catch(() => null);
    if (seq === auditSeq && get().currentSiteId === id) set({ audit, auditError: !audit });
  },
  setAnnotating(on) { set({ annotating: on, picking: false }); },
  addNote(note) { set({ annotations: [...get().annotations, note] }); },
  updateNote(id, status) {
    const notes = get().annotations;
    set({ annotations: status === "delete" ? notes.filter((a) => a.id !== id) : notes.map((a) => a.id === id ? { ...a, status } : a) });
  },
  recordView(device) { set({ viewed: { ...get().viewed, [device]: true } }); },
  setPicking(on) { set({ picking: on, ...(on && { annotating: false }) }); },
  // A picked element lands in the composer, so a minimised panel comes back for it.
  setSelection(sel) { set({ ...patchComposer(get(), composerKey(get()), { selection: sel }), picking: false, ...(sel ? { panelMin: false } : {}) }); },
  setPreviewPath(path) {
    const previewPath = path.startsWith("/") ? path : "/" + path;
    if (previewPath !== get().previewPath) set({ previewPath, viewed: {} });
  },
  setPreviewInfo(path, title) { get().setPreviewPath(path); set({ previewTitle: title }); },
  setDevice(d) { set({ device: d }); },
  // Entering full-width mode always shows the panel: a minimised one is easy to miss.
  setPreviewFull(on) { set({ previewFull: on, ...(on ? { panelMin: false } : {}) }); },
  setPanelMin(on) { set({ panelMin: on }); },
  setPanelPos(pos) { if (pos !== get().panelPos) set({ panelPos: pos }); },
  reloadPreview() { set({ previewNonce: get().previewNonce + 1 }); },
  async revealSite(siteId) {
    const site = get().sites.find((s) => s.id === siteId);
    if (site) await api.revealPath(site.path).catch((e) => get().showToast(String(e)));
  },
  async openSiteInEditor(siteId) {
    try {
      const which = await api.siteOpenEditor(siteId);
      if (which === "finder") get().showToast("No code editor found on your PATH (code, cursor, zed); opened the folder instead.");
    } catch (e) { get().showToast(String(e)); }
  },
  async renameSite(siteId, name) {
    try {
      const site = await api.siteRename(siteId, name);
      set({ sites: get().sites.map((s) => (s.id === siteId ? site : s)) });
    } catch (e) { get().showToast(String(e)); }
  },
  async openRules() {
    const siteId = get().currentSiteId;
    if (!siteId) return;
    const request = { open: true, loading: true, saving: false, text: "", error: null };
    set({ rules: request });
    try {
      const text = await api.siteReadText(siteId, "CLAUDE.md");
      if (get().rules !== request || get().currentSiteId !== siteId) return;
      set({ rules: { ...request, loading: false, text }, memoryActive: readMemory(text).some(Boolean) });
    } catch (e) {
      if (get().rules === request) set({ rules: { ...request, loading: false, readFailed: true, error: String(e) } });
    }
  },
  closeRules() { set({ rules: { ...get().rules, open: false } }); },
  async saveRules(text) {
    const siteId = get().currentSiteId;
    if (!siteId) return;
    set({ rules: { ...get().rules, saving: true, error: null } });
    try {
      if (await api.siteReadText(siteId, "CLAUDE.md") !== get().rules.text) throw Error("Site memory changed outside Supasito. Copy your edits and reopen it to review the latest version.");
      await api.siteWriteText(siteId, "CLAUDE.md", text);
      set({ rules: { ...get().rules, open: false, saving: false, text }, memoryActive: readMemory(text).some(Boolean) });
      get().showToast("Site memory saved in CLAUDE.md.");
      void get().refreshGit(siteId);
    } catch (e) { set({ rules: { ...get().rules, saving: false, error: String(e) } }); }
  },
  async setSessionMode(mode) {
    const id = get().currentSessionId;
    if (!id || id === DRAFT) return;
    const cur = get().transcripts[id];
    if (!get().running[id]) { get().showToast("Start the session first; the mode for new sessions is in Settings."); return; }
    try {
      await api.agentSetMode(id, mode);
      if (cur) { cur.mode = mode; set({ transcripts: bump(get().transcripts, id) }); }
    } catch (e) { get().showToast(String(e)); }
  },
  async setSessionModel(model) {
    // A model on the other agent cannot take over the running process (the history lives in the other CLI's store),
    // so the conversation continues in a new session on that agent, with what was said so far handed over. The
    // transcript stays where it is: the draft inherits the items under a divider, and the first send starts the new
    // tail, which the backend links to this one (PLAN §8d.2).
    const id = get().currentSessionId;
    if (composer(get()).sending) { get().showToast("Wait for your message to send before changing assistants."); return; }
    const cur = id ? get().transcripts[id] : null;
    const target = model ? backendOf(isCodexModel(model) ? "codex:" : "") : null;
    const continues = id === DRAFT ? cur?.overrides.continues : null;
    if (id === DRAFT && cur && continues) {
      if (!target || target === backendOf(continues)) {
        // back to the agent the conversation was on: the continuation is off, and the model is a plain change there
        const transcripts = { ...get().transcripts };
        delete transcripts[DRAFT];
        if (get().currentSiteId) draftSessions.delete(get().currentSiteId!);
        set({ transcripts, currentSessionId: continues });
        const siteId = get().currentSiteId;
        if (siteId) void api.siteSetLastSession(siteId, continues);
        await changeKnob(get, set, { model: model || null }, model ? (sid) => api.agentSetModel(sid, model) : null);
        return;
      }
      // still the other agent, another of its models: the divider follows
      cur.overrides = { ...cur.overrides, model };
      cur.model = model;
      cur.items = cur.items.map((it) => (it.kind === "handoff" && it.id === "h-draft" ? { ...it, model } : it));
      set({ transcripts: bump(get().transcripts, DRAFT) });
      return;
    }
    if (id && id !== DRAFT && cur && model && target && target !== backendOf(id)) {
      if (cur.busy) { get().showToast(`Wait for ${agentName(id)} to finish this turn, then change it.`); return; }
      const siteId = get().currentSiteId;
      if (!siteId) return;
      const pending = get().composers[scope(siteId, DRAFT)];
      if (pending && (pending.sending || pending.text || pending.selection || pending.attachments.length)) {
        get().showToast("Finish your new conversation draft before switching assistants.");
        return;
      }
      const handoff = handoffText(cur.items);
      get().newSession();
      const draft = get().transcripts[DRAFT] ?? emptySession();
      draft.overrides = { ...cur.overrides, model, handoff: handoff || null, continues: id };
      draft.model = model;
      draft.backend = target;
      draft.items = [...cur.items, handoffItem(backendOf(id), target, model, "h-draft")];
      set({ transcripts: { ...get().transcripts, [DRAFT]: draft } });
      return;
    }
    await changeKnob(get, set, { model: model || null }, model ? (sid) => api.agentSetModel(sid, model) : null);
  },
  async setSessionEffort(effort) {
    await changeKnob(get, set, { effort: effort || null }, effort ? (id) => api.agentApplySettings(id, { effortLevel: effort }) : null);
  },
  async setSessionFast(on) {
    await changeKnob(get, set, { fastMode: on }, (id) => api.agentApplySettings(id, { fastMode: on }));
  },
  setPreviewRect(r) { set({ previewRect: r }); },
  async capturePreview() {
    const st = get();
    const gen = selectGen;
    const rect = st.previewRect;
    const dev = st.currentSiteId ? st.dev[st.currentSiteId] : null;
    if (!rect || dev?.status !== "ready") { get().showToast("The preview must be showing before it can be captured."); return; }
    // The floating conversation would be in the picture: hide it and let two frames paint before the shot.
    const floating = st.previewFull;
    if (floating) { set({ capturing: true }); await paints(2); }
    try {
      if (gen !== selectGen || composerKey(st) !== composerKey(get())) return;
      const shot = await api.previewCapture(rect, window.devicePixelRatio || 1);
      const a: Attachment = { id: `${Date.now()}-shot`, name: `preview${st.previewPath === "/" ? "" : st.previewPath.replace(/\//g, "-")}.png`, mediaType: shot.mediaType, data: shot.data, size: shot.bytes };
      if (gen === selectGen && composerKey(st) === composerKey(get())) set(patchComposer(get(), composerKey(st), { attachments: [...composer(get()).attachments.filter((x) => !x.name.startsWith("preview")), a].slice(0, 6) }));
    } catch (e) { get().showToast(String(e)); }
    finally { if (floating) set({ capturing: false }); }
  },
  async recheckTools() {
    try {
      const tools = await api.toolchainCheck();
      set({ tools, claude: tools.claude });
      void get().refreshModels(true);
    } catch (e) { get().showToast(String(e)); }
  },
  async refreshModels(refresh) {
    try {
      const catalogue = await api.modelsList(get().currentSiteId, refresh);
      const models = mergeModels(catalogue);
      setModels(models);
      set({ catalogue, models });
    } catch (e) { console.warn("model catalogue:", e); }
  },
  async openInBrowser() {
    const st = get();
    const d = st.currentSiteId ? st.dev[st.currentSiteId] : null;
    if (d?.url && d.url !== "mock:") await api.openExternal(d.url + st.previewPath);
  },

  openPublish() {
    const siteId = get().currentSiteId;
    if (!siteId || get().publish.running) return;
    if (siteBusy(get(), siteId)) { get().showToast("Wait for the assistant to finish editing before publishing."); return; }
    set({ audit: null, auditError: false });
    void get().refreshAudit();
    void get().refreshGit(siteId);
    set({ publish: { siteId, revision: get().git[siteId]?.revision, open: true, running: false, log: [], url: null, error: null, cancelled: false, target: "preview", step: "", done: false, behind: false } });
  },
  async runPublish(target, opts) {
    const st = get();
    const siteId = st.currentSiteId;
    if (!siteId || st.publish.siteId !== siteId || !st.publish.open || st.publish.running || siteBusy(st, siteId)) return;
    const site = st.sites.find((s) => s.id === siteId);
    const cmd = target === "preview" ? site?.preview : site?.publish;
    const reviewed = st.git[siteId];
    if (!cmd || !reviewed) return;
    if (st.publish.revision !== undefined && st.publish.revision !== reviewed.revision) {
      set({ publish: { ...st.publish, step: "check", error: "Your website changed. Review the latest version before publishing." } });
      return;
    }
    const pushCmd = /^\s*git\s+push\b/.test(cmd);
    let revision = reviewed.revision;
    set({ publish: { siteId, open: true, running: true, log: [], url: null, error: null, cancelled: false, target, step: "check", done: false, behind: false } });
    const update = (patch: Partial<PublishState>) => set({ publish: { ...get().publish, ...patch } });
    const push = (line: string) => update({ log: [...get().publish.log, line] });
    const stopped = () => {
      if (!get().publish.cancelled) return false;
      update({ running: false });
      return true;
    };
    try {
      if (reviewed.remote) {
        push("Checking GitHub for newer changes…");
        const r = await api.siteSync(siteId, true);
        set({ sync: { ...get().sync, [siteId]: r } });
        if (stopped()) return;
        if (r.state === "updated") {
          set({ viewed: {} });
          await get().redetectSite(siteId);
          void get().refreshAudit();
          throw Error("Your website changed since you reviewed it. Review the latest version before publishing.");
        }
        if (r.state === "failed") throw Error("Couldn’t check GitHub for newer changes. Check your connection and try again.");
        if (r.state === "behind") {
          update({ running: false, behind: true, error: "GitHub has newer changes. Bring them in and review the result before publishing." });
          return;
        }
      }
      const latest = await api.siteGitStatus(siteId);
      if (stopped()) return;
      if (latest.revision !== revision || siteBusy(get(), siteId)) throw Error("Your website changed. Review the latest version before publishing.");
      if (pushCmd && latest.changed && !opts.commit) throw Error("Save a backup first so the published version includes your changes.");
      if (opts.commit && latest.changed) {
        update({ step: "commit" });
        push("Saving a local backup…");
        const g = await api.siteGitCommit(siteId, opts.message.trim() || "Update site", revision);
        set({ git: { ...get().git, [siteId]: g }, undo: { ...get().undo, [siteId]: undefined } });
        revision = g.revision;
        if (stopped()) return;
        if (g.changed) throw Error("More files changed while saving. Review your site again.");
      }
      if (target === "production" && opts.push && !pushCmd) {
        update({ step: "push" });
        push("Syncing backup to GitHub…");
        push(await api.siteGitPush(siteId, target, revision));
        if (stopped()) return;
      }
      update({ step: pushCmd ? "push" : "deploy" });
      const r = await api.publishRun(siteId, target, revision);
      if (stopped()) return;
      update({ running: false, done: r.ok, url: r.ok && !pushCmd ? r.url ?? null : null,
        error: r.ok ? null : publishFailure(cmd, [...get().publish.log, ...(r.log ?? [])]) });
    } catch (e) {
      if (!stopped()) {
        const detail = e instanceof Error ? e.message : String(e);
        const friendly = /^(Your website|Couldn’t|Choose |Save a backup|More files|Git already|Git doesn)/.test(detail);
        if (!friendly) push(detail);
        update({ running: false, done: false, url: null, error: friendly ? detail : publishFailure(cmd, [detail]) });
      }
    } finally { void get().refreshGit(siteId); }
  },
  async cancelPublish() {
    const siteId = get().publish.siteId;
    if (!siteId || !get().publish.running) return;
    set({ publish: { ...get().publish, cancelled: true } });
    // commit/push finish on their own and the flow stops before deploying; a running deploy is killed
    if (get().publish.step === "deploy") {
      try { await api.publishCancel(siteId); } catch (e) { get().showToast(String(e)); }
    }
  },
  async openDiff(files) {
    const siteId = get().currentSiteId;
    if (!siteId || files.length === 0) return;
    set({ diff: { open: true, loading: true, files, text: "", error: null } });
    try {
      const text = await api.siteGitDiff(siteId, files);
      set({ diff: { ...get().diff, loading: false, text } });
    } catch (e) {
      set({ diff: { ...get().diff, loading: false, error: String(e) } });
    }
  },
  closeDiff() { set({ diff: { ...get().diff, open: false } }); },
  syncBadge() {
    let pending = 0;
    for (const t of Object.values(get().transcripts)) for (const it of t.items) if (it.kind === "permission" && it.status === "pending") pending++;
    void api?.setBadge(pending).catch(() => {});
  },
  setPublishOpen(open) { set({ publish: { ...get().publish, open } }); },
  setSettingsOpen(open) {
    set({ settingsOpen: open });
    if (open && modelsStale(get().catalogue)) void get().refreshModels(true);
  },
  async saveSettings(patch) {
    await api.settingsSet(patch);
    const [settings, tools] = await Promise.all([api.settingsGet(), api.toolchainCheck()]);
    set({ settings, tools, claude: tools.claude });
  },
  async setHidden(keys) {
    // Hiding the log button closes the log too, or there would be no way to close it.
    set({ settings: { ...get().settings, hidden: keys }, ...(keys.includes("devLog") ? { devLogOpen: false } : {}) });
    try { await api.settingsSet({ hidden: keys }); } catch (e) { get().showToast(String(e)); }
  },
  showToast(t) { set({ toast: t }); if (t) setTimeout(() => { if (get().toast === t) set({ toast: null }); }, 5000); },
  async checkUpdate(manual) {
    if (get().updateBusy) return;
    set({ updateBusy: "checking" });
    try {
      const found = await api.updateCheck();
      set({ update: found });
      if (manual && !found) get().showToast(`Supasito ${get().version || "is"} is the newest version.`);
    } catch (e) {
      if (manual) get().showToast(`Could not check for updates: ${e}`);
    } finally {
      set({ updateBusy: null });
    }
  },
  async installUpdate() {
    if (get().updateBusy) return;
    set({ updateBusy: "installing", updateProgress: 0 });
    try {
      // On success the app restarts into the new version and this never resolves.
      await api.updateInstall();
      set({ updateBusy: null, updateProgress: null });
    } catch (e) {
      set({ updateBusy: null, updateProgress: null });
      get().showToast(`Could not install the update: ${e}`);
    }
  },
  async dismissUpdate() {
    const v = get().update?.version;
    set({ update: null });
    if (v) await api.updateDismiss(v).catch(() => {});
  },
}));

// Serialize quick successive edits so an older write cannot resurrect a deleted note.
let noteWrite = Promise.resolve();
useStore.subscribe((state, previous) => {
  if (!previous.ready || state.annotations === previous.annotations) return;
  const notes = state.annotations;
  noteWrite = noteWrite.then(() => api.saveReviewNotes(notes)).catch(() => {
    state.showToast("Couldn’t save the review notes. They’re still available in this window.");
  });
});

const NO_SESSIONS: SessionInfo[] = [];
const NO_LINES: string[] = [];
export const useSessionsOfCurrentSite = () => useStore((s) => (s.currentSiteId ? s.sessions[s.currentSiteId] ?? NO_SESSIONS : NO_SESSIONS));
export const useDevLogOfCurrentSite = () => useStore((s) => (s.currentSiteId ? s.devLogs[s.currentSiteId] ?? NO_LINES : NO_LINES));
export const useSite = () => useStore((s) => s.sites.find((x) => x.id === s.currentSiteId) ?? null);
export const useSession = () => useStore((s) => (s.currentSessionId ? s.transcripts[s.currentSessionId] ?? null : null));
export const useDev = () => useStore((s) => (s.currentSiteId ? s.dev[s.currentSiteId] ?? null : null));
