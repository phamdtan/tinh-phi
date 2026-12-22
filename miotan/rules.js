var Rules = (function () {
// Recognition rules for "Giấy tờ khách" — the same rules as the Mac app (photo-to-text/index.html).
// Input: the text the iPhone Shortcut read from each photo. Nothing here leaves the phone.

// Rental days from "10:30 25/12/2026" → "10:30 27/12/2026": every started 24 hours counts as a day.
function daysBetween(a, b) {
  const t = s => { const m = (s || "").match(/(\d{1,2})\s*[:h]\s*(\d{2})?\D+(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
                   return m ? new Date(+m[5], +m[4] - 1, +m[3], +m[1], +(m[2] || 0)).getTime() : NaN; };
  const h = (t(b) - t(a)) / 3600000;
  return h > 0 ? String(Math.ceil(h / 24 - 1e-9)) : "";
}
// ---------- Extraction ----------
// Remove Vietnamese accents & lowercase, keeping 1:1 character positions with the original.
function norm(s) {
  return [...s].map(c => c === "đ" || c === "Đ" ? "d" : (c.normalize("NFD").replace(/[\u0300-\u036f]/g, "")[0] || c)).join("").toLowerCase();
}

function classify(text) {
  const t = norm(text);
  const lic = /giay phep lai xe|\bgplx\b|so giay phep|diem con lai|driv\w*\s*licen[cs]e|driving licen|hang\s*\/?\s*class|cac loai xe|bo giao thong|cuc duong bo|canh sat giao thong/.test(t);
  const id  = /can cuoc|citizen identity|identity card|chung minh nhan dan|idc?vnm|dac diem nhan dang|personal identification|canh sat|quoc tich|nationality|que quan|place of origin|noi thuong tru|place of residence/.test(t);
  if (!id && !/giay phep lai xe|so giay phep|driv\w*\s*licen/.test(t) && MONEY_LABELS.some(re => re.test(t))) return "booking";
  if (lic && !/can cuoc|citizen identity|chung minh/.test(t)) return "license";
  if (id) return "id";
  if (lic) return "license";
  return "other";
}

const pad = n => String(n).padStart(2, "0");
function validDate(d, m, y) { return d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100; }
// All dates in a string (dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy and "ngày 12 tháng 5 năm 2020"), in order.
function findDates(s) {
  const n = norm(s), out = [];
  const short = /(?<!\d)(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4})(?!\d)/g;
  const long = /ngay\s*(?:\/\s*\w+)?\s*[:.]?\s*(\d{1,2})\s*,?\s*thang\s*(?:\/\s*\w+)?\s*[:.]?\s*(\d{1,2})\s*,?\s*nam\s*(?:\/\s*\w+)?\s*[:.]?\s*(\d{4})/g;
  for (const re of [short, long]) for (const m of n.matchAll(re)) {
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    if (validDate(d, mo, y)) out.push({ str: `${pad(d)}/${pad(mo)}/${y}`, idx: m.index, t: new Date(y, mo - 1, d).getTime() });
  }
  return out.sort((a, b) => a.idx - b.idx);
}

// Find a value that follows a label: on the same line after the label, else on the next lines.
function afterLabel(text, labelRe, pick, lookahead = 2) {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = [...norm(lines[i]).matchAll(new RegExp(labelRe.source, "g"))];
    if (!m.length) continue;
    const last = m[m.length - 1];
    const v = pick(lines[i].slice(last.index + last[0].length));
    if (v) return v;
    for (let j = 1; j <= lookahead && i + j < lines.length; j++) { const v2 = pick(lines[i + j]); if (v2) return v2; }
  }
  return "";
}
const firstDate = s => (findDates(s)[0] || {}).str || "";
// Digit run of given lengths, tolerating OCR's O/o for 0 and spaces inside the number.
function digits(s, lens = [12]) {
  const cleaned = s.replace(/(?<=\d)[Oo](?=[\dOo])|(?<=[\dOo])[Oo](?=\d)/g, "0");
  for (const m of cleaned.matchAll(/(?<![\dA-Za-z])\d[\d ]{7,16}\d(?![\dA-Za-z])/g)) {
    // The whole run (number written with spaces), else each space-separated piece (number next to a date).
    for (const d of [m[0].replace(/ /g, ""), ...m[0].split(/ +/)]) if (lens.includes(d.length)) return d;
  }
  return "";
}
function nameFrom(s) {
  let v = s.replace(/^[\s:\/.\-–]+/, "").replace(/\s+/g, " ").trim();
  v = v.replace(/^(full\s*name|ho\s*(va)?\s*ten)\s*[:\/.]?\s*/i, "");
  const words = v.split(" ");
  if (words.length < 2 || words.length > 7 || /\d/.test(v)) return "";
  if (!/^[\p{L} ]+$/u.test(v)) return "";
  if (/date|birth|sinh|gioi|sex|quoc|nation/i.test(norm(v))) return "";
  return v;
}

const L = {
  name:    /ho,?\s*chu\s*dem\s*va\s*ten|ho\s*va\s*ten|ho\s*ten|full\s*name|^\s*name\b/,
  dob:     /ngay,?\s*thang,?\s*nam\s*sinh|ngay\s*sinh|date\s*of\s*birth|birth\s*date|\bdob\b/,
  number:  /\bso\s*(dinh\s*danh\s*(ca\s*nhan)?|cccd|cmnd)?\b|\bno\b|personal\s*identification\s*number|identity\s*number/,
  issue:   /ngay,?\s*thang,?\s*nam\s*(cap)?\s*\/?\s*(date,?\s*month,?\s*year|date\s*of\s*issue)|ngay\s*cap|date\s*of\s*issue|issue\s*date/,
  expiry:  /co\s*gia(?:\s*tri\s*den|\s+\S{1,4}\s+\S{1,4}(?=\s*[:.]?\s*(?:\d|$)))|het\s*han|date\s*of\s*expiry|expir/,
  phone:   /dien\s*thoai|\bsdt\b|\bdt\b|phone|mobile|tel\b/,
};

// Latest date not later than today that isn't the birth date or labelled as expiry.
function guessIssueDate(text, dob) {
  text = text.split("\n").filter(l => !/cap\s*nhat/.test(norm(l))).join("\n");   // skip "Cập nhật lần cuối …" timestamps
  const expiries = new Set(text.split("\n").filter(l => L.expiry.test(norm(l))).flatMap(l => findDates(l).map(d => d.str)));
  const now = Date.now();
  const c = findDates(text).filter(d => d.str !== dob && !expiries.has(d.str) && d.t <= now).sort((a, b) => b.t - a.t);
  return c[0] ? c[0].str : "";
}

function findPhone(text) {
  const re = /(?<![\d+])(?:\+?84[\s.\-]?|0)(?:3|5|7|8|9)(?:[\s.\-]?\d){8}(?!\d)/g;
  const fmt = s => { let d = s.replace(/\D/g, ""); if (d.startsWith("84")) d = "0" + d.slice(2); return d; };
  const labelled = afterLabel(text, L.phone, s => (s.match(re) || [])[0]);
  if (labelled) return fmt(labelled);
  const any = text.match(re);
  return any ? fmt(any[0]) : "";
}

// ---- Driver license classes: only B / B1 / B2 are wanted ----
const WANTED = new Set(["b", "b1", "b2"]);
const CLASSES = new Set("a a1 a2 a3 a4 b b1 b2 be c c1 c1e ce d d1 d2 d1e d2e de e fb2 fc fd fe".split(" "));
const STATUS = /^(dang su dung|het han|da thu hoi|bi thu hoi|tam giu|con han|het hieu luc|khong con hieu luc)/;
// A line that starts a class section in the VNeID app, e.g. "B • Đang sử dụng" (the icon may OCR as a stray letter).
function classHeader(line) {
  const m = norm(line).trim().match(/^([a-f][a-e0-9]{0,2})\b(.*)$/);
  if (!m || !CLASSES.has(m[1])) return "";
  const rest = m[2].trim();
  if (!rest || STATUS.test(rest.replace(/^[^a-z]*/, "")) || STATUS.test(rest.replace(/^[^a-z]*[a-z0-9]?[^a-z]+/, ""))) return m[1];
  return "";
}
// Split a license text into the parts that belong to a wanted class. [] means: license, but not class B.
function licenseParts(text) {
  const lines = text.split("\n");
  const heads = lines.map((l, i) => ({ i, cls: classHeader(l) })).filter(h => h.cls);
  if (heads.length === 1) return WANTED.has(heads[0].cls) ? [{ cls: heads[0].cls, text }] : [];
  if (heads.length) {
    return heads.map((h, k) => ({ cls: h.cls, text: lines.slice(h.i, k + 1 < heads.length ? heads[k + 1].i : lines.length).join("\n") }))
                .filter(p => WANTED.has(p.cls));
  }
  // Physical card: "Hạng/Class: B2" somewhere on it.
  const mentioned = [...norm(text).matchAll(/hang\s*(?:\/\s*class)?\s*[:.]?\s*([a-f][a-e0-9]{0,2})\b/g)].map(m => m[1]).filter(c => CLASSES.has(c));
  if (mentioned.length) { const c = mentioned.find(c => WANTED.has(c)); return c ? [{ cls: c, text }] : []; }
  return [{ cls: "", text }];
}
function licenseInfo(part, dob) {
  const t = part.text;
  const no = afterLabel(t, L.number, s => digits(s, [12, 10, 11]), 1) || digits(t, [12]);
  const date = afterLabel(t, L.issue, firstDate)
    || (() => { const d = findDates(t).filter(d => /ngay/.test(norm(t).slice(Math.max(0, d.idx - 2), d.idx + 4))); return d.length ? d[d.length - 1].str : ""; })()
    || guessIssueDate(t.split("\n").filter(l => !/cap nhat/.test(norm(l))).join("\n"), dob);
  return { cls: part.cls, no, date, t: date ? +date.split("/").reverse().join("") : 0 };
}

// ---- Address: "Nơi cư trú" (new card) / "Nơi thường trú" (older card), often wrapped over 2–3 lines ----
const RESIDENCE = /noi\s*(cu\s*tru|thuong\s*tru)|place\s*of\s*residence/;
const CONTACT = [/noi\s*o\s*hien\s*tai|dia\s*chi\s*lien\s*lac/, /noi\s*tam\s*tru/];
const NOT_ADDRESS = /^(ngay|date|co\s*gia\s*tri|dac\s*diem|personal|que\s*quan|place\s*of|noi\s*(dang\s*ky|sinh)|quoc\s*tich|nationality|noi\s*(tam\s*tru|o\s*hien|thuong\s*tru|cu\s*tru)|dan\s*toc|ton\s*giao|cap\s*nhat|the\s*can\s*cuoc|lich\s*su|gioi\s*tinh|sex|ho\s*(va\s*)?ten|full\s*name|so\s*\/\s*no|so\s*dinh\s*danh|idvnm|cuc\s*truong|director|bo\s*cong\s*an|ministry|can\s*cuoc|cong\s*hoa|ngon\s*tro|left|right)/;
const EXPIRY_PREFIX = /^(co\s*gia(?:\s*tri\s*den|\s+\S{1,4}\s+\S{1,4}(?=\s*[:.]?\s*(?:\d|$)))|date\s*of\s*expiry)[^\d]*\d{1,2}\s?\/\s?\d{1,2}\s?\/\s?\d{4}\s*/;
// Address after a label, joined across wrapped lines. A line wrapped mid-name ("Thành phố Đồng" / "Nai") is joined with a space.
function addressAfter(text, labelRe) {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = [...norm(lines[i]).matchAll(new RegExp(labelRe.source, "g"))];
    if (!m.length) continue;
    const last = m[m.length - 1];
    const parts = [];
    const first = lines[i].slice(last.index + last[0].length).replace(/^[\s:\/.\-–]+/, "").replace(/^place\s*of\s*resid\w*\s*[:.]?\s*/i, "").trim();
    if (first) parts.push(first);
    for (let j = i + 1; j < lines.length && parts.length < 3; j++) {
      let l = lines[j];
      const n = norm(l).trim();
      if (/^(co\s*gia(?:\s*tri\s*den|\s+\S{1,4}\s+\S{1,4}(?=\s*[:.]?\s*(?:\d|$)))|date\s*of\s*expiry)\s*[:.]?\s*$/.test(n)) continue;           // label only
      if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}$/.test(n)) continue;                               // a lone (expiry) date
      const ex = n.match(EXPIRY_PREFIX) || n.match(/^date\s*of\s*expiry\s*[:.]?\s*/);           // old card: expiry on the address row
      if (ex) l = l.trim().slice(ex[0].length);
      l = l.trim();
      if (ex && !l) continue;
      if (!l || NOT_ADDRESS.test(norm(l)) || /<</.test(l)) break;
      parts.push(l);
    }
    // a new line that starts a ward/district/city gets a comma: "214 Bạch Đằng" + "Phường 24" → "214 Bạch Đằng, Phường 24"
    const ADMIN = /^(phuong|xa|thi\s*tran|thi\s*xa|quan|huyen|thanh\s*pho|tinh|tp\b|p\.|q\.|to\s*\d|khu\s*pho|ap\b|thon\b)/;
    const v = parts.reduce((acc, l, i) => !i ? l : acc + (ADMIN.test(norm(l)) && !/,\s*$/.test(acc) ? ", " : " ") + l, "").replace(/\s*,\s*,+/g, ",").replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/[,\s]+$/, "").trim()
      .replace(/([\p{L}\d.])\s+(?=(Phường|Xã|Quận|Huyện|Thị trấn)\s)/gu, "$1, ");
    if (v.length >= 5) return v;
  }
  return "";
}
// Several ID screenshots may show the address (e-ID app, card photo): keep the most complete one.
const longest = (texts, fn) => texts.map(fn).filter(Boolean).sort((a, b) => b.length - a.length)[0] || "";

// Rental period from the booking screen: "10h30 T6, 25/12/2026   10h30 CN, 27/12/2026" → pick-up, return.
function rentalTimes(text) {
  const n = norm(text);
  if (!/nhan\s*xe|tra\s*xe|thoi\s*gian\s*thue/.test(n)) return [];
  const re = /(?<!\d)(\d{1,2})\s*[h:]\s*(\d{2})?\s*,?\s*(?:(?:t\s*\d|cn|thu\s*\d|chu\s*nhat)\s*,?\s*)?(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})/g;
  return [...n.matchAll(re)].filter(m => +m[1] < 24 && validDate(+m[3], +m[4], +m[5]))
    .map(m => `${pad(m[1])}:${pad(m[2] || 0)} ${pad(m[3])}/${pad(m[4])}/${m[5]}`);
}

// ---- Prices (numbers only, no currency) ----
const MONEY_KEYS = ["unitPrice", "total", "deposit", "onPickup", "ownerWallet"];
const MONEY_LABELS = [
  /don\s*gia(\s*thue)?/,
  /thanh\s*tien/,
  /(thanh\s*toan\s*)?giu\s*cho/,
  /(thanh\s*toan\s*)?khi\s*nhan\s*xe|khach\s*thanh\s*toan\s*truc\s*tiep/,
  /(so\s*tien\s*)?cong\s*(vao\s*)?vi(\s*chu(\s*xe)?)?/,
];
// "1.600.000đ" → "1600000", "800K/ngày" → "800000", "-200,000 VND" → "-200000". Ignores dates, times and "2 ngày".
function money(s) {
  const n = norm(s).replace(/(?<!\d)\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}(?!\d)|(?<!\d)\d{1,2}:\d{2}(?::\d{2})?/g, m => " ".repeat(m.length));
  // The number must not be glued to letters or symbols (OCR noise such as "<.vuı.U40đ").
  const re = /(-|−)?\s*(?<![a-z\d.,<>])(\d{1,3}(?:[.,\s]\d{3})+|\d+)\s*(k\b|nghin|ngan|tr\b|trieu|d\b|đ|₫|vnd|dong)?/g;
  const cands = [...n.matchAll(re)].map(m => {
    let v = +m[2].replace(/[.,\s]/g, "");
    const unit = m[3] || "";
    if (/^(k|nghin|ngan)$/.test(unit)) v *= 1000;
    if (/^(tr|trieu)$/.test(unit)) v *= 1000000;
    const grouped = /[.,\s]\d{3}$/.test(m[2]);
    return { v: (m[1] ? "-" : "") + v, strong: !!unit || grouped || v >= 1000, after: n.slice(m.index + m[0].length).trim() };
  }).filter(c => !/^(ngay|gio|thang|nam|km|cho|%)/.test(c.after) || c.strong && /^(d|đ|₫|vnd|k)/.test(c.after));
  const best = cands.find(c => c.strong) || cands.find(c => c.v === "0");
  return best ? best.v : "";
}

// Price for a label: a value on the label's own line wins (so a heading such as "Bảng cộng ví chủ xe" is skipped);
// otherwise the next line, but only if that line starts with the number itself.
function moneyAfterLabel(text, labelRe) {
  const lines = text.split("\n"), hits = [];
  lines.forEach((l, i) => {
    const m = [...norm(l).matchAll(new RegExp(labelRe.source, "g"))];
    if (m.length) { const last = m[m.length - 1]; hits.push({ i, rest: l.slice(last.index + last[0].length) }); }
  });
  for (const h of hits) { const v = money(h.rest); if (v) return v; }
  for (const h of hits) {
    const next = lines[h.i + 1];
    if (next && /^\s*[-−+]?\s*\d/.test(next)) { const v = money(next); if (v) return v; }
  }
  return columnMoney(text, labelRe);
}

// iPhone's reader gives a two-column screen as a block of labels followed by a block of amounts in the same order:
//   Thành tiền / Thanh toán giữ chỗ / Thanh toán khi nhận xe / 2.391.040đ / 980.040đ / 1.411.000đ
// Pair them by position. When the counts differ (a heading without amount), labels near the top pair from the
// top and labels near the bottom pair from the bottom.
function columnMoney(text, labelRe) {
  const NOISE = /^(xem\b|bang\s*(tinh\s*)?gia\b|chi\s*tiet\b)/;
  const isValue = l => /\d/.test(l) && !/[a-z]{4,}/.test(norm(l).replace(/ngay|vnd|dong|thang|nam/g, ""));
  const lines = text.split("\n").map(l => l.trim());
  for (let i = 0; i < lines.length; i++) {
    if (!new RegExp(labelRe.source).test(norm(lines[i]))) continue;
    // the run of label lines around this one
    let a = i, b = i;
    const isLabel = l => l.length >= 3 && !/\d/.test(l) && !NOISE.test(norm(l));
    while (a > 0 && (isLabel(lines[a - 1]) || NOISE.test(norm(lines[a - 1])))) a--;
    while (b + 1 < lines.length && (isLabel(lines[b + 1]) || NOISE.test(norm(lines[b + 1])))) b++;
    const labels = lines.slice(a, b + 1).filter(l => !NOISE.test(norm(l)));
    // the run of amounts right after it
    const values = [];
    for (let j = b + 1; j < lines.length; j++) {
      if (!lines[j] || NOISE.test(norm(lines[j]))) continue;
      if (!isValue(lines[j])) break;
      values.push(money(lines[j]));          // "" for an unreadable amount keeps the positions aligned
    }
    if (!values.length) continue;
    const k = labels.findIndex(l => new RegExp(labelRe.source).test(norm(l)));
    if (k < 0) continue;
    const fromEnd = labels.length - 1 - k;
    // More amounts than labels: the extra amounts belong to rows higher up the screen, so line up from the bottom.
    const v = labels.length === values.length ? values[k]
            : values.length > labels.length ? values[values.length - 1 - fromEnd]
            : k <= fromEnd ? values[k] : values[values.length - 1 - fromEnd];
    if (v) return v;
  }
  return "";
}

function extract(photos) {
  const done = photos.filter(p => p.state === "done");
  const of = (...types) => types.flatMap(t => done.filter(p => p.type === t).map(p => p.text));
  const first = (texts, fn) => { for (const t of texts) { const v = fn(t); if (v) return v; } return ""; };
  const idT = of("id", "other"), allT = of("id", "license", "other", "booking");

  const r = {};
  r.name = first(allT, t => afterLabel(t, L.name, nameFrom, 2));
  r.dob = first(allT, t => afterLabel(t, L.dob, firstDate));
  r.idNo = first(of("id"), t => afterLabel(t, L.number, s => digits(s, [12, 9]), 1))
        || first(of("id"), t => { const m = t.replace(/\s/g, "").match(/IDC?VNM\d{10}(\d{12})/); return m ? m[1] : ""; })
        || first(idT, t => digits(t, [12]));
  r.idDate = first(of("id"), t => afterLabel(t, L.issue, firstDate)) || first(of("id"), t => guessIssueDate(t, r.dob));
  // Best class-B license: a known B/B1/B2 class beats an unknown class, then the most recent issue date.
  const lics = of("license").flatMap(licenseParts).map(p => licenseInfo(p, r.dob)).filter(l => l.no || l.date)
    .sort((a, b) => (!!b.no - !!a.no) || (!!b.cls - !!a.cls) || (b.t - a.t));
  const lic = lics[0];
  r.licNo = lic ? lic.no : first(of("other").filter(t => !r.idNo || !t.includes(r.idNo)), t => digits(t, [12]));
  r.licDate = lic ? lic.date : "";
  r.licClass = lic && lic.cls ? lic.cls.toUpperCase() : "";
  r.licSkipped = !lic && of("license").length > 0;
  r.residence = longest(idT, t => addressAfter(t, RESIDENCE));
  r.contact = longest(idT, t => addressAfter(t, CONTACT[0])) || longest(idT, t => addressAfter(t, CONTACT[1]));
  const times = allT.map(rentalTimes).find(x => x.length >= 2) || [];
  r.start = times[0] || ""; r.end = times[1] || "";
  // "Số ngày thuê 1 ngày" / "… x 2 ngày" on the booking screens, else counted from pick-up → return.
  const daysOn = t => { const n = norm(t).match(/so\s*ngay\s*thue\D{0,4}(\d{1,3})\s*ngay|\bx\s*(\d{1,3})\s*ngay/); return n ? String(+(n[1] || n[2])) : ""; };
  r.days = first(of("booking", "other"), daysOn) || daysBetween(r.start, r.end);
  r.phone = first(allT, findPhone);
  // Prices: booking screenshots first, then anything else.
  const moneyT = of("booking", "other", "license", "id");
  MONEY_KEYS.forEach((k, i) => r[k] = first(moneyT, t => moneyAfterLabel(t, MONEY_LABELS[i])));
  // Đơn giá not paired with its label: the first "… /ngày" amount on the price table is the daily rate.
  if (!r.unitPrice) r.unitPrice = first(moneyT, t => { const l = t.split("\n").find(l => /\/\s*ngay/.test(norm(l)) && money(l)); return l ? money(l) : ""; });
  return r;
}

return { classify, extract }; })();
