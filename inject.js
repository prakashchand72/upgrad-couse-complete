(function () {
  const send = (payload) => {
    window.postMessage({ __upgradAuto: true, ...payload }, "*");
  };

  // Hook fetch
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const req = args[0];
      const url = typeof req === "string" ? req : req.url;
      const init = args[1] || {};
      const headers = init.headers || (typeof req !== "string" ? req.headers : {}) || {};
      let auth = "";
      if (headers instanceof Headers) auth = headers.get("authorization") || "";
      else if (Array.isArray(headers)) {
        const h = headers.find(([k]) => k.toLowerCase() === "authorization");
        auth = h ? h[1] : "";
      } else {
        auth = headers.authorization || headers.Authorization || "";
      }
      const body = init.body && typeof init.body === "string" ? init.body : "";
      // clone to read
      const clone = res.clone();
      clone.text().then((text) => {
        send({ type: "response", url, auth, reqBody: body, respBody: text, status: res.status });
      }).catch(() => {});
    } catch (e) {}
    return res;
  };

  // Hook XHR
  const OrigXHR = window.XMLHttpRequest;
  function NewXHR() {
    const xhr = new OrigXHR();
    let _url = "", _headers = {}, _body = "";
    const origOpen = xhr.open;
    xhr.open = function (m, u) { _url = u; return origOpen.apply(xhr, arguments); };
    const origSetHeader = xhr.setRequestHeader;
    xhr.setRequestHeader = function (k, v) { _headers[k.toLowerCase()] = v; return origSetHeader.apply(xhr, arguments); };
    const origSend = xhr.send;
    xhr.send = function (b) { _body = b || ""; return origSend.apply(xhr, arguments); };
    xhr.addEventListener("load", function () {
      try {
        send({
          type: "response",
          url: _url,
          auth: _headers["authorization"] || "",
          reqBody: typeof _body === "string" ? _body : "",
          respBody: xhr.responseText || "",
          status: xhr.status
        });
      } catch (e) {}
    });
    return xhr;
  }
  NewXHR.prototype = OrigXHR.prototype;
  window.XMLHttpRequest = NewXHR;

  console.log("[upGradAuto] hooks installed");
})();
