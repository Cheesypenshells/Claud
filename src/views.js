const { business, categories, materials, dirtLevels, services, handover, damageLevels, statuses } = require('./config');
const {
  esc, rupiah, calcItem, finalTotal, priceTable, waLink, fmtDate, fmtDateTime, fmtShortDate, fmtPickup, nowWIB, daysFromToday, isAfterHours,
} = require('./helpers');

const LOGO = `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#2b8fd6"/><path d="M8 25c0-3 2-5 5-6l5-5c1-1 3-1 3.5.5l1 3c4 1 8 2 10 4 1.5 1 1.5 3.5 0 3.5H9c-.6 0-1-.4-1-1z" fill="#fff"/><circle cx="29" cy="11" r="3" fill="#bfe4ff"/><circle cx="33.5" cy="16" r="1.8" fill="#bfe4ff"/></svg>`;
const SHOE_SIDE = `<svg viewBox="0 0 64 40" aria-hidden="true"><path d="M5 29c0-5 3-9 9-11l9-8c2-2 5-1.5 6 1l2 5c7 1.5 15 3.5 21 7 4 2 4 7 0 7H7c-1 0-2-.5-2-1z" fill="currentColor" opacity=".9"/><path d="M5 33h52" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
const SHOE_TOP = `<svg viewBox="0 0 40 64" aria-hidden="true"><path d="M20 4c9 0 13 9 12 20-.5 6-2 9-2 14 0 9 1 15-10 22C9 53 10 47 10 38c0-5-1.5-8-2-14C7 13 11 4 20 4z" fill="currentColor" opacity=".9"/><path d="M15 22h10M15 27h10M15 32h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;

const SHOE_FRONT = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M11 38c0-12 4-26 13-26s13 14 13 26z" fill="currentColor" opacity=".9"/><path d="M19 22h10M19 27h10" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M9 40h30" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;

function photoBox(name, label, icon, existing) {
  return `
        <label class="photo${existing ? ' has' : ''}" data-photo>
          <input type="file" name="${name}" accept="image/*">
          <span class="ph-img" aria-hidden="true"${existing ? ` style="background-image:url('/foto/${esc(existing)}')"` : ''}></span>
          <span class="ph-ico">${icon}</span>
          <span class="ph-cam">📷 Ketuk untuk foto</span>
          <span class="ph-ok" aria-hidden="true">✓</span>
          <span class="ph-label">${label}</span>
        </label>`;
}

// Foto sebelum & sesudah satu sepatu
function beforeAfter(it) {
  const pics = (list) => list.filter(([f]) => it[f]).map(([f, l]) => `<a href="/foto/${esc(it[f])}" target="_blank"><img src="/foto/${esc(it[f])}" alt="${l}" loading="lazy"><span>${l}</span></a>`).join('');
  const after = it.after_left || it.after_right || it.after_front;
  return `
    <div class="ba">
      ${after ? `<div class="ba-row after"><div class="ba-label">✨ Sesudah</div><div class="ba-pics">${pics([['after_left', 'Kiri'], ['after_right', 'Kanan'], ['after_front', 'Depan']])}</div></div>` : ''}
      <div class="ba-row"><div class="ba-label">Sebelum</div><div class="ba-pics">${pics([['photo_top', 'Atas'], ['photo_left', 'Kiri'], ['photo_right', 'Kanan']])}</div></div>
    </div>`;
}

function layout(title, body, { admin = false, nav = '' } = {}) {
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
<link rel="icon" href="/static/icons/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/icons/${admin ? 'admin' : 'app'}-192.png">
<link rel="manifest" href="/static/${admin ? 'manifest-admin' : 'manifest'}.webmanifest">
</head>
<body${admin ? ' class="admin"' : ''}>
<header class="top">
  <a class="brand" href="${admin ? '/admin' : '/'}">${LOGO}<span>${esc(business.name)}</span>${admin ? ' <span class="tag">Admin</span>' : ''}</a>
  ${ig && !admin ? `<a class="ig" href="https://instagram.com/${esc(ig)}">@${esc(ig)}</a>` : ''}
</header>
${admin ? `<nav class="anav"><a href="/admin" class="${nav === 'jadwal' ? 'on' : ''}">📅 Jadwal</a><a href="/admin/pesanan" class="${nav === 'pesanan' ? 'on' : ''}">📋 Semua pesanan</a></nav>` : ''}
<main>${body}</main>
${admin ? '' : `<footer class="foot">© ${new Date().getFullYear()} ${esc(business.name)} · ${esc(business.tagline)}</footer>`}
<script src="/static/app.js" defer></script>
</body>
</html>`;
}

function statusBadge(s) {
  return `<span class="badge st-${esc(s)}">${esc(statuses[s] || s)}</span>`;
}

const plus = (n) => (n ? `+${rupiah(n)}` : 'Harga normal');
const money = (v) => (v < 0 ? '−' + rupiah(-v) : rupiah(v));

function describeItem(it) {
  const c = categories[it.category];
  const m = materials[it.material];
  const d = dirtLevels[it.dirt_level];
  const s = services[it.service];
  return {
    category: c ? c.label : it.category || '-',
    material: !c || c.needsMaterial === false ? null : m ? m.label : null,
    dirt: d ? `${d.label} – ${d.title}` : '-',
    dirtShort: d ? d.label : '-',
    service: s ? `${s.label} (${s.daysText})` : it.service || '-',
  };
}
function itemTitle(it) {
  const t = describeItem(it);
  return `${t.category}${t.material ? ` · ${t.material}` : ''}`;
}

// Rincian biaya seluruh pesanan
function bill(o, items) {
  const rows = items.map((it, i) => {
    const p = calcItem(it);
    return `<li><span>Sepatu ${i + 1}: ${esc(itemTitle(it))}<small>${esc(p ? p.lines.slice(1).map((l) => l[0]).join(', ') || 'Harga normal' : '')}</small></span><span>${rupiah(it.price ?? (p ? p.total : 0))}</span></li>`;
  });
  if (o.fee) rows.push(`<li><span>Serah terima di luar jam operasional</span><span>${rupiah(o.fee)}</span></li>`);
  if (o.extra_price) rows.push(`<li><span>${o.extra_price > 0 ? 'Penyesuaian dari admin' : 'Potongan dari admin'}</span><span>${money(o.extra_price)}</span></li>`);
  const total = finalTotal(o);
  return `<ul class="bill">${rows.join('')}<li class="bill-total"><span>Total</span><span>${total != null ? rupiah(total) : '-'}</span></li></ul>`;
}

// ---------- Halaman customer ----------

function priceList() {
  const row = (l, v, small = '') => `<li><span>${l}${small ? ` <small>· ${esc(small)}</small>` : ''}</span><b>${v}</b></li>`;
  return `
  <section class="card prices" id="harga">
    <h2 class="sec">Daftar harga</h2>
    <h3>Jenis cucian per sepatu (kotor standar)</h3>
    <ul class="plist">${Object.values(categories).map((c) => row(`${c.icon} ${esc(c.label)}`, rupiah(c.price))).join('')}</ul>
    <h3>Tambahan bahan</h3>
    <ul class="plist">${Object.values(materials).map((m) => row(esc(m.label), plus(m.add))).join('')}</ul>
    <h3>Tambahan tingkat kotor</h3>
    <ul class="plist">${Object.values(dirtLevels).map((d) => row(`${esc(d.label)} – ${esc(d.title)}`, plus(d.add))).join('')}</ul>
    <h3>Kecepatan & jam serah terima</h3>
    <ul class="plist">
      ${Object.values(services).map((s) => row(`${s.icon} ${esc(s.label)}`, plus(s.price), `${s.daysText}, per sepatu`)).join('')}
      ${row('🌙 Di luar jam operasional', plus(handover.afterHoursFee), `sekali per pesanan, jemput maks. ${business.maxDistanceKm} km`)}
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
        ${price != null ? `<span class="opt-price">${price}</span>` : ''}
      </label>`;
}

// Satu blok sepatu di form. `i` = indeks (atau '__i__' untuk template)
function itemBlock(i) {
  const n = (f) => `items[${i}][${f}]`;
  const photo = (field, label, icon) => `
        <label class="photo" data-photo>
          <input type="file" name="${field}_${i}" accept="image/*">
          <span class="ph-img" aria-hidden="true"></span>
          <span class="ph-ico">${icon}</span>
          <span class="ph-cam">📷 Ketuk untuk foto</span>
          <span class="ph-ok" aria-hidden="true">✓</span>
          <span class="ph-label">${label}</span>
        </label>`;
  return `
    <section class="card step item" data-item="${i}">
      <div class="item-head">
        <h2><b class="num">👟</b> <span class="item-title">Sepatu 1</span></h2>
        <button type="button" class="item-remove" data-remove>Hapus</button>
      </div>

      <h3>Foto sepatu</h3>
      <p class="hint">Foto 3 sisi <b>apa adanya</b> (sebelum dibersihkan), di tempat yang terang.</p>
      <div class="photos">
        ${photo('photo_top', 'Atas', SHOE_TOP)}
        ${photo('photo_left', 'Kiri', SHOE_SIDE)}
        ${photo('photo_right', 'Kanan', `<span class="flip">${SHOE_SIDE}</span>`)}
      </div>
      <p class="field-err" data-err-for="photos" hidden>Lengkapi ketiga foto dulu ya (atas, kiri, kanan).</p>

      <h3>Jenis cucian</h3>
      <div class="opts">${Object.entries(categories).map(([k, c]) => opt(n('category'), k, false, c.icon, c.label, c.desc, rupiah(c.price))).join('')}</div>
      <p class="field-err" data-err-for="category" hidden>Pilih jenis cucian dulu ya.</p>

      <div data-material-block>
        <h3>Bahan sepatu</h3>
        <div class="chips">${Object.entries(materials).map(([k, m]) => `
          <label class="chip">
            <input type="radio" name="${n('material')}" value="${k}">
            <span><b>${esc(m.label)}</b><small>${plus(m.add)}</small></span>
          </label>`).join('')}
        </div>
        <p class="field-err" data-err-for="material" hidden>Pilih bahan sepatu dulu ya.</p>
      </div>

      <h3>Seberapa kotor?</h3>
      <p class="hint">Bandingkan dengan foto contoh, pilih yang paling mirip.</p>
      <div class="dirts">${Object.entries(dirtLevels).map(([k, d]) => `
        <label class="dirt">
          <input type="radio" name="${n('dirt_level')}" value="${k}">
          <img src="${esc(d.image)}" alt="Contoh sepatu ${esc(d.title.toLowerCase())}" loading="lazy">
          <span class="dirt-txt"><b>${esc(d.label)}</b><span>${esc(d.title)}</span><small>${esc(d.desc)}</small><em>${plus(d.add)}</em></span>
        </label>`).join('')}
      </div>
      <p class="field-err" data-err-for="dirt_level" hidden>Pilih tingkat kotor dulu ya.</p>

      <h3>Mau selesai kapan?</h3>
      <div class="opts two">${Object.entries(services).map(([k, s]) => opt(n('service'), k, k === 'reguler', s.icon, s.label, s.daysText, plus(s.price))).join('')}</div>

      <label class="field notes">Catatan sepatu ini <span class="opt-label">(tidak wajib)</span>
        <input name="${n('notes')}" maxlength="300" placeholder="Contoh: ada noda tinta di sisi kanan">
      </label>
      <div class="item-sub">Subtotal sepatu ini: <b data-subtotal>–</b></div>
    </section>`;
}

function orderForm({ values = {}, errors = [] } = {}) {
  const v = (k) => esc(values[k]);
  const today = nowWIB().date;
  const method = values.method || 'antar';
  return `
  <section class="hero">
    <div class="bubbles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <h1>Sepatu kotor?<br>Biar <span>${esc(business.name)}</span> yang bersihkan ✨</h1>
    <p>Pesan dari HP dalam 2 menit. Bisa sekaligus beberapa sepatu, harga langsung kelihatan.</p>
    <ol class="how">
      <li><b>1</b><span>Isi data & foto sepatu</span></li>
      <li><b>2</b><span>Pilih jadwal antar atau jemput</span></li>
      <li><b>3</b><span>Kirim ke WhatsApp kami</span></li>
    </ol>
    <a class="link-harga" href="#harga">Lihat daftar harga ↓</a>
  </section>

  ${errors.length ? `<div class="alert" role="alert"><b>Ada yang perlu dilengkapi:</b>${errors.map((e) => `<p>• ${esc(e)}</p>`).join('')}</div>` : ''}

  <form method="post" action="/pesan" enctype="multipart/form-data" id="orderForm" novalidate
        data-prices='${esc(JSON.stringify(priceTable()))}' data-max-items="10">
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

    <div class="step-label"><b class="num">2</b> Sepatu yang mau dicuci</div>
    <div id="items">${itemBlock(0)}</div>
    <template id="itemTpl">${itemBlock('__i__')}</template>
    <button type="button" class="btn ghost" id="addItem">＋ Tambah sepatu lain</button>

    <section class="card step" id="handoverStep">
      <h2><b class="num">3</b> Antar atau jemput?</h2>
      <div class="opts two">${Object.entries(handover.methods).map(([k, m]) => opt('method', k, method === k, m.icon, m.label, m.desc, null)).join('')}</div>
      <div class="grid2 tight">
        <label class="field" data-err="Pilih tanggal">Tanggal
          <input type="date" name="pickup_date" min="${today}" value="${v('pickup_date')}">
        </label>
        <label class="field" data-err="Pilih jam">Jam
          <select name="pickup_time">
            <option value="">Pilih jam</option>
            ${handover.slots.map((t) => `<option value="${t}" ${values.pickup_time === t ? 'selected' : ''}>${t.replace(':', '.')}${isAfterHours(t) ? ' (luar jam, +' + rupiah(handover.afterHoursFee) + ')' : ''}</option>`).join('')}
          </select>
        </label>
      </div>
      <p class="note small" id="afterHoursNote" hidden>🌙 Jam ini di luar jam operasional (${esc(business.hours)}), ada biaya tambahan ${rupiah(handover.afterHoursFee)}.</p>
      <label class="field" id="addressField" data-err="Isi alamat penjemputan">Alamat penjemputan
        <textarea name="address" rows="2" maxlength="300" placeholder="Nama jalan, nomor rumah, patokan">${v('address')}</textarea>
        <small>Maksimal ${business.maxDistanceKm} km dari lokasi ${esc(business.name)}.</small>
      </label>
    </section>

    <section class="card" id="billCard" hidden>
      <h2>Rincian biaya</h2>
      <ul class="bill" id="bill"></ul>
      <p class="muted small">Jika kondisi sepatu berbeda dari foto, admin akan mengabari sebelum dikerjakan.</p>
    </section>

    <div class="submit-bar">
      <div class="estimate" id="estimate">
        <small id="estLabel">Total biaya</small>
        <b>Pilih jenis cucian</b>
      </div>
      <button class="btn" type="submit">Kirim pesanan</button>
    </div>
    <p class="muted small center" id="uploadStatus" hidden>⏳ Mengirim foto… jangan tutup halaman ini.</p>
  </form>

  ${priceList()}`;
}

function adminWaMessage(o, items, baseUrl) {
  return [
    `Halo ${business.name}, saya mau order cuci sepatu.`,
    `Kode pesanan: *${o.code}*`,
    `Nama: ${o.name}`,
    `No. WA: ${o.phone}`,
    `${o.method === 'jemput' ? 'Dijemput' : 'Diantar sendiri'}: ${fmtPickup(o.pickup_at)}`,
    o.address ? `Alamat: ${o.address}` : null,
    '',
    ...items.flatMap((it, i) => {
      const t = describeItem(it);
      return [
        `*Sepatu ${i + 1}*: ${t.category}${t.material ? `, ${t.material}` : ''}`,
        `${t.dirt} · ${t.service} · ${rupiah(it.price || 0)}`,
        it.notes ? `Catatan: ${it.notes}` : null,
        `Foto: ${baseUrl}/foto/${it.photo_top} | ${baseUrl}/foto/${it.photo_left} | ${baseUrl}/foto/${it.photo_right}`,
        '',
      ].filter((x) => x != null);
    }),
    o.fee ? `Biaya luar jam operasional: ${rupiah(o.fee)}` : null,
    `Total: *${rupiah(finalTotal(o) || 0)}*`,
    '',
    `Detail (admin): ${baseUrl}/admin/pesanan/${o.id}`,
  ].filter((x) => x != null).join('\n');
}

function orderStatusPage(o, items, { justCreated = false, baseUrl = '' } = {}) {
  const adminWa = business.whatsapp ? waLink(business.whatsapp, adminWaMessage(o, items, baseUrl)) : null;
  return `
  ${justCreated ? `
  <section class="hero success">
    <div class="done-ico" aria-hidden="true">✓</div>
    <h1>Pesanan tercatat!</h1>
    <p>${adminWa ? '<b>Satu langkah lagi:</b> tekan tombol hijau di bawah, lalu tekan <b>Kirim</b> di WhatsApp supaya pesananmu langsung kami proses.' : 'Simpan kode pesananmu. Kami akan menghubungi kamu lewat WhatsApp.'}</p>
  </section>
  ${adminWa ? `<a class="btn wa big" href="${esc(adminWa)}">💬 Kirim pesanan ke WhatsApp</a>` : ''}` : ''}

  ${!justCreated && items.some((it) => it.after_front || it.after_left) ? `
  <section class="hero success">
    <div class="done-ico" aria-hidden="true">✨</div>
    <h1>${items.every((it) => it.done_at) ? 'Sepatumu sudah bersih!' : 'Sebagian sepatumu sudah bersih!'}</h1>
    <p>Lihat foto sebelum & sesudahnya di bawah.${o.status === 'selesai' ? ` Sepatu siap diambil di jam operasional ${esc(business.hours)}.` : ''}</p>
  </section>` : ''}

  <section class="card">
    <div class="row-between">
      <div><small class="muted">Kode pesanan</small><div class="code">${esc(o.code)}</div></div>
      ${statusBadge(o.status)}
    </div>
    <dl class="kv">
      <dt>Nama</dt><dd>${esc(o.name)}</dd>
      <dt>${o.method === 'jemput' ? 'Dijemput' : 'Diantar'}</dt><dd>${esc(fmtPickup(o.pickup_at))}${o.address ? `<br><small class="muted">${esc(o.address)}</small>` : ''}</dd>
      ${o.due_date ? `<dt>Estimasi selesai</dt><dd><b>${esc(fmtDate(o.due_date))}</b></dd>` : ''}
      ${o.admin_note ? `<dt>Catatan admin</dt><dd>${esc(o.admin_note)}</dd>` : ''}
      <dt>Dikirim</dt><dd>${esc(fmtDateTime(o.created_at))} WIB</dd>
    </dl>
    <div class="ilist">
      ${items.map((it, i) => {
        const t = describeItem(it);
        return `
        <div class="icard${it.after_front || it.after_left ? ' has-after' : ''}">
          <div class="row-between">
            <div><b>Sepatu ${i + 1}: ${esc(itemTitle(it))}</b>
            <div class="small muted">${esc(t.dirt)} · ${esc(t.service)}</div></div>
            ${it.done_at ? '<span class="badge st-selesai">✓ Bersih</span>' : ''}
          </div>
          ${beforeAfter(it)}
        </div>`;
      }).join('')}
    </div>
    ${bill(o, items)}
    ${adminWa && !justCreated ? `<a class="btn wa" href="${esc(adminWa)}">Chat admin via WhatsApp</a>` : ''}
    <p class="muted small">Simpan link halaman ini untuk cek status pesanan kapan saja.</p>
  </section>
  <p class="center"><a href="/">+ Buat pesanan baru</a></p>`;
}

// ---------- Halaman admin: Jadwal ----------

function dayTag(date, { overdueText = 'Terlambat' } = {}) {
  const d = daysFromToday(date);
  if (d == null) return '';
  if (d < 0) return `<span class="tag-day late">${overdueText} ${-d} hari</span>`;
  if (d === 0) return '<span class="tag-day today">Hari ini</span>';
  if (d === 1) return '<span class="tag-day soon">Besok</span>';
  return `<span class="tag-day">${d} hari lagi</span>`;
}

function postButton(action, label, cls = '') {
  return `<form method="post" action="${action}" class="inline"><button class="mini ${cls}">${label}</button></form>`;
}

function schedulePage({ pickups, queue, ready, itemsByOrder, baseUrl }) {
  const now = nowWIB();
  const pickupLate = pickups.filter((o) => o.pickup_at && o.pickup_at < now.stamp);
  const pickupToday = pickups.filter((o) => o.pickup_at && o.pickup_at.slice(0, 10) === now.date);
  const workLate = queue.filter((it) => it.due_date && it.due_date < now.date);
  const workToday = queue.filter((it) => it.due_date === now.date);

  const reminders = [
    ...pickupLate.map((o) => `🛑 ${o.method === 'jemput' ? 'Jemputan' : 'Sepatu dari'} <b>${esc(o.name)}</b> dijadwalkan ${esc(fmtPickup(o.pickup_at))}, belum ditandai diterima.`),
    ...workLate.map((it) => `🛑 Sepatu <b>${esc(it.name)}</b> (${esc(itemTitle(it))}) lewat tenggat ${esc(fmtShortDate(it.due_date))}.`),
    ...workToday.map((it) => `⏰ Sepatu <b>${esc(it.name)}</b> (${esc(itemTitle(it))}) harus selesai <b>hari ini</b>.`),
    ...pickupToday.filter((o) => !pickupLate.includes(o)).map((o) => `🛵 ${o.method === 'jemput' ? 'Jemput' : 'Terima'} sepatu <b>${esc(o.name)}</b> hari ini pukul ${esc(o.pickup_at.slice(11).replace(':', '.'))}.`),
  ];

  const tile = (n, label, cls = '') => `<div class="tile ${cls}"><b>${n}</b><span>${label}</span></div>`;

  const pickupRows = pickups.map((o) => {
    const its = itemsByOrder[o.id] || [];
    const wa = waLink(o.phone, `Halo ${o.name}, kami dari ${business.name} mengonfirmasi ${o.method === 'jemput' ? 'penjemputan' : 'penerimaan'} sepatu (pesanan ${o.code}) pada ${fmtPickup(o.pickup_at)}.`);
    return `
      <tr class="${o.pickup_at && o.pickup_at < now.stamp ? 'row-late' : ''}">
        <td data-label="Waktu"><div><b>${esc(o.pickup_at ? fmtShortDate(o.pickup_at) : '-')}</b> ${esc(o.pickup_at ? o.pickup_at.slice(11).replace(':', '.') : '')}<br>${dayTag(o.pickup_at)}</div></td>
        <td data-label="Customer"><div><a href="/admin/pesanan/${o.id}"><b>${esc(o.name)}</b></a><br><small>${esc(o.phone)}</small></div></td>
        <td data-label="Cara"><div>${o.method === 'jemput' ? '🛵 Jemput' : '🚶 Diantar'}${o.address ? `<br><small>${esc(o.address)}</small>` : ''}${o.fee ? '<br><small class="warn-text">Luar jam</small>' : ''}</div></td>
        <td data-label="Sepatu"><div>${its.length} pasang${its.some((i) => i.service === 'instan') ? '<br><span class="svc-instan">⚡ Ada instan</span>' : ''}</div></td>
        <td data-label="Aksi" class="actions"><div>${wa ? `<a class="mini wa" href="${esc(wa)}" target="_blank">WA</a>` : ''}${postButton(`/admin/pesanan/${o.id}/terima`, '✓ Sudah diterima', 'primary')}</div></td>
      </tr>`;
  }).join('');

  const queueRows = queue.map((it) => {
    const t = describeItem(it);
    return `
      <tr class="${it.due_date && it.due_date < now.date ? 'row-late' : it.due_date === now.date ? 'row-today' : ''}">
        <td data-label="Tenggat"><div><b>${esc(it.due_date ? fmtShortDate(it.due_date) : '-')}</b><br>${dayTag(it.due_date)}</div></td>
        <td data-label="Sepatu"><div><div class="qitem"><img src="/foto/${esc(it.photo_top)}" alt="" loading="lazy"><span><b>${esc(t.category)}</b><br><small>${esc([t.material, t.dirtShort].filter(Boolean).join(' · '))}</small>${it.notes ? `<br><small>📝 ${esc(it.notes)}</small>` : ''}</span></div></div></td>
        <td data-label="Customer"><div><a href="/admin/pesanan/${it.oid}">${esc(it.name)}</a><br><small>${esc(it.code)}</small></div></td>
        <td data-label="Kecepatan"><div>${it.service === 'instan' ? '<span class="svc-instan">⚡ Instan</span>' : 'Reguler'}</div></td>
        <td data-label="Aksi" class="actions"><div><a class="mini primary" href="/admin/sepatu/${it.id}/selesai">📷 Selesai + foto hasil</a></div></td>
      </tr>`;
  }).join('');

  const readyRows = ready.map((o) => {
    const its = itemsByOrder[o.id] || [];
    const wa = waLink(o.phone, `Halo ${o.name}, sepatu kamu (pesanan ${o.code}) sudah bersih dan siap diambil di ${business.name} 🎉\nLihat foto hasilnya di sini: ${baseUrl}/pesanan/${o.code}\nTotal: ${rupiah(finalTotal(o) || 0)}\nJam operasional ${business.hours}.`);
    return `
      <tr>
        <td data-label="Customer"><div><a href="/admin/pesanan/${o.id}"><b>${esc(o.name)}</b></a><br><small>${esc(o.phone)}</small></div></td>
        <td data-label="Sepatu"><div>${its.length} pasang</div></td>
        <td data-label="Total"><div><b>${rupiah(finalTotal(o) || 0)}</b></div></td>
        <td data-label="Aksi" class="actions"><div>${wa ? `<a class="mini wa" href="${esc(wa)}" target="_blank">Kabari via WA</a>` : ''}${postButton(`/admin/pesanan/${o.id}/diambil`, '✓ Sudah diambil', 'primary')}</div></td>
      </tr>`;
  }).join('');

  const table = (head, rows, empty) => rows
    ? `<div class="tscroll"><table class="sched"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`
    : `<p class="muted empty">${empty}</p>`;

  return `
  <h1>Jadwal hari ini <small class="muted">${esc(fmtDate(now.date))}</small></h1>
  <div class="tiles">
    ${tile(pickupToday.length, 'Serah terima hari ini')}
    ${tile(queue.length, 'Sepatu di antrian cuci')}
    ${tile(pickupLate.length + workLate.length, 'Terlambat', pickupLate.length + workLate.length ? 'danger' : '')}
    ${tile(ready.length, 'Siap diambil')}
  </div>

  ${reminders.length ? `<section class="card reminders"><h2>🔔 Pengingat</h2><ul>${reminders.map((r) => `<li>${r}</li>`).join('')}</ul></section>` : '<section class="card reminders calm"><h2>🔔 Pengingat</h2><p class="muted">Tidak ada yang mendesak. Mantap!</p></section>'}

  <section class="card">
    <h2>🛵 Jadwal jemput & terima sepatu</h2>
    <p class="muted small">Urut dari yang paling awal. Tekan “Sudah diterima” saat sepatu sudah di tangan, tenggat cuci otomatis dihitung dari hari itu.</p>
    ${table(['Waktu', 'Customer', 'Cara', 'Sepatu', ''], pickupRows, 'Belum ada jadwal serah terima.')}
  </section>

  <section class="card">
    <h2>🧽 Antrian cuci</h2>
    <p class="muted small">Urut dari tenggat terdekat, instan didahulukan. Kerjakan dari atas.</p>
    ${table(['Tenggat', 'Sepatu', 'Customer', 'Kecepatan', ''], queueRows, 'Antrian kosong.')}
  </section>

  <section class="card">
    <h2>📦 Siap diambil / diantar</h2>
    ${table(['Customer', 'Sepatu', 'Total', ''], readyRows, 'Belum ada sepatu yang siap diambil.')}
  </section>`;
}

// ---------- Halaman admin: semua pesanan ----------

function adminList(orders, itemsByOrder, counts, current) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabs = [['', 'Semua', total], ...Object.entries(statuses).map(([k, l]) => [k, l, counts[k] || 0])]
    .map(([k, l, n]) => `<a class="tab ${current === k ? 'on' : ''}" href="/admin/pesanan${k ? `?status=${k}` : ''}">${esc(l)} <b>${n}</b></a>`)
    .join('');

  const cards = orders.length
    ? orders.map((o) => {
        const its = itemsByOrder[o.id] || [];
        const total = finalTotal(o);
        return `
        <a class="ocard" href="/admin/pesanan/${o.id}">
          <img src="/foto/${esc(its[0]?.photo_top || '')}" alt="" loading="lazy">
          <div class="ocard-body">
            <div class="row-between"><b>${esc(o.name)}</b>${statusBadge(o.status)}</div>
            <div class="small">${esc(o.code)} · ${its.length} pasang${its.some((i) => i.service === 'instan') ? ' · <span class="svc-instan">⚡ Instan</span>' : ''}</div>
            <div class="small">${o.method === 'jemput' ? '🛵 Jemput' : '🚶 Antar'} ${esc(fmtShortDate(o.pickup_at))} ${esc(o.pickup_at ? o.pickup_at.slice(11) : '')}</div>
            <div class="small">${total != null ? `<b>${rupiah(total)}</b>` : '-'}${o.due_date ? ` · selesai ${esc(fmtShortDate(o.due_date))}` : ''}</div>
          </div>
        </a>`;
      }).join('')
    : '<p class="muted center">Belum ada pesanan.</p>';

  return `
  <h1>Semua pesanan</h1>
  <nav class="tabs">${tabs}</nav>
  <div class="olist">${cards}</div>`;
}

function adminDetail(o, items, { saved = false, baseUrl = '' } = {}) {
  const total = finalTotal(o);
  const sel = (name, list, cur, blank = false) =>
    `<select name="${name}">${blank ? '<option value="">—</option>' : ''}${list
      .map(([val, label]) => `<option value="${esc(val)}" ${String(cur ?? '') === String(val) ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;

  const msgLines = [
    `Halo ${o.name}, terima kasih sudah order di ${business.name}.`,
    `Pesanan *${o.code}* sudah kami cek:`,
    ...items.map((it, i) => {
      const t = describeItem(it);
      return `• Sepatu ${i + 1}: ${t.category}${t.material ? `, ${t.material}` : ''}, ${t.dirt}, ${t.service}: ${rupiah(it.price || 0)}`;
    }),
    o.fee ? `• Luar jam operasional: ${rupiah(o.fee)}` : null,
    o.extra_price ? `• ${o.extra_price > 0 ? 'Penyesuaian' : 'Potongan'}: ${money(o.extra_price)}` : null,
    total != null ? `Total biaya: *${rupiah(total)}*` : null,
    `${o.method === 'jemput' ? 'Jadwal jemput' : 'Jadwal antar'}: ${fmtPickup(o.pickup_at)}`,
    o.due_date ? `Estimasi selesai: *${fmtDate(o.due_date)}*` : null,
    o.admin_note ? `Catatan: ${o.admin_note}` : null,
    `Cek status: ${baseUrl}/pesanan/${o.code}`,
  ].filter(Boolean);
  const custWa = waLink(o.phone, msgLines.join('\n'));
  const [pDate, pTime] = [o.pickup_at ? o.pickup_at.slice(0, 10) : '', o.pickup_at ? o.pickup_at.slice(11, 16) : ''];
  const slots = handover.slots.includes(pTime) || !pTime ? handover.slots : [...handover.slots, pTime].sort();

  return `
  <p><a href="/admin">← Jadwal</a> · <a href="/admin/pesanan">Semua pesanan</a></p>
  ${saved ? '<div class="alert ok">Tersimpan.</div>' : ''}
  <form method="post" action="/admin/pesanan/${o.id}" id="priceForm" data-prices='${esc(JSON.stringify(priceTable()))}'>
  <section class="card">
    <div class="row-between">
      <div><small class="muted">Kode</small><div class="code">${esc(o.code)}</div></div>
      ${statusBadge(o.status)}
    </div>
    <dl class="kv">
      <dt>Nama</dt><dd>${esc(o.name)}</dd>
      <dt>WhatsApp</dt><dd>${esc(o.phone)}</dd>
      <dt>Masuk</dt><dd>${esc(fmtDateTime(o.created_at))} WIB</dd>
      ${o.received_at ? `<dt>Diterima</dt><dd>${esc(fmtPickup(o.received_at))}</dd>` : ''}
      ${o.notes ? `<dt>Catatan</dt><dd>${esc(o.notes)}</dd>` : ''}
    </dl>
    <div class="grid2">
      <label class="field">Cara serah terima ${sel('method', Object.entries(handover.methods).map(([k, m]) => [k, m.label]), o.method)}</label>
      <label class="field">Alamat <input name="address" value="${esc(o.address || '')}" maxlength="300"></label>
      <label class="field">Tanggal jemput / antar <input type="date" name="pickup_date" value="${esc(pDate)}"></label>
      <label class="field">Jam ${sel('pickup_time', slots.map((t) => [t, `${t.replace(':', '.')}${isAfterHours(t) ? ' (luar jam)' : ''}`]), pTime, true)}</label>
    </div>
  </section>

  ${items.map((it, i) => {
    const n = (f) => `items[s${it.id}][${f}]`;
    return `
  <section class="card aitem${it.done_at ? ' done' : ''}" data-aitem>
    <div class="row-between"><h2>Sepatu ${i + 1}</h2><b data-subtotal>${rupiah(it.price || 0)}</b></div>
    <div class="photos-big">
      ${[['photo_top', 'Atas'], ['photo_left', 'Kiri'], ['photo_right', 'Kanan']]
        .map(([p, l]) => `<a href="/foto/${esc(it[p])}" target="_blank"><img src="/foto/${esc(it[p])}" alt="${l}"><span>${l}</span></a>`)
        .join('')}
    </div>
    ${it.notes ? `<p class="small">📝 ${esc(it.notes)}</p>` : ''}
    ${it.after_left || it.after_right || it.after_front
      ? `<div class="ba-row after"><div class="ba-label">✨ Foto hasil</div><div class="ba-pics">${[['after_left', 'Kiri'], ['after_right', 'Kanan'], ['after_front', 'Depan']].filter(([f]) => it[f]).map(([f, l]) => `<a href="/foto/${esc(it[f])}" target="_blank"><img src="/foto/${esc(it[f])}" alt="${l}"><span>${l}</span></a>`).join('')}</div></div>
         <a class="mini" href="/admin/sepatu/${it.id}/selesai?dari=detail">📷 Ganti foto hasil</a>`
      : `<a class="mini primary" href="/admin/sepatu/${it.id}/selesai?dari=detail">📷 Upload foto hasil & tandai selesai</a>`}
    <div class="grid2">
      <label class="field">Jenis cucian ${sel(n('category'), Object.entries(categories).map(([k, c]) => [k, `${c.label} (${rupiah(c.price)})`]), it.category)}</label>
      <label class="field">Bahan ${sel(n('material'), Object.entries(materials).map(([k, m]) => [k, `${m.label} (${plus(m.add)})`]), it.material, true)}</label>
      <label class="field">Tingkat kotor ${sel(n('dirt_level'), Object.entries(dirtLevels).map(([k, d]) => [k, `${d.label} – ${d.title} (${plus(d.add)})`]), it.dirt_level)}</label>
      <label class="field">Kecepatan ${sel(n('service'), Object.entries(services).map(([k, s]) => [k, `${s.label} ${s.daysText} (${plus(s.price)})`]), it.service)}</label>
      <label class="field">Kerusakan ${sel(n('damage_level'), damageLevels.map((d) => [d, d]), it.damage_level, true)}</label>
      <label class="field">Tenggat selesai <input type="date" name="${n('due_date')}" value="${esc(it.due_date || '')}"></label>
    </div>
    <label class="check"><input type="checkbox" name="${n('done')}" value="1" ${it.done_at ? 'checked' : ''}> Sepatu ini sudah selesai dicuci</label>
  </section>`;
  }).join('')}

  <section class="card">
    <h2>Harga & status</h2>
    <div class="grid2">
      <label class="field">Penyesuaian harga (Rp)
        <input name="extra_price" type="number" step="1000" value="${o.extra_price ?? ''}" placeholder="0">
        <small class="muted">Isi minus untuk diskon, contoh -5000.</small>
      </label>
      <label class="field">Status ${sel('status', Object.entries(statuses), o.status)}</label>
    </div>
    <div class="estimate">Total: <b id="totalOut">${total != null ? rupiah(total) : '—'}</b> <small id="feeOut">${o.fee ? `termasuk biaya luar jam ${rupiah(o.fee)}` : ''}</small></div>
    <label class="field">Catatan untuk customer
      <textarea name="admin_note" rows="2" maxlength="500">${esc(o.admin_note || '')}</textarea>
    </label>
    <p class="muted small">Status “Sedang dikerjakan” mengisi tenggat otomatis (Reguler +3 hari, Instan +1 hari dari hari diterima). Semua sepatu dicentang selesai → status jadi “Selesai, siap diambil”.</p>
    <button class="btn" type="submit">Simpan</button>
  </section>
  </form>

  <section class="card">
    <h2>Kirim ke customer</h2>
    <p class="muted small">Simpan dulu, lalu tekan tombol ini. Pesan WhatsApp berisi rincian, total, dan jadwal akan terisi otomatis.</p>
    <pre class="msg">${esc(msgLines.join('\n'))}</pre>
    ${custWa ? `<a class="btn wa" href="${esc(custWa)}" target="_blank">Kirim via WhatsApp ke ${esc(o.phone)}</a>` : '<p>Nomor tidak valid.</p>'}
  </section>`;
}

// Halaman admin: upload foto hasil satu sepatu
function finishPage(o, it, pos, count, { errors = [], back = '/admin' } = {}) {
  const t = describeItem(it);
  return `
  <p><a href="${esc(back)}">← Kembali</a></p>
  ${errors.length ? `<div class="alert" role="alert">${errors.map((e) => `<p>• ${esc(e)}</p>`).join('')}</div>` : ''}
  <form class="card" method="post" action="/admin/sepatu/${it.id}/selesai${back.startsWith('/admin/pesanan') ? '?dari=detail' : ''}" enctype="multipart/form-data" data-photo-form>
    <h2>📷 Foto hasil sepatu</h2>
    <dl class="kv">
      <dt>Customer</dt><dd><b>${esc(o.name)}</b> · ${esc(o.code)}</dd>
      <dt>Sepatu</dt><dd>${pos} dari ${count}: ${esc(itemTitle(it))}</dd>
      <dt>Kondisi awal</dt><dd>${esc(t.dirt)}</dd>
    </dl>
    <div class="ba-row"><div class="ba-label">Foto sebelum</div><div class="ba-pics">${[['photo_top', 'Atas'], ['photo_left', 'Kiri'], ['photo_right', 'Kanan']].map(([f, l]) => `<a href="/foto/${esc(it[f])}" target="_blank"><img src="/foto/${esc(it[f])}" alt="${l}"><span>${l}</span></a>`).join('')}</div></div>
    <h3>Foto setelah dicuci</h3>
    <p class="hint">Foto sisi <b>kiri, kanan, dan depan</b> di tempat terang. Foto ini akan terlihat oleh customer di link pesanannya.</p>
    <div class="photos">
      ${photoBox('after_left', 'Kiri', SHOE_SIDE, it.after_left)}
      ${photoBox('after_right', 'Kanan', `<span class="flip">${SHOE_SIDE}</span>`, it.after_right)}
      ${photoBox('after_front', 'Depan', SHOE_FRONT, it.after_front)}
    </div>
    <p class="field-err" data-photo-err hidden>Lengkapi ketiga foto hasil (kiri, kanan, depan).</p>
    <button class="btn" type="submit">✓ Simpan & tandai selesai</button>
    <p class="muted small center" data-upload-status hidden>⏳ Mengunggah foto…</p>
  </form>`;
}

function simplePage(title, text) {
  return layout(title, `<section class="card center"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Kembali</a></p></section>`);
}

module.exports = { layout, orderForm, orderStatusPage, schedulePage, adminList, adminDetail, finishPage, simplePage };
