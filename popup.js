const $ = (id) => document.getElementById(id);

function render(s) {
  $("auto").checked = s.autoComplete !== false;
  $("autoNext").checked = s.autoNext === true;
  $("nextSec").value = s.autoNextIntervalSec || 2;
  $("userProgram").value = s.userProgramId || "";
  $("assetId").value = s.lastAssetId || "";
  $("pAuth").className = "pill " + (s.authToken ? "y" : "n");
  $("pProg").className = "pill " + (s.userProgramId ? "y" : "n");
  $("pAsset").className = "pill " + (s.lastAssetId ? "y" : "n");
  $("status").textContent = s.status || "";
  if (s.lastCompletion) {
    $("status").textContent += "  |  Last: " + new Date(s.lastCompletion.at).toLocaleTimeString();
  }
  const n = (s.completedAssetIds || []).length;
  $("status").textContent += "  |  Completed: " + n;
}

function refresh() {
  chrome.runtime.sendMessage({ type: "getState" }, render);
}
refresh();
setInterval(refresh, 1500);

$("auto").addEventListener("change", (e) => {
  chrome.runtime.sendMessage({ type: "setAuto", value: e.target.checked });
});
$("autoNext").addEventListener("change", (e) => {
  chrome.runtime.sendMessage({ type: "setAutoNext", value: e.target.checked });
});
$("nextSec").addEventListener("change", (e) => {
  chrome.runtime.sendMessage({ type: "setAutoNextInterval", value: e.target.value });
  e.target.value = Math.max(1, parseInt(e.target.value, 10) || 2);
});
$("userProgram").addEventListener("change", (e) => {
  chrome.runtime.sendMessage({ type: "setUserProgram", value: e.target.value.trim() });
});
$("refresh").addEventListener("click", refresh);
$("complete").addEventListener("click", () => {
  $("status").textContent = "Sending…";
  chrome.runtime.sendMessage({ type: "manualComplete" }, (res) => {
    if (res?.ok) $("status").textContent = "✅ Sent successfully";
    else $("status").textContent = "❌ " + (res?.error || "Failed");
    setTimeout(refresh, 500);
  });
});
