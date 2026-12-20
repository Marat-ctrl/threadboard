type Dropdown = { trigger: HTMLButtonElement; label: HTMLSpanElement };
const controls = new WeakMap<HTMLSelectElement, Dropdown>();
let sequence = 0;
let dismissActive: ((restore?: boolean) => void) | null = null;

export function syncDropdown(select: HTMLSelectElement) {
  const control = controls.get(select);
  if (!control) return;
  control.label.textContent = select.selectedOptions[0]?.textContent ?? '';
  control.trigger.disabled = select.disabled;
  control.trigger.dataset.appearance = select.dataset.appearance ?? '';
}

export function mountDropdown(select: HTMLSelectElement) {
  if (controls.has(select)) { syncDropdown(select); return; }
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'dropdown-trigger';
  trigger.classList.add(...select.classList);
  const name = select.getAttribute('aria-label') ?? 'Choose an option';
  trigger.setAttribute('aria-label',name);
  trigger.setAttribute('aria-haspopup','listbox');
  trigger.setAttribute('aria-expanded','false');
  if (select.id) trigger.id = select.id + '-button';
  if (select.dataset.dropdownKey) trigger.dataset.dropdownKey = select.dataset.dropdownKey;
  const label = document.createElement('span');
  label.className = 'dropdown-value';
  const arrow = document.createElement('span');
  arrow.className = 'dropdown-arrow';
  arrow.setAttribute('aria-hidden','true');
  trigger.append(label,arrow);
  select.after(trigger);
  select.hidden = true;
  select.tabIndex = -1;
  controls.set(select,{trigger,label});
  syncDropdown(select);
  select.addEventListener('change', () => syncDropdown(select));

  let close: ((restore?: boolean) => void) | null = null;
  function open() {
    if (close || select.disabled) return;
    const choices = Array.from(select.options).filter(option => !option.disabled && !option.hidden);
    if (!choices.length) return;
    dismissActive?.();
    const list = document.createElement('div');
    list.id = 'dropdown-options-' + ++sequence;
    list.className = 'dropdown-options';
    list.popover = 'manual';
    list.tabIndex = -1;
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label',name);
    if (choices.some(choice=>choice.dataset.stroke)) list.classList.add('stroke-options');

    function choose(index: number) {
      const choice = choices[index];
      if (!choice) return;
      close?.();
      if (select.value !== choice.value) {
        select.value = choice.value;
        syncDropdown(select);
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }
      const key = trigger.dataset.dropdownKey;
      const currentTrigger = trigger.isConnected ? trigger : key
        ? document.querySelector<HTMLButtonElement>(`button[data-dropdown-key="${CSS.escape(key)}"]`) : null;
      currentTrigger?.focus({preventScroll:true});
    }

    const items = choices.map((choice,index) => {
      const item = document.createElement('div');
      item.id = list.id + '-item-' + index;
      item.className = 'dropdown-item';
      item.setAttribute('role','option');
      item.setAttribute('aria-selected',String(choice === select.selectedOptions[0]));
      const mark = document.createElement('span');
      mark.className = 'dropdown-check';
      mark.setAttribute('aria-hidden','true');
      mark.textContent = '✓';
      if (choice.dataset.glyph) {
        mark.className = 'dropdown-glyph';
        mark.textContent = choice.dataset.glyph;
      }
      if (choice.dataset.stroke) {
        mark.className = 'dropdown-stroke';
        mark.style.height = `${Math.max(1,Math.min(9, Number(choice.dataset.stroke) * .48))}px`;
      }
      const text = document.createElement('span');
      text.textContent = choice.textContent;
      if (choice.dataset.fontStyle) text.style.fontFamily = choice.dataset.fontStyle;
      item.append(mark,text);
      item.onclick = () => choose(index);
      list.append(item);
      return item;
    });
    trigger.after(list);
    trigger.setAttribute('aria-controls',list.id);
    trigger.setAttribute('aria-expanded','true');
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const nominalHeight = Math.min(296, choices.length * 34 + 10);
    const opensUp = below < nominalHeight && above > below;
    const width = Math.min(Math.max(154, rect.width), window.innerWidth - 20);
    list.style.width = `${width}px`;
    list.style.left = `${Math.max(10, Math.min(rect.left, window.innerWidth - width - 10))}px`;
    list.style.maxHeight = `${Math.min(296, Math.max(62, opensUp ? above : below))}px`;
    if (opensUp) list.style.bottom = `${window.innerHeight - rect.top + 6}px`;
    else list.style.top = `${rect.bottom + 6}px`;

    function pointerOutside(event: PointerEvent) {
      if (event.target instanceof Node && !list.contains(event.target) && !trigger.contains(event.target)) close?.();
    }
    function scrolled(event: Event) { if (event.target !== list) close?.(); }
    function resized() { close?.(); }
    const stop = (restore = false) => {
      close = null;
      if (dismissActive === stop) dismissActive = null;
      document.removeEventListener('pointerdown',pointerOutside,true);
      document.removeEventListener('scroll',scrolled,true);
      window.removeEventListener('resize',resized);
      trigger.removeAttribute('aria-controls');
      trigger.setAttribute('aria-expanded','false');
      if (list.matches(':popover-open')) list.hidePopover();
      list.remove();
      if (restore) trigger.focus({preventScroll:true});
    };
    close = stop;
    dismissActive = stop;
    document.addEventListener('pointerdown',pointerOutside,true);
    document.addEventListener('scroll',scrolled,true);
    window.addEventListener('resize',resized);
    let index = Math.max(0,choices.indexOf(select.selectedOptions[0]));
    function highlight(next: number) {
      items[index].classList.remove('current');
      index = next;
      items[index].classList.add('current');
      list.setAttribute('aria-activedescendant',items[index].id);
      const item = items[index];
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
      }
    }
    let typed = '', lastKey = 0;
    list.onkeydown = event => {
      if (event.key === 'Tab') { close?.(true); return; }
      let next = index;
      if (event.key === 'ArrowDown') next = (index + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else if (event.key === 'Escape') close?.(true);
      else if (event.key === 'Enter' || event.key === ' ') choose(index);
      else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing) {
        const time = performance.now();
        typed = (time - lastKey > 650 ? '' : typed) + event.key.toLocaleLowerCase();
        lastKey = time;
        const found = choices.findIndex(choice=>choice.textContent.toLocaleLowerCase().startsWith(typed));
        if (found >= 0) next = found;
      } else return;
      event.preventDefault();
      event.stopPropagation();
      if (close) highlight(next);
    };
    list.showPopover();
    list.focus({preventScroll:true});
    highlight(index);
  }
  trigger.onclick = () => { if (close) close(true); else open(); };
  trigger.onkeydown = event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    open();
  };
}
