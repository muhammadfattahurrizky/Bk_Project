/* Cyber Smart Run — Global Comic Popup (classic script, tanpa dependency)
 * API (semua mengembalikan Promise):
 *   showAlert(msg|opts)   -> Promise<void>      (opts.type: info|success|warning|error)
 *   showSuccess / showError / showWarning / showInfo (msg|opts)
 *   showConfirm(msg|opts) -> Promise<boolean>   (true = lanjut, false = batal)
 *   showPrompt(opts)      -> Promise<string|null> (null = batal)
 * opts: { title, message, confirmText, cancelText, danger, onConfirm: async () => {...} }
 */
(function (w, d) {
  'use strict';
  if (w.Popup) return;

  var TYPES = {
    success: { icon: '✓', title: 'Berhasil!', ok: 'Mengerti' },
    error: { icon: '✕', title: 'Terjadi Kesalahan!', ok: 'Mengerti' },
    warning: { icon: '!', title: 'Perhatian!', ok: 'Mengerti' },
    info: { icon: 'i', title: 'Informasi', ok: 'Mengerti' },
    confirm: { icon: '?', title: 'Konfirmasi', ok: 'Lanjutkan' },
    prompt: { icon: '✎', title: 'Masukkan Data', ok: 'Simpan' },
  };
  var FOCUSABLE = 'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[href],[tabindex]:not([tabindex="-1"])';
  var queue = [];
  var active = null;
  var seq = 0;

  function norm(a, b) {
    var o = a && typeof a === 'object' ? Object.assign({}, a) : Object.assign({ message: a == null ? '' : String(a) }, b || {});
    return o;
  }

  function enqueue(cfg) {
    var key = [cfg.kind, cfg.type, cfg.title, cfg.message].join('|');
    // Cegah duplikasi akibat event terpanggil berkali-kali
    if (active && active.key === key) return active.promise;
    for (var i = 0; i < queue.length; i++) if (queue[i].key === key) return queue[i].promise;
    var item = { cfg: cfg, key: key };
    item.promise = new Promise(function (resolve, reject) {
      item.resolve = resolve;
      item.reject = reject;
    });
    queue.push(item);
    if (!active) next();
    return item.promise;
  }

  function next() {
    if (active || !queue.length) return;
    render(queue.shift());
  }

  function el(tag, cls, text) {
    var n = d.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function render(item) {
    var c = item.cfg;
    var t = TYPES[c.type] || TYPES.info;
    var uid = 'csrp' + ++seq;
    var busy = false;
    var input = null;
    var errEl = null;
    active = item;

    var root = el('div', 'csr-popup-root');
    var backdrop = el('div', 'csr-popup-backdrop');
    var box = el('div', 'csr-popup csr-popup--' + c.type + (c.danger ? ' is-danger' : ''));
    box.setAttribute('role', c.type === 'error' ? 'alertdialog' : 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', uid + 't');
    box.setAttribute('aria-describedby', uid + 'm');
    box.tabIndex = -1;

    var closeBtn = el('button', 'csr-popup__close', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Tutup');
    var icon = el('div', 'csr-popup__icon', t.icon);
    icon.setAttribute('aria-hidden', 'true');
    var title = el('h2', 'csr-popup__title', c.title || t.title);
    title.id = uid + 't';
    var msg = el('p', 'csr-popup__msg', c.message);
    msg.id = uid + 'm';

    box.appendChild(closeBtn);
    box.appendChild(icon);
    box.appendChild(title);
    box.appendChild(msg);

    if (c.kind === 'prompt') {
      var wrap = el('div', 'csr-popup__field');
      var label = el('label', 'csr-popup__label', c.label || '');
      input = c.multiline ? el('textarea', 'csr-popup__input') : el('input', 'csr-popup__input');
      if (!c.multiline) input.type = c.inputType || 'text';
      else input.rows = 4;
      input.id = uid + 'i';
      label.setAttribute('for', input.id);
      input.placeholder = c.placeholder || '';
      input.value = c.value || '';
      if (c.maxLength) input.maxLength = c.maxLength;
      errEl = el('p', 'csr-popup__error');
      errEl.setAttribute('role', 'alert');
      if (c.label) wrap.appendChild(label);
      wrap.appendChild(input);
      wrap.appendChild(errEl);
      box.appendChild(wrap);
    }

    var actions = el('div', 'csr-popup__actions');
    var cancelBtn = null;
    if (c.kind !== 'alert') {
      cancelBtn = el('button', 'csr-btn csr-btn--ghost', c.cancelText || 'Batal');
      cancelBtn.type = 'button';
      actions.appendChild(cancelBtn);
    }
    var okBtn = el('button', 'csr-btn ' + (c.danger ? 'csr-btn--danger' : 'csr-btn--primary'));
    okBtn.type = 'button';
    var okLabel = el('span', 'csr-btn__label', c.confirmText || t.ok);
    okBtn.appendChild(okLabel);
    actions.appendChild(okBtn);
    box.appendChild(actions);

    root.appendChild(backdrop);
    root.appendChild(box);
    var mount = d.fullscreenElement || d.body; // agar tetap tampil saat game fullscreen
    var prevFocus = d.activeElement;
    mount.appendChild(root);
    d.documentElement.classList.add('csr-popup-lock');
    requestAnimationFrame(function () { root.classList.add('is-open'); });

    function setBusy(v) {
      busy = v;
      okBtn.classList.toggle('is-loading', v);
      okBtn.disabled = v;
      if (cancelBtn) cancelBtn.disabled = v;
      closeBtn.disabled = v;
      if (input) input.disabled = v;
    }

    function settle(value, error) {
      w.removeEventListener('keydown', onKey, true);
      w.removeEventListener('keyup', onKeyUp, true);
      root.classList.remove('is-open');
      root.classList.add('is-closing');
      setTimeout(function () {
        if (root.parentNode) root.parentNode.removeChild(root);
        if (!queue.length) d.documentElement.classList.remove('csr-popup-lock');
        try { if (prevFocus && prevFocus.focus && d.contains(prevFocus)) prevFocus.focus(); } catch (e) {}
        active = null;
        next();
      }, 160);
      if (error) item.reject(error);
      else item.resolve(value);
    }

    var cancelValue = c.kind === 'confirm' ? false : c.kind === 'prompt' ? null : undefined;

    function cancel() { if (!busy) settle(cancelValue); }

    async function accept() {
      if (busy) return;
      var value;
      if (c.kind === 'prompt') {
        value = input.value.trim();
        var msgErr = '';
        if (c.required !== false && !value) msgErr = c.requiredMessage || 'Kolom ini wajib diisi.';
        else if (typeof c.validate === 'function') msgErr = c.validate(value) || '';
        if (msgErr) {
          errEl.textContent = msgErr;
          input.classList.add('is-invalid');
          input.focus();
          return;
        }
      } else if (c.kind === 'confirm') {
        value = true;
      }
      if (typeof c.onConfirm === 'function') {
        setBusy(true); // popup tidak menutup sebelum proses selesai
        try {
          await c.onConfirm(value);
        } catch (err) {
          return settle(undefined, err);
        }
      }
      settle(value);
    }

    okBtn.addEventListener('click', accept);
    if (cancelBtn) cancelBtn.addEventListener('click', cancel);
    closeBtn.addEventListener('click', cancel);
    if (input) input.addEventListener('input', function () { errEl.textContent = ''; input.classList.remove('is-invalid'); });
    backdrop.addEventListener('click', function () { if (c.backdropClose) cancel(); });

    function onKey(e) {
      e.stopPropagation(); // jangan bocor ke kontrol game / halaman
      if (e.key === 'Escape') {
        if (c.escapable !== false) { e.preventDefault(); cancel(); }
        return;
      }
      if (e.key === 'Tab') {
        var f = [].filter.call(box.querySelectorAll(FOCUSABLE), function (n) { return n.offsetParent !== null; });
        if (!f.length) { e.preventDefault(); return; }
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (d.activeElement === first || !box.contains(d.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (d.activeElement === last || !box.contains(d.activeElement))) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key === 'Enter' && input && e.target === input && (!c.multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        accept();
      }
    }
    function onKeyUp(e) { e.stopPropagation(); }
    w.addEventListener('keydown', onKey, true);
    w.addEventListener('keyup', onKeyUp, true);

    setTimeout(function () {
      var target = input || (c.danger && cancelBtn ? cancelBtn : okBtn);
      target.focus();
      if (input && input.select) input.select();
    }, 30);
  }

  function make(kind, type, defaults) {
    return function (a, b) {
      var o = norm(a, b);
      return enqueue(Object.assign({ kind: kind, type: type }, defaults, o, { kind: kind }));
    };
  }

  var api = {
    showSuccess: make('alert', 'success', { backdropClose: true }),
    showError: make('alert', 'error', { backdropClose: true }),
    showWarning: make('alert', 'warning', { backdropClose: true }),
    showInfo: make('alert', 'info', { backdropClose: true }),
    showAlert: function (a, b) {
      var o = norm(a, b);
      return enqueue(Object.assign({ type: 'info', backdropClose: true }, o, { kind: 'alert' }));
    },
    showConfirm: function (a, b) {
      var o = norm(a, b);
      // backdrop TIDAK menutup konfirmasi agar tidak membatalkan tanpa sengaja
      return enqueue(Object.assign({ backdropClose: false }, o, { kind: 'confirm', type: 'confirm' }));
    },
    showPrompt: function (a, b) {
      var o = norm(a, b);
      return enqueue(Object.assign({ backdropClose: false }, o, { kind: 'prompt', type: 'prompt' }));
    },
  };

  w.Popup = api;
  Object.keys(api).forEach(function (k) { w[k] = api[k]; });
})(window, document);
