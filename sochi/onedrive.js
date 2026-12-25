// OneDrive access for Sổ chi (same source as Miotan): sign-in (authorization code + PKCE, no secret) and files in the app's own folder.
// The only permission asked for is Files.ReadWrite.AppFolder, so nothing else in the OneDrive can be read.
var OneDrive = (function () {
  const CLIENT = "2d984c8b-5df1-474d-b9a6-4aa14707fd50", AUTH = "https://login.microsoftonline.com/consumers/oauth2/v2.0/";
  const SCOPE = "Files.ReadWrite.AppFolder offline_access", ROOT = "https://graph.microsoft.com/v1.0/me/drive/special/approot", KEY = "sochi-auth";
  const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, ""), CHUNK = 320 * 1024 * 16;      // 5 MB; must be a multiple of 320 KB
  const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const rnd = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  class SignIn extends Error {}
  async function signIn(quiet) {
    const verifier = rnd(), state = rnd(); localStorage.setItem(KEY + "-pkce", JSON.stringify({ verifier, state }));
    const challenge = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    location.href = AUTH + "authorize?" + new URLSearchParams({ client_id: CLIENT, response_type: "code", redirect_uri: REDIRECT, scope: SCOPE, state, code_challenge: challenge, code_challenge_method: "S256", ...(quiet ? { prompt: quiet === true ? "none" : quiet } : {}) });
  }
  // Microsoft ends each sign-in after 24 hours. Renewing early, when the app opens, usually needs no tap at all.
  const age = () => (Date.now() - (load().since || 0)) / 3600000;
  async function token(params) {
    const r = await fetch(AUTH + "token", { method: "POST", body: new URLSearchParams({ client_id: CLIENT, scope: SCOPE, ...params }) }), j = await r.json();
    if (!r.ok) { if (r.status >= 500 || r.status === 429) throw Error("Microsoft đang bận, hãy thử lại"); if (params.grant_type === "refresh_token") localStorage.removeItem(KEY); throw new SignIn(j.error_description ? j.error_description.split("\n")[0] : "Không đăng nhập được"); }
    const a = { access: j.access_token, refresh: j.refresh_token || load().refresh, until: Date.now() + (j.expires_in - 120) * 1000, since: params.code ? Date.now() : load().since || Date.now() };
    localStorage.setItem(KEY, JSON.stringify(a)); return a;
  }
  // Call once when the page opens: finishes a sign-in that is coming back from Microsoft. True when signed in.
  async function start() {
    const q = new URLSearchParams(location.search);
    if (q.has("code") || q.has("error")) {
      let p = {}; try { p = JSON.parse(localStorage.getItem(KEY + "-pkce")) || {}; } catch {} localStorage.removeItem(KEY + "-pkce"); history.replaceState(null, "", location.pathname);
      if (q.has("error") && load().refresh) return true;            // the quiet renewal was refused: the current sign-in still works
      if (/^(login|interaction|consent)_required$/.test(q.get("error"))) return false;
      if (q.has("error")) throw new SignIn(q.get("error_description") || q.get("error"));
      if (!p.state || p.state !== q.get("state")) throw new SignIn("Phiên đăng nhập không khớp, hãy thử lại");
      await token({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: REDIRECT, code_verifier: p.verifier });
    }
    return !!load().refresh;
  }
  let renewing = null;
  async function access() {
    const a = load(); if (a.access && Date.now() < a.until) return a.access; if (!a.refresh) throw new SignIn("Cần đăng nhập OneDrive");
    renewing = renewing || token({ grant_type: "refresh_token", refresh_token: a.refresh }).finally(() => renewing = null); return (await renewing).access;
  }
  const at = p => ROOT + (p ? ":/" + p.split("/").map(encodeURIComponent).join("/") + ":" : "");
  async function call(url, o = {}) {
    const r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: "Bearer " + await access() } });
    if (r.status === 204) return null; const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = Error((j.error && j.error.message) || "Lỗi OneDrive " + r.status); e.status = r.status; throw e; } return j;
  }
  const write = (path, data, etag) => call(at(path) + "/content", { method: "PUT", headers: { "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) }, body: JSON.stringify(data) });
  const putFile = (path, blob) => call(at(path) + "/content", { method: "PUT", headers: { "Content-Type": blob.type || "application/octet-stream" }, body: blob });
  const ITEM = "https://graph.microsoft.com/v1.0/me/drive/items/", item = (id, x = "") => call(ITEM + id + x);
  const patch = (id, body) => call(ITEM + id, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
// A folder in the app's own folder, made if missing. OneDrive refuses ("Invalid request") to create one through the special "approot" address, so it goes through that folder's id.
  async function folder(name) {
    try { return await info(name); } catch (e) { if (e.status !== 404) throw e; }
    try { return await call(ITEM + (await info("")).id + "/children", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }) }); } catch (e) { if (e.status === 409) return info(name); throw e; }
  }
  const bytes = async path => { const r = await fetch((await info(path))["@microsoft.graph.downloadUrl"], { cache: "no-store" }); if (!r.ok) throw Error("Không đọc được file"); return r.arrayBuffer(); };
  // Word → PDF, made by Microsoft's own converter so it looks as it does in Word (iPhone's converter loses the layout)
  const pdf = async id => { const r = await fetch(ITEM + id + "/content?format=pdf", { headers: { Authorization: "Bearer " + await access() } }); if (!r.ok) throw Object.assign(Error("OneDrive chưa tạo được PDF"), { status: r.status }); const b = await r.blob(); if (await b.slice(0, 5).text() !== "%PDF-") throw Error("OneDrive chưa tạo được PDF"); return b; };
  const info = path => call(at(path));
  // The file itself comes from a short-lived address that takes no sign-in header.
  async function read(path) { const r = await fetch((await info(path))["@microsoft.graph.downloadUrl"], { cache: "no-store" }); if (!r.ok) throw Error("Không đọc được file"); return r.json(); }
  const list = async path => { try { const all = []; for (let u = at(path) + "/children?$top=200"; u;) { const j = await call(u); all.push(...j.value); u = j["@odata.nextLink"]; } return all; } catch (e) { if (e.status === 404) return []; throw e; } };
  const remove = id => call(ITEM + id, { method: "DELETE" });
  const put = (url, blob, from, to, size, onp) => new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("PUT", url); x.setRequestHeader("Content-Range", `bytes ${from}-${to - 1}/${size}`); x.timeout = 120000; x.upload.onprogress = e => onp((from + e.loaded) / size);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? ok(j) : no(Object.assign(Error("Lỗi tải lên " + x.status), { status: x.status })); }; x.onerror = x.ontimeout = () => no(Error("Mất kết nối")); x.send(blob); });
  // Large files go up in pieces; after a lost connection it asks OneDrive where to continue.
  async function upload(path, file, onp = () => {}) {
    const { uploadUrl } = await call(at(path) + "/createUploadSession", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }) });
    let from = 0, tries = 0;
    for (;;) {
      const to = Math.min(from + CHUNK, file.size);
      try { const j = await put(uploadUrl, file.slice(from, to), from, to, file.size, onp); tries = 0; if (j.id) return j; from = j.nextExpectedRanges ? +j.nextExpectedRanges[0].split("-")[0] : to; }
      catch (e) {
        if (++tries > 6 || (e.status >= 400 && e.status < 500 && e.status !== 416 && e.status !== 429)) throw e;
        await new Promise(r => setTimeout(r, 1000 * 2 ** tries));
        try { const s = await (await fetch(uploadUrl)).json(); if (s.nextExpectedRanges && s.nextExpectedRanges.length) from = +s.nextExpectedRanges[0].split("-")[0]; } catch {}
      }
    }
  }
  const signOut = () => localStorage.removeItem(KEY);
  return { pdf, putFile, signIn, start, age, signOut, item, patch, folder, bytes, write, read, info, list, remove, upload, SignIn };
})();
