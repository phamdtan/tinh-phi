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
  // Everything the customer paid, including what Mioto keeps.
  const paid = t => t.status === "xong" ? n(t.deposit) + pickup(t) + n(t.charge) + n(t.over_fee) : t.status === "huy" ? n(t.kept) : 0;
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
  const plain = s => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  // Every word must appear; digits also match numbers written with spaces or dots.
  function matches(q, fields) {
    const text = plain(fields.join(" ")), digits = fields.map(f => String(f == null ? "" : f).replace(/[ .]/g, "")).join(" ");
    return plain(q).split(/\s+/).filter(Boolean).every(w => text.includes(w) || (/^\d{3,}$/.test(w) && digits.includes(w)));
  }
  return { n, RATE, KM_DAY, OVER, overKm, mioto, pickup, paidStart, left, income, full, revenue, paid, fundLines, fund, months, chargeFor, overlaps, plain, matches, NOT_CAR };
})();
