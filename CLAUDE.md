# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Chrome Manifest V3 extension ("upGrad Auto Complete Lesson") that automatically marks video lessons as completed on the upGrad LXP platform (`*.upgrad.com`). It works by intercepting the page's own network traffic to capture an auth token and asset/program IDs, then replaying a GraphQL mutation to mark the lesson complete.

There is no build step, package manager, or test suite — it's five plain JS/HTML files loaded directly by Chrome. To develop: load the repo as an unpacked extension via `chrome://extensions` → "Load unpacked", then reload the extension after editing files (content/inject scripts also require a page refresh to re-inject).

## Architecture

The extension is split across an isolated/page-context boundary because Chrome content scripts cannot hook `fetch`/`XMLHttpRequest` in the page's own JS context:

1. **`inject.js`** — runs in the page's own JS context (injected via a `<script>` tag, not as a content script). Monkey-patches `window.fetch` and `XMLHttpRequest` to eavesdrop on every request/response the upGrad SPA makes, then `postMessage`s the captured `{url, auth, reqBody, respBody, status}` back to the page.
2. **`content.js`** — a content script (`run_at: document_start`, `all_frames: true`) that injects `inject.js` into the page and relays its `postMessage` traffic to the background service worker via `chrome.runtime.sendMessage`. It also hosts the **auto-click Next** feature: when `autoNext` is on (read live from `chrome.storage.local` + `storage.onChanged`, no message round-trip), it finds the player's "next" button via a scoring heuristic (`aria-label`/`title`/`data-testid`/class containing "next", material icon names like `chevron_right`/`arrow_forward`, or bare `>`/`›` text; must be visible; score ≥ 6) and fires a full synthetic pointer/mouse event sequence (pointerdown→mousedown→pointerup→mouseup→click, the "stronger" dispatch version) every `autoNextIntervalSec` seconds, then reports `{type: "nextClick"}` to background for the counter.
3. **`background.js`** — the service worker and source of truth for extension state (`chrome.storage.local`). It:
   - Parses relayed network traffic to harvest the Bearer auth token, `userProgram` id, and video `asset` id (via regex/JSON traversal in `handleCaptured`/`findAssetId`).
   - Captures the asset id from **two** independent sources, both funneled through `maybeAutoComplete()`: (a) a "video asset fetch" response heuristic (URL contains `asset`, body length between 0–2000 chars), and (b) any GraphQL request body containing a literal `"asset":"<24-hex-id>"` variable — the latter fires as soon as a lesson is opened in the SPA (query for lesson/progress data), *before* the video ever plays, which is what makes auto-complete work without playing the video or reloading the page.
   - `maybeAutoComplete(assetId)` fires `completeLesson()` only when the id actually changed, `autoComplete` is on, and the id isn't already in `state.completedAssetIds` — this dedup list prevents re-firing the mutation every time the user revisits an already-completed lesson.
   - `completeLesson()` POSTs the `updateAssetForUserProgram` GraphQL mutation directly to `https://lxp-api.upgrad.com/graphql` using the captured token/program/asset ids, and records the id in `completedAssetIds` on success.
   - Exposes a small message-based RPC (`getState`, `setAuto`, `setAutoNext`, `setAutoNextInterval`, `setUserProgram`, `manualComplete`, `nextClick`) for the popup/content script. `manualComplete` always calls `completeLesson` directly, bypassing the dedup guard, so the user can force-resend on demand.
4. **`popup.html` / `popup.js`** — the toolbar popup UI. Polls background state every 1.5s, shows capture status (token/program/asset as pills), lets the user toggle auto-complete, toggle auto-click Next (with an interval-seconds input, min 1s), edit the userProgram ID, and manually trigger completion.

State (`authToken`, `userProgramId`, `lastAssetId`, `autoComplete`, `lastCompletion`, `status`, `completedAssetIds`, `autoNext`, `autoNextIntervalSec`, `nextClicks`) lives entirely in `background.js`'s in-memory `state` object, persisted to `chrome.storage.local` on every change and hydrated on service worker startup. The auto-next toggle lives in the same storage keys so `content.js` can react via `storage.onChanged` even when the service worker is asleep.

## Key invariants when editing

- `completeLesson` requires both `authToken` and `userProgramId` to be captured already (from having opened a real lesson page) — there's no login flow of its own.
- Asset/program IDs are validated against a 24-char hex regex (`/^[a-f0-9]{24}$/`), matching MongoDB ObjectId format used by the upGrad backend.
- Any change to `inject.js` must keep the `postMessage` shape (`{__upgradAuto: true, ...}`) in sync with what `content.js` expects to relay, and the `{type: "response", url, auth, reqBody, respBody, status}` shape in sync with `handleCaptured` in `background.js`.
