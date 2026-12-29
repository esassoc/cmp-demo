/* CSV, tab-delimited text and Excel files. AG Grid Community only writes CSV, so the .xlsx is written here. */
(function () {
  'use strict';
  const quote = (v, sep) => {
    const s = v == null ? '' : String(v);
    return s.includes(sep) || /["\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const delimited = (table, sep) => table.map((r) => r.map((v) => quote(v, sep)).join(sep)).join('\r\n') + '\r\n';

  const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = (i) => { let s = ''; for (i += 1; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
  const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

  function zip(files) {
    const enc = new TextEncoder();
    const parts = []; const dir = []; let at = 0;
    const head = (sig, size) => { const d = new DataView(new ArrayBuffer(size)); d.setUint32(0, sig, true); return d; };
    Object.entries(files).forEach(([name, text]) => {
      const n = enc.encode(name); const b = enc.encode(text); const sum = crc(b);
      const fill = (d, o) => {
        d.setUint16(o, 20, true); d.setUint16(o + 2, 0x0800, true); d.setUint16(o + 4, 0, true);
        d.setUint16(o + 6, 0, true); d.setUint16(o + 8, 0x5a21, true); d.setUint32(o + 10, sum, true);
        d.setUint32(o + 14, b.length, true); d.setUint32(o + 18, b.length, true); d.setUint16(o + 22, n.length, true);
      };
      const local = head(0x04034b50, 30); fill(local, 4);
      const central = head(0x02014b50, 46); central.setUint16(4, 20, true); fill(central, 6); central.setUint32(42, at, true);
      parts.push(new Uint8Array(local.buffer), n, b);
      dir.push(new Uint8Array(central.buffer), n);
      at += 30 + n.length + b.length;
    });
    const size = dir.reduce((s, x) => s + x.length, 0);
    const end = head(0x06054b50, 22); const count = Object.keys(files).length;
    end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
    return new Blob([...parts, ...dir, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function xlsx(table) {
    const rows = table.map((r, y) => `<row r="${y + 1}">` + r.map((v, x) => {
      const ref = colName(x) + (y + 1); const s = y ? '' : ' s="1"';
      if (v == null || v === '') return '';
      return typeof v === 'number' ? `<c r="${ref}"${s}><v>${v}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }).join('') + '</row>').join('');
    const h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const pkg = 'http://schemas.openxmlformats.org/package/2006';
    const doc = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const ss = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    return zip({
      '[Content_Types].xml': `${h}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${ct}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}styles+xml"/></Types>`,
      '_rels/.rels': `${h}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `${h}<workbook xmlns="${ss}" xmlns:r="${doc}"><sheets><sheet name="Results" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `${h}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${doc}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': `${h}<styleSheet xmlns="${ss}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
      'xl/worksheets/sheet1.xml': `${h}<worksheet xmlns="${ss}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="24" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`,
    });
  }

  function make(format, table) {
    if (format === 'xlsx') return xlsx(table);
    if (format === 'csv') return new Blob(['\ufeff' + delimited(table, ',')], { type: 'text/csv;charset=utf-8' });
    return new Blob([delimited(table, '\t')], { type: 'text/plain;charset=utf-8' });
  }
  function save(name, format, table) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(make(format, table));
    a.download = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.' + format;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  window.Exporter = { save, make };
})();
