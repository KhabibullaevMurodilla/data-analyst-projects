// Small, strict-enough CSV reader (quotes, CRLF, BOM, comma/semicolon/tab) + column type inference.
export function parseCSV(text, {maxRows = 250000, select = null} = {}) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const first = text.slice(0, 2000).split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', q = false, sel = null;
  const keep = r => { if (!select) return r; if (!sel) { sel = select.map(n => r.findIndex(h => h.trim() === n)); return sel.map(i => i < 0 ? '' : r[i]); } return sel.map(i => i < 0 ? '' : r[i] ?? ''); };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(keep(row)); row = []; if (rows.length > maxRows) break; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') rows.push(keep(row)); }
  if (rows.length < 2) throw new Error('The file needs a header row and at least one data row.');
  const headers = rows[0].map((h, i) => (h.trim() || `column_${i + 1}`));
  return {headers, rows: rows.slice(1), truncated: rows.length > maxRows, delimiter: delim};
}
const isNum = s => s !== '' && Number.isFinite(+s.replace(/,/g, ''));
const isDate = s => /^\d{4}-\d{2}(-\d{2})?([ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?( ?[+-]\d{4})?)?$/.test(s) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s);
export function toTime(s) { if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) { const [d, m, y] = s.split('/'); return Date.UTC(+y, +m - 1, +d); } const t = Date.parse(s.replace(' +0000', 'Z').replace(' ', 'T')); return Number.isNaN(t) ? null : t; }
/** Returns columns [{name,index,type:'number'|'date'|'category'|'text',missing,unique}] */
export function profile({headers, rows}) {
  return headers.map((name, index) => {
    const vals = rows.map(r => (r[index] ?? '').trim()), present = vals.filter(v => v !== ''), n = present.length;
    const uniq = new Set(present).size; let type = 'text';
    if (n) {
      if (present.filter(isNum).length / n >= 0.95) type = 'number';
      else if (present.filter(isDate).length / n >= 0.95) type = 'date';
      else if (uniq <= Math.max(2, Math.min(60, n * 0.2))) type = 'category';
    }
    return {name, index, type, missing: vals.length - n, unique: uniq, n: vals.length};
  });
}
export const num = s => { const v = +(s ?? '').trim().replace(/,/g, ''); return (s ?? '').trim() === '' || !Number.isFinite(v) ? null : v; };
