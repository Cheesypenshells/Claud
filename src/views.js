const { business, categories, materials, dirtLevels, services, handovers, damageLevels, statuses } = require('./config');
const { esc, rupiah, calcPrice, finalTotal, priceTable, waLink, fmtDate, fmtDateTime } = require('./helpers');

const LOGO = `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#2b8fd6"/><path d="M8 25c0-3 2-5 5-6l5-5c1-1 3-1 3.5.5l1 3c4 1 8 2 10 4 1.5 1 1.5 3.5 0 3.5H9c-.6 0-1-.4-1-1z" fill="#fff"/><circle cx="29" cy="11" r="3" fill="#bfe4ff"/><circle cx="33.5" cy="16" r="1.8" fill="#bfe4ff"/></svg>`;

function layout(title, body, { admin = false } = {}) {
  const ig = business.instagram.replace(/^@/, '');
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#2b8fd6">
<title>${esc(title)} · ${esc(business.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/style.css">
</head>
<body${admin ? ' class="admin"' : ''}>
<header class="top">
  <a class="brand" href="${admin ? '/admin' : '/'}">${LOGO}<span>${esc(business.name)}</span>${admin ? ' <span class="tag">Admin</span>' : ''}</a>
  ${ig && !admin ? `<a class="ig" href="https://instagram.com/${esc(ig)}">@${esc(ig)}</a>` : ''}
</header>
<main>${body}</main>
${admin ? '' : `<footer class="foot">© ${new Date().getFullYear()} ${esc(business.name)} · ${esc(business.tagline)}</footer>`}
<script src="/static/app.js" defer></script>
</body>
</html>`;
}

function statusBadge(s) {
  return `<span class="badge st-${esc(s)}">${esc(statuses[s] || s)}</span>`;
}

const SHOE_SIDE = `<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M5 29c0-5 3-9 9-11l9-8c2-2 5-1.5 6 1l2 5c7 1.5 15 3.5 21 7 4 2 4 7 0 7H7c-1 0-2-.5-2-1z" fill="currentColor" opacity=".9"/><path d="M5 33h52" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
const SHOE_TOP = `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M20 4c9 0 13 9 12 20-.5 6-2 9-2 14 0 9 1 15-10 22C9 53 10 47 10 38c0-5-1.5-8-2-14C7 13 11 4 20 4z" fill="currentColor" opacity=".9"/><path d="M15 22h10M15 27h10M15 32h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

// ---------- Bagian bersama ----------

const plus = (n) => (n ? `+${rupiah(n)}` : 'Harga normal');

function breakdown(o, { totalLabel = 'Total' } = {}) {
  const p = calcPrice(o);
  if (!p) return '';
  const extra = o.extra_price || 0;
  const total = (o.base_price ?? p.total) + extra;
  const lines = [...p.lines];
  if (extra) lines.push([extra > 0 ? 'Penyesuaian dari admin' : 'Potongan dari admin', extra]);
  return `
    <ul class="bill">
      ${lines.map(([l, v]) => `<li><span>${esc(l)}</span><span>${v < 0 ? '−' + rupiah(-v) : rupiah(v)}</span></li>`).join('')}
      <li class="bill-total"><span>${esc(totalLabel)}</span><span>${rupiah(total)}</span></li>
    </ul>`;
}

function describe(o) {
  const c = categories[o.category];
  const m = materials[o.material];
  const d = dirtLevels[o.dirt_level];
  const s = services[o.service];
  const h = handovers[o.handover];
  return {
    category: c ? c.label : o.category || '-',
    material: c && c.needsMaterial === false ? '-' : m ? m.label : o.material || '-',
    dirt: d ? `${d.label} – ${d.title}` : o.dirt_level || '-',
    service: s ? `${s.label} (${s.daysText})` : o.service || '-',
    handover: h ? `${h.label}${h.price ? '' : ` (${business.hours})`}` : '-',
  };
}

// ---------- Halaman customer ----------

function priceList() {
  const row = (l, v, small = '') => `<li><span>${l}${small ? ` <small>· ${esc(small)}</small>` : ''}</span><b>${v}</b></li>`;
  return `
  <section class="card prices" id="harga">
    <h2 class="sec">Daftar harga</h2>
    <h3>Jenis cucian (kotor standar)</h3>
    <ul class="plist">${Object.values(categories).map((c) => row(`${c.icon} ${esc(c.label)}`, rupiah(c.price))).join('')}</ul>
    <h3>Tambahan bahan</h3>
    <ul class="plist">${Object.values(materials).map((m) => row(esc(m.label), plus(m.add).replace('Gratis', 'Harga normal'))).join('')}</ul>
    <h3>Tambahan tingkat kotor</h3>
    <ul class="plist">${Object.values(dirtLevels).map((d) => row(`${esc(d.label)} – ${esc(d.title)}`, plus(d.add).replace('Gratis', 'Harga normal'))).join('')}</ul>
    <h3>Kecepatan & pengambilan</h3>
    <ul class="plist">
      ${Object.values(services).map((s) => row(`${s.icon} ${esc(s.label)}`, plus(s.price), s.daysText)).join('')}
      ${Object.values(handovers).filter((h) => h.price).map((h) => row(`${h.icon} ${esc(h.label)}`, plus(h.price), `maks. ${business.maxDistanceKm} km`)).join('')}
    </ul>
    <p class="note">🧴 Kami membersihkan dengan ${esc(business.cleaners)}, jadi hanya menerima bahan ${esc(Object.values(materials).map((m) => m.label.replace(/ \(.*\)/, '')).join(', '))}. Jam operasional ${esc(business.hours)}.</p>
  </section>`;
}

function opt(name, value, checked, icon, title, desc, price) {
  return `
      <label class="opt">
        <input type="radio" name="${name}" value="${esc(value)}" ${checked ? 'checked' : ''}>
        ${icon ? `<span class="opt-ico" aria-hidden="true">${icon}</span>` : ''}
        <span class="opt-txt"><b>${esc(title)}</b>${desc ? `<small>${esc(desc)}</small>` : ''}</span>
        <span class="opt-price">${price}</span>
      </label>`;
}

function orderForm({ values = {}, errors = [] } = {}) {
  const v = (k) => esc(values[k]);
  const svc = values.service || 'reguler';
  const hov = values.handover || 'jam';

  const catOpts = Object.entries(categories)
    .map(([k, c]) => opt('category', k, values.category === k, c.icon, c.label, c.desc, rupiah(c.price))).join('');
  const matOpts = Object.entries(materials)
    .map(([k, m]) => `
      <label class="chip">
        <input type="radio" name="material" value="${k}" ${values.material === k ? 'checked' : ''}>
        <span><b>${esc(m.label)}</b><small>${m.add ? `+${rupiah(m.add)}` : 'Harga normal'}</small></span>
      </label>`).join('');
  const dirtOpts = Object.entries(dirtLevels)
    .map(([k, d]) => `
      <label class="dirt">
        <input type="radio" name="dirt_level" value="${k}" ${String(values.dirt_level) === k ? 'checked' : ''}>
        <img src="${esc(d.image)}" alt="Contoh sepatu ${esc(d.title.toLowerCase())}" loading="lazy">
        <span class="dirt-txt"><b>${esc(d.label)}</b><span>${esc(d.title)}</span><small>${esc(d.desc)}</small><em>${d.add ? `+${rupiah(d.add)}` : 'Harga normal'}</em></span>
      </label>`).join('');
  const svcOpts = Object.entries(services)
    .map(([k, s]) => opt('service', k, svc === k, s.icon, `${s.label} – ${s.daysText}`, s.price ? 'Dikerjakan duluan' : 'Pengerjaan normal', plus(s.price))).join('');
  const hovOpts = Object.entries(handovers)
    .map(([k, h]) => opt('handover', k, hov === k, h.icon, h.label, h.desc, plus(h.price))).join('');

  const photo = (name, label, icon) => `
      <label class="photo" data-photo>
        <input type="file" name="${name}" accept="image/*">
        <span class="ph-img" aria-hidden="true"></span>
        <span class="ph-ico">${icon}</span>
        <span class="ph-cam">📷 Ketuk untuk foto</span>
        <span class="ph-ok" aria-hidden="true">✓</span>
        <span class="ph-label">${label}</span>
      </label>`;

  return `
  <section class="hero">
    <div class="bubbles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <h1>Sepatu kotor?<br>Biar <span>${esc(business.name)}</span> yang bersihkan ✨</h1>
    <p>Pesan dari HP dalam 2 menit. Harga langsung kelihatan, tanpa tanya-tanya dulu.</p>
    <ol class="how">
      <li><b>1</b><span>Isi data & foto sepatu</span></li>
      <li><b>2</b><span>Pilih layanan, harga langsung muncul</span></li>
      <li><b>3</b><span>Kirim ke WhatsApp kami</span></li>
    </ol>
    <a class="link-harga" href="#harga">Lihat daftar harga ↓</a>
  </section>

  ${errors.length ? `<div class="alert" role="alert"><b>Ada yang perlu dilengkapi:</b>${errors.map((e) => `<p>• ${esc(e)}</p>`).join('')}</div>` : ''}

  <form method="post" action="/pesan" enctype="multipart/form-data" id="orderForm" novalidate
        data-prices='${esc(JSON.stringify(priceTable()))}'>
    <section class="card step">
      <h2><b class="num">1</b> Data kamu</h2>
      <label class="field" data-err="Nama belum diisi">Nama
        <input name="name" value="${v('name')}" required maxlength="80" autocomplete="name" placeholder="Nama lengkap">
      </label>
      <label class="field" data-err="Nomor WhatsApp belum benar, contoh: 0812 3456 7890">Nomor WhatsApp
        <input name="phone" type="tel" value="${v('phone')}" required inputmode="tel" placeholder="Contoh: 0812 3456 7890" maxlength="20" autocomplete="tel">
        <small>Info pesanan akan dikirim ke nomor ini.</small>
      </label>
    </section>

    <section class="card step" id="photoStep">
      <h2><b class="num">2</b> Foto sepatu</h2>
      <p class="hint">Foto 3 sisi sepatu <b>apa adanya</b> (sebelum dibersihkan). Cari tempat yang terang ya.</p>
      <div class="photos">
        ${photo('photo_top', 'Atas', SHOE_TOP)}
        ${photo('photo_left', 'Kiri', SHOE_SIDE)}
        ${photo('photo_right', 'Kanan', `<span class="flip">${SHOE_SIDE}</span>`)}
      </div>
      <p class="field-err" id="photoErr" hidden>Lengkapi ketiga foto dulu ya (atas, kiri, kanan).</p>
    </section>

    <section class="card step" id="categoryStep">
      <h2><b class="num">3</b> Jenis cucian</h2>
      <div class="opts">${catOpts}</div>
      <p class="field-err" id="categoryErr" hidden>Pilih jenis cucian dulu ya.</p>
    </section>

    <section class="card step" id="materialStep">
      <h2><b class="num">4</b> Bahan sepatu</h2>
      <p class="hint">Kami pakai ${esc(business.cleaners)}, jadi hanya menerima bahan di bawah ini.</p>
      <div class="chips">${matOpts}</div>
      <p class="field-err" id="materialErr" hidden>Pilih bahan sepatu dulu ya.</p>
    </section>

    <section class="card step" id="dirtStep">
      <h2><b class="num">5</b> Seberapa kotor sepatumu?</h2>
      <p class="hint">Bandingkan dengan foto contoh, pilih yang paling mirip. Semakin kotor, tambah ${rupiah(dirtLevels[2].add - dirtLevels[1].add)} per level.</p>
      <div class="dirts">${dirtOpts}</div>
      <p class="field-err" id="dirtErr" hidden>Pilih tingkat kotor dulu ya.</p>
    </section>

    <section class="card step">
      <h2><b class="num">6</b> Mau selesai kapan?</h2>
      <div class="opts">${svcOpts}</div>
    </section>

    <section class="card step">
      <h2><b class="num">7</b> Waktu antar / ambil sepatu</h2>
      <p class="hint">Jam operasional ${esc(business.hours)}.</p>
      <div class="opts">${hovOpts}</div>
      <label class="field" id="addressField" data-err="Isi alamat atau lokasi kamu">Alamat / lokasi
        <textarea name="address" rows="2" maxlength="300" placeholder="Nama jalan, nomor rumah, patokan">${v('address')}</textarea>
        <small>Maksimal ${business.maxDistanceKm} km dari lokasi ${esc(business.name)}.</small>
      </label>
      <label class="field notes">Catatan <span class="opt-label">(tidak wajib)</span>
        <textarea name="notes" rows="2" maxlength="500" placeholder="Contoh: ada noda tinta di sisi kanan">${v('notes')}</textarea>
      </label>
    </section>

    <section class="card" id="billCard" hidden>
      <h2>Rincian biaya</h2>
      <ul class="bill" id="bill"></ul>
      <p class="muted small">Jika kondisi sepatu berbeda dari foto, admin akan mengabari sebelum dikerjakan.</p>
    </section>

    <div class="submit-bar">
      <div class="estimate" id="estimate">
        <small>Total biaya</small>
        <b>Pilih jenis cucian</b>
      </div>
      <button class="btn" type="submit">Kirim pesanan</button>
    </div>
    <p class="muted small center" id="uploadStatus" hidden>⏳ Mengirim foto… jangan tutup halaman ini.</p>
  </form>

  ${priceList()}`;
}

function orderStatusPage(o, { justCreated = false, baseUrl = '' } = {}) {
  const t = describe(o);
  const total = finalTotal(o);
  const waMsg = [
    `Halo ${business.name}, saya mau order cuci sepatu.`,
    `Kode pesanan: *${o.code}*`,
    `Nama: ${o.name}`,
    `No. WA: ${o.phone}`,
    `Jenis: ${t.category}`,
    t.material !== '-' ? `Bahan: ${t.material}` : null,
    `Tingkat kotor: ${t.dirt}`,
    `Pengerjaan: ${t.service}`,
    `Antar/ambil: ${t.handover}`,
    o.address ? `Alamat: ${o.address}` : null,
    total != null ? `Total: *${rupiah(total)}*` : null,
    o.notes ? `Catatan: ${o.notes}` : null,
    '',
    'Foto sepatu:',
    `Atas: ${baseUrl}/foto/${o.photo_top}`,
    `Kiri: ${baseUrl}/foto/${o.photo_left}`,
    `Kanan: ${baseUrl}/foto/${o.photo_right}`,
    '',
    `Detail (admin): ${baseUrl}/admin/pesanan/${o.id}`,
  ].filter((x) => x != null).join('\n');
  const adminWa = business.whatsapp ? waLink(business.whatsapp, waMsg) : null;

  return `
  ${justCreated ? `
  <section class="hero success">
    <div class="done-ico" aria-hidden="true">✓</div>
    <h1>Pesanan tercatat!</h1>
    <p>${adminWa ? '<b>Satu langkah lagi:</b> tekan tombol hijau di bawah, lalu tekan <b>Kirim</b> di WhatsApp supaya pesananmu langsung kami proses.' : 'Simpan kode pesananmu. Kami akan menghubungi kamu lewat WhatsApp.'}</p>
  </section>
  ${adminWa ? `<a class="btn wa big" href="${esc(adminWa)}">💬 Kirim pesanan ke WhatsApp</a>` : ''}` : ''}

  <section class="card">
    <div class="row-between">
      <div><small class="muted">Kode pesanan</small><div class="code">${esc(o.code)}</div></div>
      ${statusBadge(o.status)}
    </div>
    <dl class="kv">
      <dt>Nama</dt><dd>${esc(o.name)}</dd>
      <dt>Jenis cucian</dt><dd>${esc(t.category)}</dd>
      ${t.material !== '-' ? `<dt>Bahan</dt><dd>${esc(t.material)}</dd>` : ''}
      <dt>Tingkat kotor</dt><dd>${esc(t.dirt)}</dd>
      <dt>Pengerjaan</dt><dd>${esc(t.service)}</dd>
      <dt>Antar / ambil</dt><dd>${esc(t.handover)}${o.address ? `<br><small class="muted">${esc(o.address)}</small>` : ''}</dd>
      ${o.due_date ? `<dt>Estimasi selesai</dt><dd><b>${esc(fmtDate(o.due_date))}</b></dd>` : ''}
      ${o.admin_note ? `<dt>Catatan admin</dt><dd>${esc(o.admin_note)}</dd>` : ''}
      <dt>Dikirim</dt><dd>${esc(fmtDateTime(o.created_at))} WIB</dd>
    </dl>
    ${breakdown(o)}
    <div class="thumbs">
      ${['photo_top', 'photo_left', 'photo_right'].map((p) => `<img src="/foto/${esc(o[p])}" alt="" loading="lazy">`).join('')}
    </div>
    ${adminWa && !justCreated ? `<a class="btn wa" href="${esc(adminWa)}">Chat admin via WhatsApp</a>` : ''}
    <p class="muted small">Simpan link halaman ini untuk cek status pesanan kapan saja.</p>
  </section>
  <p class="center"><a href="/">+ Pesan sepatu lain</a></p>`;
}

// ---------- Halaman admin ----------

function adminList(orders, counts, current) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabs = [['', 'Semua', total], ...Object.entries(statuses).map(([k, l]) => [k, l, counts[k] || 0])]
    .map(([k, l, n]) => `<a class="tab ${current === k ? 'on' : ''}" href="/admin${k ? `?status=${k}` : ''}">${esc(l)} <b>${n}</b></a>`)
    .join('');

  const cards = orders.length
    ? orders.map((o) => {
        const t = describe(o);
        const total = finalTotal(o);
        const d = dirtLevels[o.dirt_level];
        return `
        <a class="ocard" href="/admin/pesanan/${o.id}">
          <img src="/foto/${esc(o.photo_top)}" alt="" loading="lazy">
          <div class="ocard-body">
            <div class="row-between"><b>${esc(o.name)}</b>${statusBadge(o.status)}</div>
            <div class="small">${esc(o.code)} · ${esc(fmtDateTime(o.created_at))}</div>
            <div class="small">${esc(t.category)}${t.material !== '-' ? ` · ${esc(t.material)}` : ''}${d ? ` · ${esc(d.label)}` : ''}</div>
            <div class="small"><span class="svc-${esc(o.service)}">${esc(services[o.service]?.label || o.service)}</span>${o.handover === 'luar' ? ' · <span class="svc-instan">Luar jam</span>' : ''} · ${total != null ? `<b>${rupiah(total)}</b>` : '-'}${o.due_date ? ` · selesai ${esc(fmtDate(o.due_date))}` : ''}</div>
          </div>
        </a>`;
      }).join('')
    : '<p class="muted center">Belum ada pesanan.</p>';

  return `
  <h1>Daftar pesanan</h1>
  <nav class="tabs">${tabs}</nav>
  <div class="olist">${cards}</div>`;
}

function adminDetail(o, { saved = false, baseUrl = '' } = {}) {
  const t = describe(o);
  const total = finalTotal(o);
  const sel = (name, list, cur, blank = false) =>
    `<select name="${name}">${blank ? '<option value="">—</option>' : ''}${list
      .map(([val, label]) => `<option value="${esc(val)}" ${String(cur) === String(val) ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;

  const msgLines = [
    `Halo ${o.name}, terima kasih sudah order di ${business.name}.`,
    `Pesanan *${o.code}* sudah kami cek:`,
    `• Jenis: ${t.category}`,
    t.material !== '-' ? `• Bahan: ${t.material}` : null,
    `• Tingkat kotor: ${t.dirt}`,
    o.damage_level && o.damage_level !== 'Tidak ada' ? `• Kerusakan: ${o.damage_level}` : null,
    `• Pengerjaan: ${t.service}`,
    `• Antar/ambil: ${t.handover}`,
    total != null ? `• Total biaya: *${rupiah(total)}*` : null,
    o.due_date ? `• Estimasi selesai: *${fmtDate(o.due_date)}*` : null,
    o.admin_note ? `Catatan: ${o.admin_note}` : null,
    `Cek status: ${baseUrl}/pesanan/${o.code}`,
  ].filter(Boolean);
  const custWa = waLink(o.phone, msgLines.join('\n'));

  return `
  <p><a href="/admin">← Semua pesanan</a></p>
  ${saved ? '<div class="alert ok">Tersimpan.</div>' : ''}
  <section class="card">
    <div class="row-between">
      <div><small class="muted">Kode</small><div class="code">${esc(o.code)}</div></div>
      ${statusBadge(o.status)}
    </div>
    <dl class="kv">
      <dt>Nama</dt><dd>${esc(o.name)}</dd>
      <dt>WhatsApp</dt><dd>${esc(o.phone)}</dd>
      <dt>Masuk</dt><dd>${esc(fmtDateTime(o.created_at))} WIB</dd>
      ${o.address ? `<dt>Alamat</dt><dd>${esc(o.address)}</dd>` : ''}
      ${o.notes ? `<dt>Catatan customer</dt><dd>${esc(o.notes)}</dd>` : ''}
    </dl>
    <div class="photos-big">
      ${[['photo_top', 'Atas'], ['photo_left', 'Kiri'], ['photo_right', 'Kanan']]
        .map(([p, l]) => `<a href="/foto/${esc(o[p])}" target="_blank"><img src="/foto/${esc(o[p])}" alt="${l}"><span>${l}</span></a>`)
        .join('')}
    </div>
  </section>

  <form class="card" method="post" action="/admin/pesanan/${o.id}" id="priceForm" data-prices='${esc(JSON.stringify(priceTable()))}'>
    <h2>Cek pesanan</h2>
    <p class="muted small">Pilihan customer sudah terisi. Ubah jika kondisi asli sepatu berbeda, total ikut berubah.</p>
    <div class="grid2">
      <label class="field">Jenis cucian ${sel('category', Object.entries(categories).map(([k, c]) => [k, `${c.label} (${rupiah(c.price)})`]), o.category)}</label>
      <label class="field">Bahan ${sel('material', Object.entries(materials).map(([k, m]) => [k, `${m.label} (${plus(m.add).replace('Gratis', 'normal')})`]), o.material, true)}</label>
      <label class="field">Tingkat kotor ${sel('dirt_level', Object.entries(dirtLevels).map(([k, d]) => [k, `${d.label} – ${d.title} (${plus(d.add).replace('Gratis', 'normal')})`]), o.dirt_level)}</label>
      <label class="field">Pengerjaan ${sel('service', Object.entries(services).map(([k, s]) => [k, `${s.label} ${s.daysText} (${plus(s.price)})`]), o.service)}</label>
      <label class="field">Antar / ambil ${sel('handover', Object.entries(handovers).map(([k, h]) => [k, `${h.label} (${plus(h.price)})`]), o.handover || 'jam')}</label>
      <label class="field">Kerusakan ${sel('damage_level', damageLevels.map((d) => [d, d]), o.damage_level, true)}</label>
      <label class="field">Penyesuaian harga (Rp)
        <input name="extra_price" type="number" step="1000" value="${o.extra_price ?? ''}" placeholder="0">
        <small class="muted">Isi minus untuk diskon, contoh -5000.</small>
      </label>
      <label class="field">Alamat
        <input name="address" value="${esc(o.address || '')}" maxlength="300">
      </label>
    </div>
    <div class="estimate">Total: <b id="totalOut">${total != null ? rupiah(total) : '—'}</b></div>
    <div class="grid2">
      <label class="field">Estimasi selesai
        <input name="due_date" type="date" value="${esc(o.due_date || '')}">
        <small class="muted">Kosongkan → otomatis diisi saat status “Sedang dikerjakan”.</small>
      </label>
      <label class="field">Status ${sel('status', Object.entries(statuses), o.status)}</label>
    </div>
    <label class="field">Catatan untuk customer
      <textarea name="admin_note" rows="2" maxlength="500">${esc(o.admin_note || '')}</textarea>
    </label>
    <button class="btn" type="submit">Simpan</button>
  </form>

  <section class="card">
    <h2>Kirim ke customer</h2>
    <p class="muted small">Simpan dulu, lalu tekan tombol ini. Pesan WhatsApp berisi rincian, total, dan estimasi selesai akan terisi otomatis.</p>
    <pre class="msg">${esc(msgLines.join('\n'))}</pre>
    ${custWa ? `<a class="btn wa" href="${esc(custWa)}" target="_blank">Kirim via WhatsApp ke ${esc(o.phone)}</a>` : '<p>Nomor tidak valid.</p>'}
  </section>`;
}

function simplePage(title, text) {
  return layout(title, `<section class="card center"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Kembali</a></p></section>`);
}

module.exports = { layout, orderForm, orderStatusPage, adminList, adminDetail, simplePage };
