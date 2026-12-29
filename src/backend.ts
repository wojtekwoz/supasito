import type { Annotation } from "./annotations";
import { auditAgentReadiness, type Audit, type ReadinessSources } from "./agentReady";
import type {
  Attachment, Catalogue, DeviceCode, DevInfo, EventName, GitStatus, EnvNeeds, PublishResult, PublishTarget, RepoInfo, RepoLookup, RestoreReport, SyncStatus, Selection, SessionInfo, SessionOverrides, Settings, Site, Toolchain, UpdateInfo,
} from "./types";

export type Unlisten = () => void;

/** The browser simulates these changes on turn completion. Both native agents receive the prompt itself. */
export type ReviewTask = { noteIds?: string[]; readiness?: boolean; checkViews?: boolean };

export interface Backend {
  reviewNotes(): Promise<Annotation[]>;
  saveReviewNotes(notes: Annotation[]): Promise<void>;
  auditAgentReadiness(siteId: string): Promise<Audit>;
  settingsGet(): Promise<Settings>;
  settingsSet(patch: Settings): Promise<void>;
  toolchainCheck(): Promise<Toolchain>;
  /** The model catalogue from the app state; `refresh` also asks Codex for its list (through the site's app-server) when it is installed. */
  modelsList(siteId: string | null, refresh: boolean): Promise<Catalogue>;
  sitesList(): Promise<Site[]>;
  sitePickFolder(title?: string): Promise<string | null>;
  /** A pasted link (PLAN §8e): GitHub's card, whether you already have it, and where a clone would go in `parent`. Null when it is not a link. */
  siteRepoLookup(input: string, parent: string | null): Promise<RepoLookup | null>;
  /** GitHub's description, language and size for a pasted link; null for a private repository, another host, or no answer. */
  siteRepoInfo(input: string): Promise<RepoInfo | null>;
  /** Clone into `parent`, install packages and add the site; progress arrives as `clone://progress`. Rejects with a `CloneError`. */
  siteClone(input: string, parent: string, fresh?: boolean): Promise<Site>;
  /** Fetch and compare with the upstream; `apply` fast-forwards when nothing of the user's is in the way (PLAN §8e.11). */
  siteSync(siteId: string, apply: boolean): Promise<SyncStatus>;
  /** The secrets an example env file lists that this Mac doesn't have; null when nothing is missing. */
  siteEnvNeeds(siteId: string): Promise<EnvNeeds | null>;
  /** Write values straight into the site's env file; resolves with the re-detected site. */
  siteEnvSave(siteId: string, file: string, values: [string, string][]): Promise<Site>;
  /** The folder New site will create for `name` in `parent` (with `-2` when taken); null for an empty name. */
  siteNewDest(parent: string, name: string): Promise<string | null>;
  /** "Use them" (true) trusts the folder so Claude Code applies the project's own settings; false remembers the no. */
  siteClaudeTrust(siteId: string, accept: boolean): Promise<Site>;
  siteCloneCancel(): Promise<void>;
  /** GitHub's device flow: a code to enter on github.com; `githubSignInWait` resolves with the account name once approved. */
  githubSignInStart(): Promise<DeviceCode>;
  githubSignInWait(): Promise<string>;
  githubSignInCancel(): Promise<void>;
  siteAdd(path: string): Promise<Site>;
  siteRemove(siteId: string): Promise<void>;
  siteRefresh(siteId: string): Promise<Site>;
  siteInstall(siteId: string): Promise<Site>;
  siteGitStatus(siteId: string): Promise<GitStatus>;
  siteGitInit(siteId: string): Promise<void>;
  siteFinishTurn(siteId: string, token: string, files: string[], created: string[]): Promise<void>;
  siteUndoFiles(siteId: string, token: string): Promise<RestoreReport>;
  previewEvent(kind: string, detail: string): Promise<void>;
  siteSetLastSession(siteId: string, sessionId: string | null): Promise<void>;
  siteFavorite(siteId: string, on: boolean): Promise<Site>;
  siteOpened(siteId: string): Promise<void>;
  siteNew(parent: string, name: string): Promise<Site>;
  devStart(siteId: string): Promise<DevInfo>;
  devStop(siteId: string): Promise<void>;
  devStatus(siteId: string): Promise<DevInfo | null>;
  devLog(siteId: string): Promise<string[]>;
  /** Stop whatever holds the port the site's dev command needs; resolves to a one-line report. */
  devFreePort(siteId: string): Promise<string>;
  publishRun(siteId: string, target: PublishTarget, revision: string): Promise<PublishResult>;
  siteGitCommit(siteId: string, message: string, revision: string): Promise<GitStatus>;
  siteGitPush(siteId: string, target: PublishTarget, revision: string): Promise<string>;
  siteGitDiff(siteId: string, files: string[]): Promise<string>;
  setBadge(count: number): Promise<void>;
  previewCapture(rect: { x: number; y: number; w: number; h: number }, scale: number): Promise<{ mediaType: string; data: string; bytes: number }>;
  siteOpenEditor(siteId: string): Promise<string>;
  siteReadText(siteId: string, rel: string): Promise<string>;
  siteWriteText(siteId: string, rel: string, content: string): Promise<void>;
  siteRename(siteId: string, name: string): Promise<Site>;
  agentSetMode(sessionId: string, mode: string): Promise<void>;
  requestAttention(): Promise<void>;
  publishCancel(siteId: string): Promise<void>;
  agentStart(siteId: string, resume: string | null, overrides?: SessionOverrides | null): Promise<string>;
  /** Mid-session control requests (Claude Code 2.1.257: `set_model`, `apply_flag_settings`). Both resolve with the request id; a rejection arrives later as `agent://control_error`. */
  agentSetModel(sessionId: string, model: string): Promise<string>;
  agentApplySettings(sessionId: string, settings: Record<string, unknown>): Promise<string>;
  agentSend(siteId: string, token: string | null, sessionId: string, text: string, selection: Selection | null, images: Attachment[], review?: ReviewTask): Promise<void>;
  siteSetPublish(siteId: string, command: string, key: "publish" | "preview"): Promise<Site>;
  agentRespond(sessionId: string, requestId: string, response: unknown): Promise<void>;
  agentInterrupt(sessionId: string): Promise<void>;
  agentStop(sessionId: string): Promise<void>;
  agentRunning(): Promise<{ sessionId: string; siteId: string }[]>;
  /** Ask the endpoints whether a newer Supasito exists; null means this is the newest. */
  updateCheck(): Promise<UpdateInfo | null>;
  /** Download what the last check found, verify it and restart into it. Never returns on success. */
  updateInstall(): Promise<void>;
  /** "Not now" for this version: no banner until a later one appears. */
  updateDismiss(version: string): Promise<void>;
  appVersion(): Promise<string>;
  sessionsList(siteId: string): Promise<SessionInfo[]>;
  sessionTranscript(siteId: string, sessionId: string): Promise<unknown[]>;
  openExternal(url: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  on(event: EventName, handler: (payload: any) => void): Promise<Unlisten>;
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Native sheets give consequential actions a specific button label on macOS. */
export async function confirmAction(title: string, message: string, okLabel: string) {
  if (!isTauri) return window.confirm(title + "\n\n" + message);
  const { confirm } = await import("@tauri-apps/plugin-dialog");
  return confirm(message, { title, okLabel, cancelLabel: "Cancel" });
}

async function tauriBackend(): Promise<Backend> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const { openUrl, revealItemInDir } = await import("@tauri-apps/plugin-opener");
  return {
    reviewNotes: () => invoke("review_notes"),
    saveReviewNotes: (notes) => invoke("save_review_notes", { notes }),
    auditAgentReadiness: async (siteId) => auditAgentReadiness(await invoke<ReadinessSources>("site_readiness_sources", { siteId })),
    settingsGet: () => invoke("settings_get"),
    settingsSet: (patch) => invoke("settings_set", { patch }),
    toolchainCheck: () => invoke("toolchain_check"),
    modelsList: (siteId, refresh) => invoke("models_list", { siteId, refresh }),
    sitesList: () => invoke("sites_list"),
    sitePickFolder: (title) => invoke("site_pick_folder", { title: title ?? null }),
    siteRepoLookup: (input, parent) => invoke("site_repo_lookup", { input, parent }),
    siteRepoInfo: (input) => invoke("site_repo_info", { input }),
    siteClone: (input, parent, fresh) => invoke("site_clone", { input, parent, fresh: fresh ?? false }),
    siteSync: (siteId, apply) => invoke("site_sync", { siteId, apply }),
    siteEnvNeeds: (siteId) => invoke("site_env_needs", { siteId }),
    siteEnvSave: (siteId, file, values) => invoke("site_env_save", { siteId, file, values }),
    siteNewDest: (parent, name) => invoke("site_new_dest", { parent, name }),
    siteClaudeTrust: (siteId, accept) => invoke("site_claude_trust", { siteId, accept }),
    siteCloneCancel: () => invoke("site_clone_cancel"),
    githubSignInStart: () => invoke("github_sign_in_start"),
    githubSignInWait: () => invoke("github_sign_in_wait"),
    githubSignInCancel: () => invoke("github_sign_in_cancel"),
    siteAdd: (path) => invoke("site_add", { path }),
    siteRemove: (siteId) => invoke("site_remove", { siteId }),
    siteRefresh: (siteId) => invoke("site_refresh", { siteId }),
    siteInstall: (siteId) => invoke("site_install", { siteId }),
    siteGitStatus: (siteId) => invoke("site_git_status", { siteId }),
    siteGitInit: (siteId) => invoke("site_git_init", { siteId }),
    siteFinishTurn: (siteId, token, files, created) => invoke("site_finish_turn", { siteId, token, files, created }),
    siteUndoFiles: (siteId, token) => invoke("site_undo_files", { siteId, token }),
    previewEvent: (kind, detail) => invoke("preview_event", { kind, detail }),
    siteSetLastSession: (siteId, sessionId) => invoke("site_set_last_session", { siteId, sessionId }),
    siteFavorite: (siteId, on) => invoke("site_favorite", { siteId, on }),
    siteOpened: (siteId) => invoke("site_opened", { siteId }),
    siteNew: (parent, name) => invoke("site_new", { parent, name }),
    devStart: (siteId) => invoke("dev_start", { siteId }),
    devStop: (siteId) => invoke("dev_stop", { siteId }),
    devStatus: (siteId) => invoke("dev_status", { siteId }),
    devLog: (siteId) => invoke("dev_log", { siteId }),
    devFreePort: (siteId) => invoke("dev_free_port", { siteId }),
    publishRun: (siteId, target, revision) => invoke("publish_run", { siteId, target, revision }),
    siteGitCommit: (siteId, message, revision) => invoke("site_git_commit", { siteId, message, revision }),
    siteGitPush: (siteId, target, revision) => invoke("site_git_push", { siteId, target, revision }),
    siteGitDiff: (siteId, files) => invoke("site_git_diff", { siteId, files }),
    setBadge: (count) => invoke("set_badge", { count }),
    previewCapture: (rect, scale) => invoke("preview_capture", { x: rect.x, y: rect.y, w: rect.w, h: rect.h, scale }),
    siteOpenEditor: (siteId) => invoke("site_open_editor", { siteId }),
    siteReadText: (siteId, rel) => invoke("site_read_text", { siteId, rel }),
    siteWriteText: (siteId, rel, content) => invoke("site_write_text", { siteId, rel, content }),
    siteRename: (siteId, name) => invoke("site_rename", { siteId, name }),
    agentSetMode: (sessionId, mode) => invoke("agent_set_mode", { sessionId, mode }),
    requestAttention: () => invoke("request_attention"),
    publishCancel: (siteId) => invoke("publish_cancel", { siteId }),
    agentStart: (siteId, resume, overrides) => invoke("agent_start", { siteId, resume, overrides: overrides ?? null }),
    agentSetModel: (sessionId, model) => invoke("agent_set_model", { sessionId, model }),
    agentApplySettings: (sessionId, settings) => invoke("agent_apply_settings", { sessionId, settings }),
    agentSend: (siteId, token, sessionId, text, selection, images) => invoke("agent_send", { siteId, token, sessionId, text, selection, images: images.map((i) => ({ mediaType: i.mediaType, data: i.data })) }),
    siteSetPublish: (siteId, command, key) => invoke("site_set_publish", { siteId, command, key }),
    agentRespond: (sessionId, requestId, response) => invoke("agent_respond", { sessionId, requestId, response }),
    agentInterrupt: (sessionId) => invoke("agent_interrupt", { sessionId }),
    agentStop: (sessionId) => invoke("agent_stop", { sessionId }),
    agentRunning: () => invoke("agent_running"),
    updateCheck: () => invoke("update_check"),
    updateInstall: () => invoke("update_install"),
    updateDismiss: (version) => invoke("update_dismiss", { version }),
    appVersion: () => invoke("app_version"),
    sessionsList: (siteId) => invoke("sessions_list", { siteId }),
    sessionTranscript: (siteId, sessionId) => invoke("session_transcript", { siteId, sessionId }),
    openExternal: (url) => openUrl(url),
    revealPath: (path) => revealItemInDir(path),
    on: async (event, handler) => listen(event, (e) => handler(e.payload)),
  };
}

/** Open a link in the user's browser. A plain `<a target="_blank">` opens nothing in the Tauri
 *  webview, so every external link in the UI has to come through here. */
export async function openExternal(url: string): Promise<void> {
  (await backend()).openExternal(url);
}

let backendPromise: Promise<Backend> | null = null;
export function backend(): Promise<Backend> {
  if (!backendPromise) {
    backendPromise = isTauri ? tauriBackend() : import("./mock").then((m) => m.mockBackend());
  }
  return backendPromise;
}
