// Money rules for Miotan. Used by the page and by the tests.
var Calc = (function () {
  const n = v => Number(v) || 0;
  const RATE = 600, KM_DAY = 350, OVER = 3000;
  const mioto = t => t.source === "mioto";
  // Money the customer hands over at pick-up, after surcharge and discount.
  const pickup = t => n(t.collect) + n(t.surcharge) - n(t.discount);
  // Rent already handed over at pick-up, and what is left for the return. Empty paid_start = all paid at pick-up.
  const paidStart = t => t.paid_start == null ? pickup(t) : n(t.paid_start);
  const left = t => pickup(t) - paidStart(t);
  // Thu nhập: without the charging fee. Mioto keeps the deposit and pays part of it back (Ví Mioto).
  const income = t => pickup(t) + (mioto(t) ? n(t.wallet) : n(t.deposit));
  const full = t => income(t) + n(t.charge) + n(t.over_fee);                       // Doanh thu once the trip is finished
  const revenue = t => t.status === "xong" ? full(t) : t.status === "huy" ? n(t.kept) : 0;
  // Everything the customer paid so far. A Mioto deposit counts once the trip is finished (then including what Mioto keeps); a direct deposit counts as soon as it is paid.
  const paid = t => t.status === "xong" ? n(t.deposit) + pickup(t) + n(t.charge) + n(t.over_fee) : t.status === "huy" ? n(t.kept) : t.status === "coc" || t.status === "thue" ? (mioto(t) ? 0 : n(t.deposit)) + (t.status === "thue" ? paidStart(t) : 0) : 0;
  // When a trip's money enters the fund. Mioto holds its own deposits.
  function fundLines(t) {
    const out = [], add = (date, amount, what) => { if (amount) out.push({ date, amount, what, trip: t }); };
    const start = t.start || t.deposit_date;
    if (t.status === "moi") return out;             // direct enquiry: the deposit is only agreed, not paid
    if (t.status === "huy") {
      if (mioto(t)) add(t.cancel_date || start, n(t.kept), "Tiền giữ lại khi huỷ");
      else { add(t.deposit_date || start, n(t.deposit), "Giữ chỗ"); add(t.cancel_date || start, n(t.kept) - n(t.deposit), "Hoàn cọc"); }
      return out;
    }
    if (!mioto(t)) add(t.deposit_date || start, n(t.deposit), "Giữ chỗ");
    if (t.status === "thue" || t.status === "xong") add(start, paidStart(t), "Thu khi nhận xe");
    if (t.status === "xong") {
      if (mioto(t)) add(t.end || start, n(t.wallet), "Ví Mioto");
      add(t.end || start, left(t), "Tiền thuê thu khi trả xe");
      add(t.end || start, n(t.charge), "Phí sạc thu khách");
      add(t.end || start, n(t.over_fee), "Phí vượt giới hạn km");
    }
    return out;
  }
  const forTrip = (l, d) => { const t = l.trip_id && d.trips.find(t => t.id === +l.trip_id), c = t && d.customers.find(c => c.id === t.customer_id); return c ? `Chuyến ${t.code ? t.code + " " : ""}${c.name}` : ""; };       // shown when an expense has a trip but no note
  const sum = a => a.reduce((s, x) => s + n(x.amount), 0);
  function fund(trips, ledger) {
    const total = sum(trips.flatMap(fundLines)) + sum(ledger);
    const held = trips.filter(t => t.status === "coc" && !mioto(t)).reduce((s, t) => s + n(t.deposit), 0);
    return { total, held, free: total - held };
  }
  const NOT_CAR = ["Chi cá nhân", "Điều chỉnh"];
  // One row per month. Trips count in the month they start.
  function months(trips, ledger) {
    const m = {}, get = k => m[k] = m[k] || { month: k, trips: 0, revenue: 0, chargeIn: 0, cats: {}, cost: 0, other: 0 };
    for (const t of trips) {
      const r = revenue(t); if (!r && t.status !== "xong") continue;
      const x = get((t.start || t.cancel_date || t.deposit_date || "").slice(0, 7));
      if (t.status === "xong") { x.trips++; x.chargeIn += n(t.charge); } x.revenue += r;
    }
    for (const l of ledger) {
      const x = get(l.date.slice(0, 7)); x.cats[l.category] = (x.cats[l.category] || 0) + n(l.amount);
      if (NOT_CAR.includes(l.category)) x.other += n(l.amount); else x.cost += n(l.amount);
    }
    return Object.values(m).map(x => ({ ...x, profit: x.revenue + x.cost })).sort((a, b) => a.month < b.month ? 1 : -1);
  }
  const chargeFor = t => t.odo_start && t.odo_end && n(t.odo_end) >= n(t.odo_start) ? (t.odo_end - t.odo_start) * RATE : null;
  const overKm = t => t.days && t.odo_start && t.odo_end ? Math.max(0, t.odo_end - t.odo_start - t.days * KM_DAY) : 0;
  const at = (d, h, def) => d ? d + " " + (h || def) : "";
  function overlaps(t, trips) {
    if (!t.start || t.status === "huy") return [];
    const a = at(t.start, t.start_time, "00:00"), b = at(t.end || t.start, t.end_time, "23:59");
    return trips.filter(o => o.id !== t.id && o.status !== "huy" && o.status !== "xong" && o.start && at(o.start, o.start_time, "00:00") < b && at(o.end || o.start, o.end_time, "23:59") > a);
  }
  // ---- input checks. "bad" stops the save; "ask" is shown and can be confirmed. Only what changed is checked, so an old record never blocks a small edit.
  const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5), daysFor = t => t.start && t.end && t.end >= t.start ? Math.max(1, dayGap(t.start, t.end)) : null;
  const same = (a, b) => String(a == null ? "" : a) === String(b == null ? "" : b);
  function checkTrip(o, old, trips) {
    const t = { ...old, ...o }, bad = [], ask = [], ch = (...k) => k.some(x => !same(t[x], old[x])), num = v => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ".");
    if (t.start && t.end && ch("start", "end", "start_time", "end_time")) {
      if (t.end < t.start) bad.push("Ngày trả trước ngày nhận"); else if (t.end === t.start && t.start_time && t.end_time && t.end_time <= t.start_time) bad.push("Giờ trả phải sau giờ nhận");
    }
    if (n(t.total) && n(t.deposit) > n(t.total) && ch("total", "deposit")) bad.push("Giữ chỗ lớn hơn thành tiền");
    if (t.days != null && t.days !== "" && n(t.days) < 1 && ch("days")) bad.push("Số ngày thuê phải từ 1 trở lên");
    if (n(t.odo_start) && n(t.odo_end) && n(t.odo_end) < n(t.odo_start)) bad.push("ODO trả nhỏ hơn ODO nhận");
    const d = daysFor(t); if (!bad.length && d && t.status !== "xong" && t.status !== "huy" && ch("days", "start", "end")) {
      if (!n(t.days)) ask.push("Chưa có số ngày thuê, sẽ không tính được giới hạn km"); else if (n(t.days) !== d && n(t.days) !== dayGap(t.start, t.end) + 1) ask.push(`Số ngày thuê là ${t.days}, nhưng ngày nhận và trả cách nhau ${d} ngày`);
    }
    const km = n(t.odo_start) && n(t.odo_end) ? t.odo_end - t.odo_start : 0; if (km > 1000 * Math.max(1, n(t.days)) && ch("odo_start", "odo_end")) ask.push(`Đã đi ${num(km)} km, có vẻ quá nhiều. Kiểm tra lại ODO`);
    if (n(t.odo_start) && ch("odo_start")) { const last = Math.max(0, ...trips.filter(x => x.id !== t.id && x.status === "xong" && x.start && t.start && x.start < t.start).map(x => n(x.odo_end))); if (n(t.odo_start) < last) ask.push(`ODO nhận ${num(t.odo_start)} nhỏ hơn ODO của chuyến trước (${num(last)})`); }
    return { bad, ask };
  }
  const realDate = s => { const m = /^(\d\d?)\/(\d\d?)\/(\d{4})$/.exec(s || ""); if (!m) return ""; const d = new Date(Date.UTC(+m[3], m[2] - 1, +m[1])); return d.getUTCMonth() === m[2] - 1 && +m[3] > 1900 ? d.toISOString().slice(0, 10) : ""; };
  const tel = s => String(s || "").replace(/[ .()-]/g, "").replace(/^\+?84(?=\d{9}$)/, "0");
  function checkPerson(o, old, people, today) {
    const bad = [], ask = [], ch = k => o[k] && !same(o[k], old[k]);
    for (const [k, l] of [["dob", "Ngày sinh"], ["id_date", "Ngày cấp CCCD"], ["lic_date", "Ngày cấp GPLX"]]) if (ch(k)) { const d = realDate(o[k]); if (!d) bad.push(`${l} không đúng, cần dạng 31/12/1990`); else if (d > today) bad.push(`${l} ở tương lai`); else if (k === "dob" && +today.slice(0, 4) - d.slice(0, 4) - (today.slice(5) < d.slice(5)) < 18) ask.push("Khách chưa đủ 18 tuổi"); }
    if (ch("phone")) { if (!/^(0\d{9}|\+\d{8,15})$/.test(tel(o.phone))) ask.push(`SĐT ${o.phone} không giống số điện thoại`); const p = people.find(c => c.id !== old.id && c.phone && tel(c.phone) === tel(o.phone)); if (p) ask.push(`SĐT này đang là của ${p.name}. Nếu là cùng một người, hãy chọn khách đó thay vì tạo mới`); }
    if (ch("id_no") && !/^\d{12}$/.test(o.id_no.replace(/\s/g, ""))) ask.push(`Số CCCD ${o.id_no} không đủ 12 số`);
    if (ch("lic_no") && !/^\d{12}$/.test(o.lic_no.replace(/\s/g, ""))) ask.push(`Số GPLX ${o.lic_no} không đủ 12 số`);
    return { bad, ask };
  }
  // ---- what to do: hand over a booked car, take back a rented one. now = "2026-12-22T15:42"
  function jobs(trips, now, days) {
    const last = new Date(Date.parse(now.slice(0, 10)) + days * 864e5).toISOString().slice(0, 10);
    return trips.filter(t => t.status === "coc" && t.start || t.status === "thue").map(t => { const out = t.status === "coc", date = out ? t.start : t.end, time = out ? t.start_time : t.end_time; return { t, out, date, time, late: !!date && `${date}T${time || "23:59"}` < now }; })
      .sort((a, b) => `${a.date || "0"}T${a.time || "23:59"}` < `${b.date || "0"}T${b.time || "23:59"}` ? -1 : 1).map(j => ({ ...j, soon: !j.date || j.date <= last }));
  }
  // ---- calendar. calKey = the times a calendar event was made with; if the trip's times differ now, that event is out of date.
  const calKey = t => [t.start, t.start_time, t.end, t.end_time].map(x => x || "").join("|");
  const calOld = t => !!t.cal_for && (t.status === "huy" || (t.status !== "xong" && t.cal_for !== calKey(t)));
  // Text from the Shortcut, one event a line: "title ||| 2026-12-25 08:00 ||| 2026-12-27 17:00" (ISO 8601 also works)
  function parseCal(text) {
    const T = "(\\d{4}-\\d\\d-\\d\\d)[T ,]+(\\d\\d:\\d\\d)(?::\\d\\d)?(Z|[+-]\\d\\d:?\\d\\d)?", re = new RegExp("^(.*?)\\s*\\|+\\s*" + T + "\\s*\\|+\\s*" + T + "\\s*$"), out = [];
    const vn = (d, h, z) => z ? new Date(Date.parse(`${d}T${h}:00${z === "Z" ? z : z.replace(/(\d\d):?(\d\d)$/, "$1:$2")}`) + 7 * 3600000).toISOString().slice(0, 16).split("T") : [d, h];
    for (const l of String(text || "").replace(/[\u202f\u00a0]/g, " ").split(/\r?\n/)) { const m = re.exec(l.trim()); if (!m) continue; const [start, st] = vn(m[2], m[3], m[4]); let [end, et] = vn(m[5], m[6], m[7]);
      const all = st === "00:00" && (et === "23:59" || (et === "00:00" && end > start)); if (all && et === "00:00") end = new Date(Date.parse(end) - 864e5).toISOString().slice(0, 10); out.push({ title: m[1].trim(), start, st, end, et, all }); }
    return out;
  }
  function compareCal(events, trips, nameOf, today, days) {
    const until = new Date(Date.parse(today) + days * 864e5).toISOString().slice(0, 10), named = (e, t) => { const w = plain(nameOf(t)).split(/\s+/).filter(Boolean), x = " " + plain(e.title).replace(/[^a-z0-9]+/g, " ") + " "; return w.length > 1 && w.every(k => x.includes(" " + k + " ")); };
    const rent = e => /mioto|thue|->|→/.test(plain(e.title)) || trips.some(t => named(e, t)), pairs = [];
    for (const e of events) for (const t of trips) if (t.start) { const gap = Math.abs(dayGap(t.start, e.start)), nm = named(e, t), exact = !gap && (t.start_time || "") === e.st; if ((nm && gap <= 31) || (!gap && rent(e))) pairs.push({ e, t, s: (nm ? 100 : 0) + (exact ? 50 : 0) - gap - (t.status === "huy" ? 40 : 0) }); }
    pairs.sort((a, b) => b.s - a.s); const used = new Map(), r = { ok: [], wrong: [], missing: [], gone: [], twice: [], extra: [], other: [] };
    for (const { e, t } of pairs) { if (used.has(e)) continue; const first = [...used.values()].includes(t); if (first && !(named(e, t) && e.start === t.start)) continue; used.set(e, t);
      if (first) r.twice.push({ e, t }); else if (t.status === "huy") r.gone.push({ e, t });
      else { const a = t.start === e.start && (e.all || !t.start_time || t.start_time === e.st), b = !t.end || (t.end === e.end && (e.all || !t.end_time || t.end_time === e.et)); if (a && b) r.ok.push({ e, t }); else if (t.status !== "xong") r.wrong.push({ e, t }); } }
    const have = new Set(used.values()); r.missing = trips.filter(t => t.status === "coc" && t.start > today && t.start <= until && !have.has(t)).map(t => ({ t }));
    for (const e of events) if (!used.has(e)) (rent(e) ? r.extra : r.other).push({ e });
    return r;
  }
  const plain = s => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  // Every word must appear; digits also match numbers written with spaces or dots.
  function matches(q, fields) {
    const text = plain(fields.join(" ")), digits = fields.map(f => String(f == null ? "" : f).replace(/[ .]/g, "")).join(" ");
    return plain(q).split(/\s+/).filter(Boolean).every(w => text.includes(w) || (/^\d{3,}$/.test(w) && digits.includes(w)));
  }
  // The loan: one row per month, oldest first, with what is left after it. A month not paid yet does not lower the balance.
  const loan = (rows, total) => { let left = n(total), own = 0, rent = 0, paid = 0; const list = rows.filter(r => !r.deleted).sort((a, b) => a.month < b.month ? -1 : 1).map(r => { if (r.status === "DONE") { own += n(r.own); rent += n(r.rent); left -= n(r.own) + n(r.rent); paid++; } return { ...r, left }; }); return { list, total: n(total), own, rent, paid: own + rent, left, months: paid }; };
  return { loan, n, forTrip, RATE, KM_DAY, OVER, overKm, mioto, pickup, paidStart, left, income, full, revenue, paid, fundLines, fund, months, chargeFor, overlaps, daysFor, checkTrip, checkPerson, jobs, calKey, calOld, parseCal, compareCal, plain, matches, NOT_CAR };
})();
