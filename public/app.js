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

  var form = document.getElementById('orderForm');
  if (form) {
    var est = document.getElementById('estimate');
    var table = JSON.parse(est.dataset.est);
    function updateEst() {
      var m = form.querySelector('input[name=material]:checked');
      var s = form.querySelector('input[name=service]:checked');
      if (m && s) est.querySelector('b').textContent = table[m.value + '|' + s.value];
    }
    form.addEventListener('change', function (e) {
      updateEst();
      var t = e.target;
      if (t.name === 'material') show('materialErr', false);
      if (t.type === 'file') {
        var all = Array.prototype.every.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files.length; });
        if (all) show('photoErr', false);
        t.closest('[data-photo]').classList.remove('err');
      }
      if (t.closest('.field')) t.closest('.field').classList.remove('err');
    });
    form.addEventListener('input', function (e) {
      if (e.target.closest('.field')) e.target.closest('.field').classList.remove('err');
    });
    updateEst();

    function show(id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; }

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
      var mat = form.querySelector('input[name=material]:checked');
      show('materialErr', !mat);
      if (!mat) bad(document.getElementById('materialErr'));
      if (first) {
        first.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (first.focus && first.tagName === 'INPUT') setTimeout(function () { first.focus({ preventScroll: true }); }, 300);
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
    var prices = JSON.parse(pf.dataset.servicePrices);
    var out = document.getElementById('totalOut');
    var fmt = new Intl.NumberFormat('id-ID');
    function calc() {
      var mp = pf.material_price.value;
      if (mp === '') { out.textContent = '—'; return; }
      var t = Number(mp) + Number(pf.extra_price.value || 0) + (prices[pf.service.value] || 0);
      out.textContent = 'Rp' + fmt.format(t);
    }
    pf.addEventListener('input', calc);
    pf.addEventListener('change', calc);
  }
})();
