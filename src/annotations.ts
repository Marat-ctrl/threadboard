import type { Mark, ShapeKind, TextFont } from './model.js';

export const annotationNS = 'http://www.w3.org/2000/svg';
export type MarkTool = Mark['kind'] | 'erase';
export type MarkPoint = { x: number; y: number };
export type MarkBounds = { x: number; y: number; width: number; height: number };

export const annotationTools: readonly { tool: MarkTool; label: string; icon: string }[] = [
  { tool: 'pen', label: 'Pen', icon: 'M3 11.5l-.5 2.5 2.5-.5 8-8-2-2-8 8ZM9.7 4.7l2 2' },
  { tool: 'line', label: 'Draw line', icon: 'M3 13 13 3M3 13h.01M13 3h.01' },
  { tool: 'rect', label: 'Draw rectangle', icon: 'M3 4h10v8H3z' },
  { tool: 'ellipse', label: 'Draw ellipse', icon: 'M13.5 8a5.5 4 0 1 1-11 0 5.5 4 0 1 1 11 0' },
  { tool: 'text', label: 'Add canvas text', icon: 'M3 5V3h10v2M8 3v10M5.5 13h5' },
  { tool: 'erase', label: 'Erase annotation', icon: 'm4.5 12.5-2-2a1 1 0 0 1 0-1.4L8 3.6a1 1 0 0 1 1.4 0l3.2 3.2a1 1 0 0 1 0 1.4l-4.3 4.3m-3.8 0h8.5M5.3 6.6l4.2 4.2' },
];

export const extraShapes: readonly {kind: ShapeKind; title: string; glyph: string}[] = [
  {kind:'arrow',title:'Arrow',glyph:'↗'},
  {kind:'triangle',title:'Triangle',glyph:'△'},
  {kind:'diamond',title:'Diamond',glyph:'◇'},
  {kind:'pentagon',title:'Pentagon',glyph:'⬠'},
  {kind:'hexagon',title:'Hexagon',glyph:'⬡'},
  {kind:'star',title:'Star',glyph:'☆'},
  {kind:'pill',title:'Pill',glyph:'▱'},
];

export const canvasFonts: Record<TextFont, { name: string; family: string }> = {
  system:{name:'System',family:'-apple-system, system-ui, sans-serif'},
  avenir:{name:'Avenir Next',family:'"Avenir Next", system-ui, sans-serif'},
  serif:{name:'Georgia',family:'Georgia, serif'},
  mono:{name:'Menlo',family:'Menlo, ui-monospace, monospace'},
  rounded:{name:'Rounded',family:'ui-rounded, "Avenir Next", system-ui, sans-serif'},
};

const svg = <T extends keyof SVGElementTagNameMap>(name: T) => document.createElementNS(annotationNS, name);
const attr = (node: Element, values: Record<string, string | number>) =>
  Object.entries(values).forEach(([name, value]) => node.setAttribute(name, String(value)));

export function markBounds(mark: Mark): MarkBounds {
  if (mark.kind === 'text') {
    const size = mark.fontSize ?? textSize(mark.stroke);
    const lines = mark.text.split('\n');
    return { x: mark.x, y: mark.y - size, width: Math.max(24, size * Math.max(...lines.map(line => [...line].length)) * .64),
      height: size * 1.25 * lines.length + 5 };
  }
  if (mark.kind === 'pen') {
    const xs = mark.points.map(p => p.x), ys = mark.points.map(p => p.y);
    if (!xs.length) return { x: 0, y: 0, width: 0, height: 0 };
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  if (mark.kind === 'arrow') {
    const angle = Math.atan2(mark.y2-mark.y,mark.x2-mark.x);
    const size = Math.min(22+mark.stroke,Math.hypot(mark.x2-mark.x,mark.y2-mark.y)*.35);
    const xs = [mark.x,mark.x2,...[-.51,.51].map(delta=>mark.x2-Math.cos(angle+delta)*size)];
    const ys = [mark.y,mark.y2,...[-.51,.51].map(delta=>mark.y2-Math.sin(angle+delta)*size)];
    return {x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};
  }
  return { x: Math.min(mark.x, mark.x2), y: Math.min(mark.y, mark.y2),
    width: Math.abs(mark.x2 - mark.x), height: Math.abs(mark.y2 - mark.y) };
}
function textSize(stroke: number) { return Math.max(14, Math.min(72, stroke * 5)); }

export function makeMarkGroup(mark: Mark, selected = false, drawing = false): SVGGElement {
  const group = svg('g');
  group.classList.add('tb-canvas-mark');
  if (drawing) group.classList.add('is-draft');
  else {
    group.dataset.markId = mark.id;
    group.dataset.markKind = mark.kind;
    attr(group, { tabindex: 0, role: 'button', 'aria-label': mark.kind === 'text' ? 'Text annotation' : `${mark.kind} annotation`,
      'aria-pressed': String(selected) });
  }
  const stroke = mark.stroke;
  const color = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(mark.color) || /^[a-z]{1,20}$/i.test(mark.color)
    ? mark.color : '#536da4';
  if (mark.kind === 'text') {
    const value = svg('text');
    const size = mark.fontSize ?? textSize(stroke);
    attr(value, { x: mark.x, y: mark.y, fill: color, 'font-size': size, 'xml:space': 'preserve' });
    for (const [index, line] of mark.text.split('\n').entries()) {
      const run = svg('tspan');
      attr(run, { x: mark.x, dy: index === 0 ? 0 : size * 1.25 });
      run.textContent = line || '\u00a0';
      value.append(run);
    }
    value.classList.add('tb-canvas-mark-text');
    if (mark.font && canvasFonts[mark.font]) value.style.fontFamily = canvasFonts[mark.font].family;
    group.append(value);
  } else {
    let shape: SVGElement;
    if (mark.kind === 'pen') {
      if (mark.points.length === 1) {
        const dot = svg('circle');
        attr(dot, { cx: mark.points[0].x, cy: mark.points[0].y, r: stroke / 2 });
        shape = dot;
      } else {
        const path = svg('path');
        path.setAttribute('d', mark.points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '));
        shape = path;
      }
    } else if (mark.kind === 'line') {
      const line = svg('line');
      attr(line, { x1: mark.x, y1: mark.y, x2: mark.x2, y2: mark.y2 });
      shape = line;
    } else if (mark.kind === 'arrow') {
      const arrow = svg('path');
      const angle = Math.atan2(mark.y2 - mark.y, mark.x2 - mark.x);
      const length = Math.min(22 + stroke, Math.hypot(mark.x2 - mark.x, mark.y2 - mark.y) * .35);
      const end = (delta: number) => `${mark.x2 - Math.cos(angle + delta) * length} ${mark.y2 - Math.sin(angle + delta) * length}`;
      arrow.setAttribute('d',`M ${mark.x} ${mark.y} L ${mark.x2} ${mark.y2} M ${end(-.51)} L ${mark.x2} ${mark.y2} L ${end(.51)}`);
      shape = arrow;
    } else if (mark.kind === 'rect' || mark.kind === 'pill') {
      const box = svg('rect'), area = markBounds(mark);
      attr(box, { ...area, rx: mark.kind === 'pill' ? Math.min(area.width,area.height) / 2 : 3 });
      shape = box;
    } else if (mark.kind === 'ellipse') {
      const oval = svg('ellipse'), area = markBounds(mark);
      attr(oval, { cx: area.x + area.width / 2, cy: area.y + area.height / 2, rx: area.width / 2, ry: area.height / 2 });
      shape = oval;
    } else {
      const polygon = svg('polygon'), area = markBounds(mark);
      const vertices = mark.kind === 'triangle' ? 3 : mark.kind === 'diamond' ? 4 : mark.kind === 'pentagon' ? 5 : mark.kind === 'hexagon' ? 6 : 10;
      const start = mark.kind === 'hexagon' ? 0 : -Math.PI / 2;
      const pairs = Array.from({length:vertices}, (_,i) => {
        const a = start + i * Math.PI * 2 / vertices;
        const radius = mark.kind === 'star' && i % 2 ? .44 : 1;
        return {x:Math.cos(a) * radius,y:Math.sin(a) * radius};
      });
      const minX = Math.min(...pairs.map(p=>p.x)), maxX = Math.max(...pairs.map(p=>p.x));
      const minY = Math.min(...pairs.map(p=>p.y)), maxY = Math.max(...pairs.map(p=>p.y));
      polygon.setAttribute('points',pairs.map(p=>`${area.x + (p.x-minX)/(maxX-minX)*area.width},${area.y + (p.y-minY)/(maxY-minY)*area.height}`).join(' '));
      shape = polygon;
    }
    const hit = shape.cloneNode() as SVGElement;
    hit.classList.add('tb-canvas-mark-hit');
    attr(hit, { fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(13, stroke + 7),
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' });
    shape.classList.add('tb-canvas-mark-shape');
    attr(shape, { fill: shape.localName === 'circle' ? color : 'none', stroke: color,
      'stroke-width': shape.localName === 'circle' ? 0 : stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    group.append(hit, shape);
  }
  const bounds = markBounds(mark);
  const pad = Math.max(5, stroke * .7);
  const frame = svg('rect');
  frame.classList.add('tb-canvas-mark-frame');
  attr(frame, { x: bounds.x - pad, y: bounds.y - pad, width: bounds.width + pad * 2, height: bounds.height + pad * 2, rx: 4 });
  group.append(frame);
  return group;
}
