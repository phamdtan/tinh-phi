// ETC toll trips read from screenshots of "Lịch sử giao dịch › Xe qua trạm".
// Input: the text of each screenshot. Output: one entry per trip, without the duplicates that overlapping screenshots create.
const ETC = (() => {
  const plain = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
  const PLATE = /\b\d{2}\s?[A-Z]{1,2}[\s.-]?\d{3}[.\s]?\d{1,3}\b/;
  const DATE = /(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\D{0,4}(\d{1,2}):(\d{2})(?::(\d{2}))?/;
  const AMOUNT = /(^|\s)([+\-−–—]?)\s*(\d{1,3}(?:[.,]\s?\d{3})+|\d+)\s*(?:đ|₫|vnd|d(?![a-z]))/i;
  const BARE = /^()([\-−–—])\s*(\d{1,3}(?:[.,]\s?\d{3})+)\s*\S?$/;              // "- 66.733" with an unreadable đ
  const amountIn = l => l.match(AMOUNT) || l.match(BARE);
  const NOISE = /^(xem chi tiet|ngay qua tram|nguon tien\b.*|loai .*|etc|ve luot.*|mua ve|nap tien|dich vu.*|xe qua tram|lich su giao dich|trang chu|tien ich|thong bao|tai khoan|\W*|\d{1,2}\+|99\+)$/;
  const p2 = n => String(n).padStart(2, "0");

  const isEtc = text => { const t = plain(text); return /ngay qua tram|xe qua tram/.test(t) || (/loai thu phi/.test(t) && /nguon tien/.test(t)); };

  function dates(text) {
    return [...text.matchAll(new RegExp(DATE.source, "g"))].map(m =>
      `${m[3]}-${p2(m[2])}-${p2(m[1])} ${p2(m[4])}:${m[5]}:${m[6] || "00"}`);      // sortable
  }
  // Amounts in a block of lines, each with the station name that follows it.
  function amounts(lines) {
    const out = [];
    lines.forEach((line, i) => {
      const m = amountIn(line);
      if (!m || m[2] === "+") return;                     // "+" is a top-up, not a toll
      const name = [];
      const rest = line.slice(m.index + m[0].length).trim();
      for (const l of [rest, ...lines.slice(i + 1)]) {
        const t = l.replace(/xem chi ti[eế]t/i, "").replace(new RegExp(DATE.source), "").trim(), p = plain(t);
        if (/nguon tien|loai xe|loai thu phi/.test(p) || amountIn(t)) break;
        if (NOISE.test(p) || PLATE.test(t)) continue;
        name.push(t); if (name.length === 2) break;       // a long name can wrap onto a second line
      }
      out.push({ amount: +m[3].replace(/\D/g, ""), station: name.join(" ") });
    });
    return out;
  }
  // One screenshot. A card starts at its number plate; a card cut off at the top has no plate or date.
  function parse(text, img) {
    const lines = text.split("\n").map(l => l.trim()).filter(Boolean), cards = [[]];
    lines.forEach(l => { if (PLATE.test(l)) cards.push([]); cards[cards.length - 1].push(l); });
    const parts = cards.map(c => ({ a: amounts(c), d: dates(c.join("\n")) }));
    const entry = (a, at) => ({ at: at || "", amount: a ? a.amount : null, station: a ? a.station : "", img });
    const used = parts.filter(p => p.a.length || p.d.length), first = used[0], last = used[used.length - 1];
    const shifted = used.length > 1 && !first.a.length && !last.d.length;      // every date was read before its plate
    if (!shifted && parts.every(p => p.a.length <= 1 && p.d.length <= 1)) {
      return used.map(p => entry(p.a[0], p.d[0]));
    }
    // The reader mixed the cards up: match amounts and dates in reading order, only when there is one date per amount.
    const a = amounts(lines), d = dates(lines.join("\n"));
    return a.length === d.length ? a.map((x, i) => entry(x, d[i])) : a.map(x => entry(x, ""));
  }
  // All entries together → { trips, missing }. The same pass has the same date and time to the second.
  // A cut-off card (no time) is dropped when another screenshot shows the full card with the same station and amount.
  function merge(entries) {
    const full = new Map(), noAmount = [], noTime = [];
    entries.forEach(e => {
      if (e.at && e.amount != null) {
        const k = full.get(e.at);
        if (k) { k.imgs.push(...(e.imgs || [e.img])); if (!k.station) k.station = e.station; if (k.amount !== e.amount) k.differs = true; }
        else full.set(e.at, { at: e.at, amount: e.amount, station: e.station, imgs: e.imgs ? [...e.imgs] : [e.img], differs: e.differs });
      } else if (e.at) noAmount.push(e); else if (e.amount != null) noTime.push(e);
    });
    const trips = [...full.values()], same = (a, b) => a.amount === b.amount && (!a.station || !b.station || plain(a.station) === plain(b.station));
    const loose = [];
    noTime.forEach(e => {
      const imgs = e.imgs || [e.img];
      if (trips.some(t => same(t, e) && !t.imgs.some(i => imgs.includes(i)))) return;
      if (loose.some(t => same(t, e))) return;
      loose.push({ at: "", amount: e.amount, station: e.station, imgs });
    });
    trips.sort((a, b) => a.at < b.at ? 1 : -1);            // newest first
    return { trips: [...trips, ...loose], missing: [...new Set(noAmount.map(e => e.at))].filter(at => !full.has(at)) };
  }
  const when = at => at ? `${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(2, 4)} ${at.slice(11, 16)}` : "không rõ giờ";
  return { isEtc, parse, merge, when };
})();
