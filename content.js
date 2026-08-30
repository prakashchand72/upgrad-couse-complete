// Inject page-context hook
const s = document.createElement("script");
s.src = chrome.runtime.getURL("inject.js");
s.onload = () => s.remove();
(document.head || document.documentElement).appendChild(s);

// Relay page messages to background
window.addEventListener("message", (e) => {
  if (!e.data || !e.data.__upgradAuto) return;
  chrome.runtime.sendMessage({ __upgradAuto: true, ...e.data });
});

// ---- Auto-click Next button ----
let nextTimer = null;
let autoNext = false;
let autoNextSec = 2;

const ICON_WORDS = ["chevron_right", "arrow_forward", "navigate_next", "skip_next", "arrow_forward_ios"];

function isVisible(el) {
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2;
}

function nextScore(el) {
  let meta = "";
  for (const a of ["aria-label", "title", "data-testid"]) {
    const v = el.getAttribute(a);
    if (v) meta += " " + v;
  }
  if (typeof el.className === "string") meta += " " + el.className;
  meta = meta.toLowerCase();
  const txt = (el.textContent || "").trim();
  let score = 0;
  if (meta.includes("next")) score += 10;
  if (ICON_WORDS.some((w) => meta.includes(w))) score += 8;
  if (txt.length > 0 && txt.length <= 12 && txt.toLowerCase() === "next") score += 8;
  if ([">", "»", "›", "→"].includes(txt)) score += 6;
  return score;
}

function findNextButton() {
  const els = document.querySelectorAll('button, [role="button"], [class*="next" i], [aria-label], [title]');
  let best = null;
  let bestScore = 0;
  for (const el of els) {
    if (el.disabled || !isVisible(el)) continue;
    const sc = nextScore(el);
    if (sc > bestScore) { bestScore = sc; best = el; }
  }
  return bestScore >= 6 ? best : null;
}

// Fakes a real browser-level click (the "stronger version"): full
// pointer/mouse event sequence ending in one bubbling click event.
function fireClick(el) {
  const o = { bubbles: true, cancelable: true, view: window };
  const seq = [
    [PointerEvent, "pointerdown"], [MouseEvent, "mousedown"],
    [PointerEvent, "pointerup"], [MouseEvent, "mouseup"],
    [MouseEvent, "click"]
  ];
  for (const [T, type] of seq) {
    try { el.dispatchEvent(new T(type, o)); }
    catch (e) { el.dispatchEvent(new MouseEvent(type, o)); }
  }
}

function nextTick() {
  if (!autoNext) return;
  const el = findNextButton();
  if (!el) return;
  fireClick(el);
  try { chrome.runtime.sendMessage({ type: "nextClick" }); } catch (e) {}
}

function setNextTimer() {
  if (nextTimer) { clearInterval(nextTimer); nextTimer = null; }
  if (!autoNext) return;
  nextTimer = setInterval(nextTick, Math.max(1, autoNextSec) * 1000);
}

chrome.storage.local.get(["autoNext", "autoNextIntervalSec"], (d) => {
  autoNext = d.autoNext === true;
  autoNextSec = d.autoNextIntervalSec || 2;
  setNextTimer();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.autoNext) autoNext = changes.autoNext.newValue === true;
  if (changes.autoNextIntervalSec) autoNextSec = changes.autoNextIntervalSec.newValue || 2;
  setNextTimer();
});
