// Penulis file Excel (.xlsx) sederhana TANPA paket tambahan (hanya zlib bawaan Node), supaya aman dipasang otomatis di HP.
// buatXlsx([{ nama, baris: [[sel, ...], ...], lebar: [..], gabung: ['A1:F1'] }]) -> Buffer.
// sel: string | angka | null | { v, s } dengan s = judul | kepala | tebal | rupiah | rupiahTebal | hijau | merah | kuning | catatan | angka | persen.
import zlib from 'node:zlib';

const TABEL = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = TABEL[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

function zip(berkas) {
  const bagian = []; const pusat = []; let offset = 0;
  for (const [nama, isi] of Object.entries(berkas)) {
    const data = Buffer.from(isi);
    const kompres = zlib.deflateRawSync(data);
    const nm = Buffer.from(nama);
    const crc = crc32(data);
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0); lokal.writeUInt16LE(20, 4); lokal.writeUInt16LE(0x0800, 6); lokal.writeUInt16LE(8, 8);
    lokal.writeUInt16LE(0, 10); lokal.writeUInt16LE(0x21, 12); lokal.writeUInt32LE(crc, 14); lokal.writeUInt32LE(kompres.length, 18);
    lokal.writeUInt32LE(data.length, 22); lokal.writeUInt16LE(nm.length, 26); lokal.writeUInt16LE(0, 28);
    bagian.push(lokal, nm, kompres);
    const pst = Buffer.alloc(46);
    pst.writeUInt32LE(0x02014b50, 0); pst.writeUInt16LE(20, 4); pst.writeUInt16LE(20, 6); pst.writeUInt16LE(0x0800, 8); pst.writeUInt16LE(8, 10);
    pst.writeUInt16LE(0, 12); pst.writeUInt16LE(0x21, 14); pst.writeUInt32LE(crc, 16); pst.writeUInt32LE(kompres.length, 20); pst.writeUInt32LE(data.length, 24);
    pst.writeUInt16LE(nm.length, 28); pst.writeUInt32LE(offset, 42);
    pusat.push(pst, nm);
    offset += 30 + nm.length + kompres.length;
  }
  const pusatBuf = Buffer.concat(pusat);
  const akhir = Buffer.alloc(22);
  akhir.writeUInt32LE(0x06054b50, 0); akhir.writeUInt16LE(Object.keys(berkas).length, 8); akhir.writeUInt16LE(Object.keys(berkas).length, 10);
  akhir.writeUInt32LE(pusatBuf.length, 12); akhir.writeUInt32LE(offset, 16);
  return Buffer.concat([...bagian, pusatBuf, akhir]);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const huruf = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

// Gaya bernama -> spesifikasi. Daftar fonts/fills/borders/xfs dibuat otomatis dari gaya yang dipakai.
const WARNA = { oranye: 'FFE8710A', ungu: 'FF8E24AA', hijau: 'FF188038', merah: 'FFC62828', biru: 'FF1F3A93' };
const PUTIH = { b: 1, color: 'FFFFFFFF' };
const FMT_RP = '"Rp" #,##0;[Red]-"Rp" #,##0';
const SPEK = {
  normal: {}, judul: { font: { b: 1, sz: 20, color: 'FF1F3A93' } }, sub: { font: { i: 1, sz: 10, color: 'FF5F6368' } },
  catatan: { font: { i: 1, sz: 10, color: 'FF5F6368' }, align: { wrap: 1, v: 'top' } },
  sel: { border: 1, align: { v: 'center', wrap: 1 } }, selPita: { border: 1, fill: 'FFF5F7FA', align: { v: 'center', wrap: 1 } },
  selTengah: { border: 1, align: { h: 'center', v: 'center', wrap: 1 } }, selTengahPita: { border: 1, fill: 'FFF5F7FA', align: { h: 'center', v: 'center', wrap: 1 } },
  rupiah: { border: 1, numFmt: FMT_RP, align: { h: 'right', v: 'center' } }, rupiahPita: { border: 1, fill: 'FFF5F7FA', numFmt: FMT_RP, align: { h: 'right', v: 'center' } },
  rupiahTebal: { font: { b: 1 }, border: 1, numFmt: FMT_RP, align: { h: 'right', v: 'center' } },
  angka: { border: 1, numFmt: '0.0', align: { h: 'center', v: 'center' } }, angkaPita: { border: 1, fill: 'FFF5F7FA', numFmt: '0.0', align: { h: 'center', v: 'center' } },
  bulat: { border: 1, numFmt: '0', align: { h: 'center', v: 'center' } }, bulatPita: { border: 1, fill: 'FFF5F7FA', numFmt: '0', align: { h: 'center', v: 'center' } },
  persen: { font: { b: 1 }, border: 1, numFmt: '0.0"%"', align: { h: 'center', v: 'center' } },
  label: { font: { b: 1 }, fill: 'FFEEF2FB', border: 1, align: { v: 'center', wrap: 1 } },
  tebal: { font: { b: 1 }, border: 1, align: { v: 'center', wrap: 1 } },
  hijau: { font: { b: 1, color: 'FF0B6B2B' }, fill: 'FFD9F2E0', border: 1, align: { v: 'center', wrap: 1 } },
  merah: { font: { b: 1, color: 'FFA61B1B' }, fill: 'FFFBD9D9', border: 1, align: { v: 'center', wrap: 1 } },
  kuning: { font: { b: 1, color: 'FF7A5B00' }, fill: 'FFFFF3C4', border: 1, align: { v: 'center', wrap: 1 } },
  totalLabel: { font: { b: 1, sz: 15, color: 'FFFFFFFF' }, fill: WARNA.hijau, border: 1, align: { h: 'left', v: 'center' } },
  totalRp: { font: { b: 1, sz: 15, color: 'FFFFFFFF' }, fill: WARNA.hijau, border: 1, numFmt: FMT_RP, align: { h: 'right', v: 'center' } },
};
for (const [n, w] of Object.entries(WARNA)) {
  SPEK[`bar_${n}`] = { font: { ...PUTIH, sz: 12 }, fill: w, border: 1, align: { v: 'center' } };
  SPEK[`kepala_${n}`] = { font: PUTIH, fill: w, border: 1, align: { h: 'center', v: 'center', wrap: 1 } };
}
// Nama lama tetap bisa dipakai.
SPEK.kepala = SPEK.kepala_biru; SPEK.rupiahTebal = SPEK.rupiahTebal;

function buatStyles(dipakai) {
  const fonts = []; const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const numFmts = []; const xfs = []; const peta = new Map();
  const cari = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
  const font = (f = {}) => `<font>${f.b ? '<b/>' : ''}${f.i ? '<i/>' : ''}<sz val="${f.sz || 11}"/>${f.color ? `<color rgb="${f.color}"/>` : ''}<name val="Calibri"/></font>`;
  fonts.push(font());
  const border = '<border><left style="thin"><color rgb="FFBBBBBB"/></left><right style="thin"><color rgb="FFBBBBBB"/></right><top style="thin"><color rgb="FFBBBBBB"/></top><bottom style="thin"><color rgb="FFBBBBBB"/></bottom><diagonal/></border>';
  for (const nama of ['normal', ...dipakai]) {
    if (peta.has(nama)) continue;
    const sp = SPEK[nama] || {};
    const fo = cari(fonts, font(sp.font));
    const fi = sp.fill ? cari(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${sp.fill}"/></patternFill></fill>`) : 0;
    let nf = 0;
    if (sp.numFmt) { const k = cari(numFmts, sp.numFmt); nf = 164 + k; }
    const al = sp.align ? `<alignment${sp.align.h ? ` horizontal="${sp.align.h}"` : ''}${sp.align.v ? ` vertical="${sp.align.v}"` : ''}${sp.align.wrap ? ' wrapText="1"' : ''}/>` : '';
    xfs.push(`<xf numFmtId="${nf}" fontId="${fo}" fillId="${fi}" borderId="${sp.border ? 1 : 0}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${nf ? ' applyNumberFormat="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
    peta.set(nama, xfs.length - 1);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + (numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : '')
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>`
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${border}</borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return { xml, peta };
}

function xmlSheet({ baris, lebar = [], gabung = [], tinggi = {}, tanpaGaris = false, landscape = false, gambar = null }, peta) {
  const cols = lebar.length ? `<cols>${lebar.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const rows = baris.map((r, i) => {
    const sel = r.map((c, j) => {
      if (c === null || c === undefined) return '';
      const objek = typeof c === 'object';
      const v = objek ? c.v : c;
      const nama = objek && c.s ? c.s : (typeof v === 'number' ? 'bulat' : 'normal');
      const s = peta.get(nama) ?? 0;
      const ref = `${huruf(j)}${i + 1}`;
      if (v === '' || v === undefined || v === null) return objek && c.s ? `<c r="${ref}" s="${s}"/>` : '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('');
    return `<row r="${i + 1}"${tinggi[i] ? ` ht="${tinggi[i]}" customHeight="1"` : ''}>${sel}</row>`;
  }).join('');
  const merge = gabung.length ? `<mergeCells count="${gabung.length}">${gabung.map((g) => `<mergeCell ref="${g}"/>`).join('')}</mergeCells>` : '';
  const pr = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
  const view = `<sheetViews><sheetView${tanpaGaris ? ' showGridLines="0"' : ''} workbookViewId="0"/></sheetViews>`;
  const cetak = `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${pr}${view}${cols}<sheetData>${rows}</sheetData>${merge}${cetak}${gambar ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}

export function buatXlsx(sheets) {
  const dipakai = new Set();
  for (const sh of sheets) for (const r of sh.baris) for (const c of r) { if (c && typeof c === 'object' && c.s) dipakai.add(c.s); else if (typeof c === 'number') dipakai.add('bulat'); }
  const { xml: stylesXml, peta } = buatStyles([...dipakai]);
  const berkas = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(String(s.nama).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': stylesXml,
  };
  sheets.forEach((s, i) => { berkas[`xl/worksheets/sheet${i + 1}.xml`] = xmlSheet(s, peta); });
  // Gambar (logo) di lembar: drawing + media.
  let adaGambar = false;
  sheets.forEach((s, i) => {
    if (!s.gambar) return;
    adaGambar = true;
    const g = s.gambar; const n = i + 1;
    berkas[`xl/media/image${n}.${g.ext || 'png'}`] = g.buffer;
    berkas[`xl/worksheets/_rels/sheet${n}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`;
    berkas[`xl/drawings/_rels/drawing${n}.xml.rels`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${n}.${g.ext || 'png'}"/></Relationships>`;
    berkas[`xl/drawings/drawing${n}.xml`] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>${g.kolom || 0}</xdr:col><xdr:colOff>${(g.offsetX || 0) * 9525}</xdr:colOff><xdr:row>${g.baris || 0}</xdr:row><xdr:rowOff>${(g.offsetY || 0) * 9525}</xdr:rowOff></xdr:from><xdr:ext cx="${g.lebarPx * 9525}" cy="${g.tinggiPx * 9525}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n + 1}" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${g.lebarPx * 9525}" cy="${g.tinggiPx * 9525}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
  });
  if (adaGambar) {
    berkas['[Content_Types].xml'] = berkas['[Content_Types].xml'].replace('<Default Extension="xml"', '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="xml"')
      .replace('</Types>', `${sheets.map((x, i) => (x.gambar ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : '')).join('')}</Types>`);
  }
  return zip(berkas);
}
