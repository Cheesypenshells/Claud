const { business, materials, services, damageLevels, dirtLevels, statuses } = require('./config');
const { esc, rupiah, priceRange, estimate, finalTotal, waLink, fmtDate, fmtDateTime } = require('./helpers');

function layout(title, body, { admin = false } = {}) {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(business.name)}</title>
<link rel="stylesheet" href="/static/style.css">
</head>
<body${admin ? ' class="admin"' : ''}>
<header class="top">
  <a class="brand" href="${admin ? '/admin' : '/'}">${esc(business.name)}${admin ? ' <span class="tag">Admin</span>' : ''}</a>
  ${business.instagram && !admin ? `<a class="ig" href="https://instagram.com/${esc(business.instagram.replace(/^@/, ''))}">@${esc(business.instagram.replace(/^@/, ''))}</a>` : ''}
</header>
<main>${body}</main>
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
    .map((m) => `<li><span>${esc(m.label)}</span><b>${esc(priceRange(m.min, m.max))}</b></li>`)
    .join('');
  const sRows = Object.values(services)
    .map((s) => `<li><span>${esc(s.label)} <small>maks. ${s.days} hari</small></span><b>+ ${rupiah(s.price)}</b></li>`)
    .join('');
  return `
  <section class="card prices">
    <h2>Daftar harga</h2>
    <h3>Pembersihan per pasang (berdasarkan bahan)</h3>
    <ul class="plist">${mRows}</ul>
    <h3>Waktu pengerjaan</h3>
    <ul class="plist">${sRows}</ul>
    <p class="muted">Harga final ditentukan setelah kami cek foto: bahan, tingkat kotoran, dan kerusakan.</p>
  </section>`;
}

function orderForm({ values = {}, errors = [] } = {}) {
  const v = (k) => esc(values[k]);
  const mOpts = Object.entries(materials)
    .map(([k, m]) => `
      <label class="opt">
        <input type="radio" name="material" value="${k}" ${values.material === k ? 'checked' : ''} required>
        <span><b>${esc(m.label)}</b><small>${esc(priceRange(m.min, m.max))}</small></span>
      </label>`)
    .join('');
  const sOpts = Object.entries(services)
    .map(([k, s]) => `
      <label class="opt">
        <input type="radio" name="service" value="${k}" ${(values.service || 'reguler') === k ? 'checked' : ''} required>
        <span><b>${esc(s.label)} – maks. ${s.days} hari</b><small>+ ${rupiah(s.price)}</small></span>
      </label>`)
    .join('');
  const photo = (name, label, hint) => `
      <label class="photo" data-photo>
        <input type="file" name="${name}" accept="image/*" required>
        <span class="ph-img" aria-hidden="true"></span>
        <span class="ph-label"><b>${label}</b><small>${hint}</small></span>
      </label>`;

  const estData = JSON.stringify(
    Object.fromEntries(
      Object.keys(materials).flatMap((m) => Object.keys(services).map((s) => [`${m}|${s}`, estimate(m, s).text]))
    )
  );

  return `
  <section class="hero">
    <h1>Pesan cuci sepatu</h1>
    <p>${esc(business.tagline)}. Kirim 3 foto sepatumu, kami cek dan kirim harga lewat WhatsApp.</p>
  </section>

  ${errors.length ? `<div class="alert">${errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : ''}

  <form class="card" method="post" action="/pesan" enctype="multipart/form-data" id="orderForm">
    <h2>1. Data kamu</h2>
    <label class="field">Nama
      <input name="name" value="${v('name')}" required maxlength="80" autocomplete="name">
    </label>
    <label class="field">Nomor WhatsApp
      <input name="phone" value="${v('phone')}" required inputmode="tel" placeholder="08xxxxxxxxxx" maxlength="20" autocomplete="tel">
    </label>

    <h2>2. Foto sepatu</h2>
    <p class="muted">Foto apa adanya, kondisi sekarang (belum dibersihkan). Pastikan terang dan jelas.</p>
    <div class="photos">
      ${photo('photo_top', 'Atas', 'Tampak dari atas')}
      ${photo('photo_left', 'Kiri', 'Sisi kiri')}
      ${photo('photo_right', 'Kanan', 'Sisi kanan')}
    </div>

    <h2>3. Bahan sepatu</h2>
    <div class="opts">${mOpts}</div>

    <h2>4. Waktu pengerjaan</h2>
    <div class="opts">${sOpts}</div>

    <label class="field">Catatan (opsional)
      <textarea name="notes" rows="3" maxlength="500" placeholder="Contoh: ada noda tinta di sisi kanan">${v('notes')}</textarea>
    </label>

    <div class="estimate" id="estimate" data-est='${esc(estData)}' hidden>
      Perkiraan biaya: <b></b>
      <small>Harga final dikirim setelah sepatu dicek.</small>
    </div>

    <button class="btn" type="submit">Kirim pesanan</button>
    <p class="muted small" id="uploadStatus" hidden>Mengirim foto… mohon tunggu.</p>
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
    <h1>Pesanan tercatat!</h1>
    <p>${adminWa ? '<b>Langkah terakhir:</b> tekan tombol hijau di bawah untuk mengirim pesanan ke WhatsApp admin.' : 'Simpan kode pesananmu. Kami akan menghubungi kamu lewat WhatsApp.'}</p>
  </section>
  ${adminWa ? `<a class="btn wa big" href="${esc(adminWa)}">Kirim pesanan ke WhatsApp admin</a>` : ''}` : ''}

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
