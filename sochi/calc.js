// All money rules of Sổ chi. Amounts are whole đồng; money out is negative.
var Calc = (function () {
  const sum = (a, f = x => x) => a.reduce((s, x) => s + f(x), 0);
  const addM = (m, n) => { const [y, k] = m.split("-").map(Number), t = y * 12 + k - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };
  const range = (a, b) => { const r = []; for (let m = a; m <= b; m = addM(m, 1)) r.push(m); return r; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const lastDay = m => { const [y, k] = m.split("-").map(Number); return new Date(y, k, 0).getDate(); };
  const linesOf = (S, m) => S.lines.filter(l => l.month === m);
  // Before S.cut the card rows typed in Excel already hold the installments, so they are not counted again.
  const dueIn = (S, m) => m < S.cut ? [] : S.plans.flatMap(p => p.items.map((x, i) => ({ p, x, i }))).filter(o => o.x.due.slice(0, 7) === m);
  const income = (S, m) => sum(linesOf(S, m).filter(l => l.amount > 0), l => l.amount);
  const spend = (S, m) => -sum(linesOf(S, m).filter(l => l.amount < 0), l => l.amount) + sum(dueIn(S, m), o => o.x.amount);
  const net = (S, m) => income(S, m) - spend(S, m);
  const unpaid = (S, m) => -sum(linesOf(S, m).filter(l => l.amount < 0 && !l.paid), l => l.amount) + sum(dueIn(S, m).filter(o => !o.x.paid), o => o.x.amount);
  const owed = p => sum(p.items.filter(x => !x.paid), x => x.amount);
  const savedIn = (S, m) => sum(S.saves.filter(s => s.month === m), s => s.amount);
  // bought with savings: lowers the savings only, never a month's income, spending or Còn lại
  const usedIn = (S, m) => sum((S.uses || []).filter(u => u.month === m), u => u.amount);
  const closed = (S, cur) => [...new Set(S.lines.map(l => l.month))].filter(m => m < cur).sort();
  const fixedCats = S => new Set(S.fixed.map(f => f.cat));
  const activeFixed = (S, m) => S.fixed.filter(f => !f.off && f.start <= m && (!f.end || m <= f.end));
  // There is no last month. near = how far screens look by default (December of next year); far = also covers everything already entered.
  const near = cur => `${+cur.slice(0, 4) + 1}-12`;
  const far = (S, cur) => { const l = [near(cur), ...S.goals.map(g => g.month), ...S.lines.map(l => l.month), ...S.plans.flatMap(p => p.items.map(x => x.due.slice(0, 7))), ...S.events.filter(e => e.on).map(e => e.month), ...S.uses.map(u => u.month)]; return l.reduce((a, b) => b > a ? b : a).slice(0, 4) + "-12"; };
  // One month ahead or many: what is typed + fixed items not typed yet + exact installments. Nothing is guessed (the user removed the reserve on 2026-12-25).
  // w: {buy: new shopping a month, plan: an installment to try}
  function parts(S, cur, m, w = {}) {
    const ls = linesOf(S, m), t = w.plan ? [...S.plans, w.plan] : S.plans, now = m === cur, fix = now ? [] : activeFixed(S, m).filter(f => !ls.some(l => l.cat === f.cat));
    return { typed: sum(ls, l => l.amount), fixed: sum(fix, f => f.amount), inst: -sum(dueIn({ ...S, plans: t }, m), o => o.x.amount), buy: now ? 0 : w.buy || 0, event: sum(S.events.filter(e => e.on && e.month === m), e => e.amount) };
  }
  function forecast(S, cur, w = {}) {
    let t = sum(S.saves.filter(s => s.month < cur), s => s.amount) - sum((S.uses || []).filter(u => u.month < cur), u => u.amount);
    return { rows: range(cur, w.to || near(cur)).map(m => { const p = parts(S, cur, m, w), net = Math.round(p.typed + p.fixed + p.inst - p.buy + p.event); t += net - usedIn(S, m); return { m, p, net, total: Math.round(t) }; }) };
  }
  // How realistic a goal is: what it needs each month, against what was really saved. Money goals marked "spend" leaves the savings in their month.
  function judge(S, cur, g, save) {
    const seen = new Set(S.lines.map(l => l.month)), hist = [...seen].filter(m => m < cur).sort().slice(-12), saved = hist.map(m => savedIn(S, m)), pace = hist.length ? Math.max(0, sum(saved) / hist.length) : 0, best = Math.max(0, ...saved), bestM = hist[saved.indexOf(best)];
    const rows = forecast(S, cur, { to: g.month > cur ? g.month : cur }).rows, n = rows.length - 1, start = rows[0].total, spend = S.goals.filter(x => x.spend && x.id !== g.id && x.month >= cur);
    const out = m => sum(spend.filter(x => x.month === m), x => x.amount) + (m === cur ? 0 : usedIn(S, m) - sum(S.events.filter(e => e.on && e.month === m), e => e.amount));
    const have = start - sum(rows, x => out(x.m)), gap = g.amount - have, need = n ? gap / n : gap, room = n ? sum(rows.slice(1), x => x.net - x.p.event) / n : 0, rate = save == null ? pace : save;
    const hit = (v, add) => { let t = start - out(cur), m = cur; for (let i = 0; i < 960; i++) { if (t >= g.amount) return m; m = addM(m, 1); t += v + (add ? add(m) : 0) - out(m); } return null; };
    const level = gap <= 0 ? "done" : !n ? "no" : need > room ? "no" : !hist.length ? "none" : need <= pace ? "easy" : need <= best ? "push" : "hard";
    return { n, start, have, gap, need, pace, best, bestM, room, level, at: (v, add) => have + v * n + (add ? sum(rows.slice(1), x => add(x.m)) : 0), hit, when: hit(rate), rate };
  }
  const past = (S, cur) => { let t = 0; return S.saves.length ? range([...S.saves, ...(S.uses || [])].reduce((a, s) => s.month < a ? s.month : a, cur), addM(cur, -1)).map(m => ({ m, total: t += savedIn(S, m) - usedIn(S, m) })) : []; };
  // the price spread over n months, the last one taking the rounding; the whole fee is charged with the first payment
  function plan({ name, source, total, fee, n, first }) {
    const each = Math.round(total / n), d = +first.slice(8);
    return { name, source: source || "", total, fee: fee || 0, bought: today(), items: Array.from({ length: n }, (_, i) => { const m = addM(first.slice(0, 7), i); return { due: `${m}-${String(Math.min(d, lastDay(m))).padStart(2, "0")}`, amount: (i === n - 1 ? total - each * (n - 1) : each) + (i ? 0 : fee || 0), paid: false }; }) };
  }
  // New schedule for an existing plan. Paid payments never change; the unpaid ones share what is left. next = date of the first unpaid payment.
  // -> items, or a number: { need } months at least / { over } already paid more than the new price
  function replan(p, { total, fee, n, next }) {
    const paid = p.items.filter(x => x.paid), open = p.items.filter(x => !x.paid), k = n - paid.length, left = total + fee - sum(paid, x => x.amount);
    if (k < 0 || (k === 0 && left > n)) return { need: paid.length + (left > n ? 1 : 0) }; if (k > 0 && left < k) return { over: sum(paid, x => x.amount) };
    const same = total === p.total && fee === (p.fee || 0) && n === p.items.length, moved = open[0] && next !== open[0].due, at = (m, d) => `${m}-${String(Math.min(d, lastDay(m))).padStart(2, "0")}`;
    const from = moved || !open[0] ? next : null, day = from ? +from.slice(8) : Math.max(...open.map(x => +x.due.slice(8))), first = paid.length ? 0 : fee, each = Math.round((left - first) / k);
    const fresh = Array.from({ length: k }, (_, i) => { const o = !from && open[i], due = o ? o.due : from ? at(addM(from.slice(0, 7), i), day) : at(addM(open.at(-1).due.slice(0, 7), i - open.length + 1), day), x = { due, amount: same ? open[i].amount : (i === k - 1 ? left - first - each * (k - 1) : each) + (i ? 0 : first), paid: false }; if (o && o.guess) x.guess = o.guess; return x; });
    return [...paid.map(x => ({ ...x })), ...fresh];
  }
  // Plans added while the fee was still spread over every payment: move it to the first one, if nothing is paid or edited yet.
  function feeFirst(p) {
    const n = p.items.length, all = p.total + p.fee, was = Math.round(all / n), each = Math.round(p.total / n); if (!(p.fee > 0) || n < 2 || p.items.some((x, i) => x.paid || x.amount !== (i === n - 1 ? all - was * (n - 1) : was))) return;
    p.items.forEach((x, i) => x.amount = (i === n - 1 ? p.total - each * (n - 1) : each) + (i ? 0 : p.fee));
  }
  // "250k", "1tr2", "1,5tr", "1.250.000", bare "250" = 250 nghìn as in the Excel file
  function money(s) {
    s = String(s).trim().toLowerCase(); let m;
    if (m = s.match(/^(\d+)(?:tr|triệu|m)(\d{1,3})$/)) return Math.round((+m[1] + +("0." + m[2])) * 1e6);
    if (m = s.match(/^(\d+(?:[.,]\d+)?)\s*(k|nghìn|ngàn|tr|triệu|m)$/)) return Math.round(parseFloat(m[1].replace(",", ".")) * (/^(k|ngh|ngà)/.test(m[2]) ? 1e3 : 1e6));
    if (/^\d{1,3}([.,\s]\d{3})+$/.test(s)) return +s.replace(/\D/g, "");
    if (/^\d+$/.test(s)) return +s < 10000 ? +s * 1000 : +s;
    return null;
  }
  // A cell is in thousands, as in the Excel file: 1500 or 1.500 = 1.500.000đ. From 100.000 up, plain digits are full đồng. "k" and "tr" also work.
  const one = t => { t = t.trim(); if (/^\d{1,2}[.,]\d{1,2}$/.test(t)) return Math.round(parseFloat(t.replace(",", ".")) * 1e6); if (/^[\d.,\s]+$/.test(t)) { const n = +t.replace(/\D/g, ""); return /\d/.test(t) ? n < 1e5 ? n * 1000 : n : null; } return money(t); };
  // "1200+350" adds up. In a spending row a plain number is money out and a leading + is money in.
  function cell(s, income) {
    s = String(s).trim().replace(/^=/, "").replace(/−/g, "-").replace(/đ/g, ""); if (!s) return ""; const lead = /^[+-]/.test(s), re = /([+-]?)\s*([^+-]+)/g; let t = 0, m, used = "";
    while (m = re.exec(s)) { const v = one(m[2]); if (v == null) return null; t += m[1] === "-" ? -v : v; used += m[0]; } if (used.replace(/\s/g, "") !== s.replace(/\s/g, "")) return null;
    return lead || income ? t : -t;
  }
  const flat = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  // "shopee áo khoác 250k" -> line. A + before the amount means money in.
  function quick(text, cats, loose) {
    const words = text.trim().split(/\s+/).filter(Boolean); let at = -1, amount = null, plus = false;
    for (const unit of [true, false]) for (let i = words.length - 1; i >= 0 && at < 0; i--) { const w = words[i].replace(/^[+-]/, ""), v = money(w); if (v && (!unit || /[a-zỳ.,]/i.test(w))) { at = i; amount = v; plus = words[i][0] === "+"; } }
    if (at < 0) return null; const rest = words.filter((_, i) => i !== at), t = " " + flat(rest.join(" ")) + " ";
    const cat = [...cats].sort((a, b) => b.length - a.length).find(c => t.includes(" " + flat(c) + " "));
    const note = cat ? rest.join(" ").replace(new RegExp(cat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "").replace(/\s+/g, " ").trim() : rest.join(" ");
    return { cat: cat || loose, note, amount: plus ? amount : -amount };
  }
  return { sum, addM, range, today, lastDay, linesOf, dueIn, income, spend, net, unpaid, owed, savedIn, usedIn, closed, activeFixed, near, far, judge, forecast, past, plan, replan, feeFirst, money, cell, quick, flat };
})();
