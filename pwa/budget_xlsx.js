/* LifeLedger — zero-dependency client-side `.xlsx` budget parser for Mobile PWA (plaintext never leaves device).
 * Uses native ZIP header parsing + DecompressionStream('deflate-raw') + DOMParser.
 * Mirrors backend/budget_xlsx.py for `Budget - Copy.xlsx` and generic flat budget sheets. */
(function (root) {
  "use strict";

  const MONTH_MAP = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
    september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const PLACEHOLDER_RE = /^enter\s+.*category|^category\s*\d*$|^placeholder/i;

  function colToIdx(col) {
    let n = 0;
    for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n;
  }

  function excelSerialToIso(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num < 20000 || num > 80000) return "";
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
    return d.toISOString().slice(0, 10);
  }

  function parseNum(val) {
    if (val == null || val === "") return null;
    if (typeof val === "number") return Number.isFinite(val) ? val : null;
    let s = String(val).trim().replace(/[$,]/g, "");
    if (!s || s === "-") return null;
    const neg = s.startsWith("(") && s.endsWith(")");
    if (neg) s = s.slice(1, -1).trim();
    const n = Number(s);
    if (!Number.isFinite(n)) return null;
    return neg ? -Math.abs(n) : n;
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser does not support client-side .xlsx decompression. Try importing on Desktop.");
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }

  async function unzipEntries(arrayBuf) {
    const buf = new Uint8Array(arrayBuf);
    const dv = new DataView(arrayBuf);
    // Find End of Central Directory (0x06054b50)
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Not a valid .xlsx (ZIP) workbook.");
    const total = dv.getUint16(eocd + 10, true);
    let cdOff = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder("utf-8");
    const files = new Map();
    for (let i = 0; i < total && cdOff + 46 <= buf.length; i++) {
      if (dv.getUint32(cdOff, true) !== 0x02014b50) break;
      const method = dv.getUint16(cdOff + 10, true);
      const compSz = dv.getUint32(cdOff + 20, true);
      const nameLen = dv.getUint16(cdOff + 28, true);
      const extraLen = dv.getUint16(cdOff + 30, true);
      const commentLen = dv.getUint16(cdOff + 32, true);
      const localOff = dv.getUint32(cdOff + 42, true);
      const name = dec.decode(buf.subarray(cdOff + 46, cdOff + 46 + nameLen));
      cdOff += 46 + nameLen + extraLen + commentLen;
      if (!name.startsWith("xl/") && name !== "[Content_Types].xml") continue;
      if (dv.getUint32(localOff, true) !== 0x04034b50) continue;
      const lName = dv.getUint16(localOff + 26, true);
      const lExtra = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lName + lExtra;
      const raw = buf.subarray(dataStart, dataStart + compSz);
      files.set(name, { method, raw });
    }
    return async (path) => {
      const f = files.get(path);
      if (!f) return null;
      const bytes = f.method === 0 ? f.raw : f.method === 8 ? await inflateRaw(f.raw) : null;
      if (!bytes) throw new Error(`Unsupported compression method in ${path}`);
      return dec.decode(bytes);
    };
  }

  function mapSection(label) {
    const ll = String(label || "").trim().toLowerCase();
    if (["income", "expected income", "incomes"].includes(ll)) return "income";
    if (["fixed expenses", "fixed", "bills", "bills & fixed"].includes(ll)) return "fixed_expense";
    if (["variable expenses", "variable", "spending", "expenses", "expense"].includes(ll)) return "variable_expense";
    if (["debt", "debts", "debt payments", "loans"].includes(ll)) return "debt";
    if (["savings", "saving", "goals", "savings & goals"].includes(ll)) return "savings";
    return null;
  }

  async function parseFile(arrayBuf, filename, existingCategories = []) {
    if (arrayBuf.byteLength > 15 * 1024 * 1024) throw new Error("Excel file exceeds 15 MB limit.");
    const readText = await unzipEntries(arrayBuf);
    const parser = new DOMParser();
    const parseXml = (txt) => parser.parseFromString(txt, "application/xml");

    const wbTxt = await readText("xl/workbook.xml");
    const relsTxt = await readText("xl/_rels/workbook.xml.rels");
    if (!wbTxt || !relsTxt) throw new Error("Missing Excel workbook metadata.");

    const shared = [];
    const ssTxt = await readText("xl/sharedStrings.xml");
    if (ssTxt) {
      const ssDoc = parseXml(ssTxt);
      ssDoc.querySelectorAll("si").forEach((si) => {
        let s = "";
        si.querySelectorAll("t").forEach((t) => { s += t.textContent || ""; });
        shared.push(s);
      });
    }

    const relMap = {};
    parseXml(relsTxt).querySelectorAll("Relationship").forEach((el) => {
      relMap[el.getAttribute("Id")] = el.getAttribute("Target") || "";
    });

    const sheets = {};
    const wbDoc = parseXml(wbTxt);
    const sheetEls = Array.from(wbDoc.querySelectorAll("sheet"));
    for (const sh of sheetEls) {
      const sname = sh.getAttribute("name") || "";
      const rid = sh.getAttribute("r:id") || sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
      let path = String(relMap[rid] || "").replace(/^\/+/, "");
      if (!path) continue;
      if (!path.startsWith("xl/")) path = `xl/${path}`;
      const xTxt = await readText(path);
      if (!xTxt) continue;
      const grid = new Map();
      const sDoc = parseXml(xTxt);
      sDoc.querySelectorAll("sheetData > row > c").forEach((c) => {
        const ref = c.getAttribute("r") || "";
        const m = /^([A-Z]+)(\d+)$/.exec(ref);
        if (!m) return;
        const ci = colToIdx(m[1]), ri = Number(m[2]);
        const tp = c.getAttribute("t") || "";
        const vEl = c.querySelector("v");
        let val = null;
        if (tp === "s" && vEl) val = shared[Number(vEl.textContent)] ?? "";
        else if (tp === "inlineStr") {
          val = "";
          c.querySelectorAll("is t").forEach((t) => { val += t.textContent || ""; });
        } else if (tp === "b" && vEl) val = vEl.textContent === "1";
        else if (vEl) val = vEl.textContent;
        if (val != null && String(val).trim() !== "") grid.set(`${ri},${ci}`, val);
      });
      sheets[sname] = grid;
    }

    const findSheet = (cands) => {
      const low = Object.keys(sheets).map((k) => [k.toLowerCase(), k]);
      for (const c of cands) { const hit = low.find(([lk]) => lk === c || lk.includes(c)); if (hit) return [hit[1], sheets[hit[1]]]; }
      return [null, null];
    };
    const [setName, setGrid] = findSheet(["settings"]);
    const [planName, planGrid] = findSheet(["budget planning", "planning", "budget plan"]);
    const settings = {};
    if (setGrid) {
      for (let r = 1; r <= 40; r++) {
        const row = [];
        for (let c = 1; c <= 10; c++) if (setGrid.has(`${r},${c}`)) row.push(String(setGrid.get(`${r},${c}`)).trim());
        for (let i = 0; i < row.length - 1; i++) {
          const tl = row[i].toLowerCase(), nxt = row[i + 1];
          if (tl.includes("starting year") && /^\d{4}$/.test(nxt)) settings.budget_starting_year = nxt;
          else if (tl.includes("shift late income")) settings.budget_shift_late_income = ["active", "yes", "true", "on", "1"].includes(nxt.toLowerCase()) ? "true" : "false";
          else if (tl.includes("starting on day") && parseNum(nxt)) settings.budget_shift_late_income_day = String(Math.max(1, Math.min(28, Math.round(parseNum(nxt)))));
          else if (tl.includes("savings rate as %")) settings.budget_savings_rate_mode = nxt.toLowerCase().includes("allocated to savings") ? "allocated" : "unspent";
        }
      }
    }

    const lines = [], warnings = [];
    let skippedPlaceholders = 0;
    const catSet = new Map((existingCategories || []).map((c) => [String(c.name || c).toLowerCase(), String(c.name || c)]));
    if (planGrid) {
      let maxR = 0, maxC = 0;
      for (const k of planGrid.keys()) { const [r, c] = k.split(",").map(Number); if (r > maxR) maxR = r; if (c > maxC) maxC = c; }
      const secRows = [];
      for (let r = 1; r <= maxR; r++) {
        for (let c = 1; c <= Math.min(6, maxC); c++) {
          const v = planGrid.get(`${r},${c}`);
          const sec = mapSection(v);
          if (sec && Array.from({ length: 10 }, (_, d) => planGrid.has(`${r},${c + 1 + d}`)).some(Boolean)) {
            secRows.push([r, c, sec]); break;
          }
        }
      }
      if (secRows.length) {
        const colYm = new Map();
        const hdrR = secRows[0][0], lc = secRows[0][1];
        for (let c = lc + 1; c <= maxC; c++) {
          const iso = excelSerialToIso(planGrid.get(`${hdrR},${c}`));
          if (iso) colYm.set(c, iso.slice(0, 7));
        }
        for (let i = 0; i < secRows.length; i++) {
          const [sr, sc, sec] = secRows[i];
          const endR = i + 1 < secRows.length ? secRows[i + 1][0] - 1 : maxR;
          for (let r = sr + 1; r <= endR; r++) {
            const label = String(planGrid.get(`${r},${sc}`) || "").trim();
            if (!label) continue;
            if (["total", "totals", "subtotal"].includes(label.toLowerCase())) break;
            if (PLACEHOLDER_RE.test(label)) { skippedPlaceholders++; continue; }
            const ov = {};
            for (const [c, ym] of colYm.entries()) {
              const nv = parseNum(planGrid.get(`${r},${c}`));
              if (nv != null && Math.abs(nv) > 0) ov[ym] = Math.round(Math.abs(nv) * 100) / 100;
            }
            const vals = Object.values(ov).sort((a, b) => a - b);
            const med = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
            const sparse = {};
            for (const [ym, amt] of Object.entries(ov)) if (Math.abs(amt - med) >= 0.01) sparse[ym] = amt;
            const low = label.toLowerCase();
            lines.push({ name: label.slice(0, 80), category: catSet.get(low) || label.slice(0, 80), category_exists: catSet.has(low), section: sec, monthly_target: med, month_overrides: sparse });
          }
        }
      }
      if (skippedPlaceholders && !lines.length) warnings.push(`Blank template detected (${skippedPlaceholders} placeholder rows, no filled-in categories or amounts yet).`);
      else if (skippedPlaceholders) warnings.push(`Skipped ${skippedPlaceholders} empty placeholder row(s).`);
    } else {
      warnings.push("No 'Budget Planning' sheet found — check that this workbook matches the Budget template.");
    }

    return {
      ok: true, filename, format: planGrid ? "budget_template_v1" : "generic",
      sheets_found: Object.keys(sheets), settings_sheet: setName || "", planning_sheet: planName || "",
      settings, lines, warnings, matched_categories: lines.filter((l) => l.category_exists).length,
      new_categories: lines.filter((l) => !l.category_exists).map((l) => l.category),
    };
  }

  root.LLBudgetXlsx = { parseFile };
})(typeof window !== "undefined" ? window : globalThis);
