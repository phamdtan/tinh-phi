// Screen lock on this device: Face ID / Touch ID (a passkey kept by the device), with the user's own passcode when it is not recognised.
// It hides the screen from someone holding the unlocked phone. The Microsoft sign-in is what protects the data itself.
var Lock = (function () {
  const KEY = "sochi-lock", SEEN = "sochi-seen", AWAY = 2 * 60000, FREE = 5, el = () => document.getElementById("lock");
  const get = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }, put = l => localStorage.setItem(KEY, JSON.stringify(l));
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""), un = s => new Uint8Array(s.match(/../g).map(x => parseInt(x, 16))), rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const name = /iPhone/.test(navigator.userAgent) ? "Face ID" : /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2 ? "Touch ID" : /Macintosh|iPad/.test(navigator.userAgent) ? "Face ID hoặc Touch ID" : "sinh trắc học";
  const can = async () => { try { return !/^[\d.]+$/.test(location.hostname) && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
  const hash = async (code, salt) => hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: un(salt), iterations: 310000 }, await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]), 256));
  const good = c => /^\d{4,12}$/.test(c);
  let open = false, wait = null, asking = false, forgot = () => {};
  const mark = () => { if (open) try { sessionStorage.setItem(SEEN, Date.now()); } catch {} };
  const fresh = () => { try { return Date.now() - +sessionStorage.getItem(SEEN) < AWAY; } catch { return false; } };
  function done() { const l = get(); if (l && l.fails) put({ ...l, fails: 0, until: 0 }); open = true; mark(); el().hidden = true; el().innerHTML = ""; document.body.classList.remove("locked"); const w = wait; wait = null; if (w) w.ok(); }
  // The new passkey, or null when the person cancels or the device has none.
  async function enrol() {
    try { const c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: "Sổ chi" }, user: { id: rnd(16), name: "Sổ chi", displayName: "Sổ chi" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" }, timeout: 60000 } }); return hex(c.rawId); } catch { return null; }
  }
  async function face() {
    const l = get(); if (!l || !l.id || asking) return false; asking = true;
    try { const c = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: "public-key", id: un(l.id), transports: ["internal"] }], userVerification: "required", timeout: 60000 } });
      return hex(c.rawId) === l.id && (new Uint8Array(c.response.authenticatorData)[32] & 4) === 4; } catch { return false; } finally { asking = false; }
  }
  // -> "" when right, or what to tell the person. After 5 wrong tries the wait doubles each time.
  async function check(code) {
    let l = get(); if (!l) return ""; if (l.until > Date.now()) return `Sai nhiều lần. Thử lại sau ${Math.ceil((l.until - Date.now()) / 1000)} giây.`;
    if (await hash(code, l.salt) === l.hash) { put({ ...l, fails: 0, until: 0 }); return ""; }
    const fails = (l.fails || 0) + 1, w = fails < FREE ? 0 : Math.min(3600, 30 * 2 ** (fails - FREE)); put({ ...l, fails, until: w ? Date.now() + w * 1000 : 0 }); return w ? `Sai nhiều lần. Thử lại sau ${w} giây.` : "Passcode chưa đúng.";
  }
  function show() {
    const l = get(), e = el(); open = false; document.body.classList.add("locked"); document.activeElement?.blur?.(); e.hidden = false;
    e.innerHTML = `<h1>Sổ chi</h1>${l.id ? `<button class="btn p" id="lf">Mở bằng ${name}</button><p class="mut">hoặc nhập passcode</p>` : '<p class="mut">Nhập passcode để mở</p>'}<form id="lk"><input id="lc" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-label="Passcode"><button class="btn">Mở</button></form><p id="le" class="bad" role="alert"></p><button class="lk" id="lx">Quên passcode</button>`;
    const say = t => { const p = e.querySelector("#le"); if (p) p.textContent = t; }, tryFace = async quiet => { if (await face()) done(); else if (!quiet) say(`${name} chưa nhận. Hãy thử lại hoặc nhập passcode.`); };
    e.querySelector("#lk").onsubmit = async v => { v.preventDefault(); const i = e.querySelector("#lc"), r = await check(i.value); if (!r) return done(); i.value = ""; say(r); i.focus(); };
    if (l.id) { e.querySelector("#lf").onclick = () => tryFace(); tryFace(true); } else e.querySelector("#lc").focus();
    e.querySelector("#lx").onclick = () => { const p = e.querySelector("#lx"); if (p.dataset.sure) return forgot(); p.dataset.sure = 1; p.textContent = "Đăng nhập lại Microsoft để đặt passcode mới"; };
  }
  document.addEventListener("visibilitychange", () => { if (!get()) return; if (document.hidden) { mark(); document.body.classList.add("cover"); } else { if (open && !fresh()) show(); document.body.classList.remove("cover"); } });
  addEventListener("pagehide", mark);
  return { name, can, on: () => !!get(), face: () => !!get()?.id, good, check, enrol,
    // Resolves at once when there is no lock or it was opened a moment ago (coming back from the Microsoft sign-in).
    start(onForgot) { forgot = onForgot; if (!get() || fresh()) { open = true; mark(); return Promise.resolve(); } return new Promise(ok => { wait = { ok }; show(); }); },
    async set(code, id) { const salt = hex(rnd(16)); put({ id: id || null, salt, hash: await hash(code, salt), fails: 0, until: 0 }); open = true; mark(); },
    addFace(id) { put({ ...get(), id }); }, off() { localStorage.removeItem(KEY); try { sessionStorage.removeItem(SEEN); } catch {} } };
})();
