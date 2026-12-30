# Supasito — UX Audit

**Heuristic evaluation and cognitive walkthrough for non-technical website owners**

| | |
|---|---|
| Product | Supasito for macOS |
| Version inspected | 0.3.0 |
| Repository revision | `9bb994a` |
| Evaluation date | December 29, 2026 |
| Scope | React interface, application state, agent interactions, native Tauri/macOS behavior, website starter and Changes Board |
| Method | Expert heuristic evaluation, cognitive walkthrough, source inspection and isolated behavioral tests |
| Findings | **34** |
| Overall readiness | **44/100** |

---

# 1. Executive summary

## Overall readiness — 44/100

**Supasito has a promising editing experience, but it is not ready for unsupervised use by non-technical website owners.**

The central interaction is compelling. A person describes a change, sees the website respond, points at something specific and continues the conversation. The interface already does a good job of keeping that interaction visually restrained.

The greatest usability problems emerge when the user has to **trust the application with consequential actions**.

Several controls make promises that the underlying implementation cannot reliably fulfill. Undo can discard unrelated work. A preview deployment can push changes to the live branch. A failed publication can display a successful completion state. Removing a site can permanently discard its review notes.

These issues have disproportionate importance for the intended audience. A developer might understand how to investigate a Git operation or recover from a failed deployment. A small-business owner is likely to interpret the application's language literally.

> **The most important design objective is to make every consequential action behave exactly as its label promises.**

## Readiness by experience

| Experience | Score | Assessment |
|---|---:|---|
| First launch and setup | 40/100 | Too many technical prerequisites without a guided sequence |
| Adding and opening sites | 60/100 | Strong import flow, with important trust and recovery gaps |
| Conversational editing | 80/100 | The strongest interaction in the product |
| Live preview and element selection | 60/100 | Useful, but viewport labels and controls need refinement |
| Visual review and annotations | 60/100 | Good foundation with an incomplete resolution workflow |
| Agent-Ready assessment | 20/100 | Misleading results and excessively technical explanations |
| Site Memory | 60/100 | Approachable guided editor with inconsistent state and recovery |
| Publishing | 20/100 | Serious safety and reliability problems |
| Approval sharing | 40/100 | Copyable summary exists, but a usable client handoff is incomplete |
| Changes Board | 0/100 | Intentionally simulated and unavailable in standard production builds |
| **Overall** | **44/100** | **Limited, supervised beta** |

### How the score was calculated

Each requested task received an equal weight and a score from 0 to 5.

- **5** — Independent completion with clear feedback and reliable recovery.
- **4** — Strong primary experience with limited friction.
- **3** — Achievable with meaningful friction.
- **2** — Likely to require help or additional knowledge.
- **1** — Serious risk, unreliable outcome or substantial blockage.
- **0** — Requested outcome unavailable.

The ten tasks earned 22 of 50 possible points.

Excluding the deliberately experimental Changes Board, the current desktop experience scores **49/100**.

This is an expert assessment rubric for this audit. It is not a standardized NN/g score, SUS result or measured task-completion rate.

## Severity distribution

| Severity | Count | Recommended treatment |
|---|---:|---|
| 🔴 4 — Usability catastrophe | 4 | Resolve before broader release |
| 🟠 3 — Major usability problem | 19 | Prioritize before onboarding non-technical customers |
| 🟡 2 — Minor usability problem | 10 | Address during the next refinement cycle |
| ⚪ 1 — Cosmetic problem | 1 | Resolve during visual polish |
| **Total** | **34** | |

## What Supasito already does well

These strengths should survive the redesign.

| Strength | Evidence |
|---|---|
| Clear conversational entry point | `src/app/Session.tsx:523–555` — “Tell Supasito what to change…” |
| Useful contextual selection | `src/app/Session.tsx:437–449,487–491` — selecting an element creates a removable chip and focuses the composer |
| Meaningful import recovery | `src/app/Dialogs.tsx:15–28,137–151` — distinct handling for missing, private, offline and invalid GitHub projects |
| Respect for existing work | `src/app/Dialogs.tsx:129–135` — identifies existing copies and explains that opening them preserves history |
| Responsive agent feedback | `src/app/Session.tsx:299–307` — working and retry states, with visible Stop controls |
| Thoughtful approval visibility | `src/app/store.ts:534–544` and `src-tauri/src/lib.rs:248–262` — pending permissions restore minimized chat and request macOS attention |
| Progressive disclosure of technical details | `src/app/Dialogs.tsx:86–91` — installation logs reside behind Details |
| Good visual foundations | `src/ui/app.css:1–44` — warm dark surfaces, restrained accent palette, system typography and visible keyboard focus |
| Preservation of existing site instructions | `src/memory.ts:8–44` — guided memory edits preserve unrelated Markdown sections |
| Real support for different working styles | `src/app/ui.ts:10–46` — optional interface elements can be hidden and restored |

The product already has a coherent visual direction. A wholesale visual redesign would be a poor use of effort at this stage.

---

## Methodology and evidence quality

The evaluation follows [Nielsen’s ten usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) and the [NN/g severity-rating framework](https://www.nngroup.com/articles/how-to-rate-the-severity-of-usability-problems/), considering estimated frequency, impact and persistence.

### Inspection coverage

I examined all the requested frontend components, state stores, supporting TypeScript modules and UI styles, together with the corresponding Rust and Tauri paths.

I also inspected relevant supporting implementation outside the explicit list, including:

- `src/backend.ts`, `src/features.ts`, `src/app/ui.ts`
- `src/agent/transcript.ts` and `src/agent/codex.ts`
- `src/boardDemo.ts` and `src/boardPreview.ts`
- `src-tauri/src/agent/claude.rs`, `codex.rs`, `mod.rs` and `sessions.rs`
- `src-tauri/src/picker.js`
- `src-tauri/Info.plist` and native capabilities
- The bundled `starters/next/` website
- Repository documentation and relevant tests

### Behavioral verification

In addition to static inspection, I ran the existing TypeScript checks for readiness, annotations, publishing checks, memory, board transitions, routes, models, repositories and both agent transcript reducers. They passed.

I also performed isolated, in-memory tests of actual application logic.

| Test | Observed result |
|---|---|
| Evaluate the bundled starter using the native scanner's file-selection rules | **0/100 Agent-Ready**, despite existing metadata and generated crawler and sitemap routes |
| Evaluate a site passing five checks while explicitly blocking AI crawlers | **83/100, ready**, with no publishing warning when other checks pass |
| Render the actual Publish dialog with a failed command and a help URL | **“Published”**, alongside an error message, without Try again |
| Simulate switching sites while a new conversation initializes | Site B becomes visible while site A's conversation receives the subsequent message |
| Switch sites with an unsent image attachment | The attachment remains available on the second site |
| Simulate the default preview publication options | Commit, push current branch, then run preview deployment |
| Simulate a Codex authentication failure | The error instructs the user to sign in to Claude Code |
| Read guided memory from the bundled starter | Four empty fields despite the existing Memory active indicator |

**Limitations.** This is a code-based expert audit supported by isolated behavioral tests. I did not launch the installed application, run a live deployment, conduct participant sessions, or test VoiceOver and physical window interactions. Visual judgments about clipping and discoverability are therefore code-based predictions. I distinguish simulated features from production capabilities throughout.

The repository README explicitly assumes users can run Terminal commands during setup. This audit applies the more demanding audience specified in the request.

**No files were edited.**

---

# 2. Top 10 issues ranked by severity and user impact

| Rank | ID | Issue | Severity | User consequence | Effort |
|---:|---|---|:---:|---|---|
| 1 | UX-01 | Publishing a preview can update the live website | 🔴 4 | Unapproved work becomes public | High |
| 2 | UX-02 | Undo can discard unrelated edits | 🔴 4 | Website work is permanently lost | High |
| 3 | UX-03 | Switching sites can send a request to the wrong website | 🔴 4 | Another website receives unintended changes or information | High |
| 4 | UX-04 | Private settings can enter Git history despite the privacy promise | 🔴 4 | Credentials or private configuration may be exposed | Medium |
| 5 | UX-05 | A failed publication can appear successful | 🟠 3 | Owner believes an update is live when it failed | Low |
| 6 | UX-06 | The published version can differ from the reviewed version | 🟠 3 | Unreviewed changes reach customers | High |
| 7 | UX-07 | Removing a site silently deletes review notes | 🟠 3 | Customer feedback disappears permanently | Medium |
| 8 | UX-08 | Opening a folder silently grants trust and can execute project code | 🟠 3 | Owner authorizes activity they did not understand | Medium |
| 9 | UX-09 | Pre-publish checks overstate what has actually been verified | 🟠 3 | Broken or poorly reviewed changes appear safe | Medium |
| 10 | UX-10 | The Agent-Ready score misrepresents the bundled starter | 🟠 3 | A newly created website appears fundamentally defective | High |

### Priority interpretation

The first four issues should block a broader release to non-technical users.

The next six undermine the credibility of the application at precisely the moments when owners need reassurance.

Fixing the wording alone would be insufficient for most of these findings. The underlying behavior must change as well.

---

# 3. Cognitive walkthrough summary

The walkthrough assumes a first-time owner who wants to update a business website, has limited knowledge of software development and expects desktop-app conventions.

For each task, I evaluated whether the owner would:

1. Form the correct immediate goal.
2. Notice the appropriate control.
3. Understand the relationship between the control and the desired result.
4. Recognize progress and recover if something goes wrong.

## Task-level results

| Task | Result | Main observation |
|---|---|---|
| T1. First launch and onboarding | 🟡 Friction | Clear entry points when everything is installed. A fresh Mac presents multiple technical setup decisions. |
| T2. Adding or opening a site | 🟡 Friction | The unified field works well, but local trust and website-source terminology remain difficult. |
| T3. Asking for a change | 🟢 Pass* | The ordinary single-site interaction is straightforward. Failure, permission and cross-site paths require significant work. |
| T4. Reviewing the live preview | 🟡 Friction | The tools are present, although several depend on icon recognition and viewport assumptions. |
| T5. Pinning notes and fixing them | 🟡 Friction | Pinning is direct. Finding, processing and verifying outstanding notes is less clear. |
| T6. Running Agent-Ready | 🔴 Fail | The operation runs, but a first-time owner cannot reliably interpret or trust the result. |
| T7. Editing Site Memory | 🟡 Friction | Guided fields are useful. Existing instructions, unsaved edits and active-state feedback create confusion. |
| T8. Publishing safely | 🔴 Fail | The four checks exist, but their feedback and deployment behavior cannot reliably support a safe decision. |
| T9. Sending changes for approval | 🔴 Fail | Copying a summary works. A complete, independently usable external review journey is missing. |
| T10. Changes Board | 🔴 Fail | The standard production build hides the Board. Enabled builds simulate key outcomes. |

\* T3 passes for the primary successful interaction with a configured agent and one active site. This does not negate its serious exception-path findings.

---

## T1 — First launch and onboarding

**User goal:** “I want to bring my website into Supasito and start making changes.”

### Walkthrough

1. The application opens with “Starting Supasito…”.
2. With no sites, the owner sees “Add a site to begin” or “Before you start”.
3. If prerequisites are missing, the owner encounters Claude Code, Codex, Node.js, git and Packages.
4. The owner must visit external sites, install tools, execute commands and return to check again.

**Where it works:** The successful empty state has two relatively clear actions and a useful paste shortcut.

**Where it breaks:** The user must understand tool dependencies before experiencing the core benefit of the product. A project can be opened even though parts of the setup remain incomplete.

**Recommended first impression:**

> **Let's get your Mac ready**
>
> Supasito needs a few tools to edit and preview your website.
>
> **1 of 3 ready**
>
> ✓ Website preview  
> ○ Connect your AI assistant  
> ○ Set up version history
>
> **Continue setup**

Technical names and installation commands can remain available inside each step.

**Evidence:** `src/app/Session.tsx:219–265`, `src/app/Checklist.tsx:59–113,135–157`, `src-tauri/src/toolchain.rs:164–207`.

---

## T2 — Adding or opening a site

**User goal:** “I already have a website. How do I open it here?”

The unified site-name/GitHub-link field is one of the most successful parts of the application. It handles existing copies, missing projects, authentication and download progress thoughtfully.

However, non-technical users may enter their public website address. A bare domain is interpreted as a new site name, while a complete website URL produces repository terminology.

Opening a local folder also carries consequences the native folder picker does not explain.

**Recommended changes:**

- Introduce the distinction between a public website address and its editable files.
- Keep the existing unified field.
- Show a trust explanation before running an unfamiliar project's code.
- Provide meaningful cancellation during new-site creation.

**Evidence:** `src/app/Dialogs.tsx:59–135,175–214`, `src/repo.ts:65–72`, `src-tauri/src/lib.rs:106–132`.

---

## T3 — Asking for a change in chat

**User goal:** “Change the headline to say that we now deliver nationwide.”

The first request is easy to understand. The empty composer provides a useful prompt, the agent streams feedback, and there are recognizable Stop and Send controls.

The primary experience becomes harder when the agent asks for permission, a message fails, the user switches projects or a second message is submitted quickly.

**Recommended first-chat guidance:**

> **What would you like to change?**
>
> Try “Make the headline shorter” or select something in the preview.

A single example and a contextual selection action would be sufficient.

**Evidence:** `src/app/Session.tsx:299–375,452–560`, `src/app/Approval.tsx:9–65`, `src/app/store.ts:872–938`.

---

## T4 — Reviewing the live preview

**User goal:** “Show me how this looks on a customer's phone and computer.”

The owner can switch widths, expand the preview, attach a screenshot and select an element. The floating conversation is a useful solution for preserving the editing relationship.

The primary difficulty is that Desktop means the available pane width. At the default application size, this is approximately 720 px. On a smaller window it can be considerably narrower.

An owner could believe they have reviewed the desktop website while seeing a tablet or mobile layout.

**Recommended toolbar hierarchy:**

`Desktop · 1440 px` `Mobile` `Select` `Add note` `•••` **Publish**

Show tablet, reload, browser, screenshot and diagnostics in the overflow menu when space is constrained.

**Evidence:** `src/app/Preview.tsx:10,114–165,174–191`, `src/ui/app.css:48–50,250–263,511–541`, `src-tauri/src/lib.rs:782–793`.

---

## T5 — Pinning notes and Fix all with agent

**User goal:** “I want to collect several changes, then ask the assistant to fix them together.”

Placing and saving a pin is straightforward. Notes contain useful target information, including route, viewport, coordinates and element details.

The workflow becomes ambiguous after multiple pages or devices are involved. The visible pins represent only the current context, while the footer summarizes the entire site.

In the native application, completed agent work does not automatically resolve the notes. That is a defensible decision because the owner should verify the outcome. The interface needs to communicate this explicitly.

**Recommended sequence:**

`3 open notes` → `Ask assistant to fix 3 notes` → `3 changes to review` → `Confirm each change`

Include a navigable list behind the count.

**Evidence:** `src/app/Review.tsx:66–157`, `src/app/store.ts:515–521`, `src/backend.ts:160`, `src/mock.ts:99–127`.

---

## T6 — Running and understanding Agent-Ready

**User goal:** “Can AI assistants understand and recommend my business?”

Clicking the score reveals six checks and a repair action. The overall structure is compact and efficient.

The major problem is the relationship between the score and actual website readiness. A new starter scored zero in the isolated test. The assessment also mixes technical implementation details, discoverability recommendations and owner preferences.

The owner cannot tell whether the result means:

- Their website is broken.
- AI assistants cannot understand it.
- Optional information is missing.
- Supasito simply could not verify the feature.

**Recommended presentation:**

> **AI visibility**
>
> 3 items confirmed · 2 need attention · 1 couldn't be checked
>
> Your website can still be published.
>
> **Review suggestions**

Each result should explain the business consequence, confidence and recommended action.

**Evidence:** `src/agentReady.ts:57–77`, `src-tauri/src/readiness.rs:16–77`, `src/app/Review.tsx:21–59`.

---

## T7 — Editing Site Memory

**User goal:** “Remember our prices, brand language and design preferences.”

Business & Offer and Brand Voice & Tone correspond well to an owner's mental model.

The interface becomes less approachable with “Raw Rules”, `CLAUDE.md` and the fourth guided field about `llms.txt` and JSON-LD.

The active indicator is also ambiguous. The bundled starter contains technical instructions, so Memory active appears even when all guided business fields are empty.

**Recommended guided fields:**

- About your business
- Products, services and prices
- How your brand should sound
- Design preferences
- Things the assistant should always remember

Put the original technical file under **Advanced → View instructions file**.

**Evidence:** `src/app/Dialogs.tsx:435–483`, `src/memory.ts:1–44`, `src/app/store.ts:623–626,1154–1177`.

---

## T8 — Publishing through the safety check

**User goal:** “I have checked everything. Make these changes live safely.”

This is the most consequential journey in Supasito.

The four-point preflight is a strong concept. Its present implementation conflates several different confidence levels, provides a generic repair action, and allows publication despite serious warnings.

The owner must also interpret hosting commands, commit options, pushes, branches and Git errors.

The first publication should establish a hosting connection. Subsequent publication should be a short, predictable confirmation.

**Recommended final confirmation:**

> **Publish to your live website?**
>
> `www.example.com`
>
> ✓ Latest changes reviewed  
> ✓ Website build passed  
> ✓ Desktop and mobile reviewed  
> ✓ All review notes resolved
>
> 2 optional improvements for AI visibility
>
> **Cancel** **Publish live**

The production action must use the exact reviewed version and destination.

**Evidence:** `src/app/Dialogs.tsx:259–392`, `src/publishChecks.ts:15–43`, `src/app/store.ts:1273–1344`, `src-tauri/src/sites.rs:275–301,471–503`.

---

## T9 — Sending changes for approval

**User goal:** “Let my client see the changes and tell me whether I can publish.”

An owner can create a Markdown summary, copy it and paste it into Slack or email.

However, the summary normally contains a relative route, file paths and technical readiness instructions. It does not contain a verified, externally accessible preview URL.

The separate client view belongs to the experimental Board and explicitly uses a stub link.

**Recommended approval message:**

> **Website changes ready for review**
>
> We updated the pricing headline, improved button visibility and adjusted the mobile layout.
>
> **Review the changes**  
> [Verified preview link]
>
> Please reply with approval or anything you'd like adjusted.

Keep technical details optional and excluded by default.

**Evidence:** `src/app/Review.tsx:143–196`, `src/annotations.ts:30–44`, `src/app/CardDetail.tsx:119–129,160–162`.

---

## T10 — Changes Board

**User goal:** “Manage website improvements and maintenance across my sites.”

The Board presents a promising alternative to conversation history. The lanes, natural-language capture, before/after comparison, client-review panel and decision history create a recognizable task-oriented structure.

Its current implementation is a prototype.

| Subtask | Current behavior | Assessment |
|---|---|---|
| Create a change | Parses free-form text locally into editable fields | Friction |
| Voice capture | Uses browser speech recognition when available | Friction |
| Start agent | Simulated completion timer | Fail |
| Before/after review | Generated sample HTML | Fail for real website review |
| Client approval | Local state, optional reviewer name | Fail for external approval |
| Decision log | Searchable session-scoped records | Friction |
| Recurring maintenance | Calculates dates but does not execute scheduled work | Fail |
| Publish | Changes a demonstration card's stage | Fail for deployment |

The Board should remain explicitly experimental until the underlying workflows exist.

**Evidence:** `src/features.ts:1–4`, `src/app/boardStore.ts:6–27`, `src/board.ts:96–178`, `src/boardPreview.ts:8–45`.

---

# 4. Full findings table and detailed breakdown

## 4.1 Heuristic coverage

| Heuristic | Assessment | Relevant findings |
|---|---|---|
| H1 — Visibility of system status | **Weak** | UX-03, 05, 06, 09, 10, 15, 17, 19, 21, 23, 24, 29 |
| H2 — Match with the real world | **Weak** | UX-02, 08, 10, 12, 13, 14, 16, 18, 20, 25, 30 |
| H3 — User control and freedom | **Weak** | UX-02, 07, 15, 21, 22, 26, 27, 31 |
| H4 — Consistency and standards | **Needs work** | UX-01, 05, 16, 20, 23, 27, 29, 32, 34 |
| H5 — Error prevention | **Critical** | UX-01–04, 06–09, 11–14, 17, 21, 28 |
| H6 — Recognition rather than recall | **Needs work** | UX-18–20, 25–27, 30, 31, 33 |
| H7 — Flexibility and efficiency | **Mixed** | UX-15, 19, 24, 26, 28, 31, 32 |
| H8 — Aesthetic and minimalist design | **Good foundation** | UX-12, 14, 18, 22, 25, 30, 34 |
| H9 — Error recognition and recovery | **Weak** | UX-05, 10, 12, 15–19, 21, 22, 29 |
| H10 — Help and documentation | **Weak** | UX-08, 10, 12–14, 18, 20, 25, 26, 33 |

All ten heuristics are represented in the detailed register below.

### Effort definitions

**Low** — Local copy, presentation, accessibility or straightforward state changes.

**Medium** — Coordinated component and state changes, or a contained native integration.

**High** — New persistence, deployment, agent orchestration, snapshotting or substantial architectural changes.

All file references are repository-relative and refer to the inspected revision.

---

## 4.2 Severity 4 — Usability catastrophes

### UX-01 — Publishing a preview can update the live website

**Severity:** 🔴 4  
**Heuristics:** H4, H5  
**Tasks:** T8, T9  
**Effort:** High

**Screen and implementation**

- `src/app/Dialogs.tsx:290–313,336–350` — `PublishDialog`
- `src/app/store.ts:1277–1327` — `runPublish`
- `src-tauri/src/sites.rs:169–192,275–280` — `Site::refresh`, `git_push`

**Evidence**

The Preview target promises:

> “A shareable test link. The live site doesn't change.”

However, both Commit and Push default to enabled. For hosting commands that are not themselves Git pushes, the publish workflow can execute:

1. Commit the changes.
2. Push the current branch to origin.
3. Execute the preview command.

I reproduced this sequence using the application's store with a simulated backend.

If the current branch is connected to automatic production deployment, that push can update the live website. This is a real configuration supported by hosting services such as [Vercel's Git integration](https://vercel.com/docs/git).

**User impact**

A business owner deliberately chooses the safe option and may inadvertently publish unfinished prices, incorrect information or changes awaiting client approval.

**Recommendation**

Make Create preview an isolated operation.

- Never push the production branch as a side effect of preview creation.
- Use an isolated preview deployment or dedicated preview revision.
- Disable preview creation when isolation cannot be guaranteed.
- Default to the safer target when publishing for the first time.
- Display the actual destination.

Recommended copy:

> **Create a test link**  
> Only people with access to the preview can review these changes. Your live website stays unchanged.

Only make this promise when the deployment strategy guarantees it.

---

### UX-02 — Undo can discard unrelated website edits

**Severity:** 🔴 4  
**Heuristics:** H2, H3, H5  
**Tasks:** T3, T4  
**Effort:** High

**Screen and implementation**

- `src/app/Session.tsx:354–375` — `TurnEnd`
- `src/app/store.ts:1065–1082` — `undoTurn`
- `src-tauri/src/sites.rs:598–623` — `git_restore`
- `src/agent/transcript.ts:398–410` — `filesTouchedInTurn`

**Evidence**

The confirmation promises to put files back the way they were:

> “before this turn?”

The native implementation runs `git checkout -- <file>` for tracked files. This restores the version in the Git index, discarding intervening unstaged changes. [Git's checkout documentation](https://git-scm.com/docs/git-checkout) confirms that behavior.

New files identified as having been created during the turn can also be deleted.

Consider the following sequence:

| Step | Website state |
|---|---|
| Initial version | Original headline |
| Request 1 | Updated headline |
| Request 2 | Updated headline and new price in the same file |
| Owner clicks Undo on request 2 | Both changes can disappear |

The store also uses one global `committedAt` value, so a commit for one site can affect Undo availability on another.

**User impact**

The owner loses work while using the very control intended to protect it.

**Recommendation**

- Capture recoverable, per-site snapshots before agent changes.
- Restore the specific change while preserving intervening edits.
- Detect overlapping changes and offer a comparison.
- Provide Redo.
- Track committed versions separately for each site.
- Report partial restoration honestly.

Until that behavior exists, replace the current promise with an explicit file-level warning and avoid offering unsafe Undo as a routine action.

**Preferred eventual copy:**

> **Undo this change?**  
> Your earlier edits will be kept.
>
> Cancel **Undo change**

---

### UX-03 — Switching sites can redirect messages and attachments to the wrong website

**Severity:** 🔴 4  
**Heuristics:** H1, H3, H5  
**Tasks:** T2, T3  
**Effort:** High

**Screen and implementation**

- `src/app/Session.tsx:452–496` — `Composer`
- `src/app/store.ts:613–648,827–837,872–919` — `selectSite`, `newSession`, `openSession`, `send`
- `src-tauri/src/lib.rs:699–702` — `agent_send`
- `src-tauri/src/state.rs:124–130` — `AppState::agent`

**Evidence**

The composer stores its draft locally. Attachments are shared in the application store. Site selection clears the element selection but does not clear or separate pending attachments.

More seriously, when agent startup finishes, `send()` assigns its returned conversation ID to `currentSessionId` without confirming that the owner is still viewing that site.

**Reproduced in an isolated store test:**

1. Start a conversation on site A.
2. Delay the agent startup response.
3. Switch to site B.
4. Complete startup for site A.
5. Submit another request.

The visible site remained B, but the next message was delivered to A's conversation.

I also confirmed that an attachment added to site A remained present after selecting B.

**User impact**

A person managing several businesses could send a client screenshot to the wrong conversation or accidentally change the wrong website.

**Recommendation**

- Scope drafts, screenshots, attachments and pending submissions to site and conversation IDs.
- Guard asynchronous completions using the same generation checks already used by `selectSite`.
- Validate the relationship between site and conversation at the native boundary.
- Prevent submission during an incomplete site transition.
- Keep the active website's name visible near the composer.

Recommended feedback:

> **Editing Northstar Studio**  
> Your draft for Kaszuby Roasters is saved separately.

---

### UX-04 — Private settings can enter version history despite the privacy promise

**Severity:** 🔴 4  
**Heuristics:** H1, H5  
**Tasks:** T2, T8  
**Effort:** Medium

**Screen and implementation**

- `src/app/Dialogs.tsx:397–429` — `EnvDialog`
- `src-tauri/src/remote.rs:161–178,188–221` — `env_needs`, `env_save`
- `src-tauri/src/sites.rs:283–300` — `git_commit`

**Evidence**

The dialog states that the selected settings file:

> “isn't uploaded to GitHub”

The backend can select an existing `.env` or `.env.local` file, write values to it and subsequently add it to `.gitignore`.

An existing tracked file remains tracked even after its name is added to `.gitignore`. [Git's ignore documentation](https://git-scm.com/docs/gitignore) explicitly describes this distinction.

The later publishing workflow stages changes under the site folder.

The input fields also render private values as ordinary visible text.

**User impact**

An owner may enter a service credential under an explicit privacy assurance and later include it in a repository update. A public repository would make the consequences particularly serious.

**Recommendation**

- Verify that the destination file is untracked and excluded before writing.
- Refuse unsafe destinations and provide a safe alternative.
- Recheck sensitive files before publication.
- Mask sensitive values by default, with a Show action.
- Explain where each value comes from and what it enables.

Recommended failure copy:

> **These settings need a private file**  
> The current file is shared with GitHub. Supasito can create a separate private file on this Mac.
>
> Cancel **Create private file**

---

## 4.3 Severity 3 — Major usability problems

### Publishing, review and confidence

| ID | Finding | Evidence and location | User impact | Recommendation | Effort |
|---|---|---|---|---|---|
| **UX-05** | **Failed publication can display success** · H1, H4, H9 · T8 | `src/app/Dialogs.tsx:314–316,374–386` `PublishDialog`, `src/app/store.ts:1325–1333` `runPublish`, `src-tauri/src/sites.rs:495–502` `run_publish`. Any extracted URL can trigger the done phase even when the command failed. I reproduced a “Published” heading, checkmark and error together. | The owner announces a release that never completed. Retry disappears. | Determine the outcome from explicit success, failure and cancellation states. Only present a deployment URL after successful verification. On failure show **“We couldn't publish your website”**, the last completed step and **Try again**. | Low |
| **UX-06** | **Publication can include changes made after review** · H1, H5 · T8 | `src/app/Dialogs.tsx:303–314,353–361` `PublishDialog`, `src/app/store.ts:1273–1327` `openPublish` and `runPublish`, `src-tauri/src/remote.rs:47–67` `sync`. Publish remains available while the agent is busy. The workflow can bring in newer GitHub changes after confirmation and continue. A failed remote check can also proceed automatically. | Owners cannot be sure the reviewed version is what customers will receive. | Bind publication to a specific reviewed revision. Wait for active edits. If synchronization changes files, return to **“Your website changed since you reviewed it. Review the latest version.”** Re-run relevant checks. | High |
| **UX-07** | **Removing a site silently deletes review notes** · H3, H5 · T2, T5 | `src/app/Dialogs.tsx:223–241` `RemoveSiteDialog` says “Nothing is deleted”, while `src/app/store.ts:674–690` `removeSite` and `src-tauri/src/lib.rs:135–141` `site_remove` remove annotations. Reopening creates a new site ID in `src-tauri/src/sites.rs:87–100`. | A client-review history can disappear permanently after routine sidebar housekeeping. | Preserve notes when removing a site from the sidebar. Associate them with a stable site identity. Make deleting local review data a separate, explicit action with a count and recovery period. | Medium |
| **UX-08** | **Opening a folder silently grants persistent trust** · H2, H5, H10 · T2 | `src-tauri/src/lib.rs:106–132,400–405` `site_pick_folder`, `site_add`, `site_clone`. `src-tauri/src/sites.rs:550–568` `mark_trusted` can write Claude's trust acceptance. `src/app/store.ts:647–659` starts preview automatically. `src-tauri/src/devserver.rs:439–459` `launch` executes the configured command. | “Open a folder” appears to mean viewing files. It can also authorize project behavior and run commands. | For unfamiliar folders, show **“Open and run this website?”** Explain what will run. Offer **Open without running**, **Cancel** and **Trust and open**. Keep project-provided automation permissions separate. | Medium |
| **UX-09** | **The four checks overstate verification** · H1, H5 · T4, T8 | `src/publishChecks.ts:15–32` `publishChecks` infers health from server status and selected log phrases. `src/app/Preview.tsx:114–118` `Preview` records a view when the server is ready. `src/app/store.ts:515–526,1123–1131` does not invalidate viewed widths after ordinary same-page edits. | “Preview & Build” and “Both viewed” can be reassuring even though no production build ran or the latest layout was never reviewed. | Separate preview availability from build verification. Track checks by revision and page. Record a width after the relevant frame loads. Invalidate outdated evidence and offer **Review mobile** or **Run build check** directly. | Medium |
| **UX-10** | **Agent-Ready produces misleading scores** · H1, H2, H9, H10 · T6, T8 | `src/agentReady.ts:11–12,36–71` `auditAgentReadiness`, `src-tauri/src/readiness.rs:16–77` `inspect`. Fixed source files and pattern matching miss generated routes and composed content. The starter scored 0/100 in the isolated test. | A functional new project appears to fail every check, encouraging unnecessary repairs and undermining confidence. | Introduce **Confirmed**, **Needs attention** and **Couldn't verify**. Recognize generated framework routes and inspect rendered local output when available. Exclude unknown checks from definitive failure claims. | High |
| **UX-11** | **The publication scope can exceed the displayed file count** · H1, H5 · T8 | `src-tauri/src/sites.rs:241–272,283–300` `git_status` limits its count to the site folder. `git_commit` stages the folder, then commits the existing index without a matching path restriction. `src/app/Dialogs.tsx:345–350` displays the site-level count. | In a shared repository, previously staged changes outside the site can be included without appearing in the confirmation. [Git commit behavior](https://git-scm.com/docs/git-commit) confirms the index is committed by default. | Generate an exact publication manifest. Isolate unrelated staged changes and prevent confirmation when the actual scope differs. Show **“Review 3 changes”** with an optional file list. | High |
| **UX-12** | **Publishing requires developer knowledge and offers weak recovery** · H2, H8, H9, H10 · T8 | `src/app/Dialogs.tsx:247–256,322–350,365–386` `PublishDialog`, `src/app/store.ts:348–353,1102–1109` `publishFailure`, `src-tauri/src/sites.rs:275–300`. The UI exposes `supasito.json`, hosting commands, commit messages, origin, branches and CLI output. Failed command settings can produce a toast while the editor still closes. | A first-time owner may have no idea where their site is hosted or how to install and authenticate a deployment tool. | Introduce a one-time **Connect your website hosting** flow. Detect the provider, verify authorization and identify the destination. Move commands into Advanced. Keep unsaved settings open after failure. | High |
| **UX-13** | **The starter can retain sample business details through publication** · H2, H5, H10 · T2, T8 | `starters/next/site.ts:5–11` contains `hello@example.com` and `https://example.com`. `starters/next/components/footer.tsx:3–7` displays the email. `src-tauri/src/sites.rs:375–380,411–419` personalizes the name. `src/publishChecks.ts:26–31` has no sample-content check. | Customers may see a placeholder contact address, while share previews and sitemap URLs can point to the wrong domain. | Ask for the public address and contact email before first publication. Detect remaining starter values. Show **“Two sample details are still on your website”** with **Update details**. | Medium |
| **UX-14** | **Optional AI visibility changes are bundled into safety repairs** · H2, H5, H8 · T6, T8 | `src/publishChecks.ts:26–42`, `src/agentReady.ts:62–76`, `src/app/Dialogs.tsx:353–361`. One Fix with agent action can request layout edits, outstanding notes, crawler access and metadata changes. | The owner may intend to repair a display issue and unintentionally request a change to how AI crawlers access the website. | Separate operational problems, outstanding human reviews and optional visibility improvements. Make crawler access a deliberate preference. Show the proposed changes before submitting a broad repair request. | Medium |

### Why UX-09 and UX-10 matter together

The current safety experience gives unrelated signals the same visual authority.

| Current check | What the implementation establishes | What an owner may reasonably assume |
|---|---|---|
| Preview & Build | Local server readiness and absence of recognized recent log errors | The website has been successfully built and tested |
| Mobile & Desktop | Both device modes were recorded for the current route | The latest website was visually reviewed at appropriate widths |
| Open Review Notes | The site has no annotations marked pending | Everyone's feedback is addressed and approved |
| Agent Readiness | A score derived from six local implementation checks | AI services can reliably understand the published website |

The score itself illustrates the problem.

The bundled starter implements crawler rules in `starters/next/app/robots.ts:4–8`, sitemap generation in `starters/next/app/sitemap.ts:4–6`, and page metadata in `starters/next/app/layout.tsx:9–16`.

Yet the scanner's selected source files yielded failures for all six checks.

Conversely, an isolated fixture containing five passing checks and a blanket crawler restriction produced:

| Output | Observed value |
|---|---|
| Score | 83/100 |
| Readiness status | `ready` |
| AI crawler access | Failed |
| Publish warning when other checks pass | `false` |

This is a mismatch between the actual evidence, its presentation and the owner's decision.

A calm product can acknowledge uncertainty without making the interface feel unfinished.

---

### Conversational editing, setup and recovery

| ID | Finding | Evidence and location | User impact | Recommendation | Effort |
|---|---|---|---|---|---|
| **UX-15** | **Messages can disappear before delivery** · H1, H3, H7, H9 · T3 | `src/app/Session.tsx:493–497` `Composer.submit` clears the text immediately. `src/app/store.ts:872–921` `send` exits when the global `sending` flag is active. Failed agent startup restores attachments and selection but does not restore text. The isolated test dropped a rapid second submission. | A long business request can disappear without being delivered or remaining editable. | Store each submission until acknowledged. Show **Sending…** and preserve failed messages with **Retry** and **Edit**. Queue rapid submissions explicitly. | Medium |
| **UX-16** | **Agent selection and recovery can identify the wrong assistant** · H2, H4, H9 · T1, T3 | `src/app/Checklist.tsx:59–65` checks authentication. `src-tauri/src/lib.rs:602–615` `start_agent` chooses an automatic backend using installed paths. `src/agent/codex.ts:286–293` uses `friendlyError` from `src/agent/transcript.ts:124–132`. `src/app/Usage.tsx:94–113` always uses Claude terminology. | An owner with a working Codex installation can be directed toward a signed-out Claude installation. In a reproduced Codex failure, the app recommended `claude auth login`. | Use a shared agent-availability decision across setup, selection and native startup. Generate provider-specific errors and usage information. Offer **Continue with Codex** when available. | Medium |
| **UX-17** | **Permission cards ask owners to approve technical operations without sufficient context** · H1, H2, H5, H9 · T3 | `src/app/Approval.tsx:16–59` `PermissionCard` shows Bash, raw code, serialized input and truncated content. `src/app/store.ts:925–929` marks a request settled before awaiting delivery. `src-tauri/src/agent/codex.rs:283–301` supplies a first file and potentially multiple changes. | Owners may reflexively allow risky actions, misunderstand persistent permission scope or see Allowed after the response failed to reach the agent. | Lead with the purpose and consequence. Show the complete scope under Details. Use **Allow once**, **Decline** and an explicitly scoped persistent permission. Wait for acknowledgement before finalizing the card. | Medium |
| **UX-18** | **First-run setup assumes Terminal literacy** · H2, H6, H8, H10 · T1 | `src/app/Session.tsx:220–265` `Setup` and `Welcome`, `src/app/Checklist.tsx:74–112` `toolRows`, `src-tauri/src/toolchain.rs:133–142,199–207`. Commands include `npm install -g @openai/codex` and global Git configuration placeholders. Git identity checks only the configured email while the interface says “no name set”. | The owner faces an unfamiliar set of tools and may copy example identity values literally or attempt Codex installation before Node is available. | Present a dependency-ordered setup checklist. Ask the owner to choose one assistant. Hide optional alternatives after success. Collect author details through guided fields and explain the purpose of version history. | High |
| **UX-19** | **Outstanding review notes lack a guided verification workflow** · H1, H6, H7, H9 · T5 | `src/app/Review.tsx:66–79,143–155` `Pins` and `ReviewFooter`, `src/app/store.ts:515–521`, `src/backend.ts:160`, `src/mock.ts:99–127`. The footer counts all site notes, while the visible pins are route- and device-specific. Native agent completion leaves notes pending. | The owner sees unresolved notes but may be unable to find them or understand whether the assistant actually addressed them. Repeated Fix all requests are possible. | Add a clickable site-wide note count with page and device labels. Introduce **Open**, **Sent**, **Ready to review**, **Resolved**. Provide **Review next change** after agent completion. | Medium |
| **UX-20** | **Send for approval does not provide a complete client handoff** · H2, H4, H6, H10 · T9 | `src/app/Review.tsx:143–195` `ReviewFooter`, `ApprovalPacket`, `ApprovalSummary`, `src/annotations.ts:32–44` `buildApprovalPacket`, `src/app/CardDetail.tsx:124–128` `CardDetail`. The button is hidden without annotations or annotation mode. The packet uses a relative route and the client link uses `preview.example.invalid`. | Owners may believe they have sent a review or share information the client cannot use. | Provide a persistent **Share for review** action. Create or request a verified preview link, generate a client-readable summary, offer **Copy message** and **Open email**. Until available, label the current action **Copy review summary**. | High |
| **UX-21** | **Site Memory can appear active while empty and discards unsaved work** · H1, H3, H5 · T7 | `src/app/store.ts:623–626,1154–1177`, `src/app/Dialogs.tsx:441–479` `MemoryEditor`, `src/app/App.tsx:60–62`, `src/memory.ts:17–26`. Any nonempty file triggers Memory active. Guided fields only recognize exact headings. The backdrop and Escape close without a dirty-state check. | Existing technical instructions look like saved business knowledge. A person can also lose carefully entered brand instructions accidentally. | Show **Add business details** when guided fields are empty. Distinguish saved business information from advanced instructions. Protect unsaved edits and detect externally changed files before overwriting. | Medium |
| **UX-22** | **Important dialogs and setup content can become inaccessible at small window heights** · H3, H8, H9 · T1, T2, T7, T8 | `src-tauri/src/lib.rs:782–792` sets a minimum window of 980×620. `src/ui/app.css:36,279–295,507` hides body overflow and only applies viewport-constrained scrolling to selected dialog types. `src/app/Dialogs.tsx:519–669` `SettingsDialog` contains a long checklist and agent configuration. | At smaller heights, or with several setup problems, bottom actions and instructions can extend beyond the visible window. This is a layout risk identified from CSS. | Give every modal a shared viewport-bounded, scrollable content area with reachable actions. Make setup screens independently scrollable. Verify at minimum window size and increased text scale. | Low |

### Example redesign — Permission approval

**Current information hierarchy**

```text
Claude wants to use Bash

pnpm exec tsc --noEmit

Allow    Always allow    Deny…
```

**Recommended information hierarchy**

```text
Check your website for errors?

Claude wants to run a check on this website.
It won't publish anything.

⌄ Technical details

Decline                         Allow once
```

The plain-language explanation should be derived from a known operation or reliable information about its effects. Unknown commands should retain a cautious description.

An operation that installs software, deletes files, changes hosting or accesses another service deserves its own explanatory treatment.

---

### Changes Board

| ID | Finding | Evidence and location | User impact | Recommendation | Effort |
|---|---|---|---|---|---|
| **UX-23** | **The Changes Board presents simulated work using real operational language** · H1, H4, H5 · T9, T10 | `src/features.ts:1–4` hides the Board in production by default. `src/app/Board.tsx:58–68` only displays its top-level demo explanation in Tauri. `src/board.ts:117–178` generates agent replies, completion and Live transitions. `src/boardPreview.ts:8–45` generates sample HTML. `src/app/CardDetail.tsx:163–171` explicitly identifies publishing as simulated. | Testers can mistake fabricated progress, before/after examples or client approvals for real work. The Board cannot currently fulfill its implied production purpose. | Keep the production flag off. In enabled builds, show a persistent **Demo workspace** indicator on board and detail screens. Use **Simulate change** and **Simulate publish**. Connect work, snapshots and review state to actual native operations before release. | High |

**Scope qualification:** UX-23 is a major issue for the requested Board experience and for interpreting prototype evaluations. It is not a claim that standard production users currently encounter a simulated publishing action.

---

## 4.4 Severity 2 — Minor usability problems

These issues are generally recoverable, but several affect frequently used controls and can accumulate into significant friction.

| ID | Finding | Evidence and location | User impact | Recommendation | Effort |
|---|---|---|---|---|---|
| **UX-24** | **Recurring maintenance dates imply automation that does not occur** · H1, H7 · T10 | `src/app/BoardParts.tsx:15–24` `Schedule`, `src/board.ts:18–31,130–154` `nextRun`, `transition`, `src/app/boardStore.ts:17–25` `schedule`. The timer handles simulated work completion, never a due `next` date. | A tester may assume a Friday link check will actually run. | Within the demo, label it **Example schedule · Runs manually**. For production, implement durable scheduling, missed-run recovery, clear timezone behavior and execution history. | Low for disclosure, High for automation |
| **UX-25** | **Element selection uses developer vocabulary** · H2, H6, H8 · T4 | `src/app/Session.tsx:435–448` `SelectionChip`, `src-tauri/src/picker.js:123–130` `highlight`. HTML tags, classes, dimensions, selectors and source components receive visual prominence. | The owner has to interpret identifiers such as `h1.hero` to confirm what was selected. | Lead with **“Headline · Fresh coffee delivered”** or **“Button · Book a call”**. Put source details in a tooltip or disclosure. | Low |
| **UX-26** | **Essential shortcuts and floating-panel controls are difficult to discover** · H3, H6, H7, H10 · T3, T4 | `src/app/App.tsx:26–75`, `src/app/ui.ts:43–46`, `src-tauri/src/state.rs:40–44`, `src/app/Session.tsx:76–91,474–478,540–551`, `src/ui/app.css:228–242`. The command hint is hidden by default. Slash commands require prior knowledge. Floating controls measure 18px and the minimized conversation becomes an icon. | Owners may overlook selection, attachments, slash commands, full-width recovery and panel movement. | Show a brief first-use hint, a recognizable **Chat** restore pill and an accessible shortcut reference. Include Supasito-specific commands in native application menus. | Low |
| **UX-27** | **Escape has competing meanings across preview and conversation** · H3, H4, H6 · T3, T4 | `src/app/App.tsx:56–74`, `src/app/Preview.tsx:75–79,141`, `src/app/Session.tsx:79–90`, `src-tauri/src/picker.js:187–195`. In the main window Escape interrupts a busy agent before leaving full width, despite the full-width tooltip advertising Esc. The iframe follows separate logic. | A person trying to restore the normal layout may accidentally interrupt ongoing work. | Establish one dismissal hierarchy across the app and iframe. Close the active tool or overlay first, then leave full width. Use a clearly labeled Stop action for interruption. | Low |
| **UX-28** | **Ramble capture silently selects the first site when the request is ambiguous** · H5, H7 · T10 | `src/board.ts:36–58` `parseRamble`, `src/app/RambleCapture.tsx:51–66,75–90` `RambleCapture`. An unmatched request falls back to `sites[0]` when no filter is selected. | A multi-site owner can prepare work against the wrong business without realizing it. | When several sites are available and no match is confident, show **Choose a website** and require selection before starting. Retain the current editable interpretation fields. | Low |
| **UX-29** | **Native and agent errors frequently expose implementation details** · H1, H4, H9 · T1–T8 | `src/app/App.tsx:116–117`, `src/ui/ErrorBoundary.tsx:12–20`, `src/app/store.ts:545–573,914–919,1377–1386`, `src-tauri/src/capture.rs:35–63`, `src-tauri/src/sites.rs:277–299`. Examples include raw error strings, exit codes, JSON-serialized control errors and Git stderr. | The owner sees a technical failure without knowing whether their work is safe or what to do next. | Introduce a shared error model with a plain-language headline, outcome, next action and collapsed **Technical details**. Give persistent errors a Retry or Help action. | Medium |
| **UX-30** | **Reviewing a change opens a raw Git diff** · H2, H6, H8 · T3, T4 | `src/app/Session.tsx:369–371` `TurnEnd`, `src/app/Dialogs.tsx:486–505` `DiffDialog`, `src-tauri/src/sites.rs:303–326` `git_diff`. “What changed” presents patch syntax against HEAD and may include other uncommitted changes. | The owner expects a visual or business-level explanation and is instead asked to read code. | Lead with a plain-language change summary, affected page links and a visual comparison where available. Place the existing diff under **View technical changes**. | Medium |
| **UX-31** | **Sidebar actions and several dialogs are difficult to operate exclusively by keyboard** · H3, H6, H7 · T2, T7, T8 | `src/app/Rail.tsx:76–93,215–218` uses clickable spans inside site buttons. `src/ui/app.css:73–75` reveals them on hover. `src/app/Dialogs.tsx:232–242,319–321,556–557` uses ordinary containers for several dialogs. Compare `src/app/BoardParts.tsx:27–36`, which uses `showModal()`. | Keyboard and assistive-technology users can struggle to discover site actions, maintain focus or return to their previous location. | Replace nested click targets with independent buttons or a **Site actions** menu. Standardize modal semantics, focus containment, focus restoration and accessible names. | Medium |
| **UX-32** | **Device and comparison behavior differs between the Board and site view** · H4, H7 · T4, T10 | `src/app/CardDetail.tsx:60–77` `Comparison` resets the comparison mode to After when changing devices and records only non-split After views. `src/app/Preview.tsx:114–118,142–147` uses different view-recording behavior. `src/app/Review.tsx:68–76` treats a tablet note as desktop. | Switching devices unexpectedly changes the comparison. A tablet annotation may appear in the desktop review context. | Preserve the selected comparison mode, distinguish all supported viewport types and use one shared definition of a completed review. | Medium |
| **UX-33** | **Help is scattered and difficult to retrieve in context** · H6, H10 · T1–T10 | `src/app/Dialogs.tsx:559–571` `SettingsDialog` offers “Got feedback?” and an email action. `src-tauri/src/lib.rs:767–808` `run` defines no custom Supasito help or command menus. `src/app/Dialogs.tsx:107` sends users to the welcome checklist even when a site may already be open. | A person who encounters unfamiliar terminology or forgets a shortcut must leave their task to find help. | Add a lightweight native Help menu with **Getting started**, **Keyboard shortcuts**, **Publishing your website**, **Check setup** and **Contact support**. Link directly from the relevant error or empty state. | Low |

### Additional Board interpretation

The recurring maintenance issue is rated Severity 2 within the explicitly experimental Board. If automatic maintenance is advertised as a production capability, its absence should be treated as a release-blocking functional gap.

The decision log also uses `sessionStorage` through `src/app/boardStore.ts:6–27`. The search experience in `src/app/DecisionLog.tsx:6–20` is useful, but a production decision history will require persistence beyond a browser or webview session.

---

## 4.5 Severity 1 — Cosmetic consistency

| ID | Finding | Evidence and location | User impact | Recommendation | Effort |
|---|---|---|---|---|---|
| **UX-34** | **Inconsistent vocabulary and capitalization weaken the otherwise calm interface** · H4, H8 · T3–T10 | `src/app/Review.tsx:35–42,151–155`, `src/publishChecks.ts:27–30`, `src/app/Dialogs.tsx:462–466`, `src/app/Board.tsx:61–66`, `src/app/CardDetail.tsx:65–69`. Examples include “Agent-Ready”, “Agent Readiness”, “Agent-Ready Check”, “Phone”, “Mobile”, “New session”, “Conversation”, “Raw Rules” and “Guided Memory”. | Small naming differences make related features feel less connected and add unnecessary interpretation. | Adopt sentence case and one owner-facing vocabulary. Use **Conversation**, **Mobile**, **AI visibility**, **Site memory**, **Review notes** and **Publish live** consistently. | Low |

---

## 4.6 Plain-language and terminology audit

Supasito's language is often empathetic. The installation explanation in the preview is a particularly good example:

> “Websites are built from parts made by other people…”

That style should extend to publishing, website configuration, permission requests and AI visibility.

### Recommended terminology replacements

| Current wording | Recommended primary wording | Technical detail, if requested |
|---|---|---|
| `CLAUDE.md` | Website instructions | Stored in `CLAUDE.md` |
| Raw Rules | Advanced instructions | Edit the original Markdown file |
| Agent-Ready | AI visibility | How easily AI services can understand the site |
| `llms.txt` | A guide for AI assistants | `llms.txt` |
| `JSON-LD` | Structured business information | JSON-LD markup |
| `robots.txt` | Automated visitor permissions | Crawler rules in `robots.txt` |
| AI crawler access | Allow AI services to read public pages | List individual crawler names |
| Sitemap | List of public pages | `sitemap.xml` |
| Canonical URLs | Main address for each page | Canonical URL settings |
| Open Graph tags | How links appear when shared | Open Graph metadata |
| Server-rendered HTML / SSR | Content available as soon as the page loads | Rendering method |
| Repository / repo | Website project | Git repository |
| GitHub repository link | Link to your website's files on GitHub | Repository URL |
| Commit | Save a version | Git commit |
| Commit message | Describe this version | Commit message |
| Push to origin | Upload saved changes to GitHub | Remote name and branch |
| Git diff | Changes to the website | Code differences |
| Initialise git | Turn on version history | Initialize a Git repository |
| Environment variables | Private website settings | Environment variable names |
| `.env.local` | Private settings file | Local file path |
| PATH | Where Supasito looks for installed tools | Shell PATH |
| CLI | Hosting tool or assistant | Command-line application |
| Dev server | Website preview | Local development server |
| Port 3000 is taken | Another program is using the preview address | Port, process and command details |
| MCP servers | Connected services provided by this project | MCP server names and configuration |
| Bash | Run a command on your Mac | Full shell command |
| Production | Live website | Production environment |
| Publish anyway | Publish live with 2 unresolved issues | Exact outstanding checks |
| Send for approval | Copy review summary | Current implementation |
| Session | Conversation | Agent session identifier |

These replacements should preserve access to technical vocabulary for experienced users.

The guiding principle is to present **the consequence first, the implementation on demand**.

---

## 4.7 Visual hierarchy and macOS interaction audit

### A. The existing aesthetic is worth protecting

The warm-neutral surfaces, restrained coral accent, compact typography and limited decorative elements form a coherent identity.

The strongest visual improvements would come from reducing unnecessary decision-making in the interface.

| Area | Current design | Recommended refinement |
|---|---|---|
| Sidebar | Numerous hover actions occupy a site row | One accessible More menu with contextual actions |
| Conversation | Technical steps compete with the agent's answer | Collapse completed technical activity into a summary |
| Preview toolbar | Multiple icon groups, address, review controls and Publish | Prioritize view selection, direct editing, notes and publishing |
| Publishing | Deployment commands and version-control options appear alongside the decision | Place technical configuration in Advanced |
| Readiness | A colored numeric score implies precision | Present meaningful confirmed and unresolved outcomes |
| Approval | Markdown source and file paths | Client-readable preview with optional technical details |
| Setup | Five technical rows compete for attention | One current setup step and a compact progress indicator |

### B. Native window and chrome

**Evidence**

- `src-tauri/tauri.conf.json:12–16` delegates window construction to Rust.
- `src-tauri/src/lib.rs:782–793` creates a 1440×900 window with a 980×620 minimum, overlay titlebar and hidden native title.
- `src/ui/app.css:31–56,217–249` implements the custom titlebar and floating conversation.
- `src-tauri/src/lib.rs:767–822` initializes the native plugins, handles application exit and stops running agents and preview processes.

The deliberate use of the macOS titlebar is appropriate for a compact desktop editor.

The remaining improvement is to integrate the application's commands more deeply with macOS conventions. Current application-specific shortcuts primarily live in JavaScript and tooltips.

**Recommended native menu structure**

| Menu | Commands |
|---|---|
| Supasito | Settings…, Check for Updates…, Quit |
| File | New Site…, Open Website Folder…, New Conversation |
| Edit | Undo Website Change…, Redo Website Change… |
| View | Full-width Preview, Desktop, Mobile, Show Conversation |
| Website | Select Element, Add Review Note, Share for Review…, Publish… |
| Help | Getting Started, Keyboard Shortcuts, Check Setup, Contact Support |

Preserve ordinary text-editing Undo when focus is inside a text field.

### C. Accessibility considerations

The existing CSS already provides a keyboard focus treatment and some reduced-motion handling.

The principal accessibility risks are:

- Hover-only sidebar actions.
- Clickable elements implemented as spans or code blocks.
- Modals without consistent focus handling.
- Device buttons without consistent selected-state semantics.
- Status changes communicated primarily through colored dots.
- Dynamic toast messages without a dedicated live announcement region.
- Small 18px floating-panel controls.
- Preview interactions dependent on pointer selection.

These require manual verification with VoiceOver, keyboard-only navigation, increased text size and reduced motion. This audit makes no formal accessibility-conformance claim.

---

# 5. Recommended fix plan

## Phase 0 — Establish trustworthy editing and publishing

**Priority:** Release blocker

| Workstream | Findings | Required outcome |
|---|---|---|
| Isolate preview deployments | UX-01 | Creating a preview cannot update the live branch |
| Introduce recoverable change history | UX-02 | Undo restores the intended change without discarding unrelated edits |
| Guarantee site and conversation isolation | UX-03 | Rapid site switching cannot redirect requests or attachments |
| Protect private configuration | UX-04 | Sensitive settings cannot be written into tracked files |
| Correct publication result handling | UX-05 | Failed commands always produce failure feedback |
| Bind publication to reviewed revisions | UX-06 | Any changed revision requires appropriate re-review |
| Preserve annotation history | UX-07 | Sidebar removal preserves review notes |
| Align displayed and actual publication scope | UX-11 | No file outside the confirmed scope can be silently committed |

### Acceptance criteria

Before this phase is considered complete:

- A preview operation produces zero pushes to the production branch.
- Editing the same file three times and undoing the last change preserves the first two.
- Changing sites during agent startup never changes the active conversation of the newly selected site.
- An existing tracked settings file is rejected as a private destination.
- A failed deployment containing a help URL always displays a failure state.
- Remote changes introduced after review cannot silently proceed to deployment.
- Removing and reopening a site restores its notes.
- Publishing a subfolder cannot include unrelated staged work.

These are behavior-level release checks. They should be enforced by automated tests wherever possible.

---

## Phase 1 — Make setup and agent interactions understandable

**Priority:** Before recruiting independent non-technical beta users

| Workstream | Findings | Design outcome |
|---|---|---|
| Explain trust before running unfamiliar projects | UX-08 | Owners understand what they authorize |
| Preserve submissions through failure | UX-15 | No request disappears without confirmation |
| Make agent selection and recovery accurate | UX-16 | Every screen identifies the correct assistant |
| Redesign permission requests | UX-17 | Owners understand the action, consequence and permission duration |
| Introduce guided setup | UX-18 | One ordered path through essential prerequisites |
| Standardize scrollable dialogs | UX-22 | Every action remains reachable at minimum window size |
| Improve error handling | UX-29 | Every failure explains the outcome and the next step |

### Recommended onboarding structure

```text
Welcome to Supasito

Edit your website by describing what you want.
You'll see the result before publishing.

──────────────────────────────────────────

1   Connect your AI assistant          ✓
2   Prepare website previews           ✓
3   Set up version history             ○

    Save versions so you can undo changes.

    [ Set up version history ]

──────────────────────────────────────────

View technical details
```

After setup succeeds, replace the checklist with the existing simple site-opening state.

Avoid an extended product tour. Let the first website change teach users how the application works.

---

## Phase 2 — Make review and publication credible

**Priority:** Before positioning Supasito as a safe publishing tool

| Workstream | Findings | Design outcome |
|---|---|---|
| Verify actual preview and build conditions | UX-09 | Users understand which version was checked |
| Improve readiness evidence | UX-10 | Generated websites receive meaningful results |
| Guide hosting setup | UX-12 | Owners connect their host without writing deployment commands |
| Detect sample website details | UX-13 | Default contact and domain values are corrected |
| Separate optional discovery improvements | UX-14 | Owners choose whether to change AI visibility |
| Complete annotation verification | UX-19 | Every note can be located and verified |
| Implement a genuine approval handoff | UX-20 | The recipient can open and review the intended website version |
| Protect and clarify Site Memory | UX-21 | Saved business information is recognizable and recoverable |

### Proposed four-point pre-publish experience

Preserve the compact four-row structure while improving the underlying meaning.

```text
Publish your website
www.example.com

────────────────────────────────────────────

✓  Website build
   The latest version built successfully.

○  Desktop and mobile
   Mobile needs another look.       Review →

✓  Review notes
   All 4 notes resolved.

○  AI visibility
   2 optional improvements.           View →

────────────────────────────────────────────

3 changes since your last publication
Review changes →

                      Cancel   Review mobile
```

After the mobile review succeeds:

```text
                      Cancel    Publish live
```

### Recommended decision rules

| Condition | Treatment |
|---|---|
| Preview running, production build successful | Confirmed |
| Build failed | Block normal live publication and offer repair |
| Agent still editing | Wait for completion |
| Website changed after review | Invalidate affected checks |
| Latest mobile layout unreviewed | Offer direct review |
| Open owner notes | Show the notes and require an informed decision |
| Explicit client approval required | Require approval for the current revision |
| AI visibility improvements available | Optional suggestions |
| Crawler access deliberately restricted | Respect the owner's preference |
| Readiness cannot be determined | Explain what could not be verified |
| Publication destination unknown | Require destination setup |

The normal path should be straightforward. Additional confirmation should appear only when a genuine exception requires a decision.

---

## Phase 3 — Preserve the minimal aesthetic through small usability improvements

**Priority:** Low-cost improvements that can run alongside Phases 0–2

| Finding | Recommended change | Effort |
|---|---|---|
| UX-24 | Clearly label simulated maintenance schedules | Low |
| UX-25 | Replace HTML-first element labels with recognizable content | Low |
| UX-26 | Add first-use hints and a labeled minimized conversation | Low |
| UX-27 | Make Escape behavior predictable | Low |
| UX-28 | Require explicit site selection when ambiguous | Low |
| UX-29 | Add consistent plain-language errors and technical disclosure | Medium |
| UX-30 | Put business-level change summaries before Git diffs | Medium |
| UX-31 | Replace hover-only actions and improve keyboard navigation | Medium |
| UX-32 | Preserve comparison state and standardize viewport definitions | Medium |
| UX-33 | Add a lightweight, contextual Help menu | Low |
| UX-34 | Standardize terminology and capitalization | Low |

The cheapest immediate wins are UX-05, UX-22, UX-25, UX-26, UX-27, UX-28, UX-33 and UX-34.

---

## Phase 4 — Graduate the Changes Board from prototype to production

**Priority:** After the primary website workflow is reliable

**Findings:** UX-23, UX-24, UX-28, UX-32.

The Board has a coherent concept, especially for agencies and owners with multiple websites. Its production architecture should share the same underlying changes, approvals and publishing history as the main website view.

| Capability | Current implementation | Production requirement |
|---|---|---|
| Change capture | Local text parser | Editable request tied to a confirmed website |
| Agent execution | Simulated timer | Actual Claude or Codex session |
| Before/after | Generated example HTML | Real snapshots of the relevant page and revision |
| Review | Local card state | Shared review notes and version-specific decisions |
| Approval | Local name and action | Verifiable decision associated with the reviewed revision |
| Decision history | Session storage | Durable, recoverable local history |
| Maintenance | Calculated dates | Actual execution, missed-run handling and result history |
| Publication | Stage transition to Live | Confirmed publication through the same safe workflow as site view |

### Preserve one mental model

Whether owners start from chat or from the Board, they should encounter the same sequence:

**Request → Change → Preview → Review → Approve → Publish**

The Board should organize that sequence across multiple changes. Site view should let the owner work on a particular change in detail.

A second, independent publishing and approval system would create unnecessary inconsistency.

---

# 6. Recommended validation before release

The next research phase should involve participants who match the actual intended audience.

## Suggested participant profiles

Recruit a first round of six to eight participants across these groups:

- Small-business owners who currently update their own websites.
- Independent consultants and creative professionals.
- Owners who normally ask a developer to make changes.
- People who manage more than one business website.
- At least one person who regularly uses keyboard navigation or assistive technology.

Include both configured Macs and machines missing prerequisites.

## Priority usability tests

| Test | Success criterion |
|---|---|
| First launch on a fresh Mac | Participant can identify what is needed and complete setup without researcher intervention |
| Open an existing website | Participant distinguishes the public website URL from the website project |
| Make a targeted change | Participant changes the intended element independently |
| Undo a change | Earlier work is preserved and the participant understands what was restored |
| Review desktop and mobile | Participant sees the intended layouts and recognizes which version was checked |
| Resolve three notes across two pages | Participant locates, verifies and resolves all three |
| Interpret AI visibility | Participant distinguishes optional improvements from website failures |
| Create a preview | Participant correctly predicts that the live website will remain unchanged |
| Recover from publication failure | Participant recognizes failure and identifies how to continue |
| Request approval | A second person can open the shared version and communicate a decision |
| Switch between websites | No prompts, attachments or edits reach the wrong site |

### Proposed release targets

- **Zero** unintended live publications.
- **Zero** cross-site message or attachment transfers.
- **Zero** unrelated edits lost during Undo.
- **Zero** mistaken publication-success interpretations.
- At least **90% independent completion** for ordinary editing and review tasks in a sufficiently sized validation study.
- At least **80% independent first-run completion** among participants with supported machines and accounts.

These are proposed targets for future measurement, not results from this inspection.

---

# 7. Final recommendation

Supasito's strongest product idea is already visible in its primary interface. The conversation, preview and direct selection tools make website editing feel approachable.

The next investment should be **predictability, reversibility and trustworthy feedback**.

I would prioritize the product roadmap in this order:

1. **Make every edit recoverable.**
2. **Guarantee that previews cannot change the live website.**
3. **Ensure that the website being edited and published is always the intended one.**
4. **Make setup, permissions and errors understandable without developer knowledge.**
5. **Replace misleading readiness signals with verifiable evidence.**
6. **Complete the client-review journey.**
7. **Bring the Changes Board into production using the same underlying workflow.**

The defining quality of a premium tool for website owners is the confidence it creates during consequential moments.

Supasito should allow an owner to answer five questions at any point:

- Which website am I editing?
- What has changed?
- Can I undo it?
- Has anyone else seen or approved it?
- Is it live?

When those answers are consistently clear and accurate, the existing minimal aesthetic will become a significant product advantage.