(function () {
  // ---------- Form customer ----------
  var MAX = 1600; // perkecil foto agar upload cepat dari HP

  function compress(file) {
    if (!window.createImageBitmap || !window.DataTransfer) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size < 1.5e6) return file;
      var c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale);
      c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (res) {
        c.toBlob(function (blob) {
          res(blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file);
        }, 'image/jpeg', 0.85);
      });
    }).catch(function () { return file; });
  }

  var pending = 0;
  document.querySelectorAll('[data-photo]').forEach(function (box) {
    var input = box.querySelector('input');
    var img = box.querySelector('.ph-img');
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) { box.classList.remove('has'); img.style.backgroundImage = ''; return; }
      box.classList.add('has');
      img.style.backgroundImage = 'url(' + URL.createObjectURL(f) + ')';
      pending++;
      compress(f).then(function (out) {
        if (out !== f) {
          try { var dt = new DataTransfer(); dt.items.add(out); input.files = dt.files; } catch (e) {}
        }
      }).finally(function () { pending--; });
    });
  });

  var fmt = new Intl.NumberFormat('id-ID');
  function rp(n) { return (n < 0 ? '−Rp' : 'Rp') + fmt.format(Math.abs(n)); }

  // Hitung rincian biaya, sama seperti di server (src/helpers.js)
  function calc(P, v) {
    if (P.categories[v.category] == null) return null;
    var lines = [['Jenis cucian', P.categories[v.category]]];
    if (P.noMaterial.indexOf(v.category) < 0 && P.materials[v.material]) lines.push(['Tambahan bahan', P.materials[v.material]]);
    if (P.dirt[v.dirt_level]) lines.push(['Tambahan tingkat kotor', P.dirt[v.dirt_level]]);
    if (P.services[v.service]) lines.push(['Pengerjaan instan', P.services[v.service]]);
    if (P.handovers[v.handover]) lines.push(['Di luar jam operasional', P.handovers[v.handover]]);
    var total = lines.reduce(function (t, l) { return t + l[1]; }, 0);
    return { lines: lines, total: total };
  }
  function val(f, name) {
    var el = f.querySelector('[name=' + name + ']:checked') || (f.elements[name] && f.elements[name].tagName === 'SELECT' ? f.elements[name] : null);
    return el ? el.value : '';
  }

  var form = document.getElementById('orderForm');
  if (form) {
    var P = JSON.parse(form.dataset.prices);
    var est = document.getElementById('estimate');
    var bill = document.getElementById('bill');
    var billCard = document.getElementById('billCard');
    var matStep = document.getElementById('materialStep');
    var addr = document.getElementById('addressField');

    function needsMaterial() { return P.noMaterial.indexOf(val(form, 'category')) < 0; }

    function refresh() {
      matStep.hidden = !needsMaterial();
      addr.hidden = val(form, 'handover') !== 'luar';
      var v = { category: val(form, 'category'), material: val(form, 'material'), dirt_level: val(form, 'dirt_level'), service: val(form, 'service'), handover: val(form, 'handover') };
      var r = calc(P, v);
      var label = est.querySelector('b');
      if (!r) { label.textContent = 'Pilih jenis cucian'; billCard.hidden = true; return; }
      var incomplete = (needsMaterial() && !v.material) || !v.dirt_level;
      label.textContent = rp(r.total) + (incomplete ? '*' : '');
      est.querySelector('small').textContent = incomplete ? 'Total sementara' : 'Total biaya';
      billCard.hidden = false;
      bill.innerHTML = '';
      r.lines.forEach(function (l) {
        var li = document.createElement('li');
        li.innerHTML = '<span></span><span></span>';
        li.children[0].textContent = l[0]; li.children[1].textContent = rp(l[1]);
        bill.appendChild(li);
      });
      var t = document.createElement('li'); t.className = 'bill-total';
      t.innerHTML = '<span>Total</span><span></span>'; t.children[1].textContent = rp(r.total);
      bill.appendChild(t);
    }
    function show(id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; }

    form.addEventListener('change', function (e) {
      var t = e.target;
      refresh();
      if (t.name === 'category') show('categoryErr', false);
      if (t.name === 'material') show('materialErr', false);
      if (t.name === 'dirt_level') show('dirtErr', false);
      if (t.type === 'file') {
        var all = Array.prototype.every.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files.length; });
        if (all) show('photoErr', false);
        t.closest('[data-photo]').classList.remove('err');
      }
    });
    form.addEventListener('input', function (e) {
      if (e.target.closest('.field')) e.target.closest('.field').classList.remove('err');
    });
    refresh();

    // Cek isian dengan pesan yang ramah, lalu arahkan ke bagian yang kurang
    function validate() {
      var first = null;
      function bad(el) { if (!first) first = el; }
      var name = form.elements.name, phone = form.elements.phone;
      if (!name.value.trim()) { name.closest('.field').classList.add('err'); bad(name); }
      if (phone.value.replace(/\D/g, '').length < 9) { phone.closest('.field').classList.add('err'); bad(phone); }
      var missing = false;
      form.querySelectorAll('[data-photo]').forEach(function (box) {
        if (!box.querySelector('input').files.length) { box.classList.add('err'); missing = true; }
      });
      show('photoErr', missing);
      if (missing) bad(document.getElementById('photoStep'));
      [['category', 'categoryErr', true], ['material', 'materialErr', needsMaterial()], ['dirt_level', 'dirtErr', true]].forEach(function (c) {
        var miss = c[2] && !val(form, c[0]);
        show(c[1], miss);
        if (miss) bad(document.getElementById(c[1]).closest('section'));
      });
      if (!addr.hidden && !form.elements.address.value.trim()) { addr.classList.add('err'); bad(form.elements.address); }
      if (first) {
        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (first.focus && /INPUT|TEXTAREA/.test(first.tagName)) setTimeout(function () { first.focus({ preventScroll: true }); }, 300);
        return false;
      }
      return true;
    }

    form.addEventListener('submit', function (e) {
      var btn = form.querySelector('button[type=submit]');
      if (!validate()) { e.preventDefault(); return; }
      if (pending > 0) {
        e.preventDefault();
        btn.textContent = 'Menyiapkan foto…';
        setTimeout(function () { form.requestSubmit ? form.requestSubmit() : form.submit(); }, 400);
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Mengirim…';
      document.getElementById('uploadStatus').hidden = false;
    });
  }

  // ---------- Form admin: hitung total otomatis ----------
  var pf = document.getElementById('priceForm');
  if (pf) {
    var PA = JSON.parse(pf.dataset.prices);
    var out = document.getElementById('totalOut');
    function calcAdmin() {
      var r = calc(PA, { category: pf.category.value, material: pf.material.value, dirt_level: pf.dirt_level.value, service: pf.service.value, handover: pf.handover.value });
      if (!r) { out.textContent = '—'; return; }
      out.textContent = rp(r.total + Math.round(Number(pf.extra_price.value) || 0));
    }
    pf.addEventListener('input', calcAdmin);
    pf.addEventListener('change', calcAdmin);
  }
})();
