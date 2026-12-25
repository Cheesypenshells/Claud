const $app = document.getElementById('app'), $toast = document.getElementById('toast');
let me, eventId, tab, timer;

// Semua teks masuk lewat textContent, jadi nama tenant/produk tidak bisa menyisipkan HTML.
function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else if (v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
const rp = (n) => (n < 0 ? '-' : '') + 'Rp' + Math.abs(n).toLocaleString('id-ID');
const digits = (s) => Number(String(s).replace(/\D/g, '') || NaN);
const tz = () => me.events.find((e) => e.id === eventId)?.tz ?? 7;
const zone = () => ({ 7: 'Asia/Jakarta', 8: 'Asia/Makassar', 9: 'Asia/Jayapura' })[tz()];
const when = (ms) => new Date(ms).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone() });
const localInput = (ms) => new Date(ms + tz() * 3600000).toISOString().slice(0, 16);
let toastTimer;
function toast(msg) { $toast.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($toast.textContent = ''), 5000); }

async function api(path, body) {
  let res;
  try {
    res = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error('Tidak bisa terhubung ke server. Periksa internet.'); }
  const data = await res.json();
  if (res.status === 401 && path !== 'login' && me) { me = null; login(); }
  if (!res.ok) throw new Error(data.error);
  return data;
}
// Jalankan aksi tombol/form: kunci tombolnya, tampilkan galat bila gagal.
const act = (fn) => async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter ?? ev.currentTarget;
  btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message); } finally { btn.disabled = false; }
};
const field = (label, props = {}) => h('label', {}, label, h('input', { required: true, ...props }));
const select = (label, name, opts, value) => h('label', {}, label, h('select', { name },
  opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))));
const vals = (ev) => Object.fromEntries(new FormData(ev.target));
const table = (heads, rows, empty) => rows.length
  ? h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h(x.startsWith('#') ? 'th.num' : 'th', {}, x.replace('#', ''))))), h('tbody', {}, rows)))
  : h('p.soft', {}, empty);

const METHOD = { qris: 'QRIS otomatis', vendor: 'QR vendor', tunai: 'Tunai' };
const STATUS = { menunggu: ['Menunggu bayar', 'warn'], diklaim: ['Belum terbukti', 'warn'], lunas: ['Lunas', 'ok'], batal: ['Batal', ''] };
const tag = (text, cls) => h('span.tag' + (cls ? '.' + cls : ''), {}, text);

function login() {
  clearTimeout(timer);
  $app.replaceChildren(h('div.login', {}, h('h1', {}, 'Pantau Uang Masuk'),
    h('form.card', { onsubmit: act(async (ev) => { await api('login', vals(ev)); await start(); }) },
      field('Email', { name: 'email', type: 'email', autocomplete: 'username' }),
      field('Kata sandi', { name: 'password', type: 'password', autocomplete: 'current-password' }),
      h('button.main', {}, 'Masuk'))));
}

const TABS = {
  eo: [['Ringkasan', ringkasan], ['Pesanan', pesanan], ['Impor laporan', impor], ['Dapur dan stok', riwayat], ['Tenant dan menu', tenant], ['Akun', akun], ['Kamera', kamera], ['Pengaturan', pengaturan]],
  tenant: [['Pesanan', pesanan], ['Dapur dan stok', riwayat], ['Menu', tenant], ['Akun karyawan', akun]],
  kasir: [['Kasir', kasir], ['Dapur', dapur], ['Stok', stok], ['Pesanan', pesanan], ['Shift', shift]],
};
async function start() {
  me = await api('me');
  if (!me.events.some((e) => e.id === eventId)) eventId = me.events[0]?.id;
  tab = me.user.role === 'eo' && !me.events.length ? 'Pengaturan' : TABS[me.user.role][0][0];
  await draw();
}
let drawing = 0;
async function draw() {
  clearTimeout(timer);
  const turn = ++drawing, tabs = TABS[me.user.role];
  const main = h('main');
  const head = [
    me.demo && h('div.demo', {}, 'Mode demo: semua data hanya contoh dan hilang saat server dimatikan.'),
    h('header', {}, h('h1', {}, me.user.role === 'eo' ? me.org.name : me.tenants[0].name),
      me.user.role === 'eo' && me.events.length > 0 && h('select', { 'aria-label': 'Event', onchange: (e) => { eventId = Number(e.target.value); draw(); } },
        me.events.map((e) => h('option', { value: e.id, selected: e.id === eventId }, e.name))),
      h('div.who', {}, h('span.soft.small', {}, me.user.name), h('button.link', { onclick: act(async () => { await api('logout', {}); me = null; login(); }) }, 'Keluar'))),
    h('nav', {}, tabs.map(([n]) => h('button', { 'aria-current': n === tab ? 'page' : null, onclick: () => { tab = n; draw(); } }, n))),
  ];
  let content;
  try {
    content = me.user.role === 'eo' && !eventId && tab !== 'Pengaturan'
      ? [h('div.card', {}, 'Buat event dulu di tab Pengaturan.')]
      : await tabs.find(([n]) => n === tab)[1]();
  } catch (e) { content = [h('div.card', {}, h('p', {}, e.message), h('button', { onclick: draw }, 'Coba lagi'))]; }
  if (turn !== drawing || !me) return;
  main.append(...content);
  $app.replaceChildren(...head.filter(Boolean), main);
}
const card = (title, ...kids) => h('section.card', {}, title && h('h2', {}, title), ...kids);
const eventTenants = () => me.tenants.filter((t) => t.event_id === eventId);

// ---- EO: ringkasan ----
async function ringkasan() {
  const d = await api('dashboard?event=' + eventId);
  const sum = (k) => d.tenants.reduce((s, t) => s + t[k], 0);
  const open = d.alerts.filter((a) => !a.review);
  const tile = (label, value, bad) => h(bad ? 'div.bad' : 'div', {}, h('span.soft.small', {}, label), h('b', {}, value));
  return [
    h('div.tiles', {}, tile('Penjualan tercatat', rp(sum('sales'))), tile('Uang digital terbukti masuk', rp(sum('proven'))),
      tile('Tunai tercatat', rp(sum('cash'))), tile('Belum terbukti', rp(sum('unproven')), sum('unproven') > 0)),
    card(open.length ? `${open.length} hal perlu dicek` : 'Perlu dicek',
      d.alerts.length ? d.alerts.map(alertRow) : h('p.soft', {}, 'Tidak ada selisih yang ditemukan sejauh ini.')),
    card('Per tenant', table(['Tenant', '#Tercatat', '#Terbukti masuk', '#Tunai', '#Belum terbukti', 'Laporan vendor sampai'],
      d.tenants.map((t) => h('tr', {}, h('td', {}, t.name), h('td.num', {}, rp(t.sales)), h('td.num', {}, rp(t.proven)), h('td.num', {}, rp(t.cash)),
        h('td.num', {}, rp(t.unproven)), h('td', {}, t.reported ? when(t.reported) : 'Belum ada'))), 'Belum ada tenant. Tambahkan di tab Tenant dan menu.')),
    h('button', { onclick: draw }, 'Muat ulang'),
  ];
}
function alertRow(a) {
  return h(a.review ? 'div.alert.done' : 'div.alert', {},
    h('div', {}, tag(a.type, a.level === 'tinggi' ? 'bad' : 'warn'), ' ', h('b', {}, a.tenant),
      h('span.soft.small', {}, ` ${when(a.at)}${a.user ? ', ' + a.user : ''}${a.code ? ', ' + a.code : ''}`)),
    h('div.num.amt', {}, a.unit ? `${a.amount} ${a.unit}` : rp(a.amount)), h('div', { style: 'grid-column:1/-1' }, a.text),
    a.review ? h('div.small', {}, `Sudah dicek ${a.review.by}: ${a.review.note}`)
      : h('form.act', { onsubmit: act(async (ev) => { await api('alerts/tinjau', { key: a.key, ...vals(ev) }); await draw(); }) },
        h('input', { name: 'note', required: true, maxLength: 300, placeholder: 'Hasil pengecekan', 'aria-label': 'Hasil pengecekan' }), h('button', {}, 'Tandai sudah dicek')));
}

// ---- pesanan ----
async function pesanan() {
  const rows = await api('orders?event=' + (eventId ?? ''));
  const cancel = (o) => act(async () => {
    const reason = prompt(`Alasan membatalkan ${o.code}?`);
    if (reason) { await api(`orders/${o.id}/batal`, { reason }); await draw(); }
  });
  return [card('200 pesanan terakhir', table(['Waktu', 'Antrian', 'Kode', 'Tenant dan kasir', 'Isi', 'Bayar', 'Status', '#Total', ''], rows.map((o) => h('tr', {},
    h('td', {}, when(o.created_at)), h('td', {}, o.queue_no ?? '-'), h('td.small', {}, o.code), h('td', {}, o.tenant, h('div.soft.small', {}, o.user)), h('td', {}, o.items),
    h('td', {}, METHOD[o.method], o.vendor_ref && h('div.soft.small', {}, 'Ref ' + o.vendor_ref)),
    h('td', {}, tag(...STATUS[o.status]), o.void_reason && h('div.soft.small', {}, o.void_reason)), h('td.num', {}, rp(o.total)),
    h('td', {}, o.status !== 'batal' && !(o.status === 'lunas' && me.user.role === 'kasir') && h('button', { onclick: cancel(o) }, 'Batalkan')))), 'Belum ada pesanan.'))];
}

// ---- EO: impor ----
async function impor() {
  const tenants = eventTenants();
  if (!tenants.length) return [card('Impor laporan', h('p', {}, 'Tambahkan tenant dulu.'))];
  const box = h('div'), past = await api('imports?event=' + eventId);
  const pick = async (ev) => {
    const file = ev.target.files[0];
    box.replaceChildren();
    if (!file) return;
    try {
      const text = await file.text(), d = await api('import/baca', { text });
      const cols = d.headers.map((x, i) => [i, x || `Kolom ${i + 1}`]);
      const col = (label, name, extra = []) => select(label, name, [...extra, ...cols], d.guess[name]);
      const midnight = localInput(Date.now()).slice(0, 11) + '00:00';
      box.replaceChildren(h('form', { onsubmit: act(async (e) => {
        const v = vals(e);
        const r = await api('import', { tenant_id: Number(v.tenant), from: v.from, to: v.to, filename: file.name, text,
          map: { time: Number(v.time), amount: Number(v.amount), ref: Number(v.ref), status: Number(v.status) } });
        box.replaceChildren(h('p', {}, h('b', {}, `${r.added} transaksi baru, ${r.matched} cocok dengan pesanan.`), ` ${r.duplicate} sudah pernah diimpor, ${r.skipped} dilewati.`),
          r.skippedSample.length > 0 && h('ul.small', {}, r.skippedSample.map((s) => h('li', {}, `Baris ${s.line}: ${s.why}`))) || '',
          h('button.main', { onclick: () => { tab = 'Ringkasan'; draw(); } }, 'Lihat hasil di Ringkasan'));
      }) },
      h('p', {}, `${d.count} baris terbaca. Pastikan kolomnya benar.`),
      h('div.row', {}, col('Waktu', 'time', [['', 'Pilih kolom']]), col('Nominal kotor (sebelum potongan)', 'amount', [['', 'Pilih kolom']]), col('Nomor referensi', 'ref', [['', 'Pilih kolom']]), col('Status', 'status', [[-1, 'Tidak ada']])),
      table(d.headers, d.sample.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))), ''),
      h('div.row', {}, select('Milik tenant', 'tenant', [['', 'Pilih tenant'], ...tenants.map((t) => [t.id, t.name])]), field('Laporan mencakup dari', { name: 'from', type: 'datetime-local', value: midnight }),
        field('Sampai', { name: 'to', type: 'datetime-local', value: localInput(Date.now()) })),
      h('p.small.soft', {}, 'Isi periode sesuai laporan. Pesanan dalam periode ini yang tidak punya uang akan muncul sebagai peringatan.'),
      h('button.main', {}, 'Impor dan cocokkan')));
      for (const s of box.querySelectorAll('select')) s.required = true;
    } catch (e) { toast(e.message); }
  };
  return [card('Impor laporan vendor', h('p', {}, 'Unduh laporan transaksi (CSV) langsung dari dashboard vendor pembayaran, lalu pilih filenya di sini. Jangan memakai file kiriman kasir karena isinya bisa diubah.'),
    h('label', {}, 'File CSV', h('input', { type: 'file', accept: '.csv,text/csv', onchange: pick })), h('br'), box),
    card('Riwayat impor', table(['Diimpor', 'Tenant', 'File', 'Periode', '#Transaksi', ''], past.map((i) => h('tr', {}, h('td', {}, when(i.created_at)), h('td', {}, i.tenant), h('td', {}, i.filename),
      h('td', {}, `${when(i.from_at)} sampai ${when(i.to_at)}`), h('td.num', {}, i.added),
      h('td', {}, h('button', { onclick: act(async () => { if (confirm(`Batalkan impor ${i.filename}? Transaksinya dihapus dan pesanan yang cocok kembali belum terbukti.`)) { await api(`imports/${i.id}/batal`, {}); await draw(); } }) }, 'Batalkan impor')))), 'Belum ada impor.'))];
}

// ---- tenant dan menu ----
async function tenant() {
  const eo = me.user.role === 'eo', list = eo ? eventTenants() : me.tenants;
  const menus = await Promise.all(list.map((t) => api('products?tenant=' + t.id)));
  const mats = await Promise.all(list.map((t) => api('materials?tenant=' + t.id)));
  return [
    eo && card('Tambah tenant', h('form.row', { onsubmit: act(async (ev) => { await api('tenants', { event_id: eventId, ...vals(ev) }); me = await api('me'); await draw(); }) },
      field('Nama tenant', { name: 'name' }), h('button.main', {}, 'Tambah tenant'))),
    ...list.map((t, i) => card(t.name,
      table(['Produk', 'Isi per porsi', '#Harga', ''], menus[i].map((p) => h('tr', {}, h('td', {}, p.name), h('td', {}, p.material ? `${p.pieces} ${p.material}` : '-'), h('td.num', {}, rp(p.price)),
        h('td.num', {}, h('button', { onclick: act(async () => { if (confirm(`Hapus ${p.name} dari menu?`)) { await api(`products/${p.id}/hapus`, {}); await draw(); } }) }, 'Hapus')))), 'Belum ada produk.'),
      h('form.row', { onsubmit: act(async (ev) => { const v = vals(ev); await api('products', { tenant_id: t.id, name: v.name, price: digits(v.price), material_id: Number(v.material_id) || undefined, pieces: digits(v.pieces ?? '') }); await draw(); }) },
        field('Nama produk', { name: 'name' }), field('Harga (Rp)', { name: 'price', inputMode: 'numeric' }),
        mats[i].length > 0 && select('Bahan yang dihitung', 'material_id', [['', 'Tidak dihitung'], ...mats[i].map((m) => [m.id, m.name])]),
        mats[i].length > 0 && field('Isi per porsi (biji)', { name: 'pieces', inputMode: 'numeric', value: '1' }), h('button', {}, 'Tambah produk')),
      h('br'), h('form.row', { onsubmit: act(async (ev) => { await api('materials', { tenant_id: t.id, ...vals(ev) }); await draw(); }) },
        field('Bahan yang dihitung per biji, misalnya Oyster', { name: 'name', maxLength: 60 }), h('button', {}, 'Tambah bahan')))),
  ].filter(Boolean);
}

// ---- akun ----
async function akun() {
  const eo = me.user.role === 'eo', users = (await api('users')).filter((u) => !eo || !u.event_id || u.event_id === eventId);
  const ts = eo ? eventTenants() : me.tenants;
  return [
    ts.length > 0 && card('Buat akun', h('form', { onsubmit: act(async (ev) => { const v = vals(ev); await api('users', { ...v, tenant_id: Number(v.tenant_id) }); await draw(); toast('Akun dibuat'); }) },
      h('div.row', {}, field('Nama', { name: 'name' }), field('Email', { name: 'email', type: 'email' }), field('Kata sandi (minimal 8)', { name: 'password', type: 'password', minLength: 8, autocomplete: 'new-password' }),
        select('Tenant', 'tenant_id', ts.map((t) => [t.id, t.name])), eo && select('Peran', 'role', [['kasir', 'Karyawan (kasir dan dapur)'], ['tenant', 'Pemilik tenant']])),
      h('p.small.soft', {}, 'Beri setiap karyawan akun sendiri supaya jelas siapa yang mencatat pesanan.'), h('button.main', {}, 'Buat akun'))),
    card('Daftar akun', table(['Nama', 'Email', 'Peran', 'Tenant', ''], users.map((u) => h('tr', {}, h('td', {}, u.name), h('td', {}, u.email),
      h('td', {}, { eo: 'EO', tenant: 'Pemilik tenant', kasir: 'Karyawan' }[u.role]), h('td', {}, u.tenant ?? '-'),
      h('td', {}, u.role !== 'eo' && (eo || u.role === 'kasir') && h('button', { onclick: act(async () => { await api(`users/${u.id}/active`, { active: !u.active }); await draw(); }) }, u.active ? 'Nonaktifkan' : 'Aktifkan')))), 'Belum ada akun.')),
  ].filter(Boolean);
}

// ---- EO: pengaturan ----
async function pengaturan() {
  const log = await api('audit');
  const label = { none: 'Belum aktif', midtrans: `Midtrans (${me.org.midtrans_prod ? 'produksi' : 'sandbox'})`, simulasi: 'Simulasi demo' }[me.org.gateway];
  const save = async (body) => { await api('gateway', body); me = await api('me'); await draw(); toast('Tersimpan'); };
  return [
    card('Buat event', h('form.row', { onsubmit: act(async (ev) => { const v = vals(ev); const r = await api('events', { name: v.name, tz: Number(v.tz) }); eventId = r.id; me = await api('me'); await draw(); toast('Event dibuat'); }) },
      field('Nama event', { name: 'name' }), select('Zona waktu', 'tz', [[7, 'WIB'], [8, 'WITA'], [9, 'WIT']]), h('button.main', {}, 'Buat event'))),
    card('QRIS otomatis', h('p', {}, 'Status: ', h('b', {}, label), '. Uang dari QRIS otomatis masuk ke akun Midtrans milik EO.'),
      h('form', { onsubmit: act(async (ev) => { const v = vals(ev); await save({ gateway: 'midtrans', key: v.key, prod: v.prod === '1' }); }) },
        h('div.row', {}, field('Server key Midtrans', { name: 'key', type: 'password', autocomplete: 'off' }), select('Mode', 'prod', [[0, 'Sandbox (uji coba)'], [1, 'Produksi (uang asli)']])),
        h('p.small', {}, 'Isi Payment Notification URL di dashboard Midtrans dengan: ', h('code', {}, `${location.origin}/webhook/midtrans/${me.org.id}`)),
        h('div', {}, h('button.main', {}, 'Simpan'), me.org.gateway !== 'none' && h('button.link', { type: 'button', onclick: act(() => confirm('Matikan QRIS otomatis?') && save({ gateway: 'none' })) }, 'Matikan')))),
    card('Riwayat perubahan', table(['Waktu', 'Oleh', 'Tindakan', 'Rincian'], log.map((a) => h('tr', {}, h('td', {}, when(a.at)), h('td', {}, a.user ?? '-'), h('td', {}, a.action), h('td', {}, a.detail))), 'Belum ada perubahan.')),
  ];
}

// ---- kasir ----
const cart = new Map();
async function kasir() {
  const [products, { shift: s }] = await Promise.all([api('products?tenant=' + me.user.tenant_id), api('shift')]);
  const side = h('div.card');
  const add = (p, n) => { const q = (cart.get(p.id) ?? 0) + n; q > 0 ? cart.set(p.id, q) : cart.delete(p.id); drawCart(); };
  const pay = (method) => act(async () => {
    const vendor_ref = side.querySelector('[name=ref]').value.trim() || undefined;
    const { id } = await api('orders', { method, vendor_ref, items: [...cart].map(([pid, qty]) => ({ id: pid, qty })) });
    cart.clear();
    await showPay(id);
  });
  function drawCart() {
    const ref = side.querySelector('[name=ref]')?.value ?? '';
    const lines = products.filter((p) => cart.has(p.id));
    const total = lines.reduce((t, p) => t + p.price * cart.get(p.id), 0), empty = !lines.length;
    side.replaceChildren(h('h2', {}, 'Pesanan'),
      ...(empty ? [h('p.soft', {}, 'Ketuk produk untuk menambah.')] : lines.map((p) => h('div.line', {}, h('span', {}, p.name),
        h('button', { onclick: () => add(p, -1), 'aria-label': 'Kurangi ' + p.name }, '−'), h('b', {}, cart.get(p.id)), h('button', { onclick: () => add(p, 1), 'aria-label': 'Tambah ' + p.name }, '+')))),
      h('div.total', {}, h('span', {}, 'Total'), h('span.num', {}, rp(total))),
      h('div.stack', {},
        me.org.gateway !== 'none' && h('button.main', { disabled: empty, onclick: pay('qris') }, 'QRIS otomatis'),
        h('button', { disabled: empty || !s, onclick: pay('tunai') }, s ? 'Tunai' : 'Tunai (buka shift dulu)'),
        h('button', { disabled: empty, onclick: pay('vendor') }, 'QR vendor'),
        h('label', {}, 'Nomor referensi QR vendor (jika ada)', h('input', { name: 'ref', value: ref, maxLength: 100 }))));
  }
  for (const id of [...cart.keys()]) if (!products.some((p) => p.id === id)) cart.delete(id);
  drawCart();
  return [h('div.pos', {}, products.length ? h('div.menu', {}, products.map((p) => h('button', { onclick: () => add(p, 1) }, p.name, h('span', {}, rp(p.price)))))
    : h('div.card', {}, 'Menu masih kosong. Minta pemilik tenant atau EO mengisinya.'), side)];
}
async function showPay(id) {
  clearTimeout(timer);
  const turn = ++drawing, o = await api('orders/' + id);
  if (turn !== drawing || !me) return;
  const [cls, text] = { menunggu: ['wait', 'Menunggu pembayaran. Jangan serahkan pesanan dulu.'], lunas: ['ok', o.method === 'tunai' ? 'Tunai tercatat. Pastikan uangnya sudah diterima.' : 'LUNAS. Uang sudah masuk, pesanan boleh diserahkan.'],
    diklaim: ['claim', 'Tercatat, tetapi uangnya belum terbukti. EO akan mencocokkannya dengan laporan vendor.'], batal: ['bad', 'Pesanan batal atau QR kedaluwarsa.'] }[o.status];
  const again = () => h('button', { onclick: act(() => showPay(id)) }, 'Cek lagi');
  $app.querySelector('main').replaceChildren(h('section.card.pay', {}, h('div.soft', {}, `Antrian ${o.queue_no}, ${o.code}`), h('div.big', {}, rp(o.total)),
    o.status === 'menunggu' && o.qr_url && h('img', { src: o.qr_url, alt: 'Kode QRIS untuk dibayar pelanggan' }),
    h('div.state.' + cls, { role: 'status' }, text),
    h('div.stack', {}, o.status === 'menunggu' && again(),
      o.status === 'menunggu' && me.org.gateway === 'simulasi' && h('button', { onclick: act(async () => { await api(`orders/${id}/simulasi`, {}); await showPay(id); }) }, 'Simulasikan pelanggan membayar'),
      h('button.main', { onclick: () => draw() }, 'Pesanan baru'))));
  if (o.status === 'menunggu') timer = setTimeout(() => showPay(id).catch((e) => toast(e.message + ' Ketuk Cek lagi.')), 4000);
}

// ---- dapur dan stok ----
async function dapur() {
  const [queue, mats] = await Promise.all([api('dapur'), api('materials?tenant=' + me.user.tenant_id)]);
  // Segarkan otomatis, kecuali formulir catatan sedang diisi.
  const again = () => { timer = setTimeout(() => ($app.querySelector('[name=pieces]')?.value || $app.querySelector('[name=reason]')?.value ? again() : draw()), 8000); };
  again();
  const step = (o, aksi) => act(async () => { await api(`orders/${o.id}/masak`, { aksi }); await draw(); });
  return [
    queue.length ? h('div.queue', {}, queue.map((o) => h(o.cook_start ? 'section.card.cooking' : 'section.card', {},
      h('div.head', {}, h('b.big', {}, o.queue_no), h('span.soft.small', {}, o.cook_start ? `Dimasak ${o.cook}` : `Masuk ${when(o.created_at)}`)),
      h('ul', {}, o.items.map((i) => h('li', {}, `${i.qty}x ${i.name}`, i.material && h('b', {}, ` = ${i.pieces} ${i.material}`)))),
      o.cook_start ? h('button.main', { onclick: step(o, 'selesai') }, 'Selesai') : h('button', { onclick: step(o, 'mulai') }, 'Mulai masak'))))
      : h('div.card.soft', {}, 'Tidak ada antrian.'),
    mats.length > 0 && card('Catat masakan di luar pesanan', h('p.soft', {}, 'Untuk yang gagal, gosong, tester, atau diganti baru. Kalau tidak dicatat, akan muncul sebagai selisih.'),
      h('form.row', { onsubmit: act(async (ev) => { const v = vals(ev); await api('dapur/ekstra', { material_id: Number(v.material_id), pieces: digits(v.pieces), reason: v.reason }); await draw(); toast('Tercatat'); }) },
        select('Bahan', 'material_id', mats.map((m) => [m.id, m.name])), field('Jumlah (biji)', { name: 'pieces', inputMode: 'numeric' }), field('Alasan', { name: 'reason', maxLength: 200 }), h('button', {}, 'Catat'))),
  ].filter(Boolean);
}
async function stok() {
  const mats = await api('materials?tenant=' + me.user.tenant_id);
  if (!mats.length) return [h('div.card', {}, 'Belum ada bahan yang dihitung. Minta pemilik tenant atau EO menambahkannya.')];
  const form = (title, text, kind, button) => card(title, h('p.soft', {}, text),
    h('form.row', { onsubmit: act(async (ev) => { const v = vals(ev), n = digits(v.pieces);
      if (confirm(`${title}: ${n} ${mats.find((m) => m.id === Number(v.material_id)).name}?`)) { await api('stok', { kind, material_id: Number(v.material_id), pieces: n }); await draw(); toast('Tercatat'); } }) },
      select('Bahan', 'material_id', mats.map((m) => [m.id, m.name])), field('Jumlah (biji)', { name: 'pieces', inputMode: 'numeric' }), h('button.main', {}, button)));
  return [form('Hitung stok', 'Hitung semua sisa bahan mentah saat buka dan saat tutup. Tidak bisa diubah setelah dikirim.', 'hitung', 'Kirim hitungan'),
    form('Barang datang', 'Catat setiap ada tambahan bahan masuk.', 'masuk', 'Catat barang datang')];
}
async function riwayat() {
  const d = await api('dapur/riwayat?event=' + (eventId ?? ''));
  return [
    card('Pemakaian stok', h('p.soft', {}, 'Setiap baris adalah masa di antara dua kali hitung stok.'), table(['Periode', 'Tenant', 'Bahan', '#Stok terpakai', '#Untuk pesanan', '#Di luar pesanan', '#Selisih'], d.stock.map((s) => h('tr', {},
      h('td', {}, `${when(s.from)} sampai ${when(s.at)}`), h('td', {}, s.tenant), h('td', {}, s.material), h('td.num', {}, s.used), h('td.num', {}, s.sold), h('td.num', {}, s.extra),
      h('td.num', {}, s.diff ? tag(s.diff, s.diff > 0 ? 'bad' : 'warn') : '0'))), 'Belum ada. Perlu dua kali hitung stok, saat buka dan saat tutup.')),
    card('Siapa memasak apa', table(['Mulai', 'Karyawan', 'Tenant', 'Antrian', 'Isi', '#Lama'], d.cooked.map((o) => h('tr', {}, h('td', {}, when(o.cook_start)), h('td', {}, o.cook), h('td', {}, o.tenant),
      h('td', {}, o.queue_no), h('td', {}, o.items), h('td.num', {}, o.cook_end ? `${Math.max(1, Math.round((o.cook_end - o.cook_start) / 60000))} menit` : 'Sedang dimasak'))), 'Belum ada masakan.')),
    card('Masakan di luar pesanan', table(['Waktu', 'Karyawan', 'Tenant', '#Jumlah', 'Alasan'], d.extras.map((x) => h('tr', {}, h('td', {}, when(x.at)), h('td', {}, x.user), h('td', {}, x.tenant), h('td.num', {}, `${x.pieces} ${x.material}`), h('td', {}, x.reason))), 'Belum ada catatan.')),
  ];
}
async function kamera() {
  const list = await api('cameras?event=' + eventId), ts = eventTenants(), box = h('div');
  return [card('Kamera penghitung', h('p', {}, 'Halaman ini menerima hasil hitungan dari program di lokasi yang terhubung ke CCTV. Program itu dibuat setelah kameranya ada.'),
    table(['Kamera', 'Tenant', 'Hitungan terakhir', ''], list.map((c) => h('tr', {}, h('td', {}, c.name), h('td', {}, c.tenant), h('td', {}, c.last_seen ? when(c.last_seen) : 'Belum pernah'),
      h('td', {}, h('button', { onclick: act(async () => { if (confirm(`Hapus kamera ${c.name}?`)) { await api(`cameras/${c.id}/hapus`, {}); await draw(); } }) }, 'Hapus')))), 'Belum ada kamera.'),
    ts.length > 0 && h('form.row', { onsubmit: act(async (ev) => { const v = vals(ev); const r = await api('cameras', { tenant_id: Number(v.tenant_id), name: v.name });
      box.replaceChildren(h('p', {}, 'Kunci kamera, hanya ditampilkan sekali: ', h('code', {}, r.key))); }) },
      field('Nama kamera', { name: 'name' }), select('Tenant', 'tenant_id', ts.map((t) => [t.id, t.name])), h('button', {}, 'Tambah kamera')), box)];
}

async function shift() {
  const { shift: s } = await api('shift');
  const form = (label, button, send) => h('form', { onsubmit: act(async (ev) => { await send(digits(vals(ev).n)); await draw(); }) }, field(label, { name: 'n', inputMode: 'numeric' }), h('button.main', {}, button));
  return [s
    ? card('Tutup shift', h('p', {}, `Dibuka ${when(s.opened_at)} dengan modal ${rp(s.float)}.`), h('p', {}, 'Hitung semua uang tunai di laci, termasuk modal awal. Setelah dikirim tidak bisa diubah.'),
      form('Jumlah uang di laci (Rp)', 'Kirim dan tutup shift', async (n) => { if (confirm(`Tutup shift dengan ${rp(n)}?`)) { await api('shift/tutup', { counted: n }); toast('Shift ditutup'); } }))
    : card('Buka shift', form('Modal awal di laci (Rp)', 'Buka shift', (n) => api('shift/buka', { float: n })))];
}

start().catch(() => login());
