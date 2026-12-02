(function () {
  var fmt = new Intl.NumberFormat('id-ID');
  function rp(n) { return (n < 0 ? '−Rp' : 'Rp') + fmt.format(Math.abs(n)); }

  // ---------- Perkecil foto agar upload cepat dari HP ----------
  var MAX = 1600;
  var pending = 0;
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
  document.addEventListener('change', function (e) {
    var input = e.target;
    if (input.type !== 'file' || !input.closest('[data-photo]')) return;
    var box = input.closest('[data-photo]');
    var img = box.querySelector('.ph-img');
    var f = input.files && input.files[0];
    box.classList.remove('err');
    if (!f) { box.classList.remove('has'); img.style.backgroundImage = ''; return; }
    box.classList.add('has');
    var pf2 = box.closest('[data-photo-form]');
    if (pf2 && !pf2.querySelector('[data-photo]:not(.has)')) pf2.querySelector('[data-photo-err]').hidden = true;
    img.style.backgroundImage = 'url(' + URL.createObjectURL(f) + ')';
    pending++;
    compress(f).then(function (out) {
      if (out !== f) { try { var dt = new DataTransfer(); dt.items.add(out); input.files = dt.files; } catch (err) {} }
    }).finally(function () { pending--; });
  });

  // ---------- Hitung harga (sama dengan src/helpers.js) ----------
  function itemPrice(P, v) {
    if (P.categories[v.category] == null) return null;
    var t = P.categories[v.category];
    if (P.noMaterial.indexOf(v.category) < 0) t += P.materials[v.material] || 0;
    t += P.dirt[v.dirt_level] || 0;
    t += P.services[v.service] || 0;
    return t;
  }
  function afterHours(P, time) {
    var m = /^(\d{2}):(\d{2})/.exec(time || '');
    if (!m) return false;
    var mins = +m[1] * 60 + +m[2];
    return mins < P.open * 60 || mins > P.close * 60;
  }

  // ---------- Form pesanan customer ----------
  var form = document.getElementById('orderForm');
  if (form) {
    var P = JSON.parse(form.dataset.prices);
    var maxItems = +form.dataset.maxItems || 10;
    var list = document.getElementById('items');
    var tpl = document.getElementById('itemTpl');
    var addBtn = document.getElementById('addItem');
    var next = 1;

    function checked(scope, field) {
      var el = scope.querySelector('input[name$="[' + field + ']"]:checked');
      return el ? el.value : '';
    }
    function itemValues(card) {
      return { category: checked(card, 'category'), material: checked(card, 'material'), dirt_level: checked(card, 'dirt_level'), service: checked(card, 'service') };
    }
    function needsMaterial(card) { var c = checked(card, 'category'); return !c || P.noMaterial.indexOf(c) < 0; }
    function cards() { return Array.prototype.slice.call(list.querySelectorAll('[data-item]')); }

    function refresh() {
      var all = cards();
      var total = 0, ready = 0, incomplete = false;
      var bill = document.getElementById('bill');
      bill.innerHTML = '';
      function line(label, val, cls) {
        var li = document.createElement('li');
        if (cls) li.className = cls;
        li.innerHTML = '<span></span><span></span>';
        li.children[0].textContent = label; li.children[1].textContent = val;
        bill.appendChild(li);
      }
      all.forEach(function (card, idx) {
        card.querySelector('.item-title').textContent = 'Sepatu ' + (idx + 1);
        card.querySelector('[data-remove]').hidden = all.length === 1;
        card.querySelector('[data-material-block]').hidden = !needsMaterial(card);
        var v = itemValues(card);
        var p = itemPrice(P, v);
        card.querySelector('[data-subtotal]').textContent = p == null ? '–' : rp(p);
        if (p != null) {
          total += p; ready++;
          if ((needsMaterial(card) && !v.material) || !v.dirt_level) incomplete = true;
          var lab = card.querySelector('input[name$="[category]"]:checked').closest('label').querySelector('b').textContent;
          line('Sepatu ' + (idx + 1) + ': ' + lab, rp(p));
        } else incomplete = true;
      });
      var time = form.elements.pickup_time.value;
      var ah = afterHours(P, time);
      document.getElementById('afterHoursNote').hidden = !ah;
      if (ah) { total += P.fee; line('Di luar jam operasional', rp(P.fee)); }
      document.getElementById('addressField').hidden = (form.querySelector('input[name=method]:checked') || {}).value !== 'jemput';
      addBtn.hidden = all.length >= maxItems;

      var est = document.getElementById('estimate');
      var billCard = document.getElementById('billCard');
      if (!ready) { est.querySelector('b').textContent = 'Pilih jenis cucian'; billCard.hidden = true; return; }
      line('Total (' + all.length + ' sepatu)', rp(total), 'bill-total');
      billCard.hidden = false;
      est.querySelector('b').textContent = rp(total) + (incomplete ? '*' : '');
      document.getElementById('estLabel').textContent = incomplete ? 'Total sementara' : 'Total · ' + all.length + ' sepatu';
    }

    addBtn.addEventListener('click', function () {
      var html = tpl.innerHTML.replace(/__i__/g, String(next++));
      var wrap = document.createElement('div');
      wrap.innerHTML = html;
      var card = wrap.firstElementChild;
      list.appendChild(card);
      refresh();
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    list.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-remove]');
      if (!btn) return;
      var card = btn.closest('[data-item]');
      if (cards().length > 1 && confirm('Hapus ' + card.querySelector('.item-title').textContent + '?')) { card.remove(); refresh(); }
    });

    function showErr(scope, key, on) { var el = scope.querySelector('[data-err-for="' + key + '"]'); if (el) el.hidden = !on; }

    form.addEventListener('change', function (e) {
      var t = e.target;
      var card = t.closest('[data-item]');
      if (card) {
        var m = /\[(\w+)\]$/.exec(t.name || '');
        if (m) showErr(card, m[1], false);
        if (t.type === 'file') {
          var all = Array.prototype.every.call(card.querySelectorAll('input[type=file]'), function (i) { return i.files.length; });
          if (all) showErr(card, 'photos', false);
        }
      }
      if (t.closest('.field')) t.closest('.field').classList.remove('err');
      refresh();
    });
    form.addEventListener('input', function (e) {
      if (e.target.closest('.field')) e.target.closest('.field').classList.remove('err');
    });
    refresh();

    // Cek isian dengan pesan yang ramah, lalu arahkan ke bagian yang kurang
    function validate() {
      var first = null;
      function bad(el) { if (!first) first = el; }
      function fieldErr(input, cond) { if (cond) { input.closest('.field').classList.add('err'); bad(input); } }
      fieldErr(form.elements.name, !form.elements.name.value.trim());
      fieldErr(form.elements.phone, form.elements.phone.value.replace(/\D/g, '').length < 9);
      cards().forEach(function (card) {
        var miss = false;
        card.querySelectorAll('[data-photo]').forEach(function (box) {
          if (!box.querySelector('input').files.length) { box.classList.add('err'); miss = true; }
        });
        showErr(card, 'photos', miss);
        if (miss) bad(card.querySelector('.photos'));
        var v = itemValues(card);
        [['category', !v.category], ['material', needsMaterial(card) && !v.material], ['dirt_level', !v.dirt_level]].forEach(function (c) {
          showErr(card, c[0], c[1]);
          if (c[1]) bad(card.querySelector('[data-err-for="' + c[0] + '"]'));
        });
      });
      fieldErr(form.elements.pickup_date, !form.elements.pickup_date.value);
      fieldErr(form.elements.pickup_time, !form.elements.pickup_time.value);
      var addr = document.getElementById('addressField');
      if (!addr.hidden && !form.elements.address.value.trim()) { addr.classList.add('err'); bad(form.elements.address); }
      if (first) {
        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (first.focus && /INPUT|TEXTAREA|SELECT/.test(first.tagName)) setTimeout(function () { first.focus({ preventScroll: true }); }, 300);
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

  // ---------- Form foto hasil (admin) ----------
  document.querySelectorAll('[data-photo-form]').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      var missing = false;
      f.querySelectorAll('[data-photo]').forEach(function (box) {
        if (!box.classList.contains('has')) { box.classList.add('err'); missing = true; }
      });
      f.querySelector('[data-photo-err]').hidden = !missing;
      if (missing) { e.preventDefault(); return; }
      var btn = f.querySelector('button[type=submit]');
      if (pending > 0) {
        e.preventDefault();
        btn.textContent = 'Menyiapkan foto…';
        setTimeout(function () { f.requestSubmit ? f.requestSubmit() : f.submit(); }, 400);
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Mengunggah…';
      f.querySelector('[data-upload-status]').hidden = false;
    });
  });

  // ---------- Form admin: hitung total otomatis ----------
  var pf = document.getElementById('priceForm');
  if (pf) {
    var PA = JSON.parse(pf.dataset.prices);
    var out = document.getElementById('totalOut');
    var feeOut = document.getElementById('feeOut');
    function sel(scope, f) { var el = scope.querySelector('select[name$="[' + f + ']"]'); return el ? el.value : ''; }
    function calcAdmin() {
      var total = 0;
      pf.querySelectorAll('[data-aitem]').forEach(function (card) {
        var p = itemPrice(PA, { category: sel(card, 'category'), material: sel(card, 'material'), dirt_level: sel(card, 'dirt_level'), service: sel(card, 'service') }) || 0;
        card.querySelector('[data-subtotal]').textContent = rp(p);
        total += p;
      });
      var ah = afterHours(PA, pf.pickup_time.value);
      if (ah) total += PA.fee;
      feeOut.textContent = ah ? 'termasuk biaya luar jam ' + rp(PA.fee) : '';
      out.textContent = rp(total + Math.round(Number(pf.extra_price.value) || 0));
    }
    pf.addEventListener('input', calcAdmin);
    pf.addEventListener('change', calcAdmin);
    pf.querySelectorAll('[data-aitem] input[type=checkbox]').forEach(function (cb) {
      cb.addEventListener('change', function () { cb.closest('[data-aitem]').classList.toggle('done', cb.checked); });
    });
  }
})();
