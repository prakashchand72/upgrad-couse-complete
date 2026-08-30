const GRAPHQL_URL = "https://lxp-api.upgrad.com/graphql";

let state = {
  authToken: "",
  userProgramId: "",
  lastAssetId: "",
  autoComplete: true,
  lastCompletion: null,
  status: "Waiting for lesson page…",
  completedAssetIds: [],
  autoNext: false,
  autoNextIntervalSec: 2,
  nextClicks: 0
};

chrome.storage.local.get(null, (d) => {
  state = { ...state, ...d };
});

function save() {
  chrome.storage.local.set(state);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.__upgradAuto && msg.type === "response") {
    handleCaptured(msg);
    return;
  }
  if (msg.type === "getState") { sendResponse(state); return; }
  if (msg.type === "setAuto") { state.autoComplete = !!msg.value; save(); sendResponse({ ok: true }); return; }
  if (msg.type === "setAutoNext") { state.autoNext = !!msg.value; save(); sendResponse({ ok: true }); return; }
  if (msg.type === "setAutoNextInterval") { state.autoNextIntervalSec = Math.max(1, parseInt(msg.value, 10) || 2); save(); sendResponse({ ok: true }); return; }
  if (msg.type === "nextClick") {
    state.nextClicks = (state.nextClicks || 0) + 1;
    state.status = "⏭ Auto-clicked Next (" + state.nextClicks + ")";
    save();
    return;
  }
  if (msg.type === "setUserProgram") { state.userProgramId = msg.value; save(); sendResponse({ ok: true }); return; }
  if (msg.type === "manualComplete") {
    completeLesson(state.lastAssetId).then((r) => sendResponse({ ok: true, data: r })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

function handleCaptured({ url, auth, reqBody, respBody, status }) {
  if (!url || !url.includes("lxp-api.upgrad.com")) return;

  // Capture auth token
  if (auth && auth.startsWith("Bearer") && state.authToken !== auth) {
    state.authToken = auth;
    save();
    state.status = "🔑 Token captured";
  }

  // Capture userProgram from any GraphQL body
  if (reqBody && reqBody.includes("userProgram")) {
    const m = reqBody.match(/"userProgram"\s*:\s*"([a-f0-9]{24})"/);
    if (m && state.userProgramId !== m[1]) {
      state.userProgramId = m[1];
      save();
    }
  }

  // Filter: URL contains "asset" and response length ~417 (video asset fetch)
  const len = respBody ? respBody.length : 0;
  if (url.toLowerCase().includes("asset") && len > 0 && len < 2000) {
    // Try to extract asset id
    try {
      const json = JSON.parse(respBody);
      const assetId = findAssetId(json);
      if (assetId) {
        state.status = "🎯 Asset captured: " + assetId;
        maybeAutoComplete(assetId);
      }
    } catch (e) {}
  }

  // Also capture assetId from GraphQL requests (lesson query on navigation,
  // updateAssetForUserProgram mutation, etc.) — this fires as soon as you open
  // a lesson in the sidebar, before the video ever plays.
  if (reqBody && reqBody.includes('"asset"')) {
    const m = reqBody.match(/"asset"\s*:\s*"([a-f0-9]{24})"/);
    if (m) {
      state.status = "🎯 Asset ID from GraphQL: " + m[1];
      maybeAutoComplete(m[1]);
    }
  }
}

// Records a captured asset id and, if it's new and not already completed,
// fires completeLesson. Shared by every capture path so a lesson gets
// auto-completed the moment its id shows up — no video play or reload needed.
function maybeAutoComplete(assetId) {
  const changed = assetId !== state.lastAssetId;
  state.lastAssetId = assetId;
  save();
  if (changed && state.autoComplete && !state.completedAssetIds.includes(assetId)) {
    completeLesson(assetId).catch(console.error);
  }
}

function findAssetId(obj) {
  if (!obj || typeof obj !== "object") return null;
  const idRx = /^[a-f0-9]{24}$/;
  if (obj._id && typeof obj._id === "string" && idRx.test(obj._id)) return obj._id;
  if (obj.id && typeof obj.id === "string" && idRx.test(obj.id)) return obj.id;
  if (obj.asset && typeof obj.asset === "string" && idRx.test(obj.asset)) return obj.asset;
  if (obj.assetId && typeof obj.assetId === "string" && idRx.test(obj.assetId)) return obj.assetId;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v && typeof v === "object") {
      const r = findAssetId(v);
      if (r) return r;
    }
  }
  return null;
}

async function completeLesson(assetId) {
  if (!assetId) throw new Error("No asset id");
  if (!state.authToken) throw new Error("No auth token (open a lesson first)");
  if (!state.userProgramId) throw new Error("No userProgram id (open a lesson first)");

  const payload = {
    operationName: "updateAssetForUserProgram",
    variables: {
      where: { asset: assetId, userProgram: state.userProgramId },
      data: { status: "completed", source: "web", timeSpent: 1 }
    },
    query: `mutation updateAssetForUserProgram($data: UpdateUserProgramAssetDataInput!, $where: UserProgramAssetWhereInput!) {
      updateAssetForUserProgram(data: $data, where: $where) {
        status timeSpent
        children { status asset { code assetType { type } } }
      }
    }`
  };

  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": state.authToken,
      "apollographql-client-name": "prism-learner",
      "apollographql-client-version": "1.0",
      "role": "learner",
      "origin": "https://www.upgrad.com",
      "referer": "https://www.upgrad.com/"
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  state.lastCompletion = { assetId, at: Date.now(), data };
  state.status = "✅ Completed " + assetId;
  if (!state.completedAssetIds.includes(assetId)) {
    state.completedAssetIds.push(assetId);
    if (state.completedAssetIds.length > 300) state.completedAssetIds.shift();
  }
  save();
  return data;
}
