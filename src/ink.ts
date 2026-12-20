const colors = [
  ['Ink','#202632'],['Slate','#53647b'],['Silver','#94a3b8'],['Chalk','#f1f5f9'],
  ['Indigo','#536da4'],['Cobalt','#3262c9'],['Lagoon','#087b96'],['Teal','#168c77'],
  ['Pine','#416b42'],['Moss','#6b8c49'],['Gold','#b17a19'],['Clay','#c56a43'],
  ['Brick','#b54343'],['Rose','#c2577a'],['Plum','#85558f'],['Lavender','#a584cf'],
] as const;
const hex = /^#[0-9a-f]{6}$/i;

export function makeInkPalette(initial:string,onChange:(color:string)=>void) {
  const root = document.createElement('div');
  root.className = 'ink-picker';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ink-trigger';
  trigger.setAttribute('aria-label','Annotation color');
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-controls','annotation-colors');
  trigger.setAttribute('aria-expanded','false');
  const sample = document.createElement('span');
  sample.className = 'ink-sample';
  const value = document.createElement('span');
  value.textContent = 'Color';
  trigger.append(sample,value);
  const panel = document.createElement('div');
  panel.id = 'annotation-colors';
  panel.className = 'ink-panel';
  panel.popover = 'auto';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','Color palette');
  const heading = document.createElement('strong');
  heading.textContent = 'Ink palette';
  const swatches = document.createElement('div');
  swatches.className = 'ink-swatches';
  const custom = document.createElement('form');
  custom.className = 'ink-custom';
  const input = document.createElement('input');
  input.setAttribute('aria-label','HEX color');
  input.maxLength = 7;
  input.placeholder = '#536DA4';
  input.pattern = '#?[0-9a-fA-F]{6}';
  input.required = true;
  input.spellcheck = false;
  const apply = document.createElement('button');
  apply.type = 'submit';
  apply.textContent = 'Apply';
  custom.append(input,apply);
  panel.append(heading,swatches,custom);
  root.append(trigger,panel);

  function select(color:string, commit = true) {
    if (!hex.test(color)) return;
    color = color.toLowerCase();
    sample.style.backgroundColor = color;
    trigger.title = 'Annotation color · ' + color.toUpperCase();
    input.value = color.toUpperCase();
    for (const swatch of swatches.querySelectorAll<HTMLButtonElement>('button')) {
      swatch.setAttribute('aria-pressed',String(swatch.dataset.color === color));
    }
    if (commit) {
      onChange(color);
      panel.hidePopover();
      trigger.focus({preventScroll:true});
    }
  }
  for (const [name,color] of colors) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.title = name + ' · ' + color.toUpperCase();
    swatch.setAttribute('aria-label',name);
    swatch.dataset.color = color;
    swatch.style.backgroundColor = color;
    swatch.onclick = () => select(color);
    swatches.append(swatch);
  }
  custom.onsubmit = event => {
    event.preventDefault();
    const value = input.value.trim();
    select(value.startsWith('#') ? value : '#' + value);
  };
  trigger.onclick = () => {
    const position = trigger.getBoundingClientRect();
    panel.style.left = `${Math.max(8,Math.min(position.left, innerWidth - 248))}px`;
    panel.style.bottom = `${innerHeight - position.top + 8}px`;
    panel.togglePopover();
    if (panel.matches(':popover-open')) {
      (swatches.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? swatches.querySelector('button'))?.focus({preventScroll:true});
    }
  };
  panel.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(panel.matches(':popover-open'))));
  panel.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      panel.hidePopover(); trigger.focus({preventScroll:true}); return;
    }
    if (!(event.target instanceof HTMLButtonElement) || event.target.parentElement !== swatches) return;
    const buttons = Array.from(swatches.querySelectorAll('button'));
    const current = buttons.indexOf(event.target);
    const direction = ({ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4})[event.key as 'ArrowLeft'];
    if (!direction) return;
    event.preventDefault();
    buttons[(current+direction+buttons.length)%buttons.length]?.focus({preventScroll:true});
  };
  select(initial,false);
  return {root, close:()=>{ if (panel.matches(':popover-open')) panel.hidePopover(); }};
}
