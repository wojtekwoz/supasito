# BRIEF-2030: Supasito 2030-Proof MVP (Branch: `feat/2030-mvp`)

## Context & Goal
Supasito (Tauri 2 + Rust + React 19 + TypeScript + Vite 7 + Zustand) is a local-first macOS desktop app that drives a user's own Claude Code or Codex CLI to build and maintain websites.
**The One Rule (from `CLAUDE.md`):** Every feature must shorten `say → change → see → approve → publish`. Keep the UI calm, plain, concrete, and independent-Mac-craft — never turn it into a cluttered developer IDE.

We are building a **2030-proof MVP** on branch `feat/2030-mvp` to test with real non-technical users (solo founders, marketers, small studio owners). Everything MUST work cleanly in **both**:
1. **Mock/browser mode (`pnpm dev` at `http://localhost:1420`)** so we can immediately demo and run user tests in a browser, AND
2. **Real Tauri desktop mode (`pnpm tauri dev`)** with real local filesystem checks where applicable (gracefully falling back to mock when not running inside Tauri).

## Strict Guardrails
- **NEVER** commit to `main`, merge into `main`, push to `origin`, or run `release.sh` / deploy.
- Keep existing tests passing (`pnpm run test:ui`, `pnpm run build`, and `cd src-tauri && cargo test` if Rust files are touched).
- Follow existing code style, CSS tokens in `src/ui/app.css`, Zustand store patterns in `src/app/store.ts`, and backend abstraction in `src/backend.ts` / `src/mock.ts`.

---

## MVP Scope (4 High-Impact Features)

### Feature 1: Agent-Ready & GEO/AEO Audit ("Agent-Ready Check")
Make every site readable by AI agents (ChatGPT Search, Perplexity, Claude, Cloudflare Agent Readiness, AgentReady v2.0).
- **Module:** Create `src/agentReady.ts` (pure TypeScript + unit tests in `src/agentReady.test.ts`) that evaluates a site's agent-readiness across **6 concrete checks**:
  1. `llms.txt` present at site root / `public/llms.txt`
  2. `robots.txt` allows AI crawlers (checks for `GPTBot`, `ClaudeBot`, `PerplexityBot` / no blanket disallow)
  3. `sitemap.xml` present
  4. Structured data (`application/ld+json` JSON-LD schema) present in main HTML/layout
  5. Clean semantic metadata (`<title>`, `meta description`, OpenGraph tags)
  6. Agent-accessible content (no empty JS-only shell / SSR or static HTML fallback)
- **Scoring:** Computes a 0–100 score + status (`ready` >= 80, `needs-work` 50–79, `not-ready` < 50) + exact one-line fix per failing check.
- **Backend integration:**
  - In `src/backend.ts` + `src-tauri/src/sites.rs` (or pure Tauri command `audit_agent_readiness(site_path)`): inspect the site folder (`public/`, `app/`, `src/`, `index.html`, `robots.txt`, `llms.txt`, `sitemap.xml`) and return the structured audit result.
  - In `src/mock.ts`: return realistic, deterministic per-site audit results (e.g., first site scores ~67/100 missing `llms.txt` and JSON-LD so testers immediately see an actionable gap; fixing it updates the score in mock mode!).
- **UI:**
  - Compact **"Agent-Ready XX/100"** pill in the Preview toolbar (`Preview.tsx`). Clicking opens a calm popover/drawer listing the 6 checks with green/amber/red indicators and a single **"Ask agent to fix"** button that sends a clear, concrete prompt into the active Session (and closes the popover).

### Feature 2: Pinned Visual Annotations (AFS-style) + Approval Packet
Upgrade the visual review loop so users/reviewers can pin structured UI feedback directly on the Preview and send it to the agent or share an approval summary.
- **Schema (`src/annotations.ts` + `src/annotations.test.ts`):** Implement a lightweight Agentation AFS v1.1-compatible annotation model:
  - `{ id, siteId, route, viewport: "desktop" | "mobile", xPct, yPct, selector?, label?, comment, status: "pending" | "resolved", createdAt }`
  - Helper `formatAnnotationsForAgent(annotations)` that compiles pending annotations into a clean, structured prompt for Claude/Codex.
  - Helper `buildApprovalPacket({ siteName, route, annotations, audit, changedFiles })` that generates a clean Markdown approval summary (ready to paste into Slack, email, or client chat).
- **UI (`Preview.tsx` + store):**
  - Add an **"Annotate"** toggle button in the Preview toolbar (distinct from or complementing the element picker).
  - When Annotate mode is active, clicking anywhere on the preview overlay places a numbered pin and opens a small inline input to type the note (Enter to save, Esc to cancel).
  - Pins render cleanly on the preview; clicking a pin lets you mark it **Resolved** or delete it.
  - A compact footer/drawer shows `N pending notes` with two actions:
    1. **"Fix all with agent"** — sends the structured AFS prompt to the active Session (and in mock mode marks them resolved after the simulated turn).
    2. **"Send for approval"** — opens a clean modal/popover showing the generated Approval Packet Markdown with a one-click **"Copy review summary"** button.

### Feature 3: Pre-Publish Quality & Safety Gate ("Nothing goes live until it works")
Upgrade `PublishDialog` in `src/app/Dialogs.tsx` so publishing feels safe for non-developers.
- Before the primary **Publish** action, display a compact **Pre-Publish Check** list (4 rows):
  1. **Preview & Build** (dev server healthy / no fatal errors)
  2. **Mobile & Desktop** (viewport check status — pass/warn)
  3. **Open Review Notes** (warns if pending visual annotations remain)
  4. **Agent Readiness** (shows current XX/100 score from Feature 1)
- If any check is amber/red, show a calm **"Fix with agent"** button alongside **"Publish anyway"** (never trap the user, always inform them).

### Feature 4: Site Memory / Business Brain (`SITE.md`)
Upgrade `RulesDialog` in `src/app/Dialogs.tsx` into **Site Memory** so Supasito remembers the business across sessions and across Claude/Codex switches.
- Add structured, easy-to-fill fields (with clean tab or toggle between **Guided Memory** and **Raw Rules**):
  - **Business & Offer** (what the company does, key pricing/facts)
  - **Brand Voice & Tone** (e.g., "Plain, warm, no jargon")
  - **Design & Layout Guardrails** (colors, fonts, do-not-break rules)
  - **Agent-Ready Rules** (e.g., "Keep llms.txt and JSON-LD in sync when pricing or services change")
- Serialize cleanly to/from Markdown (e.g., `SITE.md` or the existing rules file) so it remains 100% human-readable plain files owned by the user.
- Show a subtle **"Memory active"** indicator/button in the Session header so testers immediately notice Supasito knows their business.

---

## Acceptance Criteria
1. `pnpm run build` (`tsc && vite build`) succeeds with 0 TypeScript or Vite errors.
2. `pnpm run test:ui` passes all existing tests PLUS new unit tests for `agentReady.test.ts` and `annotations.test.ts`.
3. `cd src-tauri && cargo test` passes cleanly (if any Rust code is added/modified).
4. In browser mock mode (`pnpm dev` → `http://localhost:1420`), all 4 features work end-to-end without console errors:
   - Clicking **Agent-Ready** pill shows 6 checks + score + "Ask agent to fix" triggers a Session turn.
   - Toggling **Annotate**, clicking the preview to add 2 pins, clicking **"Fix all with agent"** sends a structured prompt; clicking **"Send for approval"** shows & copies the Approval Packet.
   - Opening **Publish** shows the 4-row Pre-Publish Safety Gate with live status.
   - Opening **Site Memory** lets the user edit and save structured business/brand context and persists across modal reopen.

---

## How to Run Locally for Testing
```bash
cd ~/supasito-2030
pnpm install
# Option A: Instant browser demo with mock backend (no Claude/Codex login required for UI testing)
pnpm dev
# Open http://localhost:1420

# Option B: Full native macOS Tauri desktop app
pnpm tauri dev
```

---

## User-Testing Script (5 Tasks, ~15 min)
**Recruit:** 3–5 non-technical site owners, marketers, or solo founders who maintain 1+ websites.
**Setup:** Open `http://localhost:1420` (or `pnpm tauri dev` on a sample Next.js site). Ask them to think aloud. Do not guide clicks.

1. **Task 1 — First Impression & Site Memory (3 min):**
   - *Prompt:* "Imagine this is your company website. Teach Supasito who your business is and what tone it should use so you never have to repeat yourself."
   - *Observe:* Do they find Site Memory naturally? Do the guided fields feel obvious vs. overwhelming?
2. **Task 2 — Visual Feedback Pinning (3 min):**
   - *Prompt:* "You spotted two things on the page you want changed — the hero headline and the pricing section. Mark them directly on the page and tell the assistant to fix both."
   - *Observe:* Do they use Annotate mode without confusion? Do they trust the structured "Fix all with agent" handoff?
3. **Task 3 — Agent-Ready Check (3 min):**
   - *Prompt:* "Check whether AI assistants like ChatGPT and Perplexity can properly read your website, and fix what's missing."
   - *Observe:* Do they understand what the Agent-Ready score means? Does the 1-click fix feel magical or scary?
4. **Task 4 — Pre-Publish Safety Gate (3 min):**
   - *Prompt:* "You're ready to push this live. Go through publishing and tell me whether you feel confident clicking Publish."
   - *Observe:* Do the 4 pre-publish checks increase confidence? Do they notice open annotations or low Agent-Ready warnings?
5. **Task 5 — Team/Client Sign-Off (3 min):**
   - *Prompt:* "Before publishing, your co-founder or client needs to approve the changes. Prepare a summary you can send them on Slack."
   - *Observe:* Do they find "Send for approval" and is the copied Approval Packet something they'd actually send as-is?
