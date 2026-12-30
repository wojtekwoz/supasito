# Supasito — UI/UX design audit + polish (round 2)

You are a senior product designer-engineer. The owner, Wojtek, is a designer and expects top-tier quality, not a template. His words: "ask codex to run ux ui audit and apply nn group and linear design advice on it. for example in sidebar there is a list of sites that could be a dropdown (but a good designed one)".

Branch: `feat/ui-polish` (created from `feat/ux-audit`, which holds yesterday's NN/g usability/safety fixes). Work only on this branch.

## Inputs
- Yesterday's audit: `ux-audit/previous-UX-AUDIT-raw.md`. Its safety and behaviour fixes (publish isolation, undo, honest failure states, reviewed-version checks, etc.) MUST stay intact.
- Before screenshots of the current UI (dev server with the Changes Board hidden, as in production): `ux-audit/ui-audit-2/before/`
  - 01-sidebar (sidebar with many sites, `?sites=many`), 02-switcher-open (existing "All sites…" menu), 03-site-view (`?sites=two`), 04-agent-ready, 05-site-memory, 06-publish, 07-settings, 08-first-launch (`?sites=none&sitesFolder=unset`), 09-empty-no-sites.
- A dev server is already running at http://localhost:1421 with `VITE_FEATURE_BOARD=false` (production-like). Playwright is at `/usr/local/lib/node_modules/playwright` (require it by absolute path). Browser-mode mock: `?sites=none|two|many`, `?sitesFolder=unset`. You may take your own screenshots into `ux-audit/ui-audit-2/`.

## Step 1 — Audit
Audit the current UI screen by screen: sidebar, site view (chat/agent panel + preview toolbar), publish flow, agent-ready (AI visibility) check, site memory, review notes/annotate, settings, first launch, and empty/error/loading states.
Evaluate against NN/g's 10 usability heuristics AND Linear design principles (linear.app): calm and quiet surfaces, dense but clear, keyboard-first, Cmd-K command menu, subtle 1px borders instead of heavy fills, tight consistent typography scale, restrained colour (one accent used sparingly), fast subtle transitions (120–180ms), excellent empty states, consistent iconography, clear hover/focus/active states.
Write a ranked findings list to `ux-audit/UI-AUDIT-2.md`: for each finding — screen, heuristic/principle violated, severity (1–4), what is wrong (concrete, visible), proposed fix. Put the sidebar site switcher first. Keep it readable; plain English.

## Step 2 — Implement the top fixes
Start with the **sidebar site switcher**. Replace the flat list of sites in the sidebar with a Linear/Arc-style workspace/site switcher at the top of the sidebar:
- Trigger: shows the current site's favicon (or a tasteful generated monogram/initial tile if no favicon is available — derive from the site name, deterministic colour kept very muted) and the site name, with a chevron up/down affordance. Full-width row, subtle hover, clear focus ring.
- Opens a well-designed popover anchored to the trigger: search/filter input on top, list of sites with favicon/monogram + name (+ muted path or status), current site marked with a check, starred sites grouped or pinned first, keyboard navigation (↑ ↓, Enter, Escape closes, type to filter), shortcut hints (⌘1–9 for the first sites, and ⌘K / ⌘⇧O shown subtly), each site's status where known (live, unpublished changes, agent working) shown as a small quiet indicator, site actions (star, rename, remove, reveal) reachable without clutter, and "Add site" / "Open folder" at the bottom.
- Accessible: role=listbox/option or menu semantics, aria-expanded, aria-activedescendant, focus management (focus returns to trigger on close), visible focus ring, Escape closes, click outside closes.
- Keep existing capabilities: starring, renaming, removing, opening folder, new site/GitHub link, the conversations list below stays. Keep ⌘⇧O working. Works with 0, 1, 2 and 14 sites. If the Changes Board is enabled (dev only), it must still be reachable; do not enable the board in production and do not change `src/features.ts` defaults.

Then the rest, in priority order:
- Visual hierarchy: make the primary action on each screen obvious; quiet the secondary chrome.
- Spacing and typography scale: define and apply consistent tokens (type sizes, line heights, spacing steps, radii) in `src/ui/app.css`.
- Consistent iconography: one stroke width, one size grid (see `src/ui/Icons.tsx`).
- Hover / focus / active / selected states consistent across rows, buttons, chips, inputs.
- Keyboard shortcuts: add a command palette (⌘K) if feasible — switch site, new conversation, publish, site memory, AI visibility, settings, toggle preview width, etc. Show shortcuts in tooltips/menus. Don't break existing shortcuts.
- Empty, loading and error states: helpful, calm, with one clear next action.
- Dialogs (publish, settings, site memory) and popovers (AI visibility): consistent header, padding, footer buttons, widths.
- First launch: a polished, welcoming empty state.

Constraints:
- Keep existing behaviour and all safety fixes intact. Don't change backend semantics.
- Keep the dark theme coherent; don't introduce a new colour scheme.
- The Changes Board stays behind VITE_FEATURE_BOARD; you may polish it, don't enable it in production.

## Step 3 — Verify
- Run `pnpm run test:ui`, `pnpm exec tsc --noEmit`, `pnpm run build`, and `cd src-tauri && export PATH="$HOME/.cargo/bin:$PATH" && cargo test`. Fix any failures you introduced. (Use `npm_config_cache=/tmp/npm-cache-supasito` if you need npm/pnpm installs.)
- Take after screenshots of the same screens into `ux-audit/ui-audit-2/after/` and look at them. Fix anything misaligned, cramped, low-contrast or cheap-looking. Iterate until it looks like a Linear-quality product.
- Update `ux-audit/UI-AUDIT-2.md` with a "What changed" section mapping findings to changes, and list anything left open.

## Step 4 — Commit
Commit locally on `feat/ui-polish` (you may make several commits). If the sandbox makes `.git` read-only, leave changes in the working tree and say so.

## Strict rules
- Do NOT push, merge to main, release, deploy, publish, or send anything to anyone. Do not touch other machines or folders outside this repo (except /tmp). Do not use ~/open.
- Finish with a short summary: commits, top findings and what changed, test results, open items.

