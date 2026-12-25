// Where the data lives. Trial (this Mac): a file, through the trial's own small server. Live: "So chi/sochi.json" in the app's folder in the user's OneDrive.
var Store = (function () {
  const TRIAL = ["127.0.0.1", "localhost"].includes(location.hostname), FILE = "So chi/sochi.json", COPY = "sochi-copy", LEFT = "sochi-unsaved", STRICT = "sochi-strict";
  let tag = null, chain = Promise.resolve(), waiting = null, state = () => {}, stopped = false;
  const keep = d => { try { localStorage.setItem(COPY, JSON.stringify({ d, at: Date.now() })); } catch {} };
  const copy = () => { try { return JSON.parse(localStorage.getItem(COPY)); } catch { return null; } };
  const local = (method, body) => fetch("data.json", { method, body, cache: "no-store", headers: { "X-Sochi": "1" } });
  // The last change stays on this device until OneDrive has it, so a lost connection or an ended sign-in loses nothing.
  const stash = d => { try { localStorage.setItem(LEFT, JSON.stringify({ d, tag, at: Date.now() })); } catch {} }, stashed = () => { try { return JSON.parse(localStorage.getItem(LEFT)); } catch { return null; } }, unstash = () => localStorage.removeItem(LEFT);
  async function put(d) { const r = await OneDrive.write(FILE, d, tag); tag = r.eTag; keep(d); }
  // -> {data} or, when OneDrive changed on another device meanwhile, {data, left: the unsaved version, at}
  async function settle(data) {
    const u = stashed(); if (!u) return { data }; if (u.d === JSON.stringify(data)) { unstash(); return { data }; }
    if (u.tag !== tag) return { data, left: JSON.parse(u.d), at: u.at }; const d = JSON.parse(u.d); await put(d); unstash(); return { data: d, saved: true };
  }
  // One copy per weekday next to the data file, made when the app is first opened that day.
  function copyOfDay(d) { const t = new Date().toDateString(); try { if (localStorage.getItem("sochi-day") === t) return; } catch { return; } OneDrive.write(`So chi/sao luu ${["chu nhat", "thu 2", "thu 3", "thu 4", "thu 5", "thu 6", "thu 7"][new Date().getDay()]}.json`, d).then(() => localStorage.setItem("sochi-day", t), () => {}); }
  async function pull() {
    const i = await OneDrive.info(FILE), d = await OneDrive.read(FILE); tag = i.eTag; keep(d); return d;
  }
  // -> {data} | {need: "login"|"setup", msg} | {data, off: time}
  async function open() {
    if (TRIAL) { const r = await local("GET"); if (r.ok) return { data: await r.json() }; if (r.status !== 404) throw Error("Không đọc được dữ liệu bản thử"); const q = await fetch("seed.json"); return q.ok ? { data: await q.json() } : { need: "setup" }; }
    const offline = () => { const c = copy(), u = stashed(); return u && c ? { data: JSON.parse(u.d), off: u.at } : c ? { data: c.d, off: c.at } : null; };
    if (!navigator.onLine) return offline() || { need: "login", msg: "Đang không có mạng." };
    try {
      if (!await OneDrive.start()) return { need: "login" };
      let tried = false; try { tried = !!sessionStorage.getItem("sochi-quiet"); sessionStorage.removeItem("sochi-quiet"); } catch {}
      if (OneDrive.age() > 8 && !tried) { sessionStorage.setItem("sochi-quiet", "1"); await OneDrive.signIn(true); return new Promise(() => {}); }
      const d = await pull(); localStorage.removeItem(STRICT); copyOfDay(d); return await settle(d);
    } catch (e) {
      if (e instanceof OneDrive.SignIn) return { need: "login", msg: e.message };
      if (e.status === 404) return { need: "setup" };
      const o = offline(); if (o) return o; throw e;
    }
  }
  // Saves one after another, always the newest data; never writes over a change made on another device.
  function save(data) {
    const first = !waiting; waiting = JSON.stringify(data); state("busy"); if (!first) return;
    chain = chain.then(async () => {
      while (waiting && !stopped) {
        const raw = waiting, d = JSON.parse(raw); if (!TRIAL) stash(raw); waiting = null;
        try { if (TRIAL) { const r = await local("PUT", JSON.stringify(d)); if (!r.ok) throw Error("Chưa lưu được bản thử"); continue; } await put(d); if (!waiting) unstash(); }
        catch (e) { if (waiting && !TRIAL) stash(waiting); waiting = null; stopped = true; state(e.status === 412 ? "clash" : e instanceof OneDrive.SignIn ? "login" : "fail", e); return; }
      }
      state("ok");
    });
  }
  async function create(data) {
    if (TRIAL) return save(data);
    try { await OneDrive.info(FILE); } catch (e) { if (e.status !== 404) throw e; localStorage.removeItem(STRICT); await OneDrive.folder("So chi"); const r = await OneDrive.write(FILE, data); tag = r.eTag; keep(data); return; }
    throw Error("OneDrive đã có dữ liệu Sổ chi, không ghi đè");
  }
  const changed = async () => !TRIAL && !waiting && !stopped && tag && (await OneDrive.info(FILE)).eTag !== tag;
  return { TRIAL, open, pull, save, create, changed, busy: () => !!waiting, signIn: () => OneDrive.signIn(localStorage.getItem(STRICT) ? "login" : undefined),
    // which version to go on with, after a clash
    async choose(left) { if (left) await put(left); unstash(); },
    // Forgotten passcode: this device forgets the sign-in and its copy, and Microsoft must ask for the password (or passkey) again.
    forget() { if (TRIAL) return; OneDrive.signOut(); localStorage.removeItem(COPY); localStorage.setItem(STRICT, "1"); }, age: () => TRIAL ? 0 : OneDrive.age(), reset: () => local("DELETE"), on: f => state = f };
})();
