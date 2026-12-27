// Miotan on OneDrive: does in the browser what server.py, db.py, media.py and papers.py do on the Mac.
// All records are in one file (miotan.json) in the app's own OneDrive folder; photos, videos and contracts are under "Ho so/<trip>/".
var Cloud = (function () {
  const FILE = "miotan.json", TEMPLATE = "Mau hop dong.docx", HOME = "Ho so", TRASH = "Da xoa", SHORTCUT = "Đọc chữ Miotan", MESSAGE_TO = "+84786268531";
  const SUB = { truoc: "Truoc", sau: "Sau", giayto: "Giay to", hopdong: "Hop dong" }, IMG = /\.(jpe?g|png|hei[cf]|webp|gif)$/i, MOV = /\.(mp4|mov|m4v)$/i, DOCS = /\.(pdf|docx?)$/i, HEIC = /\.hei[cf]$/i;
  const COLS = {
    customers: "name phone id_no id_date dob address contact lic_no lic_date lic_class note zalo",
    trips: "code customer_id status source start start_time end end_time days total deposit deposit_date collect wallet surcharge discount odo_start odo_end charge kept cancel_date delivery folder note unit_price cal_at msg_at paid_start etc_fee etc_list clean_fee over_fee media_dir contract_at cal_for",
    ledger: "date category amount months trip_id note loan_id", loan: "month own rent status note", media: "trip_id kind name file size added item" };
  for (const t in COLS) COLS[t] = COLS[t].split(" ");
  const INTS = new Set("customer_id code days total deposit collect wallet surcharge discount odo_start odo_end charge kept amount trip_id unit_price size paid_start etc_fee clean_fee over_fee own rent loan_id".split(" "));
  let data = null, tag = "", etag = "", chain = Promise.resolve(), read = "";
  const p2 = v => String(v).padStart(2, "0"), stamp = () => vnNow();
  const hm = () => { const s = stamp(); return `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}`; };
  const row = (d, t, id) => d[t].find(r => r.id === +id);
  const live = () => Object.fromEntries(Object.keys(COLS).map(t => [t, data[t].filter(r => !r.deleted).map(r => ({ ...r }))]));

  // ---- the data file
  // A copy of the last data stays on this device, only for looking things up without internet. Signing out deletes it.
  let off = false; const COPY = new URL("__copy", location.origin + location.pathname.replace(/[^/]*$/, "")).href, OFF = "Đang ngoại tuyến, chỉ xem được";
  const keep = () => caches.open("miotan-data").then(c => c.put(COPY, new Response(JSON.stringify({ at: hm(), d: data })))).catch(() => {});
  const kept = async () => { try { const r = await (await caches.open("miotan-data")).match(COPY); return r ? await r.json() : null; } catch { return null; } };
  // Two different questions: does Microsoft answer, and is there internet at all? Any answer counts, also an error page.
  const ping = (u, o) => fetch(u, { cache: "no-store", signal: AbortSignal.timeout(6000), ...o }).then(() => true), reach = async () => navigator.onLine && Promise.any(["https://login.microsoftonline.com/favicon.ico?", "https://graph.microsoft.com/v1.0/?"].map(u => ping(u + Date.now(), { mode: "no-cors" }))).catch(() => false);
  const web = async () => navigator.onLine && ping(location.origin + "/?" + Date.now(), { method: "HEAD" }).catch(() => false);
  // Why the data could not be read, in words, and whether signing in again could help.
  async function reason(e) {
    if (e instanceof OneDrive.SignIn) return { t: "Phiên đăng nhập Microsoft đã hết hạn", s: 1, end: 1 }; if (!navigator.onLine) return { t: "Không có mạng" };
    const [m, w] = await Promise.all([reach(), web()]); if (!m && !w) return { t: "Không có mạng" }; if (!m) return { t: "Có mạng nhưng không kết nối được Microsoft", s: 1 };
    return e && e.slow ? { t: "Mạng quá chậm" } : { t: "Chưa đọc được dữ liệu từ OneDrive" + (e && e.status ? ` (lỗi ${e.status})` : ""), s: 1 };
  }
  const ro = () => role === "view" || off;
  let why = {}, timer, trying = false, wait = 10;
  const offBar = () => { const b = $("#off"); if (b) b.innerHTML = `<span>${esc(why.t)}. Chỉ xem, dữ liệu lúc ${esc(read)}. <small>${trying ? "Đang kết nối lại…" : why.end ? "Hãy đăng nhập lại để tiếp tục." : "Miotan sẽ tự thử lại."}</small></span><span class="offb">${why.s ? '<button class="btn" data-cloud="in">Đăng nhập lại</button>' : ""}<button class="btn" data-cloud="on" ${trying ? "disabled" : ""}>Thử lại</button></span>`; };
  async function goOff(e) {
    const k = await kept(); if (!k) return false; why = await reason(e); data = withLoan(k.d); read = k.at; named(data); off = true; document.documentElement.classList.add("off"); page(""); wait = 10; later(); await gate(); if (!off) return true; nav(true);
    if (!$("#off")) $("#main").insertAdjacentHTML("beforebegin", '<div id="off" class="warn" role="status"></div>'); offBar(); await load(); return true;
  }
  // Offline: try again by itself, first after 10 seconds and then up to once a minute, only while the page is in view and nothing is open on it. It goes online in place, without reloading the page.
  const later = () => { clearTimeout(timer); timer = setTimeout(async () => { if (off && !why.end && document.visibilityState === "visible" && !locked && idle()) await retry(); if (off) later(); }, wait * 1000); wait = Math.min(60, wait * 1.5); };
  async function retry() {
    if (!off || trying) return; trying = true; offBar();
    try { await quick(pull()); trying = false; off = false; clearTimeout(timer); document.documentElement.classList.remove("off"); setRole(role); const b = $("#off"); if (b) b.remove(); const y = scrollY; await load(); scrollTo(0, y); checkBook(); toast("✓ Đã kết nối lại"); return true; }
    catch (e) { why = await reason(e); trying = false; offBar(); return false; }
  }
  const quick = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Object.assign(Error("Mạng quá chậm"), { slow: 1 })), 20000))]);
  const withLoan = d => { if (d && !d.loan) d.loan = []; return d; };        // files written before the loan was tracked here
  const named = d => {
    LOAN = (d.settings || {}).loan_total || 0;
    for (const l of d.ledger) if (l.category === "Giao xe") l.category = "Phí giao xe";            // its name until 22/12/2026
    if (d.settings) { d.settings.cats = [...new Set(d.settings.cats.map(c => c === "Giao xe" ? "Phí giao xe" : c))]; CATS = d.settings.cats; MONTHLY = d.settings.monthly; HELPER = d.settings.helper; } };
  addEventListener("online", () => { if (off && !locked && idle()) retry(); });
  async function pull() {
    const it = await OneDrive.info(FILE), r = await fetch(it["@microsoft.graph.downloadUrl"], { cache: "no-store" }); if (!r.ok) throw Error("Không đọc được dữ liệu");
    const d = withLoan(await r.json()); for (const t in COLS) if (!Array.isArray(d[t])) throw Error("File dữ liệu không đúng định dạng");
    data = d; tag = it.cTag; etag = it.eTag; read = hm().slice(0, 5); named(d); keep();
  }
  // ---- passcodes: kept in the data file, never in this public code. One opens everything, the other only shows. This is a screen lock; the Microsoft sign-in is what protects the data.
  let role = "", away = 0, wrong = 0, locked = null; const VIEW = "Chế độ chỉ xem, không sửa được", codes = () => data && data.settings && data.settings.codes;
  const setRole = r => { role = r; document.documentElement.classList.toggle("ro", ro()); try { r ? sessionStorage.setItem("miotan-role", r) : sessionStorage.removeItem("miotan-role"); } catch {} };
  const setRole2 = () => { try { sessionStorage.removeItem("miotan-role"); } catch {} };        // ask again; what is on screen keeps its rights until the code is in
  function gate() {
    if (!codes()) { setRole("full"); return Promise.resolve(); }
    let was = ""; try { was = sessionStorage.getItem("miotan-role"); } catch {} if (was === "full" || was === "view") { setRole(was); return Promise.resolve(); }      // a reload in the same session
    return locked = locked || new Promise(done => {
      const d = document.createElement("dialog"); d.id = "lock"; d.setAttribute("aria-label", "Nhập mã"); document.body.append(d); let v = "", until = 0;
      d.innerHTML = `<div><h1>Miotan</h1><p id="lm0" role="status">Nhập mã 4 số</p><div class="dots">${"<i></i>".repeat(4)}</div><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map(k => k === "" ? "<span></span>" : `<button type="button" data-k="${k}"${k === "⌫" ? ' aria-label="Xoá số"' : ""}>${k}</button>`).join("")}</div></div>`;
      const say = (t, bad) => { const p = d.querySelector("p"); p.textContent = t; p.className = bad ? "bad" : ""; }, show = () => d.querySelectorAll("i").forEach((x, i) => x.classList.toggle("on", i < v.length));
      const key = k => {
        if (Date.now() < until) return; if (k === "⌫") { v = v.slice(0, -1); return show(); } if (v.length > 3) return; v += k; show(); if (v.length < 4) return;
        const c = codes() || {}, r = v === c.full ? "full" : v === c.view ? "view" : "";
        if (r) { wrong = 0; const swap = role && role !== r; setRole(r); d.oncancel = d.onclose = null; d.close(); d.remove(); locked = null; if (swap || r === "view") document.querySelectorAll("dialog[open]").forEach(x => x.close()); return done(); }
        v = ""; d.classList.add("no"); setTimeout(() => { d.classList.remove("no"); show(); }, 350);
        if (++wrong % 5) return say("Sai mã, thử lại", true); until = Date.now() + 30000; const t = setInterval(() => { const s = Math.ceil((until - Date.now()) / 1000); s > 0 ? say(`Sai 5 lần. Chờ ${s} giây`, true) : (clearInterval(t), say("Nhập mã 4 số")); }, 250);
      };
      d.onclick = e => { const b = e.target.closest("[data-k]"); if (b) key(b.dataset.k); };
      d.onkeydown = e => { if (/^\d$/.test(e.key)) { e.preventDefault(); key(e.key); } else if (e.key === "Backspace") key("⌫"); else if (e.key === "Escape") e.preventDefault(); };
      d.oncancel = e => e.preventDefault(); d.onclose = () => { if (d.isConnected) d.showModal(); }; d.showModal();
    });
  }
  const LOCKED = '[data-cloud="backup"],[data-cloud="copy"],[data-calok],[data-tidy],[data-do="newtrip"],[data-do="spend"],[data-do="earn"],[data-do="audit"],[data-do="loan"],[data-do="loantotal"],[data-do="newperson"],[data-edit],[data-step],[data-monthly],[data-act],[data-retry],[data-drop],[data-del],.pick,#view [data-r],#dlg footer .btn.p';
  addEventListener("click", e => { if (ro() && e.target.closest(LOCKED)) { e.preventDefault(); e.stopImmediatePropagation(); toast(off ? OFF : VIEW); } else if (off && e.target.closest("[data-media]")) { e.preventDefault(); e.stopImmediatePropagation(); toast("Ảnh, video và hợp đồng cần có mạng"); } }, true);
  // Apply one change to the newest copy. If another device saved in between, take its copy and apply the change again.
  const change = fn => off ? Promise.reject(Error(OFF)) : role !== "full" ? Promise.reject(Error(VIEW)) : chain = chain.catch(() => {}).then(async () => {
    const op = crypto.randomUUID(); let out, err;
    for (let i = 0; i < 4; i++) {
      try {
        if (i) { await new Promise(r => setTimeout(r, 400 * i)); await pull(); if ((data.ops || []).includes(op)) return out; }     // it had been saved; only the answer was lost
        const next = structuredClone(data); out = fn(next); named(next); next.ops = [...(next.ops || []), op].slice(-20); next.saved = stamp();
        const day = stamp().slice(0, 10), old = data.backup !== day && data; next.backup = day;
        const it = await OneDrive.write(FILE, next, etag); if (old) backup(old, day); data = next; tag = it.cTag; etag = it.eTag; read = hm().slice(0, 5); keep(); bookLater(); return out;
      } catch (e) { err = e; if (e instanceof OneDrive.SignIn || (e.status && e.status !== 412 && e.status !== 409 && e.status !== 429 && e.status < 500)) throw e; }
    }
    throw err && !err.status ? Error("Mất kết nối, chưa lưu được. Hãy thử lại") : err;
  });
  // ---- "Doanh thu Miotan.xlsx": rewritten from the data after every change, and on opening if it is older than the data
  const BOOK = "Doanh thu Miotan.xlsx", LOANBOOK = "Trả nợ mua xe.xlsx", LAYOUT = "4"; let bookTimer, bookUrl = "", bookText = "", loanUrl = "";
  const bookLine = () => `<p class="mut" id="book">${bookUrl ? `<a href="${esc(bookUrl)}" target="_blank" style="color:var(--acc)">${BOOK}</a>` : BOOK}${bookText}</p>`;
  const loanLine = () => `<p class="mut" id="lbook">${loanUrl ? `<a href="${esc(loanUrl)}" target="_blank" style="color:var(--acc)">${LOANBOOK}</a>` : LOANBOOK}: Miotan tự cập nhật trong OneDrive</p>`;
  const loanSay = it => { if (it && it.webUrl) loanUrl = it.webUrl; const e = $("#lbook"); if (e) e.outerHTML = loanLine(); };
  const bookSay = (it, t) => { if (it && it.webUrl) bookUrl = it.webUrl; bookText = t; const e = $("#book"); if (e) e.outerHTML = bookLine(); };
  const bookLater = (ms = 1500) => { clearTimeout(bookTimer); bookTimer = setTimeout(() => writeBook().catch(e => { console.warn("book", e.message); if (e instanceof OneDrive.SignIn) return; bookSay(null, e.status === 423 || e.status === 409 ? ": đang mở ở nơi khác nên chưa cập nhật. Đóng file, Miotan sẽ tự thử lại." : ": chưa cập nhật được, sẽ tự thử lại."); bookLater(60000); }), ms); };
  async function writeBook() {
    if (!data || role !== "full" || (await OneDrive.info(FILE)).cTag !== tag) return;                 // another device has saved since; it writes the book itself
    const now = tag, file = new File([await Book.build(data)], BOOK); if (now !== tag) return bookLater();
    if (LOAN || data.loan.some(r => !r.deleted)) { const lf = new File([await Book.buildLoan(data)], LOANBOOK); if (now !== tag) return bookLater(); loanSay(await OneDrive.putFile(LOANBOOK, lf)); }
    bookSay(await OneDrive.putFile(BOOK, file), `: tự cập nhật lúc ${hm().slice(0, 5)}`); localStorage.setItem("miotan-book", LAYOUT);
  }
  async function checkBook() {
    if (LOAN) OneDrive.info(LOANBOOK).then(loanSay, () => {});
    try { const [b, f] = await Promise.all([OneDrive.info(BOOK), OneDrive.info(FILE)]); if (b.lastModifiedDateTime < f.lastModifiedDateTime || localStorage.getItem("miotan-book") !== LAYOUT) return bookLater(0);      // also once per device after the layout changes
      const s = new Date(Date.parse(b.lastModifiedDateTime) + 7 * 3600000).toISOString(); bookSay(b, `: tự cập nhật lúc ${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}`); }
    catch (e) { if (e.status === 404) bookLater(0); }
  }
  const backup = async (d, day) => { for (let i = 0; i < 5; i++) try { await OneDrive.write(`Backup/miotan-${day}.json`, d); return prune(); } catch (e) { console.warn("backup", e.message); await new Promise(r => setTimeout(r, 3000 * 2 ** i)); } };      // the copy from before today's first change
  // ---- going back to an earlier day. Today's data is kept in its own backup first, so this can be undone the same way.
  async function backups() { return (await OneDrive.list("Backup")).filter(f => /^(miotan|truoc-khoi-phuc)-[\d-]+\.json$/.test(f.name)).map(f => { const m = f.name.match(/(\d{4})-(\d\d)-(\d\d)(?:-(\d\d)(\d\d))?/), safe = f.name[0] === "t"; return { name: f.name, key: m[0], label: safe ? `Trước khi khôi phục, ${m[4]}:${m[5]} ngày ${m[3]}/${m[2]}/${m[1]}` : `Đầu ngày ${m[3]}/${m[2]}/${m[1]}` }; }).sort((a, b) => a.key < b.key ? 1 : -1); }
  async function peek(name) { const d = withLoan(await OneDrive.read("Backup/" + name)); for (const t in COLS) if (!Array.isArray(d[t])) throw Error("Bản sao lưu bị hỏng"); return Object.fromEntries(Object.keys(COLS).map(t => [t, d[t].filter(r => !r.deleted)])); }
  async function restore(name) {
    if (off) throw Error(OFF); if (role !== "full") throw Error(VIEW); const old = await OneDrive.read("Backup/" + name), loan = old.loan; withLoan(old); for (const t in COLS) if (!Array.isArray(old[t])) throw Error("Bản sao lưu bị hỏng");
    await chain.catch(() => {}); await pull(); const s = stamp(); await OneDrive.write(`Backup/truoc-khoi-phuc-${s.slice(0, 10)}-${s.slice(11, 13)}${s.slice(14, 16)}.json`, data);
    await change(d => { const now = structuredClone({ trips: d.trips, media: d.media }); for (const t of ["customers", "trips", "ledger"]) d[t] = structuredClone(old[t]); if (loan) d.loan = structuredClone(loan);
      for (const t of d.trips) { const n = now.trips.find(x => x.id === t.id); if (n && n.media_dir) t.media_dir = n.media_dir; }          // folders in OneDrive keep today's names
      d.media = [...now.media.filter(m => d.trips.some(t => t.id === m.trip_id)), ...old.media.filter(m => !now.media.some(x => x.id === m.id))]; });     // photos and videos are never undone
    return { ok: true };
  }
  const prune = async () => { try { const a = (await OneDrive.list("Backup")).filter(f => /^miotan-\d{4}-\d\d-\d\d\.json$/.test(f.name)).sort((a, b) => a.name < b.name ? 1 : -1); for (const f of a.slice(30)) await OneDrive.remove(f.id); } catch {} };
  // "base" = the values the form was opened with, for the fields being changed. If another device has changed the same field since, stop and let the user choose.
  function put(d, table, r, base) {
    const no = (m, x) => Object.assign(Error(m), { status: 400, ...x }), eq = (a, b) => String(a ?? "") === String(b ?? "");
    let x = r.id && row(d, table, r.id); if (r.id && !x) throw no("Không tìm thấy dòng cần sửa"); if (x && x.deleted) throw no("Mục này đã bị xoá ở máy khác");
    if (x && base) { const clash = Object.keys(base).filter(k => k in r && !eq(x[k], base[k]) && !eq(x[k], r[k])); if (clash.length) throw no("Máy khác vừa sửa cùng một ô", { clash: clash.map(k => ({ k, theirs: x[k], mine: r[k] })) }); }
    if (table === "trips" && r.code && (!x || !eq(x.code, r.code)) && d.trips.some(t => !t.deleted && t !== x && t.code === +r.code)) throw no(`Mã chuyến ${r.code} vừa được dùng ở máy khác. Làm mới rồi chọn mã khác`);
    if (table === "loan" && r.month && d.loan.some(y => !y.deleted && y !== x && y.month === r.month)) throw no(`Tháng ${r.month.slice(5)}/${r.month.slice(0, 4)} đã có rồi, hãy sửa dòng đó`);
    if (!x) { x = { id: Math.max(0, ...d[table].map(y => y.id)) + 1, ...Object.fromEntries(COLS[table].map(k => [k, null])), deleted: 0 }; d[table].push(x); }
    for (const k of COLS[table]) if (k in r) { const v = r[k]; x[k] = v === "" || v == null ? null : INTS.has(k) ? Math.trunc(Number(v)) : String(v); if (Number.isNaN(x[k])) throw Object.assign(Error(`Số không hợp lệ: ${v}`), { status: 400 }); }
    x.updated = stamp(); return { ...x };
  }

  // ---- folders: "(28) 25-12-2026 Nguyễn Văn A", renamed when the trip's code, date or customer changes
  function folderName(d, t) {
    const p = row(d, "customers", t.customer_id) || {}, w = (t.code ? `(${p2(t.code)}) ` : "") + (t.start ? t.start.split("-").reverse().join("-") : "Chua ro ngay") + " " + (p.name || "Khach");
    const s = w.normalize("NFC").replace(/[\\/:*?"<>|#%\x00-\x1f]/g, " ").replace(/\s+/g, " ").replace(/^[ .]+|[ .]+$/g, "");
    return d.trips.some(x => x.id !== t.id && x.media_dir === s) ? `${s} (${t.id})` : s;
  }
  // With "person", the customer and the trip are saved together, in one request.
  async function save(table, r, person, base) {
    let moves; const ask = r; const out = await change(d => { r = ask;
      // code "next": the trip's own code if it has one by now, else the next free number, worked out on the newest data
      if (r.code === "next") { const has = row(d, "trips", r.id).code; r = { ...r, code: has || Math.max(0, ...d.trips.filter(t => !t.deleted).map(t => +t.code || 0)) + 1 }; }
      const c = person && put(d, "customers", person), x = put(d, table, c ? { ...r, customer_id: c.id } : r, base); moves = [];
      for (const t of table === "trips" ? d.trips.filter(t => t.id === x.id || (c && t.customer_id === c.id)) : table === "customers" ? d.trips.filter(t => t.customer_id === x.id) : []) if (t.media_dir) { const w = folderName(d, t); if (w !== t.media_dir) { moves.push([t.media_dir, w]); t.media_dir = w; } }
      return x; });
    for (const [a, b] of moves) try { await OneDrive.patch((await OneDrive.info(`${HOME}/${a}`)).id, { name: b }); } catch (e) { console.warn("folder", e.message); }   // files are opened by id, so a missed rename loses nothing
    return out;
  }
  async function remove(table, id, undo) {
    const m = table === "media" && row(data, "media", id); let gone = false;
    if (m && m.item) {
      const t = row(data, "trips", m.trip_id), to = undo ? await OneDrive.info(`${HOME}/${t.media_dir}/${SUB[m.kind]}`) : await OneDrive.folder(TRASH);
      try { await OneDrive.patch(m.item, { parentReference: { id: to.id }, name: undo ? m.file : `${m.id}_${m.file}` }); }
      catch (e) {      // refused: if the file is no longer in its folder it was deleted in OneDrive itself, so only the list needs cleaning. Any other error is a real one.
        if (undo || !(e.status >= 400 && e.status < 500) || [401, 403, 429].includes(e.status)) throw e;
        if ((await OneDrive.list(`${HOME}/${t.media_dir}/${SUB[m.kind]}`)).some(f => f.id === m.item)) throw e; gone = true;
      }
    }
    await change(d => { const x = row(d, table, id); x.deleted = undo ? 0 : 1; x.updated = stamp(); together(d, table, x, undo); });
  }
  // Which of a trip's files are no longer in Miotan's folder? A file counts as gone only if it is missing from its folder AND OneDrive says it does not exist; a moved file, a lost connection or any other error marks nothing.
  const gone = new Set(), seen = new Map();
  const lost = async ids => { const out = []; for (let i = 0; i < ids.length; i += 6) out.push(...(await Promise.all(ids.slice(i, i + 6).map(async id => { try { await OneDrive.item(row(data, "media", id).item); return 0; } catch (e) { if (e.status === 404) return id; throw e; } }))).filter(Boolean)); return out; };
  async function check(trip, force) {
    if (off || !force && Date.now() - (seen.get(trip) || 0) < 20000) return false; seen.set(trip, Date.now()); const t = row(data, "trips", trip), ms = data.media.filter(m => m.trip_id === trip && !m.deleted && m.item);
    try {
      const here = new Set(t && t.media_dir && ms.length ? (await Promise.all([...new Set(ms.map(m => m.kind))].map(k => OneDrive.list(`${HOME}/${t.media_dir}/${SUB[k]}`)))).flat().map(f => f.id) : []), g = new Set(await lost(ms.filter(m => !here.has(m.item)).map(m => m.id)));
      let diff = false; for (const m of ms) if (g.has(m.id) !== gone.has(m.id)) { diff = true; g.has(m.id) ? gone.add(m.id) : gone.delete(m.id); } return diff;
    } catch (e) { console.warn("check", e.message); return false; }
  }
  async function tidy(ids) {
    const g = await lost(ids.filter(id => { const m = row(data, "media", id); return m && !m.deleted && m.item; })); for (const id of ids) if (!g.includes(id)) gone.delete(id);
    if (g.length) await change(d => { for (const id of g) { const m = row(d, "media", id); m.deleted = 1; m.updated = stamp(); } }); return g.length;
  }
  async function send(trip, kind, file, onp) {
    if (off) throw Error(OFF); if (role !== "full") throw Error(VIEW);
    const name = file.name.replace(/[\x00-\x1f/\\]/g, "_").slice(-120), e = (name.match(/\.[^.]+$/) || [""])[0].toLowerCase(), t = row(data, "trips", trip); let lock;
    if (!t || t.deleted) throw Error("Không tìm thấy chuyến"); if (!file.size) throw Error("File trống");
    if (!(kind === "hopdong" ? DOCS.test(e) : IMG.test(e) || MOV.test(e))) throw Error(kind === "hopdong" ? "Hợp đồng chỉ nhận PDF hoặc Word" : "Chỉ nhận ảnh hoặc video");
    try { lock = await navigator.wakeLock.request("screen"); } catch {}                        // keep the screen on, or iPhone stops the upload
    try {
      const dir = t.media_dir || folderName(data, t), s = stamp(), base = `${SUB[kind].replace(" ", "-")}_${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}_${s.slice(11, 13)}${s.slice(14, 16)}_`; let k = 1;
      const used = new Set(data.media.filter(m => m.trip_id === t.id && m.kind === kind).map(m => m.file.replace(/\.[^.]+$/, ""))); while (used.has(base + p2(k))) k++;
      const it = await OneDrive.upload(`${HOME}/${dir}/${SUB[kind]}/${base}${p2(k)}${e}`, file, onp); if (it.size != null && it.size !== file.size) throw Error("File trên OneDrive không đủ dung lượng, hãy thử lại");
      const m = await change(d => { const x = row(d, "trips", trip); if (!x.media_dir) x.media_dir = dir; return put(d, "media", { trip_id: trip, kind, name, file: it.name, size: file.size, added: s, item: it.id }); });
      blobs.set(m.id, file); if (IMG.test(e) && !HEIC.test(e)) urls.set(m.id + "s", { u: URL.createObjectURL(file), t: Infinity }); return m;
    } finally { if (lock) lock.release().catch(() => {}); }
  }

  // ---- showing files: OneDrive gives short-lived addresses, fetched when a picture appears on the page
  const urls = new Map(), blobs = new Map(), BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  const known = k => { const x = urls.get(k); return x && Date.now() - x.t < 30 * 60000 || x && x.t === Infinity ? x.u : ""; };
  const src = (m, big) => { const u = known(m.id + (big ? "l" : "s")); return u ? `src="${esc(u)}"` : `data-od="${m.id}"${big ? " data-big" : ""}${big && MOV.test(m.file) ? "" : ` src="${BLANK}"`}`; };
  async function address(id, big) {
    const k = id + (big ? "l" : "s"), m = row(data, "media", id); if (known(k)) return known(k); if (!m || !m.item) return ""; let u;
    if (big && !HEIC.test(m.file)) u = (await OneDrive.item(m.item))["@microsoft.graph.downloadUrl"];
    else { const size = big ? "c2000x2000" : "c480x480"; const x = (await OneDrive.item(m.item, "/thumbnails?select=" + size)).value[0]; u = x && x[size] && x[size].url; }
    if (u) urls.set(k, { u, t: Date.now() }); return u || "";
  }
  const queue = []; let busy = 0;
  function work() { while (busy < 6 && queue.length) { const el = queue.shift(); busy++; fill(el).finally(() => { busy--; work(); }); } }
  async function fill(el, n = 0) {
    if (!el.isConnected) return; let u = ""; try { u = await address(+el.dataset.od, "big" in el.dataset); } catch {}
    if (u) el.src = u; else if (n < 3) setTimeout(() => fill(el, n + 1), 4000);                  // a new file's preview takes OneDrive a moment
  }
  new MutationObserver(l => { for (const r of l) for (const x of r.addedNodes) if (x.querySelectorAll) queue.push(...(x.matches("[data-od]") ? [x] : []), ...x.querySelectorAll("[data-od]")); work(); }).observe(document.documentElement, { childList: true, subtree: true });
  // Documents are downloaded first, because iPhone only opens the share sheet straight after a tap.
  const docButtons = m => { setTimeout(() => ready(m)); return `<div class="links"><button class="btn p" data-doc="share" disabled>Đang tải…</button><a class="btn" data-doc="open" target="_blank" hidden>${/pdf$/i.test(m.file) ? "Mở PDF" : "Tải về"}</a>${/docx$/i.test(m.file) ? '<button class="btn" data-doc="pdf">Tạo PDF</button>' : ""}</div>`; };
  async function ready(m) {
    const p = $('#view [data-doc="pdf"]'); if (p) p.onclick = async () => { p.disabled = true; p.textContent = "Đang tạo PDF…"; try { const x = await toPdf(m); await load(); if (p.isConnected && $("#view").open) viewer(x.id); toast("✓ Đã lưu PDF vào chuyến"); } catch (e) { p.disabled = false; p.textContent = "Tạo PDF"; toast("Lỗi: " + e.message); } };
    const b = $('#view [data-doc="share"]'), a = $('#view [data-doc="open"]'); if (!b) return;
    try {
      let f = blobs.get(m.id); if (!f) { const r = await fetch(await address(m.id, true)); if (!r.ok) throw Error(); f = await r.blob(); blobs.set(m.id, f); }
      const file = new File([f], m.name, { type: /pdf$/i.test(m.file) ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), can = navigator.canShare && navigator.canShare({ files: [file] });
      if (!b.isConnected) return; b.disabled = false; b.textContent = "Chia sẻ, lưu"; b.hidden = !can; b.onclick = () => navigator.share({ files: [file] }).catch(e => e.name === "AbortError" || toast("Không chia sẻ được"));
      a.href = URL.createObjectURL(file); if (!/pdf$/i.test(m.file)) a.download = m.name; a.hidden = false;
    } catch { b.textContent = "Không tải được"; }
  }

  // ---- contract, calendar, message: same row and wording as the Mac app
  function paper(id) {
    const t = row(data, "trips", id), p = row(data, "customers", t.customer_id); if (!p) throw Error("Chuyến chưa có khách");
    const iso = s => (s || "--").split("-").reverse(), vn = s => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s || "") ? s.split("/").map(p2) : ["", "", ""], h = s => (s || ":").split(":").slice(0, 2), m = v => v == null ? "" : dots(v).replace("−", "-");
    const left = t.collect == null ? null : t.collect + (t.surcharge || 0) - (t.discount || 0);
    const r = [...iso(t.start), (p.name || "").toUpperCase(), p.id_no, ...vn(p.id_date), p.lic_no, ...vn(p.lic_date), p.address, p.contact, p.phone, ...h(t.start_time), ...h(t.end_time), ...iso(t.end), m(t.unit_price), m(t.total), m(t.deposit), m(t.collect), m(t.surcharge), m(left), t.days ? p2(t.days) : "", t.days ? String(350 * t.days) : "", t.delivery].map(v => String(v ?? ""));
    return { r, g: Object.fromEntries(Files.HEADERS.map((k, i) => [k, r[i]])), wallet: m(t.wallet), extra: t.surcharge ? m(t.surcharge) : "", off: t.discount ? m(t.discount) : "" };
  }
  const NEED = { "Họ tên": "Họ tên", "CCCD": "Số CCCD", "CCCD Date": "Ngày cấp CCCD", "GPLX": "Số GPLX", "GPLX Date": "Ngày cấp GPLX", "Thường trú": "Địa chỉ thường trú", "SDT": "SĐT", "Ngày": "Ngày nhận", "Start Hour": "Giờ nhận", "Return day": "Ngày trả", "Return Hour": "Giờ trả", "Đơn giá": "Đơn giá", "Thành tiền": "Thành tiền", "Giữ chỗ": "Giữ chỗ", "Còn lại": "Thu khách khi nhận xe", "Số ngày thuê": "Số ngày thuê" };
  function eventOf(id) {
    const { g, wallet, extra, off: less } = paper(id), at = (d, m, y, h, i) => d && m && y ? Date.UTC(+y, m - 1, +d, +h || 0, +i || 0) - 7 * 3600000 : 0;        // times are Vietnam time, UTC+7
    const a = at(g["Ngày"], g["Tháng"], g["Năm"], g["Start Hour"], g["Start Min"]), b = at(g["Return day"], g["Return month"], g["Return year"], g["Return Hour"], g["Return Min"]);
    if (!a || !b) throw Error("Cần có ngày giờ nhận xe và trả xe"); if (b <= a) throw Error("Trả xe phải sau nhận xe"); if (!g["Họ tên"]) throw Error("Chưa có họ tên");
    const s = k => { const x = new Date(k + 7 * 3600000).toISOString(); return `${x.slice(8, 10)}-${x.slice(5, 7)} ${x.slice(11, 16)}`; }, v = k => g[k] ? g[k] + "đ" : "—";
    return { a, b, title: `${g["Họ tên"]} ${s(a)} -> ${s(b)}`, notes: [`Khách: ${g["Họ tên"]}`, `SĐT: ${g["SDT"] || "—"}`, `Số ngày thuê: ${g["Số ngày thuê"] || "—"}`, "", `Thành tiền: ${v("Thành tiền")}`, `Đã giữ chỗ: ${v("Giữ chỗ")}`, `Thu khi nhận xe: ${v("Còn lại")}`, `Số tiền cộng ví chủ xe: ${wallet ? wallet + "đ" : "—"}`, ...(extra ? [`Phụ thu giao sớm/trả muộn: ${extra}đ`] : []), ...(less ? [`Giảm giá: -${less}đ`] : []), `Tổng thanh toán còn lại: ${v("Tổng thanh toán còn lại")}`].join("\n") };
  }
  function ics(ev, id) {
    const z = t => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""), e = s => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, "\\$&"), enc = new TextEncoder();
    const fold = l => { let o = "", c = 0; for (const ch of l) { const k = enc.encode(ch).length; if (c + k > 73) { o += "\r\n "; c = 1; } o += ch; c += k; } return o; };
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//miotan//VI", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:miotan-${id}-${ev.a}@miotan`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(ev.a)}`, `DTEND:${z(ev.b)}`, `SUMMARY:${e(ev.title)}`, `DESCRIPTION:${e(ev.notes)}`, ...["-P1D", "-PT4H", "-PT1H"].flatMap(k => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${e(ev.title)}`, `TRIGGER:${k}`, "END:VALARM"]), "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
  }
  const open = u => { location.href = u; };
  async function toPdf(m) {
    let b; for (let i = 0; ; i++) try { b = await OneDrive.pdf(m.item); break; } catch (e) { if (i > 2 || e instanceof OneDrive.SignIn) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }      // a new file can take OneDrive a moment
    return send(m.trip_id, "hopdong", new File([b], m.name.replace(/\.docx$/i, "") + ".pdf", { type: "application/pdf" }));
  }
  // ---- Share Trip Info: everything the person handing over the car needs, through the share sheet
  function tripText(id) {
    const t = row(data, "trips", id), p = row(data, "customers", t.customer_id) || {}, L = [], add = (l, v) => { if (v != null && v !== "") L.push(`${l}: ${v}`); }, head = h => L.push("", h), m = v => v == null || v === "" ? null : vnd(v), known = t.collect != null, sum = v => known ? vnd(v) : "Chưa rõ";
    L.push(`${t.code ? `CHUYẾN ${t.code}` : "CHUYẾN"} · ${t.source === "mioto" ? "Mioto" : "Trực tiếp"}${t.status === "huy" ? " · ĐÃ HUỶ" : ""}`);
    head("KHÁCH"); add("Họ tên", p.name || "Chưa rõ"); add("SĐT", p.phone || "Chưa rõ"); add("Zalo", p.zalo); add("Số CCCD", p.id_no); add("Ngày cấp CCCD", p.id_date); add("Ngày sinh", p.dob); add("Số GPLX", p.lic_no); add("Ngày cấp GPLX", p.lic_date); add("Hạng", p.lic_class); add("Địa chỉ thường trú", p.address); add("Địa chỉ liên lạc", p.contact);
    head("THỜI GIAN"); add("Nhận xe", when(t.start, t.start_time)); add("Trả xe", when(t.end, t.end_time)); add("Số ngày thuê", t.days); add("Địa chỉ giao xe", t.delivery || "184 Nguyễn Xí, Bình Thạnh, TP.HCM");
    head("TIỀN"); add("Đơn giá", t.unit_price ? vnd(t.unit_price) + "/ngày" : null); add("Thành tiền", m(t.total)); add(depL(t.source, t.status), m(t.deposit)); add("Thanh toán khi nhận xe", m(t.collect)); if (t.surcharge) add("Phụ thu giao sớm/trả muộn", vnd(t.surcharge)); if (t.discount) add("Giảm giá", "-" + vnd(t.discount)); if (t.source === "mioto") add("Số tiền cộng ví chủ xe", m(t.wallet));
    if (t.status === "moi" || t.status === "coc") add("=> THU KHI GIAO XE", sum(Calc.pickup(t)));
    else if (t.status !== "huy") { add("Đã thu khi giao xe", sum(Calc.paidStart(t))); add(t.status === "xong" ? "Đã thu khi trả xe" : "=> TIỀN THUÊ CÒN THU KHI TRẢ XE", sum(Calc.left(t))); }
    head("KM VÀ PHÍ"); add("Giới hạn", t.days ? `${dots(Calc.KM_DAY * t.days)} km` : null); add("Phí sạc", t.charge != null ? vnd(t.charge) : `${vnd(Calc.RATE)}/km đã đi, thu khi trả xe`); add("ODO nhận", t.odo_start ? dots(t.odo_start) + " km" : null); add("ODO trả", t.odo_end ? dots(t.odo_end) + " km" : null); if (t.over_fee) add("Phí vượt giới hạn", vnd(t.over_fee)); if (t.etc_fee) add("ETC", vnd(t.etc_fee)); if (t.clean_fee) add("Phí vệ sinh", vnd(t.clean_fee));
    return L.join("\n");
  }
  // ID and rental photos, and the newest PDF contract, are ticked. Without a PDF, photos of a paper contract are.
  function tripFiles(id) {
    const all = data.media.filter(m => m.trip_id === id && !m.deleted && m.item), con = all.filter(m => m.kind === "hopdong").sort((a, b) => b.id - a.id), pdf = con.find(m => /\.pdf$/i.test(m.file)), doc = con.find(m => /\.docx?$/i.test(m.file)), pic = m => IMG.test(m.file);
    return { list: [...all.filter(m => m.kind === "giayto").map(m => ({ m, on: true })), ...con.map(m => ({ m, on: pdf ? m === pdf : pic(m) }))], warn: pdf ? doc && doc.id > pdf.id ? "Có file Word mới hơn hợp đồng PDF. Kiểm tra lại PDF trước khi gửi." : "" : con.some(pic) ? "" : "Chưa có hợp đồng PDF. Bấm «Hợp đồng» ở trang chuyến để tạo trước." };
  }
  async function fileOf(m, name) {
    let f = blobs.get(m.id); const heic = HEIC.test(m.file);
    if (!f || heic) { const u = heic ? await address(m.id, true) : (await OneDrive.item(m.item))["@microsoft.graph.downloadUrl"], r = await fetch(u); if (!u || !r.ok) throw Error(); f = await r.blob(); if (!heic) blobs.set(m.id, f); }
    const e = heic ? "jpg" : m.file.split(".").pop().toLowerCase(), type = { pdf: "application/pdf", png: "image/png", webp: "image/webp", gif: "image/gif", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword" }[e] || "image/jpeg";
    return new File([f], `${name}.${e}`, { type });
  }
  const firstName = n => { const w = String(n || "").trim().split(/\s+/).pop().toLocaleLowerCase("vi"); return w.charAt(0).toLocaleUpperCase("vi") + w.slice(1); };
  const SELF = { anh: "em", "chị": "em", "chú": "con", "cô": "con" };
  // The message is a template the user can edit; it is kept in settings.notes of the data file (empty = NOTES, the original text).
  const NOTES = `Chào {tên khách}, một số thông tin {khách} cần lưu ý như sau:
- Nhận xe: {nhận xe}; Trả xe: {trả xe}
- Giới hạn: {giới hạn km} km cho {số ngày} ngày
- xe {mình} khi bàn giao cho {khách} sẽ có pin trên 90%
- phí sạc {mình} tính là {phí sạc}đ/km, ví dụ tổng quãng đường {khách} đi là 100km, phí sạc là {phí sạc} x 100 = {phí sạc 100km}đ
- {khách} cố gắng giúp {mình} sạc đầy mỗi lần sạc
- không để xe dưới 10% pin
- lúc trả xe {khách} không cần sạc lại pin
- xe bẩn {mình} xin phép phụ thu từ 90k (rửa xe) đến 120k (rửa xe + hút bụi) tuỳ tình trạng lúc nhận
- nếu {khách} chưa dùng qua xe điện có thể báo đến sớm hơn để {mình} hướng dẫn ạ
- xe từ 100% pin có thể đi ~ 350km là còn 20% pin. tuỳ vào sử dụng điều hoà, loại đường đi cũng như cách chạy xe có thể chênh lệch nhẹ.
- {khách} có thể sử dụng app “Trạm Sạc EV” hoặc web https://tramev.vn/ban-do-tram-sac để tìm trạm sạc cũng như lên kế hoạch di chuyển
- {khách} gặp khó khăn khi tìm trạm sạc có thể liên hệ {mình} để được giúp đỡ`;
  const notesNow = () => (data.settings || {}).notes || NOTES, tagKey = k => k.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
  function notesTags(id, you) { // you: anh, chị, chú, cô, or "" to use the customer's first name
    const t = row(data, "trips", id), name = firstName((row(data, "customers", t.customer_id) || {}).name), y = you || name;
    return { "tên khách": you ? `${you} ${name}`.trim() : name, "khách": y, "mình": SELF[you] || "mình", "nhận xe": t.start ? when(t.start, t.start_time) : "…", "trả xe": t.end ? when(t.end, t.end_time) : "…",
      "giới hạn km": t.days ? dots(Calc.KM_DAY * t.days) : "…", "số ngày": String(t.days || "…"), "phí sạc": String(Calc.RATE), "phí sạc 100km": dots(Calc.RATE * 100) };
  }
  const fillNotes = (text, tags) => text.replace(/\{([^{}\n]*)\}/g, (all, k) => tags[tagKey(k)] ?? all);
  const notesText = (id, you) => fillNotes(notesNow(), notesTags(id, you));
  function editNotes(id, you, done) {
    const d = document.createElement("dialog"), q = s => d.querySelector(s), tags = notesTags(id, you); let was = notesNow();
    d.className = "share"; d.setAttribute("aria-label", "Sửa mẫu tin nhắn"); d.innerHTML = `<form><header><h1>Sửa mẫu tin nhắn</h1><button type="button" class="btn" data-x>Đóng</button></header>
      <div class="sec"><p class="mut">Mẫu này dùng cho mọi chuyến. Chữ trong ngoặc { } sẽ tự thay theo từng khách.</p><textarea rows="14" aria-label="Mẫu tin nhắn"></textarea>
      <h2>Chèn vào chỗ con trỏ</h2><div class="you">${Object.keys(tags).map(k => `<button type="button" class="btn" data-tag="${k}">{${k}}</button>`).join("")}</div>
      <h2>Xem trước với chuyến này</h2><pre></pre>
      <div class="links"><button type="button" class="btn p" data-save>Lưu mẫu</button><button type="button" class="btn" data-orig>Về mẫu gốc</button></div></div></form>`;
    const box = q("textarea"), show = () => { q("pre").textContent = fillNotes(box.value, tags); }; box.value = was; box.oninput = show; show();
    d.querySelectorAll("[data-tag]").forEach(b => b.onclick = () => { box.setRangeText(`{${b.dataset.tag}}`, box.selectionStart, box.selectionEnd, "end"); box.focus(); show(); });
    q("[data-orig]").onclick = async () => { if (box.value === NOTES || await ask("Đưa nội dung về mẫu gốc? Mẫu chỉ thay đổi sau khi bấm «Lưu mẫu».")) { box.value = NOTES; show(); } };
    q("[data-save]").onclick = async e => {
      const text = box.value.trim(), b = e.currentTarget; if (!text) return toast("Mẫu đang trống");
      const odd = [...new Set((text.match(/\{[^{}\n]*\}/g) || []).filter(x => !(tagKey(x.slice(1, -1)) in tags)))];
      if (odd.length && !await ask(`App không hiểu ${odd.join(", ")} nên sẽ để nguyên trong tin nhắn.\n\nVẫn lưu?`)) return;
      b.disabled = true; box.readOnly = true;
      try { await change(x => { x.settings = { ...x.settings, notes: text === NOTES ? "" : text }; return { ok: true }; }); was = box.value; d.close(); toast("✓ Đã lưu mẫu"); done(); }
      catch (x) { toast(x.message); } b.disabled = false; box.readOnly = false;
    };
    const leave = async () => { if (box.readOnly) return; if (box.value === was || await ask("Bỏ phần vừa sửa?")) d.close(); };
    q("form").onsubmit = e => e.preventDefault(); q("[data-x]").onclick = leave; d.oncancel = e => { if (e.target === d) { e.preventDefault(); leave(); } }; d.onclose = () => d.remove(); document.body.append(d); d.showModal();
  }
  function shareNotes(id) {
    const t = row(data, "trips", id), name = firstName((row(data, "customers", t.customer_id) || {}).name), d = document.createElement("dialog"), q = s => d.querySelector(s); let you = null, made = "";
    const miss = [!(t.start && t.start_time) && "giờ nhận xe", !(t.end && t.end_time) && "giờ trả xe", !t.days && "số ngày thuê"].filter(Boolean);
    d.className = "share"; d.setAttribute("aria-label", "Lưu ý cho khách"); d.innerHTML = `<form><header><h1>Lưu ý cho khách</h1><button type="button" class="btn" data-x>Đóng</button></header>
      <div class="sec"><h2>Gọi khách là</h2><div class="you">${[...Object.keys(SELF), ...(name ? [""] : [])].map(y => `<button type="button" class="btn" aria-pressed="false" data-you="${y}">${esc(y || name)}</button>`).join("")}</div>
      ${miss.length ? `<div class="warn">Chuyến này chưa có ${miss.join(", ")}.</div>` : ""}
      <p class="mut" data-hint>Chọn cách gọi để tạo tin nhắn.</p><textarea rows="16" aria-label="Tin nhắn cho khách" hidden></textarea><div class="links"><button type="button" class="btn p" data-copy hidden>Copy</button>${ro() ? "" : '<button type="button" class="btn" data-tpl>Sửa mẫu</button>'}</div></div></form>`;
    const box = q("textarea");
    d.querySelectorAll("[data-you]").forEach(b => b.onclick = () => { d.querySelectorAll("[data-you]").forEach(x => { x.classList.toggle("p", x === b); x.setAttribute("aria-pressed", x === b); }); you = b.dataset.you; box.value = made = notesText(id, you); box.hidden = q("[data-copy]").hidden = false; q("[data-hint]").textContent = ro() ? "Bạn có thể sửa chữ trước khi copy." : "Sửa ở đây chỉ áp dụng cho tin này. Bấm «Sửa mẫu» để đổi cho mọi chuyến."; });
    q("[data-copy]").onclick = async () => { try { await navigator.clipboard.writeText(box.value); toast("✓ Đã copy"); } catch { box.select(); toast("Không copy được, hãy giữ vào chữ để copy"); } };
    if (q("[data-tpl]")) q("[data-tpl]").onclick = async () => {
      if (you !== null && box.value !== made && !await ask("Tin này đang có chỗ sửa riêng. Khi lưu mẫu mới, tin sẽ được tạo lại và mất chỗ sửa đó.\n\nTiếp tục?")) return;
      editNotes(id, you ?? "anh", () => { if (you !== null) box.value = made = notesText(id, you); });
    };
    q("form").onsubmit = e => e.preventDefault(); q("[data-x]").onclick = () => d.close(); d.onclose = () => d.remove(); document.body.append(d); d.showModal();
  }
  function shareTrip(id) {
    const text = tripText(id), { list, warn } = tripFiles(id), d = document.createElement("dialog"), q = s => d.querySelector(s), can = !!navigator.share; let k = 0;
    for (const x of list) x.name = x.m.kind === "giayto" ? `Giay to ${++k}` : (x.m.name || "Hop dong").replace(/\.[^.]+$/, "");
    d.className = "share"; d.setAttribute("aria-label", "Share Trip Info"); d.innerHTML = `<form><header><h1>Share Trip Info</h1><button type="button" class="btn" data-x>Đóng</button></header>
      <div class="sec"><h2>1. Thông tin chuyến</h2><pre>${esc(text)}</pre><div class="links">${can ? '<button type="button" class="btn p" data-t>Gửi thông tin</button>' : ""}<button type="button" class="btn" data-copy>Copy</button></div></div>
      <div class="sec"><h2>2. Giấy tờ và hợp đồng</h2>${warn ? `<div class="warn">${warn}</div>` : ""}${list.length ? `<div class="ask">${list.map((x, i) => `<label><input type="checkbox" data-i="${i}" ${x.on ? "checked" : ""}><span>${esc(x.name)} <small class="mut">${docTagOf(x.m)}</small></span><small data-s="${i}"></small></label>`).join("")}</div><button type="button" class="btn p" data-f disabled>Đang tải…</button>` : '<p class="mut">Chuyến này chưa có ảnh giấy tờ hay hợp đồng.</p>'}</div>
      <p class="mut">Có số giấy tờ và ảnh CCCD, GPLX của khách. Kiểm tra đúng người nhận trước khi gửi.</p></form>`;
    const send = o => navigator.share(o).catch(e => e.name === "AbortError" || toast("Không mở được bảng chia sẻ"));
    const upd = () => { const b = q("[data-f]"); if (!b) return; const on = list.filter(x => x.on), wait = on.filter(x => !x.file).length, fs = on.map(x => x.file), ok = !wait && fs.length && navigator.canShare && navigator.canShare({ files: fs }); b.disabled = !ok; b.textContent = !on.length ? "Chọn file để gửi" : wait ? `Đang tải ${on.length - wait}/${on.length}…` : ok ? `Gửi ${on.length} file` : "Trình duyệt này không gửi được file, dùng iPhone"; };
    const get = async x => { if (x.file || x.busy) return; const i = list.indexOf(x), s = q(`[data-s="${i}"]`); x.busy = true; s.textContent = "…"; try { x.file = await fileOf(x.m, x.name); s.textContent = ""; } catch { x.on = false; q(`[data-i="${i}"]`).checked = false; s.textContent = "Không tải được"; s.className = "bad"; } x.busy = false; if (d.isConnected) upd(); };
    d.addEventListener("change", e => { const x = list[e.target.dataset.i]; if (!x) return; x.on = e.target.checked; upd(); if (x.on) get(x); });
    if (can) q("[data-t]").onclick = () => send({ text }); q("[data-copy]").onclick = async () => { try { await navigator.clipboard.writeText(text); toast("✓ Đã copy"); } catch { toast("Không copy được"); } };
    if (q("[data-f]")) q("[data-f]").onclick = () => send({ files: list.filter(x => x.on).map(x => x.file) });
    q("form").onsubmit = e => e.preventDefault(); q("[data-x]").onclick = () => d.close(); d.onclose = () => d.remove(); document.body.append(d); d.showModal(); upd(); list.filter(x => x.on).forEach(get);
  }
  const docTagOf = m => /\.pdf$/i.test(m.file) ? "PDF" : /\.docx?$/i.test(m.file) ? "Word" : "Ảnh";
  async function act(a, t) {
    if (a === "share") return shareTrip(t.id);
    if (a === "notes") return shareNotes(t.id);
    if (a === "contract") {
      const { r, g } = paper(t.id), blank = Object.keys(NEED).filter(k => !g[k]).map(k => NEED[k]); if (blank.length && !await ask(`Còn trống: ${blank.join(", ")}.\n\nVẫn tạo file?`)) return;
      toast("Đang tạo hợp đồng…"); let name, c; try { name = `HDTX ${Files.safeName(g["Họ tên"])}.docx`; const tpl = await OneDrive.bytes(TEMPLATE); let code = row(data, "trips", t.id).code; if (!code && t.status !== "huy") code = (await save("trips", { id: t.id, code: "next" })).code; c = await Files.buildContract(tpl, r, code); } catch (e) { throw e.status === 404 ? Error(`Không thấy "${TEMPLATE}" trong thư mục Miotan trên OneDrive`) : typeof e === "string" ? Error(e) : e; }
      const m = await send(t.id, "hopdong", new File([c.blob], name)); await save("trips", { id: t.id, contract_at: hm() }); let show = m, bad = ""; toast("Đang tạo PDF…"); try { show = await toPdf(m); } catch (e) { bad = e.message; }
      await load(); viewer(show.id); return toast(bad ? `Đã lưu file Word. ${bad}, bấm «Tạo PDF» để thử lại` : "✓ Đã lưu hợp đồng Word và PDF vào chuyến");
    }
    const cal = a === "calendar", ev = eventOf(t.id), at = cal ? t.cal_at : t.msg_at;
    if (!await ask(`${at ? `⚠︎ Đã mở ${cal ? "Lịch" : "tin nhắn"} lúc ${at}. Làm lại có thể bị trùng.\n\n` : ""}${cal ? "Mở Lịch để thêm sự kiện này?" : `Soạn tin nhắn này tới ${MESSAGE_TO}?`}\n\n${ev.title}\n\n${ev.notes}`)) return;
    await save("trips", { id: t.id, [cal ? "cal_at" : "msg_at"]: hm(), ...(cal ? { cal_for: Calc.calKey(t) } : {}) }); await load();
    if (!cal) return open(`sms:${MESSAGE_TO}&body=` + encodeURIComponent(ev.title + "\n\n" + ev.notes));
    const text = ics(ev, t.id);
    if (navigator.serviceWorker && navigator.serviceWorker.controller) { const c = await caches.open("tinh-phi-ics"); await c.put(new URL("../event.ics", location.href).href, new Response(text, { headers: { "Content-Type": "text/calendar; charset=utf-8" } })); open("../event.ics?v=" + Date.now()); }
    else open("data:text/calendar;charset=utf-8," + encodeURIComponent(text));
  }

  // ---- reading photos: the iPhone's own text reader, through a Shortcut in the share sheet; the text comes back on the clipboard
  let lastText = "";
  function texts(files) {
    return new Promise(done => {
      const d = document.createElement("dialog"), can = navigator.canShare && navigator.canShare({ files }); document.body.append(d);
      d.innerHTML = `<form><header><h1>Đọc chữ trong ${files.length} ảnh</h1><button type="button" class="btn" data-x>Đóng</button></header>
        ${can ? `<div class="sec"><b>1. Gửi ảnh cho phím tắt</b><p class="mut" style="margin:4px 0 10px">Trong bảng chia sẻ, chọn «${SHORTCUT}».</p><button type="button" class="btn p" data-s>Đọc chữ trong ảnh</button></div>` : '<div class="warn">Trình duyệt này không gửi ảnh cho phím tắt được. Dùng iPhone, hoặc điền tay.</div>'}
        <div class="sec"><b>${can ? "2. " : ""}Dán chữ vào Miotan</b><p class="mut" style="margin:4px 0 10px">Phím tắt chạy xong thì quay lại đây và bấm nút này.</p><button type="button" class="btn" data-p>Dán chữ</button><p class="bad" data-e style="margin:8px 0 0"></p><details style="margin-top:10px"><summary>Dán bằng tay</summary><textarea rows="4" style="width:100%;font:16px inherit;margin:8px 0" aria-label="Chữ trong ảnh"></textarea><button type="button" class="btn" data-m>Dùng chữ này</button></details></div>
        <footer><button type="button" class="btn" data-n>Bỏ qua, tự điền</button></footer></form>`;
      const q = s => d.querySelector(s), end = v => { d.onclose = null; d.close(); d.remove(); done(v); }, say = t => q("[data-e]").textContent = t;
      const use = async s => { const a = (s || "").replace(/\r\n?/g, "\n").split(/\s*@@@\s*/); if (!s || !s.trim()) return say("Chưa có chữ nào. Chạy phím tắt trước, rồi bấm lại.");
        if (s === lastText) return say("Đây là chữ của lần đọc trước. Chạy phím tắt cho các ảnh này trước."); 
        if (a.length !== files.length && !await ask(`Đã chọn ${files.length} ảnh nhưng có chữ của ${a.length} ảnh. Vẫn dùng?`)) return; lastText = s;
        if (a.length > files.length) a.splice(files.length - 1, a.length, a.slice(files.length - 1).join("\n")); end(files.map((_, i) => a[i] || "")); };
      if (can) q("[data-s]").onclick = () => navigator.share({ files }).then(() => { q("[data-p]").classList.add("p"); q("[data-s]").classList.remove("p"); }).catch(e => e.name === "AbortError" || say("Không mở được bảng chia sẻ"));
      q("[data-p]").onclick = async () => { let s; try { s = await navigator.clipboard.readText(); } catch { q("details").open = true; return say("Không đọc được bộ nhớ tạm. Dán vào ô bên dưới."); } use(s); };
      q("[data-m]").onclick = () => use(q("textarea").value); q("[data-n]").onclick = () => end(files.map(() => "")); q("[data-x]").onclick = () => end(null); q("form").onsubmit = e => e.preventDefault(); d.onclose = () => end(null); d.showModal();
    });
  }

  // ---- opening the app
  const nav = on => { document.querySelector("nav").style.display = on ? "" : "none"; document.querySelector(".logo").style.visibility = on ? "" : "hidden"; };
  const page = h => { nav(false); document.body.className = ""; $("#main").innerHTML = `<div class="trip"><h1 style="margin:20px 0 14px">Miotan</h1>${h}</div>`; };
  const WAIT = '<p class="mut" role="status">Đang mở dữ liệu…</p><div class="sk"></div><div class="sk"></div><div class="sk"></div>';
  function login(msg) { page(`${msg ? `<div class="warn">${esc(msg)}</div>` : ""}<div class="sec"><p style="margin-top:0">Đăng nhập tài khoản Microsoft cá nhân đang chứa dữ liệu Miotan.</p><button class="btn p" id="in">Đăng nhập OneDrive</button></div>`); $("#in").onclick = () => OneDrive.signIn(); }
  async function start() {
    if (navigator.serviceWorker) navigator.serviceWorker.register("../sw.js").catch(() => {});
    page(WAIT); if (!navigator.onLine && await goOff()) return;
    let ok; try { ok = await OneDrive.start(); } catch (e) { if (!(e instanceof OneDrive.SignIn) && await goOff(e)) return; return login(e.message); } if (!ok) return !(await reach()) && await goOff() ? undefined : login();
    let tried = false; try { tried = !!sessionStorage.getItem("miotan-quiet"); sessionStorage.removeItem("miotan-quiet"); } catch {}
    if (OneDrive.age() > 8 && !tried && await reach()) { try { sessionStorage.setItem("miotan-quiet", "1"); return await OneDrive.signIn(true); } catch {} }
    await open1();
  }
  async function open1() {
    try { await quick(pull()); page(""); await gate(); nav(true); await load(); checkBook(); } catch (e) {
      if (e instanceof OneDrive.SignIn) return login("Phiên đăng nhập đã hết hạn."); if (e.status === 404) return setup(); if ((!e.status || e.status >= 500 || e.status === 429) && await goOff(e)) return;
      page(`<div class="warn">Không mở được dữ liệu: ${esc(e.message)}</div><button class="btn p" id="again">Thử lại</button>`); $("#again").onclick = () => { page(WAIT); open1(); };
    }
  }
  const idle = () => !(copy && !copy.end) && !document.querySelector("dialog[open]") && !UP.some(u => !u.error);
  document.addEventListener("visibilitychange", async () => {        // back in the app: show what another device may have changed
    if (document.visibilityState !== "visible") { away = Date.now(); return; } if (!data) return; if (off && !locked && idle()) return void retry();
    if (codes() && !locked && away && Date.now() - away > 5 * 60000) { setRole2(); await gate(); draw(); } if (!off && !locked) probe(); if (off || locked || !idle()) return; if (OneDrive.age() > 20) return location.reload();
    try { const it = await OneDrive.info(FILE); if (it.cTag !== tag && idle()) { await chain.catch(() => {}); await pull(); if (idle()) { const y = scrollY; await load(); scrollTo(0, y); } } } catch {}
  });
  // ---- a full copy on this Mac, outside OneDrive. Chrome and Edge can write into a folder the user picks once; only new or changed files are fetched, and nothing in that folder is ever deleted.
  const COPYDIR = "Miotan sao luu", canCopy = () => !!window.showDirectoryPicker; let copy = null;
  const kv = (m, f) => new Promise((ok, no) => { const r = indexedDB.open("miotan-copy", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction("kv", m), q = f(t.objectStore("kv")); t.oncomplete = () => { r.result.close(); ok(q.result); }; t.onerror = () => no(t.error); }; });
  // Asked for from the last 3 days of a month until it is done, also when that is only in the next month.
  function copyDue() {
    const [y, m, d] = stamp().slice(0, 10).split("-").map(Number), from = (y, m) => new Date(Date.UTC(y, m, -2)).toISOString().slice(0, 10), now = from(y, m), w = stamp().slice(0, 10) >= now ? now : from(y, m - 1), last = (data.settings || {}).copied_at || "";
    return last.slice(0, 10) < w ? { last } : null;
  }
  const lastCopy = () => { const s = (data && data.settings || {}).copied_at; return s ? `lần cuối ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "chưa có bản nào"; };
  const copyNote = () => { if (off || role !== "full" || copy && !copy.end || !copyDue()) return ""; return `<div class="warn" id="copydue"><b>Đến lúc sao lưu về máy Mac</b> (${lastCopy()}). ${canCopy() ? 'Chép dữ liệu, ảnh, video và hợp đồng vào Limo Mac.<div class="links"><button class="btn p" data-cloud="copy">Sao lưu về Limo Mac</button></div>' : "Hãy mở Miotan bằng Chrome hoặc Edge trên máy Mac để sao lưu."}</div>`; };
  const copyBar = () => { let b = $("#copybar"); if (!copy) { if (b) b.remove(); return; } if (!b) { $("#main").insertAdjacentHTML("beforebegin", '<div id="copybar" class="note" role="status"></div>'); b = $("#copybar"); }
    b.innerHTML = `<span>${esc(copy.text)}${copy.end || !copy.all ? "" : `<progress max="${copy.all}" value="${copy.done}"></progress>`}</span><button class="btn" data-cloud="${copy.end ? "copyclose" : "copystop"}">${copy.end ? "Đóng" : "Dừng"}</button>`; };
  const copySay = (text, x) => { Object.assign(copy, { text }, x); copyBar(); }, mb = n => n >= 1e9 ? (n / 1e9).toFixed(1).replace(".", ",") + " GB" : Math.max(1, Math.round(n / 1e6)) + " MB";
  async function copyDir() {
    let h = await kv("readonly", s => s.get("dir")).catch(() => null);
    if (h) try { if (await h.requestPermission({ mode: "readwrite" }) !== "granted") return null; await h.keys().next(); return h; } catch (e) { if (e.name !== "NotFoundError") throw e; }      // moved or deleted: ask again
    if (!await ask("Ở cửa sổ tiếp theo, chọn thư mục Limo Mac (trong Documents) rồi cho phép Miotan ghi vào đó.\n\nMiotan sẽ nhớ thư mục này cho lần sau.", "Chọn thư mục")) return null;
    try { h = await window.showDirectoryPicker({ id: "miotan", mode: "readwrite", startIn: "documents" }); } catch (e) { if (e.name === "AbortError") return null; throw e; }
    if (h.name !== "Limo Mac" && h.name !== COPYDIR && !await ask(`Bạn đã chọn thư mục "${h.name}", không phải Limo Mac. Vẫn sao lưu vào đây?`, "Sao lưu vào đây")) return null;
    await kv("readwrite", s => s.put(h, "dir")).catch(() => {}); return h;
  }
  async function copyAll() {
    if (off) return toast(OFF); if (role !== "full") return toast(VIEW); if (!canCopy()) return toast("Hãy mở Miotan bằng Chrome hoặc Edge trên máy Mac"); if (copy && !copy.end) return;
    let top; try { top = await copyDir(); } catch (e) { return toast("Không mở được thư mục: " + e.message); } if (!top) return;
    const me = copy = { text: "Đang xem có gì mới…", done: 0, all: 0 }; copyBar(); const due = $("#copydue"); if (due) due.remove(); const bad = []; let got = 0;
    try {
      const root = top.name === COPYDIR ? top : await top.getDirectoryHandle(COPYDIR, { create: true }), todo = [], began = stamp(); let total = 0;
      const walk = async (path, dir) => { for (const it of await OneDrive.list(path)) { if (me.stop) return; const p = path ? path + "/" + it.name : it.name;
        if (it.folder) { if (p !== TRASH) await walk(p, await dir.getDirectoryHandle(it.name, { create: true })); continue; }
        total++; let f = null; try { f = await (await dir.getFileHandle(it.name)).getFile(); } catch (e) { if (e.name !== "NotFoundError") throw e; }
        if (!f || f.size !== it.size || f.lastModified < Date.parse(it.lastModifiedDateTime)) todo.push({ it, dir, p }); } };
      await walk("", root); const size = todo.reduce((n, x) => n + x.it.size, 0); me.all = size; let from = 0;
      const show = () => copySay(`Đang sao lưu ${from}/${todo.length} file mới, ${mb(me.done)} / ${mb(size)}. Giữ trang này mở.`);
      const one = async x => { for (let i = 0; ; i++) { let sent = 0, w; try {
          const it = i ? await OneDrive.item(x.it.id) : x.it, r = await fetch(it["@microsoft.graph.downloadUrl"] || (await OneDrive.item(it.id))["@microsoft.graph.downloadUrl"], { cache: "no-store" }); if (!r.ok || !r.body) throw Error("Lỗi tải " + r.status);
          w = await (await x.dir.getFileHandle(it.name, { create: true })).createWritable(); const rd = r.body.getReader();
          for (;;) { const { done, value } = await rd.read(); if (done) break; if (me.stop) { rd.cancel().catch(() => {}); throw Object.assign(Error("stop"), { stop: 1 }); } await w.write(value); sent += value.length; me.done += value.length; if (!me.t || Date.now() - me.t > 300) { me.t = Date.now(); show(); } }
          if (sent !== it.size) throw Error("File chưa đủ"); await w.close(); got++; return;
        } catch (e) { me.done -= sent; if (w) await w.abort().catch(() => {}); if (e.stop || e.name === "QuotaExceededError" || e.name === "NotAllowedError") throw e; if (i >= 2) { bad.push(x.p); return; } await new Promise(r => setTimeout(r, 1000 * (i + 1))); } } };
      if (todo.length) show(); const stopAll = e => { me.stop = me.stop || 1; throw e; };
      await Promise.all([0, 1, 2].map(async () => { while (from < todo.length && !me.stop) { const x = todo[from++]; show(); await one(x).catch(stopAll); } }));
      if (me.stop) throw Object.assign(Error("stop"), { stop: 1 });
      if (bad.length) { copySay(`Còn ${bad.length} file chưa chép được, ví dụ ${bad[0].split("/").pop()}. Bấm Sao lưu lần nữa để chép tiếp.`, { end: 1 }); return draw(); }
      while (role !== "full" || off) await new Promise(r => setTimeout(r, 1500));         // the screen was locked meanwhile: note it once it is open again
      await change(d => { d.settings = { ...d.settings, copied_at: began }; return { ok: true }; });
      copySay(`✓ Đã sao lưu vào ${top.name === COPYDIR ? "" : top.name + "/"}${COPYDIR}: ${total} file, trong đó ${got} file mới.`, { end: 1 }); draw();
    } catch (e) { copySay(e.stop ? `Đã dừng, đã chép ${got} file. Lần sau Miotan chép tiếp phần còn lại.` : e.name === "QuotaExceededError" ? "Máy Mac không đủ chỗ trống." : e.name === "NotAllowedError" ? "Miotan không được phép ghi vào thư mục này." : e instanceof OneDrive.SignIn ? "Phiên đăng nhập Microsoft đã hết hạn. Hãy tải lại trang rồi sao lưu lại." : "Sao lưu chưa xong: " + e.message, { end: 1 }); draw(); }
  }
  addEventListener("beforeunload", e => { if (copy && !copy.end) e.preventDefault(); });
  const foot = () => off ? `<p class="mut" style="margin-top:26px">Dữ liệu lưu trên máy này lúc ${read}. ${codes() ? '<button class="btn" data-cloud="lock">Khoá</button>' : ""}</p>` : `<p class="mut" style="margin-top:26px">Dữ liệu trong OneDrive, cập nhật lúc ${read}. <button class="btn" data-cloud="again">Làm mới</button> ${codes() ? '<button class="btn" data-cloud="lock">Khoá</button> ' : ""}<button class="btn" data-cloud="backup">Khôi phục</button> ${canCopy() ? `<button class="btn" data-cloud="copy" title="${lastCopy()}">Sao lưu về máy</button> ` : ""}<button class="btn" data-cloud="out">Đăng xuất</button></p>`;
  document.addEventListener("click", async e => { const b = e.target.closest("[data-cloud]"); if (!b) return; if (b.dataset.cloud === "on") { if (!await retry() && off) toast(why.t); return; } if (b.dataset.cloud === "in") { if (await reach()) return OneDrive.signIn(); return toast("Chưa kết nối được trang đăng nhập Microsoft"); } if (b.dataset.cloud === "copy") return copyAll(); if (b.dataset.cloud === "copystop") { copy.stop = 1; b.disabled = true; return; } if (b.dataset.cloud === "copyclose") { copy = null; return copyBar(); } if (b.dataset.cloud === "backup") return restoreForm(); if (b.dataset.cloud === "lock") { setRole2(); await gate(); return draw(); } if (b.dataset.cloud === "out") { if (!await ask("Đăng xuất Miotan trên máy này? Dữ liệu vẫn còn trong OneDrive.")) return; OneDrive.signOut(); caches.delete("miotan-data"); setRole(""); data = null; return login(); } b.disabled = true; try { await pull(); await load(); toast("✓ Đã làm mới"); } catch (x) { toast("Lỗi: " + x.message); b.disabled = false; } });

  // ---- first run: copy everything over from the folder made on the Mac. The data file goes last, so a stopped copy can simply be started again.
  function setup() {
    page(`<div class="sec"><h2>Chưa có dữ liệu trong OneDrive</h2><p>Làm một lần trên máy Mac: chọn thư mục «Miotan chuyen OneDrive». Nếu bạn đã chuyển rồi, hãy kiểm tra có đúng tài khoản Microsoft không.</p><div class="links"><label class="btn p pick">Chọn thư mục<input type="file" id="imp" webkitdirectory multiple aria-label="Chọn thư mục dữ liệu"></label><button class="btn" data-cloud="out">Đăng xuất</button></div><p id="is" role="status"></p><progress id="ip" max="1" value="0" style="width:100%" hidden></progress></div>`);
    $("#imp").onchange = e => { const l = [...e.target.files]; e.target.value = ""; if (l.length) importAll(l); };
  }
  let importing = false; addEventListener("beforeunload", e => { if (importing) e.preventDefault(); });
  async function importAll(list) {
    const say = (t, bad) => { const x = $("#is"); x.textContent = t; x.className = bad ? "bad" : ""; }, inp = $("#imp"), nf = s => s.normalize("NFC"); inp.disabled = importing = true; let lock; try { lock = await navigator.wakeLock.request("screen"); } catch {}
    try {
      const at = new Map(list.map(f => [nf(f.webkitRelativePath.split("/").slice(1).join("/")), f])), src = at.get(FILE); if (!src) throw Error(`Thư mục này không có ${FILE}`);
      const d = withLoan(JSON.parse(await src.text())); for (const t in COLS) if (!Array.isArray(d[t])) throw Error("File dữ liệu không đúng định dạng");
      try { await OneDrive.info(FILE); throw Error("OneDrive đã có dữ liệu Miotan, không ghi đè"); } catch (e) { if (e.status !== 404) throw e; }
      const jobs = d.media.map(m => { const t = d.trips.find(t => t.id === m.trip_id), dir = `${HOME}/${t.media_dir}/${SUB[m.kind]}`; return { m, dir, f: at.get(nf(`${dir}/${m.file}`)) }; }), lost = jobs.filter(j => !j.f || j.f.size !== j.m.size); if (lost.length) throw Error(`Thiếu ${lost.length} file trong thư mục, ví dụ ${lost[0].m.file}. Chưa chuyển gì.`);
      const tpl = at.get(TEMPLATE); if (!tpl) throw Error(`Thư mục này không có ${TEMPLATE}`);
      const total = jobs.reduce((s, j) => s + j.f.size, 0); let sent = 0, n = 0; $("#ip").hidden = false; const live = new Map(), show = () => { const x = sent + [...live.values()].reduce((a, b) => a + b, 0); $("#ip").value = x / total; say(`Đang chuyển ${n}/${jobs.length} file, ${Math.round(x / 1e6)}/${Math.round(total / 1e6)} MB. Giữ trang này mở.`); };
      const have = new Map(), dirs = [...new Set(jobs.map(j => j.dir))]; say("Đang kiểm tra OneDrive…"); for (let i = 0; i < dirs.length; i += 6) await Promise.all(dirs.slice(i, i + 6).map(async k => { for (const x of await OneDrive.list(k)) have.set(nf(`${k}/${x.name}`), x); }));
      const wait = [...jobs]; await Promise.all([0, 1, 2].map(async () => { for (let j; j = wait.shift();) {
        const old = have.get(nf(`${j.dir}/${j.m.file}`)); let it = old && old.size === j.f.size ? old : null;
        if (!it) { it = await OneDrive.upload(`${j.dir}/${j.m.file}`, j.f, p => { live.set(j, p * j.f.size); show(); }); if (it.size !== j.f.size) throw Error(`${j.m.file}: không đủ dung lượng`); }
        j.m.item = it.id; j.m.file = it.name; live.delete(j); sent += j.f.size; n++; show(); } }));
      await OneDrive.upload(TEMPLATE, tpl); d.saved = stamp(); await OneDrive.write(FILE, d); importing = false; await pull(); await gate(); nav(true); await load(); checkBook(); toast(`✓ Đã chuyển xong: ${d.trips.filter(t => !t.deleted).length} chuyến, ${n} file`);
    } catch (e) { if (e instanceof OneDrive.SignIn) { importing = false; return login("Phiên đăng nhập đã hết hạn. Đăng nhập lại rồi chọn thư mục, các file đã chuyển sẽ được giữ."); } say("Lỗi: " + e.message + (e.status || /kết nối/.test(e.message) ? " Chọn lại thư mục để chuyển tiếp." : ""), true); }
    finally { importing = false; if ($("#imp")) $("#imp").disabled = false; if (lock) lock.release().catch(() => {}); }
  }
  // A fund expense that pays the loan carries the id of its loan month; a month can have several. Both sides change together.
  const n0 = v => v || 0, LOANCAT = "Trả nợ mua xe", loanNote = m => `Trả nợ tháng ${m.slice(5)}/${m.slice(0, 4)}`, pays = (d, id) => d.ledger.filter(l => !l.deleted && l.loan_id === id);
  function detach(d, l) { const y = row(d, "loan", l.loan_id); l.loan_id = null; if (!y || y.deleted) return; y.rent = Math.max(0, n0(y.rent) + l.amount) || null; y.updated = stamp(); if (!y.rent && !y.own) { y.deleted = 1; y.by = l.id; } }
  function together(d, table, x, undo) {
    if (table === "loan") for (const l of d.ledger) { if (undo ? l.deleted && l.by === x.id : !l.deleted && l.loan_id === x.id) { l.deleted = undo ? 0 : 1; l.by = undo ? null : x.id; l.updated = stamp(); } }
    if (table === "ledger" && !undo && x.loan_id) { const id = x.loan_id; detach(d, x); x.was = id; }
    if (table === "ledger" && undo && x.was) { const y = row(d, "loan", x.was); x.was = null; if (!y || (y.deleted && (y.by !== x.id || d.loan.some(r => !r.deleted && r.month === y.month)))) return; y.deleted = 0; y.by = null; y.rent = n0(y.rent) - x.amount; y.updated = stamp(); x.loan_id = y.id; }
  }
  async function api(path, b) {
    if (path === "/api/all") return live();
    if (path === "/api/save") return save(b.table, b.row, b.person, b.base);
    if (path === "/api/codes") return change(d => { if (![b.full, b.view].every(x => /^\d{4}$/.test(x)) || b.full === b.view) throw Object.assign(Error("Mã phải là 4 số và khác nhau"), { status: 400 }); d.settings = { ...d.settings, codes: { full: b.full, view: b.view } }; return { ok: true }; });
    if (path === "/api/calfor") return change(d => { for (const x of b.list) { const t = row(d, "trips", x.id); if (t && !t.deleted) t.cal_for = x.cal_for; } return { ok: true }; });       // events seen in Apple Calendar
    if (path === "/api/loanmonth") return change(d => {      // saved from the loan screen: the month, and its expense in the fund when asked for
      const was = b.row.id ? n0(row(d, "loan", b.row.id).rent) : 0, y = row(d, "loan", put(d, "loan", b.row, b.base).id), L = pays(d, y.id), note = loanNote(y.month), diff = n0(y.rent) - was;
      if (!(b.fund && y.status === "DONE" && y.rent > 0)) for (const l of L) { l.deleted = 1; l.loan_id = null; l.updated = stamp(); }
      else if (!L.length) put(d, "ledger", { date: b.date, category: LOANCAT, amount: -y.rent, note, loan_id: y.id });
      else {
        if (diff && (L.length > 1 || L[0].amount - diff >= 0)) throw Object.assign(Error(`Tiền thuê tháng này gồm ${L.length} khoản trong Quỹ. Hãy sửa từng khoản ở Quỹ`), { status: 400 });
        if (diff) L[0].amount -= diff; for (const l of L) { if (/^Trả nợ tháng /.test(l.note || "")) l.note = note; l.updated = stamp(); } }
      return { ...y }; });
    if (path === "/api/loanpay") return change(d => {        // saved from the fund: the expense, and the loan month it pays for (none = not part of the loan)
      const l = b.row.id && row(d, "ledger", b.row.id), at = l && l.loan_id && row(d, "loan", l.loan_id), same = at && !at.deleted && at.month === b.month, old = l ? l.amount : 0;
      if (l && l.loan_id && !same) detach(d, l); const x = row(d, "ledger", put(d, "ledger", b.row, b.base).id);
      if (same) { at.rent = n0(at.rent) + old - x.amount; at.updated = stamp(); }
      else if (b.month) { const y = d.loan.find(r => !r.deleted && r.month === b.month) || row(d, "loan", put(d, "loan", { month: b.month }).id); if (!b.counted) y.rent = n0(y.rent) - x.amount; y.status = "DONE"; y.updated = stamp(); x.loan_id = y.id; }
      if (b.month && /^$|^Trả nợ tháng \d/.test(x.note || "")) x.note = loanNote(b.month); return { ...x }; });
    if (path === "/api/loan") return change(d => { d.settings = { ...d.settings, loan_total: b.total }; return { ok: true }; });
    if (path === "/api/delete") return remove(b.table, b.id, b.undo);
    throw Error("Chức năng này chỉ có trên máy Mac");
  }
  return { check, tidy, gone, api, backups, peek, restore, send, src, docButtons, act, texts, start, foot, copyNote, bookLine, loanLine, viewOnly: ro };
})();
