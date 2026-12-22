var Files = (function () {
// Excel (data_<NAME>.xlsx) and Word contract (HDTX <NAME>.docx) made on the phone — the same output as the Mac app.
// Nothing is uploaded: the contract template is kept in this phone's storage (IndexedDB) and the files are made here.

const EXCEL_HEADERS = ["Ngày", "Tháng", "Năm", "Họ tên", "CCCD", "CCCD Date", "CCCD Month", "CCCD Year",
  "GPLX", "GPLX Date", "GPLX Month", "GPLX Year", "Thường trú", "D/C liên lạc", "SDT",
  "Start Hour", "Start Min", "Return Hour", "Return Min", "Return day", "Return month", "Return year",
  "Đơn giá", "Thành tiền", "Giữ chỗ", "Còn lại", "Phụ thu giao sớm/trả muộn", "Tổng thanh toán còn lại",
  "Số ngày thuê", "Giới hạn km", "Địa chỉ giao xe"];
const EXCEL_WIDTHS = { A: 5.16, D: 15.66, E: 14.33, I: 14.33, M: 43.83, N: 49.16, O: 12, AA: 24, AB: 22, AC: 12, AD: 12, AE: 40 };

// One row of data.xlsx from the page's fields (same as the Mac app's buildRow).
function buildRow(v) {
  const p2 = n => String(n).padStart(2, "0");
  const dmy = s => { const m = (s || "").match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/); return m ? [p2(m[1]), p2(m[2]), m[3]] : ["", "", ""]; };
  const hm = s => { const m = (s || "").match(/(\d{1,2})\s*[:h]\s*(\d{2})?/); return m ? [p2(m[1]), p2(m[2] || 0)] : ["", ""]; };
  const dateOf = s => dmy((s || "").replace(/^\s*\d{1,2}\s*[:h]\s*\d{0,2}\s*/, ""));
  const vnd = s => { const d = (s || "").replace(/[^\d-]/g, ""); return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : ""; };
  const [sd, sm, sy] = dateOf(v.start), [rd, rm, ry] = dateOf(v.end);
  const [sh, smin] = hm(v.start), [rh, rmin] = hm(v.end);
  const [cd, cm, cy] = dmy(v.idDate), [ld, lm, ly] = dmy(v.licDate);
  return [sd, sm, sy, (v.name || "").toUpperCase(), v.idNo, cd, cm, cy, v.licNo, ld, lm, ly, v.residence, v.contact, v.phone,
    sh, smin, rh, rmin, rd, rm, ry, vnd(v.unitPrice), vnd(v.total), vnd(v.deposit), vnd(v.onPickup), vnd(v.surcharge), vnd(v.remaining),
    v.days ? p2(+v.days) : "", v.days ? String(350 * +v.days) : "", (v.delivery || "").trim()].map(x => String(x ?? ""));
}
function safeName(name) {
  const n = (name || "").normalize("NFC").replace(/[\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").replace(/^[ .]+|[ .]+$/g, "");
  if (!n) throw "Chưa có Họ và tên — cần tên để đặt tên file.";
  return n.slice(0, 100);
}

// ---------- ZIP (docx/xlsx are zip files) ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const streamBytes = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function unzip(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf.buffer ? buf.buffer : buf);
  let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw "File không phải .docx hợp lệ.";
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder(), files = [];
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = b.slice(start, start + csize);
    files.push({ name, data: method === 0 ? raw : await streamBytes(raw, new DecompressionStream("deflate-raw")) });
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
async function zip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const canDeflate = typeof CompressionStream !== "undefined";
  for (const f of files) {
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data, name = enc.encode(f.name), crc = crc32(data);
    const body = canDeflate ? await streamBytes(data, new CompressionStream("deflate-raw")) : data;
    const method = canDeflate ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, method, 2], [10, 0, 2], [12, 0x21, 2], [14, crc, 4], [18, body.length, 4], [22, data.length, 4], [26, name.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, method, 2], [12, 0, 2], [14, 0x21, 2], [16, crc, 4], [20, body.length, 4], [24, data.length, 4], [28, name.length, 2], [42, off, 4]]
      .forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    parts.push(new Uint8Array(h.buffer), name, body); central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + body.length;
  }
  const csize = central.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, csize, 4], [16, off, 4]]
    .forEach(([o, v, n]) => n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true));
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)]);
}

// ---------- Excel ----------
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const colName = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const colIndex = name => [...name].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
async function buildExcel(row) {
  const cell = (r, i, v, style) => `<c r="${colName(i)}${r}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  const cols = Object.entries(EXCEL_WIDTHS).sort((a, b) => colIndex(a[0]) - colIndex(b[0]))
    .map(([c, w]) => `<col min="${colIndex(c)}" max="${colIndex(c)}" width="${w}" customWidth="1"/>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>` +
    `<row r="1">${EXCEL_HEADERS.map((h, i) => cell(1, i, h)).join("")}</row>` +
    `<row r="2">${row.map((v, i) => cell(2, i, v, 1)).join("")}</row></sheetData></worksheet>`;
  return zip([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
  ]);
}

// ---------- Word contract: fill the mail-merge fields of the template (same rules as the Mac app) ----------
const mergeName = h => h.replace(/\//g, "").replace(/ /g, "_").normalize("NFC");
// Amounts in the contract read "990.000đ": the "VND" the template has after the field is dropped.
const MONEY_HEADERS = ["Đơn giá", "Thành tiền", "Giữ chỗ", "Còn lại", "Phụ thu giao sớm/trả muộn", "Tổng thanh toán còn lại"];
const MARK = "\uE000";                 // follows each filled-in amount until the paragraph is finished
const dongSign = xml => xml.replace(/\uE000((?:(?!<\/w:p>)(?:<[^>]*>|\s))*)V((?:<(?!\/w:p>)[^>]*>)*)N((?:<(?!\/w:p>)[^>]*>)*)D/g,
  (m, a, b, c) => "đ" + (a + b + c).replace(/(^|>)\s+(?=<|$)/g, "$1")).replace(/\uE000/g, "đ");
// The template's list numbers (3.1, 4.2, 5.1.1…) have no size of their own: Word on a computer takes it from the paragraph,
// but iPhone falls back to the 14 pt default, not bold. Writing the paragraph's size and bold on the numbers makes every app agree.
function sizeNumbers(numbering, doc) {
  const abs = Object.fromEntries([...numbering.matchAll(/<w:num w:numId="(\d+)"[^>]*>\s*<w:abstractNumId w:val="(\d+)"/g)].map(m => [m[1], m[2]])), use = {};
  for (const [p] of doc.matchAll(/<w:pPr>(?:(?!<\/w:pPr>).)*<w:numPr>(?:(?!<\/w:pPr>).)*<\/w:pPr>/gs)) {
    const id = (p.match(/<w:numId w:val="(\d+)"/) || [])[1], lvl = (p.match(/<w:ilvl w:val="(\d+)"/) || [0, "0"])[1]; if (!(id in abs)) continue;
    const r = (p.match(/<w:rPr>.*<\/w:rPr>/s) || [""])[0]; (use[abs[id] + "/" + lvl] = use[abs[id] + "/" + lvl] || []).push([(r.match(/<w:sz w:val="(\d+)"/) || [])[1], /<w:b\/>/.test(r)]);
  }
  const AFTER = /<w:(?:highlight|u|effect|bdr|shd|fitText|vertAlign|rtl|cs|em|lang|eastAsianLayout|specVanish|oMath)\b/;
  return numbering.replace(/<w:abstractNum [^>]*w:abstractNumId="(\d+)".*?<\/w:abstractNum>/gs, (a, id) => a.replace(/<w:lvl w:ilvl="(\d+)".*?<\/w:lvl>/gs, (l, n) => {
    const u = use[id + "/" + n]; if (!u) return l; const sizes = u.map(x => x[0]).filter(Boolean); if (!sizes.length) return l;
    const size = [...new Set(sizes)].sort((x, y) => sizes.filter(k => k === y).length - sizes.filter(k => k === x).length)[0];
    if (!/<w:rPr>/.test(l)) l = l.replace(/<\/w:lvl>$/, "<w:rPr></w:rPr></w:lvl>");
    return l.replace(/<w:rPr>(.*?)<\/w:rPr>/s, (_, r) => {
      if (!/<w:b[ \/]/.test(r) && u.every(x => x[1])) { const f = (r.match(/^\s*(?:<w:rStyle [^>]*\/>)?\s*(?:<w:rFonts [^>]*\/>)?/) || [""])[0]; r = f + "<w:b/>" + r.slice(f.length); }
      if (!/<w:sz /.test(r)) { const i = r.search(AFTER), k = i < 0 ? r.length : i; r = r.slice(0, k).replace(/<w:szCs [^>]*\/>/, "") + `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` + r.slice(k); }
      return `<w:rPr>${r}</w:rPr>`;
    });
  }));
}
async function buildContract(templateBuf, row, code) {
  const values = Object.fromEntries(EXCEL_HEADERS.map((h, i) => [mergeName(h), row[i] ?? ""]));
  const run = String.raw`<w:r\b[^>]*>(?:(?!</w:r>).)*?`;
  const field = new RegExp(run + String.raw`<w:fldChar w:fldCharType="begin"/>\s*</w:r>` +
    String.raw`(?<instr>(?:` + run + String.raw`<w:instrText[^>]*>[^<]*</w:instrText>\s*</w:r>)+)` +
    String.raw`(?<rest>(?:(?!fldCharType="begin").)*?)` + run + String.raw`<w:fldChar w:fldCharType="end"/>\s*</w:r>`, "gs");
  const missing = new Set(), money = new Set(MONEY_HEADERS.map(mergeName));
  const fill = (...a) => {
    const whole = a[0], g = a[a.length - 1];
    const instr = [...g.instr.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g)].map(m => m[1]).join("");
    const f = instr.match(/^\s*MERGEFIELD\s+"?([^\s"]+)/);
    if (!f) return whole;
    const name = f[1].normalize("NFC");
    if (!(name in values)) missing.add(name);
    const rprIn = String.raw`<w:r\b[^>]*>(<w:rPr>(?:(?!</w:r>).)*?</w:rPr>)?(?:(?!</w:r>).)*?`;
    const firstRpr = (s, tail) => { const m = s.match(new RegExp(rprIn + tail, "s")); return m ? m[1] || "" : null; };
    let rpr = firstRpr(g.rest, String.raw`<w:t\b`); if (rpr === null) rpr = firstRpr(g.instr, String.raw`<w:instrText\b`) || "";
    return `<w:r>${rpr.replace("<w:noProof/>", "")}<w:t xml:space="preserve">${xmlEsc(values[name] ?? "")}${money.has(name) && values[name] ? MARK : ""}</w:t></w:r>`;
  };
  const days = values[mergeName("Số ngày thuê")] || "", km = values[mergeName("Giới hạn km")] || "";
  const delivery = (values[mergeName("Địa chỉ giao xe")] || "").trim();
  const texts = p => [...p.matchAll(/(<w:t\b[^>]*>)([^<]*)(<\/w:t>)/g)];
  // "…vượt quá 350 km khi thuê xe 01 ngày" → this booking's km limit and rental days, keeping the formatting.
  const kmSentence = p => {
    const ts = texts(p), whole = ts.map(t => t[2]).join("");
    if (whole.normalize("NFC") !== whole || !days) return p;
    const k = /vượt quá\s*(\d+)\s*km\s*khi thuê xe\s*(\d+)\s*ngày/d.exec(whole);
    if (!k) return p;
    const targets = [[k.indices[1][0], k.indices[1][1], km], [k.indices[2][0], k.indices[2][1], days]].sort((x, y) => y[0] - x[0]);
    let out = "", pos = 0, last = 0;
    for (const t of ts) {
      const a = pos, b = pos + t[2].length; pos = b; let txt = t[2];
      for (const [st, en, val] of targets) {
        if (a <= st && st < b) txt = txt.slice(0, st - a) + val + txt.slice(Math.min(en, b) - a);
        else if (st < a && a < en) txt = txt.slice(Math.min(en, b) - a);
      }
      out += p.slice(last, t.index) + t[1] + txt + t[3]; last = t.index + t[0].length;
    }
    return out + p.slice(last);
  };
  // 3.2 "Địa điểm giao nhận/trả xe: <address>" → the typed address (blank keeps the template's).
  const deliveryLine = p => {
    const ts = texts(p), whole = ts.map(t => t[2]).join("");
    const k = /Địa điểm giao nhận\s*\/\s*trả xe\s*:/.exec(whole.normalize("NFC"));
    if (!delivery || !k || whole.normalize("NFC") !== whole) return p;
    const cut = k.index + k[0].length; let out = "", pos = 0, last = 0, placed = false;
    for (const t of ts) {
      const a = pos, b = pos + t[2].length; pos = b; let txt = t[2];
      if (b > cut) { txt = txt.slice(0, Math.max(cut - a, 0)) + (placed ? "" : " " + xmlEsc(delivery)); placed = true; }
      out += p.slice(last, t.index) + '<w:t xml:space="preserve">' + txt + t[3]; last = t.index + t[0].length;
    }
    return out + p.slice(last);
  };
  // Contract number: "(Số:……../HĐCTXTL)" and "Hợp đồng cho thuê xe số …………" → the trip code (no code keeps the dots).
  const codeLine = p => {
    const no = String(code ?? "").trim(), ts = texts(p), whole = ts.map(t => t[2]).join("");
    const k = no && (/Số\s*:\s*([….]+)\s*\/\s*HĐCTXTL/d.exec(whole) || /Hợp đồng cho thuê xe số\s*([….]+)/d.exec(whole)); if (!k) return p;
    const [st, en] = k.indices[1]; let out = "", pos = 0, last = 0;
    for (const t of ts) {
      const a = pos, b = pos + t[2].length; pos = b; let txt = t[2];
      if (a <= st && st < b) txt = txt.slice(0, st - a) + xmlEsc(no) + txt.slice(Math.min(en, b) - a);
      else if (st < a && a < en) txt = txt.slice(Math.min(en, b) - a);
      out += p.slice(last, t.index) + t[1] + txt + t[3]; last = t.index + t[0].length;
    }
    return out + p.slice(last);
  };
  const PARA = /<w:p\b(?:(?!<\/w:p>).)*?<\/w:p>/gs;
  const dec = new TextDecoder(), files = await unzip(templateBuf);
  let fields = 0;
  for (const f of files) {
    if (/^word\/.*\.xml$/.test(f.name)) {
      let s = dec.decode(f.data);
      if (s.includes("MERGEFIELD")) {
        fields += (s.match(/MERGEFIELD/g) || []).length;
        s = s.replace(field, fill).replace(PARA, kmSentence).replace(PARA, deliveryLine).replace(PARA, codeLine);
        s = dongSign(s);
        f.data = s;
      } else if (f.name === "word/settings.xml") f.data = s.replace(/<w:mailMerge>.*?<\/w:mailMerge>/s, "");
    } else if (f.name === "word/_rels/settings.xml.rels") {
      f.data = dec.decode(f.data).replace(/<Relationship [^>]*mailMergeSource[^>]*\/>/g, "");
    }
  }
  const num = files.find(f => f.name === "word/numbering.xml"), doc = files.find(f => f.name === "word/document.xml");
  if (num && doc) num.data = sizeNumbers(dec.decode(num.data), typeof doc.data === "string" ? doc.data : dec.decode(doc.data));
  if (!fields) throw "Mẫu này không có trường trộn thư (MERGEFIELD).";
  return { blob: await zip(files), missing: [...missing].sort() };
}

// ---------- Template kept on this phone (IndexedDB) ----------
const idb = () => new Promise((res, rej) => { const r = indexedDB.open("tinh-phi", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise(res => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
// Check a picked template: it must be a .docx with merge fields. Returns how many fields it has.
async function checkTemplate(buf) {
  const files = await unzip(buf), doc = files.find(f => f.name === "word/document.xml");
  if (!doc) throw "File này không phải hợp đồng Word (.docx).";
  const n = (new TextDecoder().decode(doc.data).match(/MERGEFIELD/g) || []).length;
  if (!n) throw "Mẫu này không có trường trộn thư (MERGEFIELD).";
  return n;
}

return { zip, buildContract, safeName, HEADERS: EXCEL_HEADERS }; })();
