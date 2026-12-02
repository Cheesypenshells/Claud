const { business, materials, services, damageLevels, dirtLevels, statuses } = require('./config');
const { esc, rupiah, priceRange, estimate, finalTotal, waLink, fmtDate, fmtDateTime } = require('./helpers');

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

// ---------- Halaman customer ----------

function priceList() {
  const mRows = Object.values(materials)
    .map((m) => `<li><span>${m.icon || ''} ${esc(m.label)}</span><b>${esc(priceRange(m.min, m.max))}</b></li>`)
    .join('');
  const sRows = Object.values(services)
    .map((s) => `<li><span>${s.icon || ''} ${esc(s.label)} <small>· ${esc(s.desc || `maks. ${s.days} hari`)}</small></span><b>+${rupiah(s.price)}</b></li>`)
    .join('');
  return `
  <section class="card prices" id="harga">
    <h2 class="sec">Daftar harga</h2>
    <h3>Cuci per pasang, sesuai bahan</h3>
    <ul class="plist">${mRows}</ul>
    <h3>Biaya waktu pengerjaan</h3>
    <ul class="plist">${sRows}</ul>
    <p class="note">💡 Harga final kami kirim lewat WhatsApp setelah cek foto (bahan, tingkat kotoran, dan kerusakan). Kamu bisa setuju dulu sebelum sepatu dikerjakan.</p>
  </section>`;
}

const SHOE_SIDE = `<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M5 29c0-5 3-9 9-11l9-8c2-2 5-1.5 6 1l2 5c7 1.5 15 3.5 21 7 4 2 4 7 0 7H7c-1 0-2-.5-2-1z" fill="currentColor" opacity=".9"/><path d="M5 33h52" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
const SHOE_TOP = `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M20 4c9 0 13 9 12 20-.5 6-2 9-2 14 0 9 1 15-10 22C9 53 10 47 10 38c0-5-1.5-8-2-14C7 13 11 4 20 4z" fill="currentColor" opacity=".9"/><path d="M15 22h10M15 27h10M15 32h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

function orderForm({ values = {}, errors = [] } = {}) {
  const v = (k) => esc(values[k]);
  const mOpts = Object.entries(materials)
    .map(([k, m]) => `
      <label class="opt">
        <input type="radio" name="material" value="${k}" ${values.material === k ? 'checked' : ''} required>
        <span class="opt-ico" aria-hidden="true">${m.icon || ''}</span>
        <span class="opt-txt"><b>${esc(m.label)}</b><small>${esc(m.desc || '')}</small></span>
        <span class="opt-price">${m.min == null ? 'Dicek<br>dulu' : esc(priceRange(m.min, m.max)).replace(' – ', ' –<br>')}</span>
      </label>`)
    .join('');
  const sOpts = Object.entries(services)
    .map(([k, s]) => `
      <label class="opt">
        <input type="radio" name="service" value="${k}" ${(values.service || 'reguler') === k ? 'checked' : ''} required>
        <span class="opt-ico" aria-hidden="true">${s.icon || ''}</span>
        <span class="opt-txt"><b>${esc(s.label)}</b><small>${esc(s.desc || `maks. ${s.days} hari`)}</small></span>
        <span class="opt-price">+${rupiah(s.price)}</span>
      </label>`)
    .join('');
  const photo = (name, label, icon) => `
      <label class="photo" data-photo>
        <input type="file" name="${name}" accept="image/*" required>
        <span class="ph-img" aria-hidden="true"></span>
        <span class="ph-ico">${icon}</span>
        <span class="ph-cam">📷 Ketuk untuk foto</span>
        <span class="ph-ok" aria-hidden="true">✓</span>
        <span class="ph-label">${label}</span>
      </label>`;

  const estData = JSON.stringify(
    Object.fromEntries(
      Object.keys(materials).flatMap((m) => Object.keys(services).map((s) => [`${m}|${s}`, estimate(m, s).text]))
    )
  );

  return `
  <section class="hero">
    <div class="bubbles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <h1>Sepatu kotor?<br>Biar <span>${esc(business.name)}</span> yang bersihkan ✨</h1>
    <p>Pesan dari HP dalam 2 menit. Cukup kirim foto, kami kabari harganya lewat WhatsApp.</p>
    <ol class="how">
      <li><b>1</b><span>Isi data & foto sepatu</span></li>
      <li><b>2</b><span>Kami kirim harga via WhatsApp</span></li>
      <li><b>3</b><span>Sepatu bersih, siap dipakai</span></li>
    </ol>
    <a class="link-harga" href="#harga">Lihat daftar harga ↓</a>
  </section>

  ${errors.length ? `<div class="alert" role="alert"><b>Ada yang perlu dilengkapi:</b>${errors.map((e) => `<p>• ${esc(e)}</p>`).join('')}</div>` : ''}

  <form method="post" action="/pesan" enctype="multipart/form-data" id="orderForm" novalidate>
    <section class="card step">
      <h2><b class="num">1</b> Data kamu</h2>
      <label class="field" data-err="Nama belum diisi">Nama
        <input name="name" value="${v('name')}" required maxlength="80" autocomplete="name" placeholder="Nama lengkap">
      </label>
      <label class="field" data-err="Nomor WhatsApp belum benar, contoh: 0812 3456 7890">Nomor WhatsApp
        <input name="phone" type="tel" value="${v('phone')}" required inputmode="tel" placeholder="Contoh: 0812 3456 7890" maxlength="20" autocomplete="tel">
        <small>Harga & info pesanan akan dikirim ke nomor ini.</small>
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

    <section class="card step">
      <h2><b class="num">3</b> Bahan sepatu</h2>
      <div class="opts" data-group="material">${mOpts}</div>
      <p class="field-err" id="materialErr" hidden>Pilih bahan sepatu dulu ya.</p>
    </section>

    <section class="card step">
      <h2><b class="num">4</b> Mau selesai kapan?</h2>
      <div class="opts">${sOpts}</div>
      <label class="field notes">Catatan <span class="opt-label">(tidak wajib)</span>
        <textarea name="notes" rows="2" maxlength="500" placeholder="Contoh: ada noda tinta di sisi kanan">${v('notes')}</textarea>
      </label>
    </section>

    <div class="submit-bar">
      <div class="estimate" id="estimate" data-est='${esc(estData)}'>
        <small>Perkiraan biaya</small>
        <b>Pilih bahan dulu</b>
      </div>
      <button class="btn" type="submit">Kirim pesanan</button>
    </div>
    <p class="muted small center" id="uploadStatus" hidden>⏳ Mengirim foto… jangan tutup halaman ini.</p>
  </form>

  ${priceList()}`;
}

function orderStatusPage(o, { justCreated = false, baseUrl = '' } = {}) {
  const m = materials[o.material];
  const s = services[o.service];
  const total = finalTotal(o);
  const est = estimate(o.material, o.service);
  // Pesan lengkap yang dikirim customer ke WhatsApp admin
  const waMsg = [
    `Halo ${business.name}, saya mau order cuci sepatu.`,
    `Kode pesanan: *${o.code}*`,
    `Nama: ${o.name}`,
    `No. WA: ${o.phone}`,
    `Bahan: ${m ? m.label : o.material}`,
    `Layanan: ${s ? `${s.label} (maks. ${s.days} hari)` : o.service}`,
    est ? `Perkiraan biaya: ${est.text}` : null,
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
      <dt>Bahan</dt><dd>${esc(m ? m.label : o.material)}</dd>
      <dt>Layanan</dt><dd>${esc(s ? `${s.label} (maks. ${s.days} hari)` : o.service)}</dd>
      ${total != null
        ? `<dt>Total biaya</dt><dd><b>${rupiah(total)}</b></dd>`
        : `<dt>Perkiraan biaya</dt><dd>${esc(est ? est.text : '-')}<br><small class="muted">Menunggu pengecekan</small></dd>`}
      ${o.due_date ? `<dt>Estimasi selesai</dt><dd><b>${esc(fmtDate(o.due_date))}</b></dd>` : ''}
      ${o.admin_note ? `<dt>Catatan</dt><dd>${esc(o.admin_note)}</dd>` : ''}
      <dt>Dikirim</dt><dd>${esc(fmtDateTime(o.created_at))} WIB</dd>
    </dl>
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
        const total = finalTotal(o);
        const s = services[o.service];
        return `
        <a class="ocard" href="/admin/pesanan/${o.id}">
          <img src="/foto/${esc(o.photo_top)}" alt="" loading="lazy">
          <div class="ocard-body">
            <div class="row-between"><b>${esc(o.name)}</b>${statusBadge(o.status)}</div>
            <div class="small">${esc(o.code)} · ${esc(fmtDateTime(o.created_at))}</div>
            <div class="small">${esc(materials[o.material]?.label || o.material)} · <span class="svc-${esc(o.service)}">${esc(s ? s.label : o.service)}</span></div>
            <div class="small">${total != null ? `<b>${rupiah(total)}</b>` : '<i>Belum diberi harga</i>'}${o.due_date ? ` · selesai ${esc(fmtDate(o.due_date))}` : ''}</div>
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
  const s = services[o.service];
  const total = finalTotal(o);
  const sel = (name, list, cur, blank = true) =>
    `<select name="${name}">${blank ? '<option value="">—</option>' : ''}${list
      .map(([val, label]) => `<option value="${esc(val)}" ${cur === val ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;

  const msgLines = [
    `Halo ${o.name}, terima kasih sudah order di ${business.name}.`,
    `Pesanan *${o.code}* sudah kami cek:`,
    `• Bahan: ${materials[o.material]?.label || o.material}`,
    o.dirt_level ? `• Tingkat kotoran: ${o.dirt_level}` : null,
    o.damage_level ? `• Kerusakan: ${o.damage_level}` : null,
    `• Layanan: ${s ? `${s.label} (maks. ${s.days} hari)` : o.service}`,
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
      <dt>Pilihan customer</dt><dd>${esc(materials[o.material]?.label || o.material)} · ${esc(s ? s.label : o.service)}</dd>
      ${o.notes ? `<dt>Catatan customer</dt><dd>${esc(o.notes)}</dd>` : ''}
    </dl>
    <div class="photos-big">
      ${[['photo_top', 'Atas'], ['photo_left', 'Kiri'], ['photo_right', 'Kanan']]
        .map(([p, l]) => `<a href="/foto/${esc(o[p])}" target="_blank"><img src="/foto/${esc(o[p])}" alt="${l}"><span>${l}</span></a>`)
        .join('')}
    </div>
  </section>

  <form class="card" method="post" action="/admin/pesanan/${o.id}" id="priceForm"
        data-service-prices='${esc(JSON.stringify(Object.fromEntries(Object.entries(services).map(([k, v]) => [k, v.price]))))}'
        data-service-days='${esc(JSON.stringify(Object.fromEntries(Object.entries(services).map(([k, v]) => [k, v.days]))))}'>
    <h2>Cek & beri harga</h2>
    <div class="grid2">
      <label class="field">Bahan ${sel('material', Object.entries(materials).map(([k, m]) => [k, `${m.label} (${priceRange(m.min, m.max)})`]), o.material, false)}</label>
      <label class="field">Layanan ${sel('service', Object.entries(services).map(([k, v]) => [k, `${v.label} ${v.days} hari (+${rupiah(v.price)})`]), o.service, false)}</label>
      <label class="field">Tingkat kotoran ${sel('dirt_level', dirtLevels.map((d) => [d, d]), o.dirt_level)}</label>
      <label class="field">Kerusakan ${sel('damage_level', damageLevels.map((d) => [d, d]), o.damage_level)}</label>
      <label class="field">Harga pembersihan (bahan)
        <input name="material_price" type="number" min="0" step="1000" value="${o.material_price ?? ''}" placeholder="mis. 150000">
      </label>
      <label class="field">Biaya tambahan (kotoran/kerusakan)
        <input name="extra_price" type="number" min="0" step="1000" value="${o.extra_price ?? ''}" placeholder="0">
      </label>
    </div>
    <div class="estimate">Total: <b id="totalOut">${total != null ? rupiah(total) : '—'}</b> <small>(bahan + tambahan + layanan)</small></div>
    <div class="grid2">
      <label class="field">Estimasi selesai
        <input name="due_date" type="date" value="${esc(o.due_date || '')}">
        <small class="muted">Kosongkan → otomatis diisi saat status “Sedang dikerjakan”.</small>
      </label>
      <label class="field">Status ${sel('status', Object.entries(statuses), o.status, false)}</label>
    </div>
    <label class="field">Catatan untuk customer
      <textarea name="admin_note" rows="2" maxlength="500">${esc(o.admin_note || '')}</textarea>
    </label>
    <button class="btn" type="submit">Simpan</button>
  </form>

  <section class="card">
    <h2>Kirim ke customer</h2>
    <p class="muted small">Simpan dulu, lalu tekan tombol ini. Pesan WhatsApp berisi harga & estimasi waktu akan terisi otomatis.</p>
    <pre class="msg">${esc(msgLines.join('\n'))}</pre>
    ${custWa ? `<a class="btn wa" href="${esc(custWa)}" target="_blank">Kirim via WhatsApp ke ${esc(o.phone)}</a>` : '<p>Nomor tidak valid.</p>'}
  </section>`;
}

function simplePage(title, text) {
  return layout(title, `<section class="card center"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Kembali</a></p></section>`);
}

module.exports = { layout, orderForm, orderStatusPage, adminList, adminDetail, simplePage };
