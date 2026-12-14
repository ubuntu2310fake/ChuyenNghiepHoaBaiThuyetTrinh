/**
 * Win11 Custom Dropdown Component (không dùng <select> mặc định của trình duyệt)
 */
class WuiDropdown {
  constructor(container, options = {}) {
    this.container = typeof container === 'string' ? document.querySelector(container) : container;
    this.items = options.items || [];
    this.value = options.value ?? (this.items[0] ? this.items[0].value : null);
    this.placeholder = options.placeholder || 'Chọn một mục';
    this.onChange = options.onChange || (() => {});

    this.render();
    this.bindEvents();
  }

  getSelectedItem() {
    return this.items.find((i) => String(i.value) === String(this.value)) || null;
  }

  setItems(items, newValue) {
    this.items = items || [];
    if (newValue !== undefined) {
      this.value = newValue;
    } else if (!this.getSelectedItem() && this.items[0]) {
      this.value = this.items[0].value;
    }
    this.render();
  }

  setValue(val, triggerChange = false) {
    this.value = val;
    this.updateSelectionUI();
    if (triggerChange) {
      this.onChange(this.value, this.getSelectedItem());
    }
  }

  render() {
    if (!this.container) return;
    this.container.classList.add('wui-dropdown');

    const selected = this.getSelectedItem();
    const avatarHtml = selected && selected.avatar
      ? `<img class="wui-dropdown-avatar" src="${selected.avatar}" alt="" />`
      : '';
    const labelText = selected ? selected.label : this.placeholder;

    this.container.innerHTML = `
      <button type="button" class="wui-dropdown-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="wui-dropdown-value">
          ${avatarHtml}
          <span class="wui-dropdown-value-text">${this.escapeHtml(labelText)}</span>
        </span>
        <svg class="wui-dropdown-chevron" viewBox="0 0 16 16" fill="none">
          <path d="M4 6L8 10L12 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <ul class="wui-dropdown-menu" role="listbox">
        ${this.items
          .map((item) => {
            const isSelected = String(item.value) === String(this.value);
            const itemAvatar = item.avatar
              ? `<img class="wui-dropdown-avatar" src="${item.avatar}" alt="" />`
              : '';
            return `
              <li class="wui-dropdown-item ${isSelected ? 'selected' : ''}" role="option" data-value="${this.escapeHtml(String(item.value))}" aria-selected="${isSelected}">
                ${itemAvatar}
                <span>${this.escapeHtml(item.label)}</span>
              </li>
            `;
          })
          .join('')}
      </ul>
    `;

    this.triggerEl = this.container.querySelector('.wui-dropdown-trigger');
    this.menuEl = this.container.querySelector('.wui-dropdown-menu');
  }

  updateSelectionUI() {
    if (!this.container) return;
    const selected = this.getSelectedItem();
    const valueEl = this.container.querySelector('.wui-dropdown-value');
    if (valueEl) {
      const avatarHtml = selected && selected.avatar
        ? `<img class="wui-dropdown-avatar" src="${selected.avatar}" alt="" />`
        : '';
      const labelText = selected ? selected.label : this.placeholder;
      valueEl.innerHTML = `${avatarHtml}<span class="wui-dropdown-value-text">${this.escapeHtml(labelText)}</span>`;
    }

    const items = this.container.querySelectorAll('.wui-dropdown-item');
    items.forEach((el) => {
      const match = String(el.dataset.value) === String(this.value);
      el.classList.toggle('selected', match);
      el.setAttribute('aria-selected', match ? 'true' : 'false');
    });
  }

  bindEvents() {
    if (!this.container) return;

    this.container.addEventListener('click', (e) => {
      const trigger = e.target.closest('.wui-dropdown-trigger');
      if (trigger) {
        e.stopPropagation();
        const isOpen = this.container.classList.contains('open');
        WuiDropdown.closeAll(this.container);
        this.toggle(!isOpen);
        return;
      }

      const itemEl = e.target.closest('.wui-dropdown-item');
      if (itemEl) {
        e.stopPropagation();
        const val = itemEl.dataset.value;
        const orig = this.items.find((i) => String(i.value) === String(val));
        this.value = orig ? orig.value : val;
        this.updateSelectionUI();
        this.toggle(false);
        this.onChange(this.value, orig || null);
      }
    });

    if (!WuiDropdown._globalBound) {
      document.addEventListener('click', () => WuiDropdown.closeAll());
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') WuiDropdown.closeAll();
      });
      WuiDropdown._globalBound = true;
    }
  }

  toggle(open) {
    this.container.classList.toggle('open', open);
    if (this.triggerEl) {
      this.triggerEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }

  static closeAll(except = null) {
    document.querySelectorAll('.wui-dropdown.open').forEach((el) => {
      if (el !== except) {
        el.classList.remove('open');
        const btn = el.querySelector('.wui-dropdown-trigger');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

window.WuiDropdown = WuiDropdown;
