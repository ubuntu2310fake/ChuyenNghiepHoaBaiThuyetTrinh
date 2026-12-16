/**
 * WinUI 3 Custom Components (Windows 11 Style)
 * Tuyệt đối không dùng alert(), confirm(), prompt() hay <select> mặc định trình duyệt.
 */
window.WinUI = (function () {
  function ensureToastContainer() {
    let c = document.getElementById('wui-toast-container');
    if (!c) {
      c = document.createElement('div');
      c.id = 'wui-toast-container';
      c.className = 'wui-toast-container';
      document.body.appendChild(c);
    }
    return c;
  }

  function toast(message, type = 'info', duration = 3200) {
    const container = ensureToastContainer();
    const el = document.createElement('div');
    el.className = `wui-toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function confirmDialog({
    title = 'Xác nhận',
    message = 'Bạn có chắc chắn muốn thực hiện?',
    confirmText = 'Xác nhận',
    cancelText = 'Hủy',
    danger = false
  }) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'wui-dialog-backdrop';
      backdrop.innerHTML = `
        <div class="wui-dialog" role="dialog" aria-modal="true">
          <div class="wui-dialog-body">
            <h3 class="wui-dialog-title"></h3>
            <p class="wui-dialog-content"></p>
          </div>
          <div class="wui-dialog-footer">
            <button type="button" class="wui-btn" data-role="cancel"></button>
            <button type="button" class="wui-btn ${danger ? 'wui-btn-danger' : 'wui-btn-primary'}" data-role="confirm"></button>
          </div>
        </div>
      `;
      backdrop.querySelector('.wui-dialog-title').textContent = title;
      backdrop.querySelector('.wui-dialog-content').textContent = message;
      backdrop.querySelector('[data-role="cancel"]').textContent = cancelText;
      backdrop.querySelector('[data-role="confirm"]').textContent = confirmText;

      document.body.appendChild(backdrop);
      requestAnimationFrame(() => backdrop.classList.add('show'));

      const close = (result) => {
        backdrop.classList.remove('show');
        setTimeout(() => backdrop.remove(), 170);
        resolve(result);
      };

      backdrop.querySelector('[data-role="cancel"]').onclick = () => close(false);
      backdrop.querySelector('[data-role="confirm"]').onclick = () => close(true);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close(false);
      });
    });
  }

  function alertDialog({ title = 'Thông báo', message = '', buttonText = 'Đã hiểu' }) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'wui-dialog-backdrop';
      backdrop.innerHTML = `
        <div class="wui-dialog" role="dialog" aria-modal="true">
          <div class="wui-dialog-body">
            <h3 class="wui-dialog-title"></h3>
            <p class="wui-dialog-content"></p>
          </div>
          <div class="wui-dialog-footer">
            <button type="button" class="wui-btn wui-btn-primary" data-role="ok"></button>
          </div>
        </div>
      `;
      backdrop.querySelector('.wui-dialog-title').textContent = title;
      backdrop.querySelector('.wui-dialog-content').textContent = message;
      backdrop.querySelector('[data-role="ok"]').textContent = buttonText;

      document.body.appendChild(backdrop);
      requestAnimationFrame(() => backdrop.classList.add('show'));

      const close = () => {
        backdrop.classList.remove('show');
        setTimeout(() => backdrop.remove(), 170);
        resolve();
      };

      backdrop.querySelector('[data-role="ok"]').onclick = close;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
    });
  }

  function initDropdown(containerEl, options, initialValue, onChange) {
    containerEl.classList.add('wui-dropdown');
    let currentValue = initialValue ?? (options[0] ? options[0].value : '');

    const getLabel = (val) => {
      const found = options.find((o) => String(o.value) === String(val));
      return found ? found.label : '';
    };

    containerEl.innerHTML = `
      <button type="button" class="wui-dropdown-trigger">
        <span class="wui-dropdown-label"></span>
        <svg class="wui-dropdown-chevron" viewBox="0 0 12 12" fill="none">
          <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <div class="wui-dropdown-menu"></div>
    `;

    const trigger = containerEl.querySelector('.wui-dropdown-trigger');
    const labelEl = containerEl.querySelector('.wui-dropdown-label');
    const menuEl = containerEl.querySelector('.wui-dropdown-menu');

    function renderItems() {
      labelEl.textContent = getLabel(currentValue);
      menuEl.innerHTML = '';
      options.forEach((opt) => {
        const item = document.createElement('div');
        item.className = 'wui-dropdown-item' + (String(opt.value) === String(currentValue) ? ' selected' : '');
        item.textContent = opt.label;
        item.onclick = (e) => {
          e.stopPropagation();
          currentValue = opt.value;
          renderItems();
          containerEl.classList.remove('open');
          if (typeof onChange === 'function') onChange(currentValue, opt);
        };
        menuEl.appendChild(item);
      });
    }

    trigger.onclick = (e) => {
      e.stopPropagation();
      document.querySelectorAll('.wui-dropdown.open').forEach((d) => {
        if (d !== containerEl) d.classList.remove('open');
      });
      containerEl.classList.toggle('open');
    };

    renderItems();

    return {
      getValue: () => currentValue,
      setValue: (val) => {
        currentValue = val;
        renderItems();
      }
    };
  }

  document.addEventListener('click', () => {
    document.querySelectorAll('.wui-dropdown.open').forEach((d) => d.classList.remove('open'));
  });

  return { toast, confirmDialog, alertDialog, initDropdown };
})();
