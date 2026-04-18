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
