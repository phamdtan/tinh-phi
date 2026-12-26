// "Nhẹ dần" screen. Reads the app's sheet, never saves anything.
function lightSheet(data, last) { const o = [S, T, W, sm]; S = data; T = null; W = { buy: 0 }; sm = last; try { return build(); } finally { [S, T, W, sm] = o; } }
const lightMonth = m => { sm = m; };
gsap.registerPlugin(Flip); gsap.ticker.lagSmoothing(0);
const LightView = (function () {
// "Nhẹ dần": every month as a slice of stacked layers. Read only: nothing here writes to any data.
 
const C = Calc, $ = q => document.querySelector(q), NS = "http://www.w3.org/2000/svg", calm = matchMedia("(prefers-reduced-motion: reduce)"), T = s => calm.matches ? 0 : s;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dots = n => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, "."), k = n => dots(n / 1000), sk = n => (n < 0 ? "−" : "") + k(n), mm = m => `${+m.slice(5)}/${m.slice(0, 4)}`, Mo = m => "Tháng " + mm(m);
let cur = C.today().slice(0, 7), start, sig = ""; let S, ms, sm, off = null, buy = { price: 0, n: 6 }, layers = [], val = {}, pos = { v: 0 }, vals, shown = { net: 0 }, playing = null, ready = false;

// ---- the numbers: the same functions as the app ----
let made = null; function world() { return made ||= newWorld(); }
function newWorld(useOff = true, useBuy = true) {
  const W = { ...S, plans: S.plans.map(p => ({ ...p, items: p.items.map(x => ({ ...x })) })) };
  if (useOff && off) { const p = W.plans.find(p => p.id === off.id), late = p.items.filter(x => !x.paid && x.due.slice(0, 7) >= off.m); if (late.length) { const a = C.sum(late, x => x.amount); p.items = [...p.items.filter(x => !late.includes(x)), { due: off.m + "-28", amount: a, paid: false }]; } }
  if (useBuy && buy.price) W.plans.push({ ...C.plan({ name: "Món đang thử", source: "", total: buy.price * 1e6, fee: 0, n: buy.n, first: C.addM(cur, 1) + "-05" }), id: "try" });
  return W;
}
let snapW = null, snap = null;
function sheetOf(W) { // one entry per month, read from the sheet the app itself draws
  const B = lightSheet(W, ms ? ms.at(-1) : cur), at = {}, G = id => B.groups.find(g => g.id === id).rows;
  B.ms.forEach((m, i) => { const o = { m, inc: 0, by: {}, notes: {} }, on = {}, put = (id, v, note) => { if (v > 0) o.inc += v; else if (v < 0) { o.by[id] = (o.by[id] || 0) - v; if (note) (o.notes[id] ||= []).push(note); } };
    G("in").forEach(r => put("odd", r.cells[i].v, r.name)); G("fix").forEach(r => put("fixed", r.cells[i].v, r.name));
    G("inst").forEach(r => { const x = r.cells[i]; if (!x.v || (x.inside && m < W.cut)) return; put("p:" + r.id, x.v); if (x.inside) on[r.p.source] = (on[r.p.source] || 0) - x.v; });
    G("card").forEach(r => put("c:" + r.id, r.cells[i].v + (on[r.id] || 0), [on[r.id] ? "Ngoài tiền góp" : "", r.cells[i].note].filter(Boolean).join(", ")));
    let odd = 0; G("odd").forEach(r => odd += r.cells[i].v); put("odd", odd); if (odd < 0) o.notes.odd = C.linesOf(W, m).filter(l => B.oddCats.has(l.cat) && l.amount).map(l => naming(l)[0]);
    o.out = C.sum(Object.values(o.by)); o.net = B.net[i].v; o.thu = B.groups[0].cells[i].v; o.tot = B.tot[i]; at[m] = o; }); return at;
}
function monthOf(W, m) { if (snapW !== W) { snap = sheetOf(W); snapW = W; } return snap[m] || { m, inc: 0, out: 0, net: 0, thu: 0, tot: null, by: {}, notes: {} }; }
const all = W => ms.map(m => monthOf(W, m));
const lastDue = p => p.items.reduce((a, x) => x.due > a ? x.due : a, "").slice(0, 7);
const hue = n => css(S.colors?.[n]);
function setLayers() {
  const seen = {}, pl = [...S.plans].sort((a, b) => lastDue(b) > lastDue(a) ? 1 : -1);
  layers = [{ id: "fixed", name: "Cố định", fill: "var(--fix)" }, ...pl.map(p => { const i = seen[p.source] = (seen[p.source] ?? -1) + 1, base = S.cards.includes(p.source) ? hue(p.source) : "var(--odd)"; return { id: "p:" + p.id, name: p.name, plan: p, fill: i ? `color-mix(in oklab, ${base} ${100 - i % 4 * 19}%, ${i % 2 ? "#fff" : "#777"})` : base }; }), { id: "p:try", name: "Món đang thử", fill: "var(--try)" }, ...S.cards.map(n => ({ id: "c:" + n, name: n, card: 1, fill: `color-mix(in oklab, ${hue(n)} 58%, var(--fix))` })), { id: "odd", name: "Phát sinh", fill: "var(--odd)" }];
}

// ---- the picture ----
const svg = $("#lt-stage svg"), mk = (t, a = {}, p = svg) => { const e = document.createElementNS(NS, t); for (const q in a) e.setAttribute(q, a[q]); p.append(e); return e; }; let P = {};
function buildSvg() {
  svg.replaceChildren(); P = { free: mk("path", { style: "fill:var(--good);opacity:.17" }), l: layers.map(l => mk("path", { style: `fill:${l.fill}` })) };
  P.over = mk("path", { style: "fill:var(--bad);opacity:.55" }); P.inc = mk("path", { style: "fill:none;stroke:var(--good);stroke-width:2" });
  P.a = mk("rect", { y: 0, style: "fill:var(--bg);opacity:.5" }); P.b = mk("rect", { y: 0, style: "fill:var(--bg);opacity:.5" });
  P.names = layers.map(l => { const t = mk("text", { class: "in" }); t.textContent = l.name; return t; }); P.sums = layers.map(() => mk("text", { class: "in", "text-anchor": "end" })); P.fs = mk("text", { class: "free", "text-anchor": "end" }); P.ft = mk("text", { class: "free" }); P.ft.textContent = "Còn lại"; P.ticks = ms.map(m => { const t = mk("text", { "text-anchor": "middle" }); return t; }); P.later = mk("text"); P.later.textContent = "Sắp tới, chưa có chi thẻ và ví";
}
// Phone: the chosen month takes 40% of the width, so names and amounts fit inside it.
const extraOf = W => W > 640 ? 3.6 : Math.max(5, (.4 * ms.length - 1) / .6);
// Name on the left, amount on the right (phone only); a long name is cut to the room there is.
function label(t, a, name, v, x0, x1, y, show, wide) {
  t.style.display = show ? "" : "none"; a.style.display = show && !wide ? "" : "none"; if (!show) return; let s = name; t.setAttribute("x", x0 + (wide ? 20 : 9)); t.setAttribute("y", y);
  if (!wide) { const n = v < 0 ? "−" + k(v) : k(v); if (a.textContent !== n) a.textContent = n; a.setAttribute("x", x1 - 9); a.setAttribute("y", y); if (!t._w) { t.textContent = name; t._w = t.getComputedTextLength(); } const room = x1 - x0 - 26 - n.length * 7.6; if (t._w > room) s = name.slice(0, Math.max(1, Math.floor(name.length * room / t._w) - 1)).trim() + "…"; }
  if (t.textContent !== s) t.textContent = s;
}
function edges(W, extra) { const n = ms.length, u = W / (n + extra), x = [0]; for (let i = 0; i < n; i++) x.push(x[i] + u * (1 + extra * Math.max(0, 1 - Math.abs(i - pos.v)))); const f = W / x[n]; return x.map(v => v * f); }
function line(x, y, back) { // flat inside a month, a soft slope between two months
  const n = ms.length, pad = i => Math.min((x[i + 1] - x[i]) * .24, 13), a = i => x[i] + (i ? pad(i) : 0), b = i => x[i + 1] - (i < n - 1 ? pad(i) : 0); let d = "";
  if (!back) for (let i = 0; i < n; i++) { if (!i) d = `M${a(0).toFixed(1)} ${y[0].toFixed(1)}`; d += `L${b(i).toFixed(1)} ${y[i].toFixed(1)}`; if (i < n - 1) { const c = x[i + 1].toFixed(1); d += `C${c} ${y[i].toFixed(1)} ${c} ${y[i + 1].toFixed(1)} ${a(i + 1).toFixed(1)} ${y[i + 1].toFixed(1)}`; } }
  else for (let i = n - 1; i >= 0; i--) { d += `L${b(i).toFixed(1)} ${y[i].toFixed(1)}L${a(i).toFixed(1)} ${y[i].toFixed(1)}`; if (i) { const c = x[i].toFixed(1); d += `C${c} ${y[i].toFixed(1)} ${c} ${y[i - 1].toFixed(1)} ${b(i - 1).toFixed(1)} ${y[i - 1].toFixed(1)}`; } }
  return d;
}
function paint() {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W || !vals) return; const wide = W > 640, n = ms.length, x = edges(W, extraOf(W)), base = H - 30, top = 24, y = v => base - v / vals.max * (base - top), band = (a, b) => line(x, a) + line(x, b, true) + "Z", s = Math.round(pos.v), w = x[s + 1] - x[s];
  let low = Array(n).fill(0);
  layers.forEach((l, j) => { const h = vals.h[j], up = low.map((v, i) => v + h[i]), yl = low.map(y), yu = up.map((v, i) => { const t = y(v); return t + Math.min(1.6, (yl[i] - t) * .3); }); P.l[j].setAttribute("d", band(yu, yl)); label(P.names[j], P.sums[j], l.name, -h[s], x[s], x[s + 1], (yu[s] + yl[s]) / 2 + (wide ? 5 : 4.5), yl[s] - yu[s] > (wide ? 17 : 14) && w > (wide ? 130 : W * .33), wide); low = up; });
  const inc = vals.inc, hi = low.map((v, i) => Math.max(v, inc[i])), lo = low.map((v, i) => Math.min(v, inc[i]));
  P.free.setAttribute("d", band(hi.map(y), low.map(y))); P.over.setAttribute("d", band(low.map(y), lo.map(y))); P.inc.setAttribute("d", line(x, inc.map(y)));
  P.a.setAttribute("width", Math.max(0, x[s])); P.a.setAttribute("height", base); P.b.setAttribute("x", x[s + 1]); P.b.setAttribute("width", Math.max(0, W - x[s + 1])); P.b.setAttribute("height", base);
  const room = y(low[s]) - y(inc[s]); label(P.ft, P.fs, "Còn lại", inc[s] - low[s], x[s], x[s + 1], y(inc[s]) + room / 2 + 5, room > (wide ? 26 : 18) && (wide || w > W * .33), wide);
  const every = wide ? 1 : 3; let last = -99; P.ticks.forEach((t, i) => { const c = (x[i] + x[i + 1]) / 2, on = i === s, m = ms[i], jan = m.endsWith("-01"); t.setAttribute("class", on ? "sel" : ""); t.textContent = on ? (wide ? Mo(m) : mm(m)) : jan && wide ? mm(m) : +m.slice(5); const far = Math.abs(c - (x[s] + x[s + 1]) / 2); t.style.display = on || (far > w / 2 + (wide ? 14 : 12) && (wide || c - last > 24)) ? "" : "none"; if (t.style.display === "" ) last = c; t.setAttribute("x", Math.min(W - (on ? 30 : 11), Math.max(on ? 30 : 11, c))); t.setAttribute("y", H - 8); });
  const ic = ms.indexOf(cur) + 1; P.later.style.display = wide && s < ic && y(low[ic]) - y(inc[ic]) > 34 ? "" : "none"; P.later.setAttribute("x", x[ic] + 8); P.later.setAttribute("y", y(inc[Math.min(ic, n - 1)]) + 20);
}
let mix; function morph(sec = .7) { // move every layer from where it is now to the new numbers
  const D = all(world()), goal = { h: layers.map(l => D.map(o => o.by[l.id] || 0)), inc: D.map(o => o.inc) }; goal.max = Math.max(1, ...D.map(o => Math.max(o.inc, o.out))) * 1.04;
  const from = vals || { h: goal.h.map(r => r.map(() => 0)), inc: goal.inc, max: goal.max }, first = !vals; mix?.kill(); const q = { t: 0 }, span = first ? .55 : 0;
  const step = () => { const e = i => { const t = Math.min(1, Math.max(0, (q.t * (1 + span) - span * i / ms.length))); return first ? 1 - (1 - t) ** 3 : t; }, L = (a, b, i) => a + (b - a) * e(i); vals = { h: goal.h.map((r, j) => r.map((v, i) => L(from.h[j][i], v, i))), inc: goal.inc.map((v, i) => L(from.inc[i], v, i)), max: from.max + (goal.max - from.max) * q.t }; paint(); };
  mix = gsap.to(q, { t: 1, duration: T(first ? 1.5 : sec), ease: first ? "none" : "power3.out", onUpdate: step, onComplete: step }); if (!mix.duration()) { q.t = 1; step(); }
}

// ---- the words ----
function sentence(o, W) {
  const m = o.m, i = ms.indexOf(m), end = W.plans.filter(p => p.id !== "try" && lastDue(p) === m), due = C.dueIn(W, m), bits = [];
  if (end.length) { const next = ms[i + 1], less = next ? C.sum(due, d => d.x.amount) - C.sum(C.dueIn(W, next), d => d.x.amount) : 0; bits.push(`<b>Tháng này trả xong ${end.map(p => esc(p.name)).join(" và ")}.</b>` + (less > 0 && !(off && off.m === m) ? ` Từ tháng ${mm(next)}, tiền góp mỗi tháng giảm ${k(less)}k.` : "")); }
  else if (due.length) bits.push(`${due.length} món đang góp, hết ${k(C.sum(due, d => d.x.amount))}k trong tháng.`); else bits.push(m >= W.cut ? "Không có món góp nào." : "Tiền góp của tháng này nằm trong các thẻ.");
  if (o.net < 0) bits.push(`<span class="bad">Chi nhiều hơn thu ${k(o.net)}k.</span>`);
  if (m > cur && !S.cards.some(n => o.by["c:" + n])) bits.push("Số còn lại chưa trừ chi thẻ và ví, vì tháng này chưa nhập."); return bits.join(" ");
}
const rowEl = new Map();
function tell(anim = true) {
  const W = world(), o = monthOf(W, sm), i = ms.indexOf(sm), tot = o.tot;
  $("#lt-mname").textContent = `${sm === cur ? "Tháng này" : Mo(sm)}, còn lại`; gsap.to(shown, { net: o.net, duration: T(anim ? .45 : 0), ease: "power2.out", overwrite: true, onUpdate: net, onComplete: net }); if (!T(1) || !anim) { shown.net = o.net; net(); }
  $("#lt-fi").textContent = sk(o.thu) + "k"; $("#lt-fo").textContent = sk(o.net - o.thu) + "k"; $("#lt-tl").textContent = sm > cur ? "Tích luỹ dự kiến" : "Tích luỹ"; $("#lt-ft").textContent = tot == null ? "chưa có" : sk(tot) + "k"; $("#lt-say").innerHTML = sentence(o, W);
  const st = $("#lt-stage"); st.setAttribute("aria-valuemin", 0); st.setAttribute("aria-valuemax", ms.length - 1); st.setAttribute("aria-valuenow", i); st.setAttribute("aria-valuetext", `${Mo(sm)}, còn lại ${o.net < 0 ? "âm " : ""}${dots(o.net)} đồng`);
  $("#lt-rt").textContent = `Tiền ra trong tháng ${mm(sm)}`; const box = $("#lt-rows"), old = anim && T(1) ? Flip.getState([...box.children]) : null, on = layers.filter(l => o.by[l.id]).reverse();
  const nodes = on.map(l => { let e = rowEl.get(l.id); if (!e) { e = document.createElement("li"); e.dataset.flipId = l.id; rowEl.set(l.id, e); } let sub = "", act = "";
    if (l.id.startsWith("p:")) { const p = W.plans.find(p => "p:" + p.id === l.id), its = [...p.items].sort((a, b) => a.due < b.due ? -1 : 1), at = its.findIndex(x => x.due.slice(0, 7) === sm), left = C.sum(its.filter(x => x.due.slice(0, 7) > sm), x => x.amount), od = off && off.id === p.id; sub = od && sm === off.m ? "Trả hết phần còn lại (đang thử)" : `Kỳ ${at + 1}/${its.length}${p.source ? ", " + esc(p.source) : ""}. ${left ? `Sau kỳ này còn ${k(left)}k` : "Kỳ cuối"}`; if (p.id !== "try" && !od && left && sm >= cur) act = `<button class="t" data-off="${esc(p.id)}" aria-label="Thử trả dứt ${esc(p.name)}">Thử trả dứt</button>`; }
    else sub = esc([...new Set(o.notes[l.id] || [])].join(", "));
    const h = `<i style="background:${l.fill}"></i><span class="n">${esc(l.name)}</span><span class="a">−${k(o.by[l.id])}</span>${sub ? `<span class="s">${sub}</span>` : ""}${act}`; if (e._h !== h) { const f = e.contains(document.activeElement); e.innerHTML = e._h = h; if (f) e.querySelector("button")?.focus(); } return e; });
  const had = box.contains(document.activeElement) ? document.activeElement : null; box.replaceChildren(...nodes); if (had) (had.isConnected ? had : stage).focus({ preventScroll: true }); if (!nodes.length) box.innerHTML = "<li><span></span><span class='n'>Chưa có khoản chi nào.</span></li>";
  if (old) Flip.from(old, { targets: nodes, duration: .4, ease: "power3.out", simple: true, onEnter: e => gsap.fromTo(e, { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: .35, clearProps: "opacity,transform" }) });
  document.querySelectorAll("#lt-el button").forEach(b => b.classList.toggle("now", b.dataset.m === sm));
}
function net() { const e = $("#lt-net"), v = Math.round(shown.net); e.className = v < 0 ? "neg" : ""; e.innerHTML = `${v < 0 ? "−" : ""}${dots(v)}<small>đ</small>`; }
function ends() {
  const W = world(), l = W.plans.filter(p => p.id !== "try" && lastDue(p) >= cur).sort((a, b) => lastDue(a) < lastDue(b) ? -1 : 1);
  $("#lt-el").innerHTML = l.map(p => { const o = S.plans.find(x => x.id === p.id), its = [...o.items].sort((a, b) => a.due < b.due ? -1 : 1); return `<li><button data-m="${lastDue(p)}"><span>${mm(lastDue(p))}</span><b>${esc(p.name)}</b><span class="good">nhẹ ${k(its.at(-1).amount)}k/tháng</span></button></li>`; }).join("") || "<li>Không còn món góp nào.</li>";
  $("#lt-play").hidden = !l.length;
}
const lowest = (W, from, to) => ms.filter(m => m >= from && m <= to).map(m => monthOf(W, m)).reduce((a, b) => b.net < a.net ? b : a);
function trial() {
  $("#lt-price").style.setProperty("--p", buy.price / 60 * 100 + "%");
  $("#lt-pv").textContent = buy.price ? `${buy.price} triệu` : "Chưa chọn"; $("#lt-price").setAttribute("aria-valuetext", buy.price ? buy.price + " triệu đồng" : "chưa chọn"); $("#lt-seg").innerHTML = [3, 6, 9, 12, 18, 24].map(n => `<button data-n="${n}" aria-pressed="${n === buy.n}" aria-label="${n} tháng">${n}</button>`).join("");
  if (!buy.price) $("#lt-bres").textContent = "Kéo thanh giá để xem món mới đẩy các tháng tới lên bao nhiêu. Không lưu gì vào sổ."; else { const a = C.addM(cur, 1), z = C.addM(cur, buy.n), W = world(), w = lowest(W, a, z < ms.at(-1) ? z : ms.at(-1)); $("#lt-bres").innerHTML = `Mỗi tháng thêm <b>${k(buy.price * 1e6 / buy.n)}k</b>, từ ${mm(a)} đến ${mm(z)}. Tháng ít tiền nhất là ${mm(w.m)}: còn <b class="${w.net < 0 ? "bad" : ""}">${sk(w.net)}k</b>, chưa trừ chi thẻ và ví chưa nhập.`; }
  const b = $("#lt-bar"), was = b.hidden; b.hidden = !off; $("#light").classList.toggle("trying", !!off); if (off) { const p = S.plans.find(p => p.id === off.id), late = p.items.filter(x => !x.paid && x.due.slice(0, 7) > off.m), a = C.sum(late, x => x.amount), n = monthOf(world(), off.m).net; $("#lt-btx").innerHTML = `Đang thử: trả dứt <b>${esc(p.name)}</b> trong tháng ${mm(off.m)}. Tháng đó trả thêm ${k(a)}k${n < 0 ? ` và bị âm ${k(n)}k` : `, còn lại ${k(n)}k`}. Sau đó nhẹ ${k(late[0].amount)}k mỗi tháng, trong ${late.length} tháng.`; if (was && T(1)) gsap.from(b, { y: 30, opacity: 0, duration: .4, ease: "power3.out", clearProps: "all" }); }
}
function refresh(sec) { made = null; months(); morph(sec); tell(); ends(); trial(); }

// ---- moving through time ----
function months() { const need = [C.addM(cur, 12), ...S.plans.map(p => C.addM(lastDue(p), 1)), ...(buy.price ? [C.addM(cur, buy.n + 1)] : [])].reduce((a, b) => b > a ? b : a), cap = C.addM(cur, 30), to = need > cap ? cap : need, was = ms?.length; ms = C.range(start, to); made = null; if (was && was !== ms.length) { const n = ms.length; if (vals) { const fit = r => Array.from({ length: n }, (_, i) => r[i] ?? 0); vals = { h: vals.h.map(fit), inc: Array.from({ length: n }, (_, i) => vals.inc[i] ?? vals.inc.at(-1)), max: vals.max }; } if (pos.v > n - 1) { pos.v = n - 1; sm = ms.at(-1); } mix?.kill(); buildSvg(); } }
let glide; function setPos(v) { pos.v = gsap.utils.clamp(0, ms.length - 1, v); const m = ms[Math.round(pos.v)]; if (m !== sm) { sm = m; lightMonth(m); tell(); } paint(); }
function go(i, sec = .55, ease = "power3.out") { stop(); i = gsap.utils.clamp(0, ms.length - 1, i); glide?.kill(); if (!T(1)) { setPos(i); return said(); } const o = { v: pos.v }; glide = gsap.to(o, { v: i, duration: sec, ease, onUpdate: () => setPos(o.v), onComplete: said }); }
const said = () => { $("#lt-live").textContent = $("#lt-stage").getAttribute("aria-valuetext"); };
function stop() { if (playing) { playing.kill(); playing = null; $("#lt-play").textContent = "Chạy tới hết góp"; } }
function play() {
  if (playing) { const i = Math.round(pos.v); stop(); return go(i); } glide?.kill(); const last = world().plans.filter(p => p.id !== "try").map(lastDue).reduce((a, b) => b > a ? b : a), z = Math.min(ms.length - 1, ms.indexOf(last) + 1), a = Math.max(0, ms.indexOf(cur)); if (!T(1)) return go(z);
  const o = { v: pos.v }, tl = gsap.timeline({ onUpdate: () => setPos(o.v), onComplete: () => { stop(); said(); } }); tl.to(o, { v: a, duration: Math.abs(pos.v - a) > .1 ? .6 : 0, ease: "power2.inOut" });
  for (let i = a + 1; i <= z; i++) { const hit = S.plans.some(p => lastDue(p) === ms[i]); tl.to(o, { v: i, duration: .5, ease: "power2.inOut" }).to({}, { duration: hit ? 1.3 : .28 }); } playing = tl; $("#lt-play").textContent = "Dừng";
}
const stage = $("#lt-stage"); let drag = null;
const at = e => { const r = stage.getBoundingClientRect(); return (e.clientX - r.left) / r.width * ms.length - .5; };
stage.addEventListener("pointerdown", e => { if (e.button) return; stop(); glide?.kill(); drag = { x: e.clientX, on: false }; stage.setPointerCapture(e.pointerId); });
stage.addEventListener("pointermove", e => { if (!drag) return; if (!drag.on && Math.abs(e.clientX - drag.x) < 5) return; if (!drag.on) { drag.on = true; drag.o = { v: pos.v }; drag.to = gsap.quickTo(drag.o, "v", { duration: T(.22) || .001, ease: "power3.out", onUpdate: () => drag?.on && setPos(drag.o.v) }); } drag.to(at(e)); });
const drop = e => { if (!drag) return; const d = drag; drag = null; if (d.on) { gsap.killTweensOf(d.o); return go(Math.round(gsap.utils.clamp(0, ms.length - 1, e.type === "pointercancel" ? pos.v : at(e)))); } if (e.type === "pointercancel") return go(Math.round(pos.v)); const r = stage.getBoundingClientRect(), x = edges(r.width, extraOf(r.width)), i = x.findIndex((v, j) => j && e.clientX - r.left < v) - 1; go(i < 0 ? ms.length - 1 : i); };
stage.addEventListener("pointerup", drop); stage.addEventListener("pointercancel", drop);
stage.addEventListener("keydown", e => { const i = Math.round(pos.v), t = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: ms.length - 1, PageUp: i + 3, PageDown: i - 3 }[e.key]; if (t == null) return; e.preventDefault(); e.stopPropagation(); go(t, .3); });
$("#lt-prev").onclick = () => go(ms.indexOf(sm) - 1); $("#lt-next").onclick = () => go(ms.indexOf(sm) + 1); $("#lt-now").onclick = () => go(ms.indexOf(cur), .8); $("#lt-play").onclick = play;
$("#lt-el").onclick = e => { const b = e.target.closest("[data-m]"); if (b) { go(ms.indexOf(b.dataset.m), .8); if (innerWidth <= 760) $("#lt-head").scrollIntoView({ behavior: T(1) ? "smooth" : "auto" }); } };
$("#lt-rows").onclick = e => { const b = e.target.closest("[data-off]"); if (!b) return; stop(); off = { id: b.dataset.off, m: sm }; refresh(.9); $("#lt-undo").focus({ preventScroll: true }); };
$("#lt-undo").onclick = () => { const id = off?.id; off = null; refresh(.9); (document.querySelector(`[data-off="${CSS.escape(id)}"]`) || stage).focus({ preventScroll: true }); };
$("#lt-price").oninput = e => { stop(); buy.price = +e.target.value; refresh(.35); }; $("#lt-seg").onclick = e => { const b = e.target.closest("[data-n]"); if (!b) return; stop(); buy.n = +b.dataset.n; refresh(.7); $(`#lt-seg [data-n="${buy.n}"]`).focus(); };

// Called by the app after every change. Opens on the month the app is on, and replays the entrance only when the layers themselves changed.
function draw(d, m) {
  cur = C.today().slice(0, 7); S = d; made = null; if (off && !S.plans.some(p => p.id === off.id && p.items.filter(x => !x.paid && x.due.slice(0, 7) > off.m).length)) off = null;
  const first = [...S.lines.map(l => l.month), cur].reduce((a, b) => b < a ? b : a), back = C.addM(cur, -18), from = [m < back ? m : back, first].reduce((a, b) => b > a ? b : a); setLayers(); const s = from + layers.map(l => l.id + l.name + l.fill).join();
  if (s !== sig) { stop(); glide?.kill(); mix?.kill(); sig = s; start = from; ms = null; vals = null; rowEl.clear(); months(); buildSvg(); }
  else months();
  if (!playing) { glide?.kill(); const i = m < ms[0] ? 0 : m > ms.at(-1) ? ms.length - 1 : ms.indexOf(m); pos.v = i; sm = ms[i]; } morph(.6); tell(false); ends(); trial();
}
// Phone: the picture is tall at first and gets shorter while the list scrolls up under it, so the effect of a trial stays in view.
const page = $("#light"); function fit() { let h = ""; if (innerWidth <= 760 && getComputedStyle(stage).position === "sticky") { const past = page.getBoundingClientRect().top + parseFloat(getComputedStyle(page).paddingTop) - $("#lt-head").getBoundingClientRect().bottom; if (past > 0) h = Math.max(236, stage.clientHeight - past) + "px"; } stage.classList.toggle("up", !!h); if (svg.style.height !== h) { svg.style.height = h; return true; } }
page.addEventListener("scroll", () => fit() && paint(), { passive: true }); new ResizeObserver(() => { fit(); paint(); }).observe(stage); return { draw, stop };
})();
window.Light = { draw() { if (tab !== "light") return LightView.stop(); LightView.draw(S, sm); } };
if (S) Light.draw();
