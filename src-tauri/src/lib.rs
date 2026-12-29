mod agent;
mod capture;
mod clone;
mod devserver;
mod models;
mod readiness;
mod remote;
mod sites;
#[cfg(debug_assertions)]
mod smoke;
mod state;
mod toolchain;
mod updates;
mod undo;

use serde_json::{json, Value};
use state::AppState;
use tauri::{AppHandle, Emitter, Manager, State};

const PICKER_JS: &str = include_str!("picker.js");

// ---------- settings / environment ----------

#[tauri::command]
fn settings_get(state: State<'_, AppState>) -> Value {
    let p = state.persisted.lock().unwrap().clone();
    json!({
        "claudePath": p.claude_path,
        "model": p.model,
        "permissionMode": p.permission_mode,
        "effort": p.effort,
        "fastMode": p.fast_mode,
        "hidden": p.hidden,
        "updatesEnabled": p.updates_enabled,
        "sitesFolder": p.sites_folder,
        "defaultSitesFolder": dirs::home_dir().map(|h| h.join("Sites").to_string_lossy().to_string()),
    })
}

#[tauri::command]
fn settings_set(state: State<'_, AppState>, patch: Value) -> Result<(), String> {
    {
        let mut p = state.persisted.lock().unwrap();
        if let Some(v) = patch.get("claudePath") { p.claude_path = v.as_str().map(|s| s.to_string()).filter(|s| !s.is_empty()); }
        if let Some(v) = patch.get("model") { p.model = v.as_str().map(|s| s.to_string()).filter(|s| !s.is_empty()); }
        if let Some(v) = patch.get("permissionMode") { p.permission_mode = v.as_str().map(|s| s.to_string()).filter(|s| !s.is_empty()); }
        // Claude's five plus Codex's `ultra`; claude.rs drops an effort its CLI does not take (`ultra` on a Claude session)
        if let Some(v) = patch.get("effort") { p.effort = v.as_str().map(|s| s.to_string()).filter(|s| agent::claude::EFFORTS.contains(&s.as_str()) || s == "ultra"); }
        if let Some(v) = patch.get("fastMode") { p.fast_mode = v.as_bool().unwrap_or(false); }
        if let Some(v) = patch.get("sitesFolder") { p.sites_folder = v.as_str().map(|s| s.to_string()).filter(|s| !s.is_empty()); }
        if let Some(v) = patch.get("updatesEnabled") { p.updates_enabled = v.as_bool().unwrap_or(true); }
        if let Some(v) = patch.get("hidden") { p.hidden = v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(); }
    }
    state.save()
}

/// The model catalogue (models.rs). `refresh` asks Codex for its list when it is installed, through the given
/// site's app-server (or a short-lived one when there is no site yet); the served half refreshes with the
/// update check. Always answers with what the cache holds, so a failed fetch leaves the picker as it was.
#[tauri::command]
async fn models_list(app: AppHandle, state: State<'_, AppState>, site_id: Option<String>, refresh: bool) -> Result<models::Catalogue, String> {
    if refresh {
        if let Some(codex_path) = agent::codex::locate(None, &state.path()).await {
            let site = site_id.as_deref().and_then(|id| state.site(id).ok());
            let (sid, cwd) = match site {
                Some(s) => (s.id.clone(), s.path.clone()),
                None => ("models".to_string(), dirs::home_dir().map(|h| h.to_string_lossy().to_string()).unwrap_or_else(|| "/".into())),
            };
            match state.codex.models(&app, &sid, &cwd, &codex_path, &state.path()).await {
                Ok(reply) => {
                    let rows = models::from_codex_list(&reply);
                    if !rows.is_empty() {
                        {
                            let mut p = state.persisted.lock().unwrap();
                            p.models.codex = rows;
                            p.models.codex_at = models::now_ms();
                        }
                        state.save()?;
                    }
                }
                Err(e) => eprintln!("codex model/list failed: {e}"),
            }
        }
    }
    Ok(state.persisted.lock().unwrap().models.clone())
}

/// What this Mac has (Node, package manager, git, Claude Code and its login), for the checklist.
/// The PATH is read from the login shell again first: "install Node, then click Check again" has to
/// work while Supasito stays open, and a version manager's folder is not on the PATH we started with.
#[tauri::command]
async fn toolchain_check(state: State<'_, AppState>) -> Result<toolchain::Toolchain, String> {
    let configured = state.persisted.lock().unwrap().claude_path.clone();
    let path = tokio::task::spawn_blocking(state::login_shell_path).await.map_err(|e| e.to_string())?;
    state.set_path(path.clone());
    Ok(toolchain::check(configured.as_deref(), &path).await)
}

// ---------- sites ----------

#[tauri::command]
fn sites_list(state: State<'_, AppState>) -> Vec<sites::Site> {
    state.persisted.lock().unwrap().sites.clone()
}

#[tauri::command]
async fn site_pick_folder(app: AppHandle, title: Option<String>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().set_title(title.as_deref().unwrap_or("Open a site folder")).pick_folder(move |p| {
        let _ = tx.send(p);
    });
    let picked = rx.await.map_err(|e| e.to_string())?;
    match picked {
        Some(fp) => Ok(Some(fp.into_path().map_err(|e| e.to_string())?.to_string_lossy().to_string())),
        None => Ok(None),
    }
}

#[tauri::command]
fn site_add(state: State<'_, AppState>, path: String) -> Result<sites::Site, String> {
    let mut site = sites::Site::from_path(&path)?;
    if site.claude_extras.is_some() { site.claude_trust = Some("ask".into()); } else { sites::mark_trusted(&site.path); }
    let site = state.persisted.lock().unwrap().remember_site(site);
    state.save()?;
    Ok(site)
}

#[tauri::command]
fn site_remove(state: State<'_, AppState>, site_id: String) -> Result<(), String> {
    state.persisted.lock().unwrap().remove_site(&site_id);
    state.save()
}

#[tauri::command]
fn site_refresh(state: State<'_, AppState>, site_id: String) -> Result<sites::Site, String> {
    let mut p = state.persisted.lock().unwrap();
    let site = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
    site.refresh()?;
    let out = site.clone();
    drop(p);
    state.save()?;
    Ok(out)
}

#[tauri::command]
async fn site_install(app: AppHandle, state: State<'_, AppState>, site_id: String) -> Result<sites::Site, String> {
    let site = state.site(&site_id)?;
    sites::run_install(app, &site, &state.path()).await?;
    let mut p = state.persisted.lock().unwrap();
    let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
    s.refresh()?;
    let out = s.clone();
    drop(p);
    state.save()?;
    Ok(out)
}

#[tauri::command]
async fn site_git_status(state: State<'_, AppState>, site_id: String) -> Result<sites::GitStatus, String> {
    let site = state.site(&site_id)?;
    let env = state.path();
    tauri::async_runtime::spawn_blocking(move || sites::git_status(&site.path, &env)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn site_finish_turn(state: State<'_, AppState>, site_id: String, token: String, files: Vec<String>, created: Vec<String>) -> Result<(), String> {
    let mut turns = state.turns.lock().unwrap();
    let turn = turns.get_mut(&site_id).filter(|t| t.token == token).ok_or("No matching snapshot")?;
    turn.finish(&files, &created, &state.path())
}

#[tauri::command]
fn site_undo_files(state: State<'_, AppState>, site_id: String, token: String) -> Result<sites::RestoreReport, String> {
    let mut turns = state.turns.lock().unwrap();
    let turn = turns.get(&site_id).filter(|t| t.token == token).ok_or("Only the latest change can be undone safely.")?;
    let result = turn.restore(&state.path())?;
    turns.remove(&site_id);
    Ok(result)
}

/// Diagnostics from the preview pane (visible when the app is launched from a terminal).
#[tauri::command]
fn preview_event(kind: String, detail: String) {
    eprintln!("[preview] {kind}: {detail}");
}

/// `key` is "publish" (production) or "preview".
#[tauri::command]
fn site_set_publish(state: State<'_, AppState>, site_id: String, command: String, key: Option<String>) -> Result<sites::Site, String> {
    let site = state.site(&site_id)?;
    let key = match key.as_deref() { Some("preview") => "preview", _ => "publish" };
    sites::write_site_json(&site.path, key, &command)?;
    let mut p = state.persisted.lock().unwrap();
    let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
    s.refresh()?;
    let out = s.clone();
    drop(p);
    state.save()?;
    Ok(out)
}

#[tauri::command]
async fn site_git_commit(state: State<'_, AppState>, site_id: String, message: String, revision: String) -> Result<sites::GitStatus, String> {
    let site = state.site(&site_id)?;
    let env = state.path();
    tauri::async_runtime::spawn_blocking(move || {
        sites::verify_revision(&site.path, &env, &revision)?;
        sites::git_commit(&site.path, &message, &env)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn site_git_diff(state: State<'_, AppState>, site_id: String, files: Vec<String>) -> Result<String, String> {
    let site = state.site(&site_id)?;
    let env = state.path();
    tauri::async_runtime::spawn_blocking(move || sites::git_diff(&site.path, &files, &env)).await.map_err(|e| e.to_string())?
}

/// Screenshot of the preview region. `x, y, w, h` in CSS pixels (the webview's own coordinates).
#[tauri::command]
async fn preview_capture(app: AppHandle, x: f64, y: f64, w: f64, h: f64, _scale: f64) -> Result<Value, String> {
    use base64::Engine;
    let bytes = capture::capture_region(&app, x, y, w, h).await?;
    Ok(json!({ "mediaType": "image/png", "data": base64::engine::general_purpose::STANDARD.encode(&bytes), "bytes": bytes.len() }))
}

/// Open the site folder in the user's code editor (code, cursor, zed on PATH), else in Finder.
#[tauri::command]
async fn site_open_editor(state: State<'_, AppState>, site_id: String) -> Result<String, String> {
    let site = state.site(&site_id)?;
    let path_env = state.path();
    let find = |bin: &str| path_env.split(':').map(|d| std::path::Path::new(d).join(bin)).find(|p| p.is_file());
    for bin in ["code", "cursor", "zed", "windsurf"] {
        if let Some(exe) = find(bin) {
            tokio::process::Command::new(exe).arg(&site.path).env("PATH", &path_env).spawn().map_err(|e| e.to_string())?;
            return Ok(bin.to_string());
        }
    }
    tokio::process::Command::new("open").arg(&site.path).spawn().map_err(|e| e.to_string())?;
    Ok("finder".into())
}

/// Dock badge with the number of approvals waiting (macOS); None clears it.
#[tauri::command]
fn set_badge(app: AppHandle, count: i64) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        w.set_badge_count(if count > 0 { Some(count) } else { None }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Bounce the Dock icon once when something needs the user and the window is in the background.
#[tauri::command]
fn request_attention(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        w.request_user_attention(Some(tauri::UserAttentionType::Informational)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn site_file(site: &sites::Site, rel: &str) -> Result<std::path::PathBuf, String> {
    let rel = rel.trim_start_matches('/');
    if rel.is_empty() || rel.split('/').any(|seg| seg == "..") { return Err("invalid path".into()); }
    Ok(std::path::Path::new(&site.path).join(rel))
}

#[tauri::command]
fn review_notes(state: State<'_, AppState>) -> Vec<Value> {
    state.persisted.lock().unwrap().annotations.clone()
}

#[tauri::command]
fn save_review_notes(state: State<'_, AppState>, notes: Vec<Value>) -> Result<(), String> {
    state.persisted.lock().unwrap().annotations = notes;
    state.save()
}

#[tauri::command]
async fn site_readiness_sources(state: State<'_, AppState>, site_id: String) -> Result<readiness::Sources, String> {
    let site = state.site(&site_id)?;
    tauri::async_runtime::spawn_blocking(move || readiness::inspect(&site.path)).await.map_err(|e| e.to_string())?
}

/// Read a text file inside the site (used for CLAUDE.md editing). Empty string if it does not exist.
#[tauri::command]
fn site_read_text(state: State<'_, AppState>, site_id: String, rel: String) -> Result<String, String> {
    let site = state.site(&site_id)?;
    let path = site_file(&site, &rel)?;
    if !path.exists() { return Ok(String::new()); }
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 512 * 1024 { return Err("That file is too large to edit here.".into()); }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn site_write_text(state: State<'_, AppState>, site_id: String, rel: String, content: String) -> Result<(), String> {
    let site = state.site(&site_id)?;
    let path = site_file(&site, &rel)?;
    if let Some(parent) = path.parent() { std::fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn site_rename(state: State<'_, AppState>, site_id: String, name: String) -> Result<sites::Site, String> {
    let site = state.site(&site_id)?;
    let name = name.trim().to_string();
    if name.is_empty() { return Err("Give the site a name.".into()); }
    sites::write_site_json(&site.path, "name", &name)?;
    let mut p = state.persisted.lock().unwrap();
    let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
    s.name = name;
    let out = s.clone();
    drop(p);
    state.save()?;
    Ok(out)
}

#[tauri::command]
async fn site_git_init(state: State<'_, AppState>, site_id: String) -> Result<(), String> {
    let site = state.site(&site_id)?;
    let env = state.path();
    tauri::async_runtime::spawn_blocking(move || sites::git_init(&site.path, &env)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn site_favorite(state: State<'_, AppState>, site_id: String, on: bool) -> Result<sites::Site, String> {
    let out = {
        let mut p = state.persisted.lock().unwrap();
        let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
        s.favorite = on;
        s.clone()
    };
    state.save()?;
    Ok(out)
}

/// The site was selected: stamp `last_opened` so the switcher can order by recency.
#[tauri::command]
fn site_opened(state: State<'_, AppState>, site_id: String) -> Result<(), String> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    {
        let mut p = state.persisted.lock().unwrap();
        if let Some(s) = p.sites.iter_mut().find(|s| s.id == site_id) { s.last_opened = now; }
    }
    state.save()
}

#[tauri::command]
fn site_set_last_session(state: State<'_, AppState>, site_id: String, session_id: Option<String>) -> Result<(), String> {
    {
        let mut p = state.persisted.lock().unwrap();
        if let Some(s) = p.sites.iter_mut().find(|s| s.id == site_id) { s.last_session_id = session_id; }
    }
    state.save()
}

#[tauri::command]
async fn site_new(app: AppHandle, state: State<'_, AppState>, parent: String, name: String) -> Result<sites::Site, String> {
    let starter = starter_dir(&app).ok_or("starter template not found")?;
    let log_app = app.clone();
    let site = sites::create_from_starter(&starter, &parent, &name, &state.path(), move |line| { let _ = log_app.emit("install://log", json!({ "siteId": null, "line": line })); }).await?;
    sites::mark_trusted(&site.path);
    {
        let mut p = state.persisted.lock().unwrap();
        p.sites.insert(0, site.clone());
    }
    state.save()?;
    Ok(site)
}

// ---------- a site from a pasted link (PLAN §8e; clone.rs) ----------

#[tauri::command]
async fn site_repo_lookup(state: State<'_, AppState>, input: String, parent: Option<String>) -> Result<Option<clone::Lookup>, String> {
    let sites = state.persisted.lock().unwrap().sites.clone();
    tauri::async_runtime::spawn_blocking(move || clone::lookup(&input, parent.as_deref().map(std::path::Path::new), &sites)).await.map_err(|e| e.to_string())
}

/// GitHub's description and size for a pasted link, fetched beside the local lookup so the card never waits for it.
#[tauri::command]
async fn site_repo_info(input: String) -> Result<Option<clone::RepoInfo>, String> {
    Ok(match clone::parse_repo_url(&input) { Some(repo) => clone::repo_info(&repo).await, None => None })
}

#[tauri::command]
async fn site_clone(app: AppHandle, state: State<'_, AppState>, input: String, parent: String, fresh: Option<bool>) -> Result<sites::Site, clone::CloneError> {
    {
        let mut slot = state.clone_slot.lock().unwrap();
        if slot.running { return Err(clone::CloneError::new("busy", None)); }
        *slot = clone::Slot { running: true, ..Default::default() };
    }
    let emitter = app.clone();
    let result = clone::clone_repo(&input, std::path::Path::new(&parent), &state.path(), state.clone_slot.clone(), fresh.unwrap_or(false), move |p| { let _ = emitter.emit("clone://progress", p); }).await;
    state.clone_slot.lock().unwrap().running = false;
    let mut site = result?;
    // Remembered so Publish can default to the push most GitHub-deployed sites expect (PLAN §8e.11).
    site.cloned_from = clone::parse_repo_url(&input).map(|r| r.clone_url);
    let _ = site.refresh();
    // A pasted repository that brings its own hooks or MCP servers is not trusted until the user says so (PLAN §8e.10
    // D-e1): until then Claude Code ignores its project settings. Anything else is trusted as opening a folder is.
    if site.claude_extras.is_some() { site.claude_trust = Some("ask".into()); } else { sites::mark_trusted(&site.path); }
    let out = state.persisted.lock().unwrap().remember_site(site);
    state.save().map_err(|e| clone::CloneError::new("other", Some(e)))?;
    Ok(out)
}

/// The folder New site will create for `name` in `parent`, so the dialog shows exactly that (`-2` when taken).
#[tauri::command]
fn site_new_dest(parent: String, name: String) -> Option<String> {
    let slug = sites::site_slug(&name);
    (!slug.is_empty()).then(|| clone::free_dest(std::path::Path::new(&parent), &slug).to_string_lossy().to_string())
}

/// The answer to "this project brings its own Claude settings": `accept` trusts the folder so Claude Code applies them.
#[tauri::command]
fn site_claude_trust(state: State<'_, AppState>, site_id: String, accept: bool) -> Result<sites::Site, String> {
    let path = state.site(&site_id)?.path;
    if accept { sites::mark_trusted(&path); }
    let out = {
        let mut p = state.persisted.lock().unwrap();
        let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
        s.claude_trust = if accept { None } else { Some("declined".into()) };
        s.clone()
    };
    state.save()?;
    Ok(out)
}

// ---------- continuing a site that lives on GitHub (PLAN §8e.11; remote.rs) ----------

/// Fetch and compare with the upstream; `apply` fast-forwards when nothing of the user's is in the way.
#[tauri::command]
async fn site_sync(state: State<'_, AppState>, site_id: String, apply: bool) -> Result<remote::SyncStatus, String> {
    let site = state.site(&site_id)?;
    Ok(remote::sync(&site.path, &state.path(), apply).await)
}

#[tauri::command]
async fn site_env_needs(state: State<'_, AppState>, site_id: String) -> Result<Option<remote::EnvNeeds>, String> {
    let site = state.site(&site_id)?;
    let root = std::path::Path::new(&site.path);
    let needs = remote::env_needs(root, site.framework.as_deref());
    if let Some(fields) = &needs { remote::check_env_privacy(root, &fields.file, &state.path()).await?; }
    Ok(needs)
}

/// Values go from the dialog straight to the env file; they never pass through a conversation.
#[tauri::command]
async fn site_env_save(state: State<'_, AppState>, site_id: String, file: String, values: Vec<(String, String)>) -> Result<sites::Site, String> {
    let site = state.site(&site_id)?;
    remote::env_save(std::path::Path::new(&site.path), &file, &values, &state.path()).await?;
    let mut p = state.persisted.lock().unwrap();
    let s = p.sites.iter_mut().find(|s| s.id == site_id).ok_or("unknown site")?;
    s.refresh()?;
    let out = s.clone();
    drop(p);
    state.save()?;
    Ok(out)
}

#[tauri::command]
fn site_clone_cancel(state: State<'_, AppState>) {
    let mut slot = state.clone_slot.lock().unwrap();
    if !slot.running { return; }
    slot.cancelled = true;
    if let Some(pid) = slot.pid.filter(|p| *p > 0) {
        unsafe { libc::kill(-(pid as i32), libc::SIGTERM); }
    }
}

#[tauri::command]
async fn github_sign_in_start(state: State<'_, AppState>) -> Result<clone::DeviceCode, String> {
    let code = clone::device_start().await?;
    *state.github_code.lock().unwrap() = Some(code.clone());
    state.github_cancel.store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(code)
}

/// Resolves with the GitHub account name once the user approved and the token is in the Keychain.
#[tauri::command]
async fn github_sign_in_wait(state: State<'_, AppState>) -> Result<String, String> {
    let code = state.github_code.lock().unwrap().clone().ok_or("Start the sign-in first.")?;
    let cancel = state.github_cancel.clone();
    let result = clone::device_wait(&code, &state.path(), move || cancel.load(std::sync::atomic::Ordering::SeqCst)).await;
    *state.github_code.lock().unwrap() = None;
    result
}

#[tauri::command]
fn github_sign_in_cancel(state: State<'_, AppState>) {
    state.github_cancel.store(true, std::sync::atomic::Ordering::SeqCst);
}

fn starter_dir(app: &AppHandle) -> Option<std::path::PathBuf> {
    // dev: <repo>/starters/next ; bundled: <resources>/starters/next
    let dev = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../starters/next");
    if dev.join("package.json").exists() { return Some(dev); }
    let res = app.path().resource_dir().ok()?.join("starters/next");
    if res.join("package.json").exists() { Some(res) } else { None }
}

// ---------- dev server ----------

#[tauri::command]
async fn dev_start(app: AppHandle, state: State<'_, AppState>, site_id: String) -> Result<devserver::DevInfo, String> {
    let site = state.site(&site_id)?;
    let info = state.dev.start(app.clone(), site, state.path()).await?;
    {
        let mut p = state.persisted.lock().unwrap();
        if let Some(s) = p.sites.iter_mut().find(|s| s.id == site_id) {
            if s.last_port != Some(info.port) { s.last_port = Some(info.port); drop(p); let _ = state.save(); }
        }
    }
    Ok(info)
}

#[tauri::command]
async fn dev_stop(app: AppHandle, state: State<'_, AppState>, site_id: String) -> Result<(), String> {
    state.dev.stop(&app, &site_id).await
}

/// Stop whatever holds the port the site's dev command needs (see `devserver::Registry::free_blocked_port`).
#[tauri::command]
async fn dev_free_port(app: AppHandle, state: State<'_, AppState>, site_id: String) -> Result<String, String> {
    state.dev.free_blocked_port(&app, &site_id).await
}

#[tauri::command]
async fn dev_status(state: State<'_, AppState>, site_id: String) -> Result<Option<devserver::DevInfo>, String> {
    Ok(state.dev.status(&site_id).await)
}

#[tauri::command]
async fn dev_log(state: State<'_, AppState>, site_id: String) -> Result<Vec<String>, String> {
    Ok(state.dev.log(&site_id).await)
}

// ---------- publish ----------

#[tauri::command]
async fn publish_run(app: AppHandle, state: State<'_, AppState>, site_id: String, target: String, revision: String) -> Result<Value, String> {
    let site = state.site(&site_id)?;
    let cmd = match target.as_str() {
        "preview" => {
            let cmd = sites::preview_command(&site)?;
            if cmd.starts_with("git push ") { remote::check_preview_branch(&site.path, &state.path()).await?; }
            cmd
        }
        "production" => site.publish.as_deref().ok_or("Choose a live publishing method first.")?,
        _ => return Err("Choose Preview or Live.".into()),
    };
    sites::verify_revision(&site.path, &state.path(), &revision)?;
    sites::run_publish(app, &site, cmd, target == "preview", &state.path()).await
}

#[tauri::command]
async fn site_git_push(state: State<'_, AppState>, site_id: String, target: String, revision: String) -> Result<String, String> {
    if target != "production" { return Err("Only live publishing can sync this branch.".into()); }
    let site = state.site(&site_id)?;
    let env = state.path();
    tauri::async_runtime::spawn_blocking(move || {
        sites::verify_revision(&site.path, &env, &revision)?;
        sites::git_push(&site.path, &env)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn publish_cancel(state: State<'_, AppState>, site_id: String) -> Result<(), String> {
    let pid = state.publishes.lock().await.get(&site_id).copied().ok_or("no publish is running")?;
    unsafe {
        libc::kill(-(pid as i32), libc::SIGTERM);
        libc::kill(pid as i32, libc::SIGTERM);
    }
    Ok(())
}

// ---------- agent ----------

/// Shared by the `agent_start` command and the debug smoke test.
pub(crate) async fn start_agent(app: &AppHandle, site_id: &str, resume: Option<String>, overrides: Option<agent::claude::Overrides>) -> Result<String, String> {
    let state = app.state::<AppState>();
    let site = state.site(site_id)?;
    let (configured, model, mode, effort, fast_mode) = {
        let p = state.persisted.lock().unwrap();
        (p.claude_path.clone(), p.model.clone(), p.permission_mode.clone(), p.effort.clone(), p.fast_mode)
    };
    // The session's own choices win over the Settings defaults.
    let o = overrides.unwrap_or_default();
    let handoff = if resume.is_none() { o.handoff.filter(|h| !h.trim().is_empty()) } else { None };
    let continues = if resume.is_none() { o.continues.filter(|c| !c.trim().is_empty()) } else { None };
    let model = o.model.filter(|m| !m.is_empty()).or(model);
    let effort = o.effort.filter(|e| !e.is_empty()).or(effort);
    let fast_mode = o.fast_mode.unwrap_or(fast_mode);
    #[cfg(debug_assertions)]
    let model = std::env::var("SUPASITO_SMOKE_MODEL").ok().or(model);
    #[cfg(debug_assertions)]
    let effort = std::env::var("SUPASITO_SMOKE_EFFORT").ok().or(effort);
    #[cfg(debug_assertions)]
    let fast_mode = std::env::var("SUPASITO_SMOKE_FAST").map(|v| v == "1").unwrap_or(fast_mode);
    let preview = state.dev.status(site_id).await.map(|d| d.url);
    let mut system = agent::system_prompt(&site, preview.as_deref());
    if let Some(h) = handoff {
        system.push_str("\n\nThe user is continuing a conversation that ran with another coding agent. What was said so far (the files it mentions are on disk as it left them):\n");
        system.push_str(&h);
    }
    // The model picker is the backend picker: an OpenAI model id means a Codex thread. Resuming keeps the
    // backend the id names, whatever the current default. With no model chosen, whichever agent is installed
    // runs the session — people mostly have one — and Claude Code when both are.
    let claude_path = agent::claude::locate(configured.as_deref(), &state.path()).await;
    let codex_path = agent::codex::locate(None, &state.path()).await;
    let codex = match resume.as_deref() {
        Some(id) => agent::codex::is_codex_session(id),
        None => match model.as_deref() {
            Some(m) => agent::codex::is_codex_model(m),
            None => claude_path.is_none() && codex_path.is_some(),
        },
    };
    if codex {
        let codex_path = codex_path.ok_or("Codex was not found. Install it (`npm install -g @openai/codex` or `brew install codex`) and run `codex login`, or pick a Claude model.")?;
        // `[1m]` is Claude Code's long-context suffix; Settings could still carry it from an earlier Claude choice.
        // No model chosen: the one this Codex marks default (models.rs cache), else the constant from when the list was typed in.
        let cached_default = models::codex_default(&state.persisted.lock().unwrap().models);
        let model = model.filter(|m| agent::codex::is_codex_model(m)).map(|m| m.trim_end_matches("[1m]").to_string()).or(cached_default).unwrap_or_else(|| agent::codex::DEFAULT_MODEL.to_string());
        let system = agent::codex::with_site_rules(system, &site.path);
        let opts = agent::codex::StartOpts {
            resume: resume.as_deref().map(|id| agent::codex::thread_id(id).to_string()),
            site_id: site_id.to_string(),
            cwd: site.path.clone(),
            model,
            effort,
            fast_mode,
            permission_mode: mode,
            developer_instructions: system,
            codex_path,
            path_env: state.path(),
        };
        let model = opts.model.clone();
        let id = state.codex.start(app.clone(), opts).await?;
        record_continuation(app, site_id, &id, continues, Some(model)).await;
        return Ok(id);
    }
    // A Claude session (new while the default is a GPT model would have gone to Codex above; this is a resumed
    // or already-running one) must not be handed the Codex default: `--model gpt-…` makes Claude Code refuse the turn.
    let model = model.filter(|m| !agent::codex::is_codex_model(m));
    let claude_path = claude_path.ok_or(if codex_path.is_some() { "Claude Code was not found. Pick a GPT model to use Codex, or install Claude Code from https://claude.com/claude-code and sign in." } else { "No coding agent was found. Install Claude Code (https://claude.com/claude-code) or Codex (`npm install -g @openai/codex`) and sign in." })?;
    let session_id = resume.clone().unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let opts = agent::claude::StartOpts {
        session_id: session_id.clone(),
        site_id: site_id.to_string(),
        cwd: site.path.clone(),
        resume: resume.is_some(),
        model,
        effort,
        fast_mode,
        permission_mode: mode,
        system_append: system,
        claude_path,
        path_env: state.path(),
    };
    let model = opts.model.clone();
    state.agents.start(app.clone(), opts).await?;
    record_continuation(app, site_id, &session_id, continues, model).await;
    Ok(session_id)
}

/// The new session continues another one (PLAN §8d.2): write the link into the site, and stop the continued
/// session's process, which sat idle — two live agents on one folder is a foot-gun. Best effort on the stop.
async fn record_continuation(app: &AppHandle, site_id: &str, id: &str, continues: Option<String>, model: Option<String>) {
    let Some(from) = continues else { return };
    if from == id { return; }
    let state = app.state::<AppState>();
    {
        let mut p = state.persisted.lock().unwrap();
        if let Some(site) = p.sites.iter_mut().find(|s| s.id == site_id) {
            site.continuations.retain(|c| c.id != id);
            site.continuations.push(sites::Continuation { id: id.to_string(), continues: from.clone(), at: models::now_ms().max(0) as u64, model: model.filter(|m| !m.is_empty()) });
        }
    }
    if let Err(e) = state.save() { eprintln!("could not record the continuation: {e}"); }
    let stopped = if agent::codex::is_codex_session(&from) { state.codex.stop(app, &from).await } else { state.agents.stop(&from).await };
    if let Err(e) = stopped { eprintln!("continued session {from} not stopped: {e}"); }
}

#[tauri::command]
async fn agent_start(app: AppHandle, site_id: String, resume: Option<String>, overrides: Option<agent::claude::Overrides>) -> Result<String, String> {
    let state = app.state::<AppState>();
    let continues = overrides.as_ref().and_then(|o| o.continues.as_ref()).filter(|id| !id.is_empty());
    {
        let owners = state.session_sites.lock().unwrap();
        for id in resume.iter().chain(continues) {
            if owners.get(id) != Some(&site_id) {
                return Err("Open this conversation from its own website before sending.".into());
            }
        }
    }
    let id = start_agent(&app, &site_id, resume, overrides).await?;
    state.session_sites.lock().unwrap().insert(id.clone(), site_id);
    Ok(id)
}

/// Both return the control request id; a rejection reaches the UI as `agent://control_error` with that id.
#[tauri::command]
async fn agent_set_model(state: State<'_, AppState>, session_id: String, model: String) -> Result<String, String> {
    let h = state.agent(&session_id).await?;
    h.set_model(&model).await
}

#[tauri::command]
async fn agent_apply_settings(state: State<'_, AppState>, session_id: String, settings: Value) -> Result<String, String> {
    let h = state.agent(&session_id).await?;
    h.apply_settings(settings).await
}

#[tauri::command]
async fn agent_send(state: State<'_, AppState>, site_id: String, session_id: String, token: Option<String>, text: String, selection: Option<Value>, images: Option<Vec<agent::ImageIn>>) -> Result<(), String> {
    let h = state.agent(&session_id).await?;
    let owner = match &h { agent::Agent::Claude(c) => &c.site_id, agent::Agent::Codex(c) => &c.site_id };
    if owner != &site_id { return Err("This conversation belongs to a different website.".into()); }
    let site = state.site(&site_id)?;
    state.turns.lock().unwrap().remove(&site_id);
    if let Some(token) = token {
        let env = state.path();
        if let Ok(Ok(turn)) = tauri::async_runtime::spawn_blocking(move || undo::Turn::begin(&site.path, &env, token)).await {
            state.turns.lock().unwrap().insert(site_id, turn);
        }
    }
    h.send_user(agent::compose_user_content(&text, selection.as_ref(), &images.unwrap_or_default())).await
}

#[tauri::command]
async fn agent_respond(state: State<'_, AppState>, session_id: String, request_id: String, response: Value) -> Result<(), String> {
    let h = state.agent(&session_id).await?;
    h.respond(&request_id, response).await
}

#[tauri::command]
async fn agent_set_mode(state: State<'_, AppState>, session_id: String, mode: String) -> Result<(), String> {
    let h = state.agent(&session_id).await?;
    h.set_permission_mode(&mode).await
}

#[tauri::command]
async fn agent_interrupt(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    let h = state.agent(&session_id).await?;
    h.interrupt().await
}

#[tauri::command]
async fn agent_stop(app: AppHandle, state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    if agent::codex::is_codex_session(&session_id) { state.codex.stop(&app, &session_id).await } else { state.agents.stop(&session_id).await }
}

#[tauri::command]
async fn agent_running(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let mut all = state.agents.running().await;
    all.extend(state.codex.running().await);
    Ok(all)
}

/// Both backends' sessions for a site, newest first. Codex's come over its protocol, so a Mac without
/// codex (or with codex failing to answer) still gets Claude's list.
#[tauri::command]
async fn sessions_list(app: AppHandle, state: State<'_, AppState>, site_id: String) -> Result<Vec<agent::sessions::SessionInfo>, String> {
    let site = state.site(&site_id)?;
    let path = site.path.clone();
    let claude = tauri::async_runtime::spawn_blocking(move || agent::sessions::list(&path));
    let mut all = Vec::new();
    if let Some(codex_path) = agent::codex::locate(None, &state.path()).await {
        match state.codex.list(&app, &site.id, &site.path, &codex_path, &state.path()).await {
            Ok(list) => all.extend(list),
            Err(e) => eprintln!("codex thread list failed: {e}"),
        }
    }
    all.extend(claude.await.map_err(|e| e.to_string())?);
    all.sort_by(|a, b| b.last_modified.cmp(&a.last_modified));
    // A conversation that changed agent is one row: its tail, under the head's title (PLAN §8d.2).
    let mut rows = agent::sessions::fold_chains(all, &site.continuations);
    // Session IDs also index the live process registry. Never reassign a known ID to another site.
    let mut owners = state.session_sites.lock().unwrap();
    rows.retain(|row| owners.entry(row.id.clone()).or_insert_with(|| site_id.clone()) == &site_id);
    Ok(rows)
}

#[tauri::command]
async fn session_transcript(app: AppHandle, state: State<'_, AppState>, site_id: String, session_id: String) -> Result<Vec<Value>, String> {
    let site = state.site(&site_id)?;
    if agent::codex::is_codex_session(&session_id) {
        let codex_path = agent::codex::locate(None, &state.path()).await.ok_or("Codex was not found")?;
        return state.codex.transcript(&app, &site.id, &site.path, agent::codex::thread_id(&session_id), &codex_path, &state.path()).await;
    }
    tauri::async_runtime::spawn_blocking(move || agent::sessions::transcript(&site.path, &session_id)).await.map_err(|e| e.to_string())?
}

// ---------- app ----------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let state = AppState::load(app.handle())?;
            app.manage(state);
            app.manage(updates::Pending::default());
            updates::watch(app.handle().clone());
            #[cfg(debug_assertions)]
            if let Ok(prompt) = std::env::var("SUPASITO_SMOKE_PROMPT") {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move { smoke::run(handle, prompt).await });
            }
            let builder = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                .title("Supasito")
                .inner_size(1440.0, 900.0)
                .min_inner_size(980.0, 620.0)
                .initialization_script_for_all_frames(PICKER_JS)
                // Let the page handle HTML5 drag and drop itself (images dropped into the composer).
                .disable_drag_drop_handler();
            #[cfg(target_os = "macos")]
            let builder = builder
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true);
            builder.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            settings_get, settings_set, toolchain_check, models_list,
            updates::update_check, updates::update_install, updates::update_dismiss, updates::app_version,
            review_notes, save_review_notes, site_readiness_sources,
            sites_list, site_pick_folder, site_add, site_remove, site_refresh, site_install, site_git_status, site_git_init, site_read_text, site_write_text, site_rename, site_git_commit, site_git_diff, site_git_push, site_finish_turn, site_undo_files, preview_event, site_set_publish, set_badge, request_attention, preview_capture, site_open_editor, site_set_last_session, site_favorite, site_opened, site_new,
            site_repo_lookup, site_repo_info, site_clone, site_clone_cancel, site_sync, site_env_needs, site_env_save, site_new_dest, site_claude_trust, github_sign_in_start, github_sign_in_wait, github_sign_in_cancel,
            dev_start, dev_stop, dev_status, dev_log, dev_free_port,
            publish_run, publish_cancel,
            agent_start, agent_send, agent_respond, agent_set_mode, agent_set_model, agent_apply_settings, agent_interrupt, agent_stop, agent_running,
            sessions_list, session_transcript
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                let state = app.state::<AppState>();
                let agents = &state.agents;
                let codex = &state.codex;
                let dev = &state.dev;
                tauri::async_runtime::block_on(async {
                    agents.stop_all().await;
                    codex.stop_all().await;
                    dev.stop_all().await;
                });
                let _ = app.emit("app://exiting", ());
            }
        });
}
