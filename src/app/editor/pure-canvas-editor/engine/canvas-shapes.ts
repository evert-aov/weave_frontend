/**
 * Catálogo completo de formas vectoriales para la pizarra de Weave
 * (Rectángulos, Formas básicas y Diagrama de flujo) + renderizado Canvas 2D
 * y miniaturas SVG para la paleta de herramientas.
 */

export type CanvasShapeCategory = 'rectangles' | 'basic' | 'flowchart';

export type CanvasShapeKind =
  // Rectángulos (9)
  | 'rect'
  | 'rect-rounded'
  | 'rect-snip-1'
  | 'rect-snip-same'
  | 'rect-snip-diag'
  | 'rect-snip-round'
  | 'rect-round-1'
  | 'rect-round-same'
  | 'rect-round-diag'
  // Formas básicas (35)
  | 'oval'
  | 'triangle'
  | 'right-triangle'
  | 'parallelogram'
  | 'trapezoid'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'heptagon'
  | 'octagon'
  | 'decagon'
  | 'dodecagon'
  | 'pie'
  | 'arc'
  | 'chord'
  | 'teardrop'
  | 'frame'
  | 'half-frame'
  | 'l-shape'
  | 'diagonal-stripe'
  | 'plus'
  | 'plaque'
  | 'cylinder'
  | 'cube'
  | 'bevel'
  | 'donut'
  | 'no-symbol'
  | 'block-arc'
  | 'folded-corner'
  | 'smiley'
  | 'heart'
  | 'lightning'
  | 'sun'
  | 'moon'
  | 'cloud'
  // Diagrama de flujo (27)
  | 'fc-process'
  | 'fc-alt-process'
  | 'fc-decision'
  | 'fc-data'
  | 'fc-predefined'
  | 'fc-internal-storage'
  | 'fc-document'
  | 'fc-multidocument'
  | 'fc-terminator'
  | 'fc-preparation'
  | 'fc-manual-input'
  | 'fc-manual-op'
  | 'fc-connector'
  | 'fc-offpage'
  | 'fc-card'
  | 'fc-punched-tape'
  | 'fc-summing'
  | 'fc-or'
  | 'fc-collate'
  | 'fc-sort'
  | 'fc-extract'
  | 'fc-merge'
  | 'fc-stored-data'
  | 'fc-delay'
  | 'fc-magnetic-disk'
  | 'fc-magnetic-drum'
  | 'fc-display';

export interface CanvasShapeDef {
  id: CanvasShapeKind;
  name: string;
  nameEn: string;
  category: CanvasShapeCategory;
  svg: string;
}

const s = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const CANVAS_SHAPES: readonly CanvasShapeDef[] = [
  // ==================== RECTÁNGULOS ====================
  { id: 'rect', name: 'Rectángulo', nameEn: 'Rectangle', category: 'rectangles', svg: s('<rect x="3" y="5" width="18" height="14"/>') },
  { id: 'rect-rounded', name: 'Rectángulo redondeado', nameEn: 'Rounded rectangle', category: 'rectangles', svg: s('<rect x="3" y="5" width="18" height="14" rx="4"/>') },
  { id: 'rect-snip-1', name: 'Esquina superior derecha cortada', nameEn: 'Snip single corner rectangle', category: 'rectangles', svg: s('<polygon points="3,5 16,5 21,10 21,19 3,19"/>') },
  { id: 'rect-snip-same', name: 'Esquinas superiores cortadas', nameEn: 'Snip same side corner rectangle', category: 'rectangles', svg: s('<polygon points="7,5 17,5 21,9 21,19 3,19 3,9"/>') },
  { id: 'rect-snip-diag', name: 'Esquinas diagonales cortadas', nameEn: 'Snip diagonal corner rectangle', category: 'rectangles', svg: s('<polygon points="3,5 16,5 21,10 21,19 8,19 3,14"/>') },
  { id: 'rect-snip-round', name: 'Esquina cortada y redondeada', nameEn: 'Snip and round single corner', category: 'rectangles', svg: s('<path d="M3 10 Q3 5 8 5 H16 L21 10 V19 H3 Z"/>') },
  { id: 'rect-round-1', name: 'Una esquina redondeada', nameEn: 'Round single corner rectangle', category: 'rectangles', svg: s('<path d="M3 5 H16 Q21 5 21 10 V19 H3 Z"/>') },
  { id: 'rect-round-same', name: 'Esquinas superiores redondeadas', nameEn: 'Round same side corner rectangle', category: 'rectangles', svg: s('<path d="M3 10 Q3 5 8 5 H16 Q21 5 21 10 V19 H3 Z"/>') },
  { id: 'rect-round-diag', name: 'Esquinas diagonales redondeadas', nameEn: 'Round diagonal corner rectangle', category: 'rectangles', svg: s('<path d="M3 5 H16 Q21 5 21 10 V19 H8 Q3 19 3 14 Z"/>') },

  // ==================== FORMAS BÁSICAS ====================
  { id: 'oval', name: 'Elipse / Círculo', nameEn: 'Oval', category: 'basic', svg: s('<ellipse cx="12" cy="12" rx="9" ry="7"/>') },
  { id: 'triangle', name: 'Triángulo isósceles', nameEn: 'Triangle', category: 'basic', svg: s('<polygon points="12,4 21,19 3,19"/>') },
  { id: 'right-triangle', name: 'Triángulo rectángulo', nameEn: 'Right triangle', category: 'basic', svg: s('<polygon points="4,4 20,19 4,19"/>') },
  { id: 'parallelogram', name: 'Paralelogramo', nameEn: 'Parallelogram', category: 'basic', svg: s('<polygon points="7,5 21,5 17,19 3,19"/>') },
  { id: 'trapezoid', name: 'Trapecio', nameEn: 'Trapezoid', category: 'basic', svg: s('<polygon points="7,5 17,5 21,19 3,19"/>') },
  { id: 'diamond', name: 'Rombo', nameEn: 'Diamond', category: 'basic', svg: s('<polygon points="12,3 21,12 12,21 3,12"/>') },
  { id: 'pentagon', name: 'Pentágono', nameEn: 'Pentagon', category: 'basic', svg: s('<polygon points="12,3 21,9.5 17.5,20 6.5,20 3,9.5"/>') },
  { id: 'hexagon', name: 'Hexágono (6)', nameEn: 'Hexagon (6)', category: 'basic', svg: s('<polygon points="7,4 17,4 21,12 17,20 7,20 3,12"/><text x="12" y="15" font-size="8" text-anchor="middle" fill="currentColor" stroke="none">6</text>') },
  { id: 'heptagon', name: 'Heptágono (7)', nameEn: 'Heptagon (7)', category: 'basic', svg: s('<polygon points="12,3 19,6.5 21,14 16,20 8,20 3,14 5,6.5"/><text x="12" y="15" font-size="8" text-anchor="middle" fill="currentColor" stroke="none">7</text>') },
  { id: 'octagon', name: 'Octágono (8)', nameEn: 'Octagon (8)', category: 'basic', svg: s('<polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8"/><text x="12" y="15" font-size="8" text-anchor="middle" fill="currentColor" stroke="none">8</text>') },
  { id: 'decagon', name: 'Decágono (10)', nameEn: 'Decagon (10)', category: 'basic', svg: s('<circle cx="12" cy="12" r="9"/><text x="12" y="15" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none">10</text>') },
  { id: 'dodecagon', name: 'Dodecágono (12)', nameEn: 'Dodecagon (12)', category: 'basic', svg: s('<circle cx="12" cy="12" r="9"/><text x="12" y="15" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none">12</text>') },
  { id: 'pie', name: 'Sector circular', nameEn: 'Pie', category: 'basic', svg: s('<path d="M12 12 V3 A9 9 0 1 0 21 12 Z"/>') },
  { id: 'arc', name: 'Arco', nameEn: 'Arc', category: 'basic', svg: s('<path d="M12 4 A8 8 0 0 1 20 12"/>') },
  { id: 'chord', name: 'Cuerda', nameEn: 'Chord', category: 'basic', svg: s('<path d="M5 5 A9 9 0 1 0 19 19 Z"/>') },
  { id: 'teardrop', name: 'Lágrima', nameEn: 'Teardrop', category: 'basic', svg: s('<path d="M12 3 H20 V11 A8 8 0 1 1 12 3 Z"/>') },
  { id: 'frame', name: 'Marco', nameEn: 'Frame', category: 'basic', svg: s('<rect x="3" y="4" width="18" height="16"/><rect x="7" y="8" width="10" height="8"/>') },
  { id: 'half-frame', name: 'Medio marco', nameEn: 'Half frame', category: 'basic', svg: s('<polygon points="3,4 21,4 17,8 7,8 7,16 3,20"/>') },
  { id: 'l-shape', name: 'Forma en L', nameEn: 'L-shape', category: 'basic', svg: s('<polygon points="4,4 10,4 10,14 20,14 20,20 4,20"/>') },
  { id: 'diagonal-stripe', name: 'Franja diagonal', nameEn: 'Diagonal stripe', category: 'basic', svg: s('<polygon points="4,15 15,4 20,4 4,20"/>') },
  { id: 'plus', name: 'Cruz / Más', nameEn: 'Plus / Cross', category: 'basic', svg: s('<polygon points="9,3 15,3 15,9 21,9 21,15 15,15 15,21 9,21 9,15 3,15 3,9 9,9"/>') },
  { id: 'plaque', name: 'Placa', nameEn: 'Plaque', category: 'basic', svg: s('<path d="M7 4 H17 A4 4 0 0 0 21 8 V16 A4 4 0 0 0 17 20 H7 A4 4 0 0 0 3 16 V8 A4 4 0 0 0 7 4 Z"/>') },
  { id: 'cylinder', name: 'Cilindro', nameEn: 'Cylinder / Can', category: 'basic', svg: s('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6 v12 c0 1.7 3.1 3 7 3 s7-1.3 7-3 V6"/>') },
  { id: 'cube', name: 'Cubo 3D', nameEn: 'Cube', category: 'basic', svg: s('<rect x="4" y="8" width="12" height="12"/><path d="M4 8 L9 4 H21 V16 L16 20 M16 8 L21 4"/>') },
  { id: 'bevel', name: 'Bisel', nameEn: 'Bevel', category: 'basic', svg: s('<rect x="3" y="4" width="18" height="16"/><rect x="7" y="8" width="10" height="8"/><path d="M3 4 L7 8 M21 4 L17 8 M3 20 L7 16 M21 20 L17 16"/>') },
  { id: 'donut', name: 'Anillo', nameEn: 'Donut', category: 'basic', svg: s('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>') },
  { id: 'no-symbol', name: 'Prohibido', nameEn: 'No symbol', category: 'basic', svg: s('<circle cx="12" cy="12" r="9"/><line x1="6" y1="6" x2="18" y2="18"/>') },
  { id: 'block-arc', name: 'Arco de bloque', nameEn: 'Block arc', category: 'basic', svg: s('<path d="M4 16 A8 8 0 0 1 20 16 H16 A4 4 0 0 0 8 16 Z"/>') },
  { id: 'folded-corner', name: 'Esquina doblada', nameEn: 'Folded corner', category: 'basic', svg: s('<path d="M5 3 H19 V15 L14 21 H5 Z M14 21 V15 H19"/>') },
  { id: 'smiley', name: 'Cara sonriente', nameEn: 'Smiley face', category: 'basic', svg: s('<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><path d="M8.5 14.5 Q12 17.5 15.5 14.5"/>') },
  { id: 'heart', name: 'Corazón', nameEn: 'Heart', category: 'basic', svg: s('<path d="M12 20 C6 14.5 3.5 11 3.5 8 A4.5 4.5 0 0 1 12 6.2 A4.5 4.5 0 0 1 20.5 8 C20.5 11 18 14.5 12 20 Z"/>') },
  { id: 'lightning', name: 'Rayo', nameEn: 'Lightning bolt', category: 'basic', svg: s('<polygon points="13,2 5,13 11,13 10,22 19,11 13,11"/>') },
  { id: 'sun', name: 'Sol', nameEn: 'Sun', category: 'basic', svg: s('<circle cx="12" cy="12" r="4.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M18.4 5.6l-1.5 1.5M7.1 16.9l-1.5 1.5"/>') },
  { id: 'moon', name: 'Luna', nameEn: 'Moon', category: 'basic', svg: s('<path d="M17 4 A8 8 0 1 0 17 20 A6 7 0 1 1 17 4 Z"/>') },
  { id: 'cloud', name: 'Nube', nameEn: 'Cloud', category: 'basic', svg: s('<path d="M6 18 A4 4 0 0 1 5.5 10.2 A5.5 5.5 0 0 1 16.5 8.5 A4.5 4.5 0 0 1 19 17.5 Z"/>') },

  // ==================== DIAGRAMA DE FLUJO ====================
  { id: 'fc-process', name: 'Proceso', nameEn: 'Process', category: 'flowchart', svg: s('<rect x="3" y="5" width="18" height="14"/>') },
  { id: 'fc-alt-process', name: 'Proceso alternativo', nameEn: 'Alternate process', category: 'flowchart', svg: s('<rect x="3" y="5" width="18" height="14" rx="4"/>') },
  { id: 'fc-decision', name: 'Decisión', nameEn: 'Decision', category: 'flowchart', svg: s('<polygon points="12,3 21,12 12,21 3,12"/>') },
  { id: 'fc-data', name: 'Datos', nameEn: 'Data', category: 'flowchart', svg: s('<polygon points="7,5 21,5 17,19 3,19"/>') },
  { id: 'fc-predefined', name: 'Proceso predefinido', nameEn: 'Predefined process', category: 'flowchart', svg: s('<rect x="3" y="5" width="18" height="14"/><line x1="7" y1="5" x2="7" y2="19"/><line x1="17" y1="5" x2="17" y2="19"/>') },
  { id: 'fc-internal-storage', name: 'Almacenamiento interno', nameEn: 'Internal storage', category: 'flowchart', svg: s('<rect x="3" y="5" width="18" height="14"/><line x1="7" y1="5" x2="7" y2="19"/><line x1="3" y1="9" x2="21" y2="9"/>') },
  { id: 'fc-document', name: 'Documento', nameEn: 'Document', category: 'flowchart', svg: s('<path d="M3 5 H21 V16 Q16 14 12 17 Q8 20 3 17 Z"/>') },
  { id: 'fc-multidocument', name: 'Multidocumento', nameEn: 'Multidocument', category: 'flowchart', svg: s('<path d="M3 8 H18 V17 Q14 15 10.5 18 Q7 20 3 18 Z M6 8 V5 H21 V14 H18"/>') },
  { id: 'fc-terminator', name: 'Terminador', nameEn: 'Terminator', category: 'flowchart', svg: s('<rect x="3" y="7" width="18" height="10" rx="5"/>') },
  { id: 'fc-preparation', name: 'Preparación', nameEn: 'Preparation', category: 'flowchart', svg: s('<polygon points="7,5 17,5 21,12 17,19 7,19 3,12"/>') },
  { id: 'fc-manual-input', name: 'Entrada manual', nameEn: 'Manual input', category: 'flowchart', svg: s('<polygon points="3,9 21,5 21,19 3,19"/>') },
  { id: 'fc-manual-op', name: 'Operación manual', nameEn: 'Manual operation', category: 'flowchart', svg: s('<polygon points="3,5 21,5 18,19 6,19"/>') },
  { id: 'fc-connector', name: 'Conector', nameEn: 'Connector', category: 'flowchart', svg: s('<circle cx="12" cy="12" r="8"/>') },
  { id: 'fc-offpage', name: 'Conector fuera de página', nameEn: 'Off-page connector', category: 'flowchart', svg: s('<polygon points="4,4 20,4 20,14 12,21 4,14"/>') },
  { id: 'fc-card', name: 'Tarjeta', nameEn: 'Card', category: 'flowchart', svg: s('<polygon points="8,4 20,4 20,20 4,20 4,8"/>') },
  { id: 'fc-punched-tape', name: 'Cinta perforada', nameEn: 'Punched tape', category: 'flowchart', svg: s('<path d="M3 7 Q7.5 4 12 7 Q16.5 10 21 7 V17 Q16.5 20 12 17 Q7.5 14 3 17 Z"/>') },
  { id: 'fc-summing', name: 'Unión sumatoria', nameEn: 'Summing junction', category: 'flowchart', svg: s('<circle cx="12" cy="12" r="8"/><line x1="6.5" y1="6.5" x2="17.5" y2="17.5"/><line x1="17.5" y1="6.5" x2="6.5" y2="17.5"/>') },
  { id: 'fc-or', name: 'O lógico', nameEn: 'Or', category: 'flowchart', svg: s('<circle cx="12" cy="12" r="8"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="4" y1="12" x2="20" y2="12"/>') },
  { id: 'fc-collate', name: 'Intercalar', nameEn: 'Collate', category: 'flowchart', svg: s('<polygon points="4,4 20,4 4,20 20,20"/>') },
  { id: 'fc-sort', name: 'Ordenar', nameEn: 'Sort', category: 'flowchart', svg: s('<polygon points="12,3 20,12 4,12"/><polygon points="4,12 20,12 12,21"/>') },
  { id: 'fc-extract', name: 'Extraer', nameEn: 'Extract', category: 'flowchart', svg: s('<polygon points="12,4 20,19 4,19"/>') },
  { id: 'fc-merge', name: 'Combinar', nameEn: 'Merge', category: 'flowchart', svg: s('<polygon points="4,5 20,5 12,20"/>') },
  { id: 'fc-stored-data', name: 'Datos almacenados', nameEn: 'Stored data', category: 'flowchart', svg: s('<path d="M8 5 H20 Q16 12 20 19 H8 Q4 12 8 5 Z"/>') },
  { id: 'fc-delay', name: 'Retraso', nameEn: 'Delay', category: 'flowchart', svg: s('<path d="M4 5 H14 A7 7 0 0 1 14 19 H4 Z"/>') },
  { id: 'fc-magnetic-disk', name: 'Disco magnético', nameEn: 'Magnetic disk', category: 'flowchart', svg: s('<ellipse cx="12" cy="6.5" rx="7.5" ry="2.8"/><path d="M4.5 6.5 V17.5 C4.5 19 7.8 20.3 12 20.3 C16.2 20.3 19.5 19 19.5 17.5 V6.5"/>') },
  { id: 'fc-magnetic-drum', name: 'Tambor magnético', nameEn: 'Magnetic drum', category: 'flowchart', svg: s('<ellipse cx="6.5" cy="12" rx="2.8" ry="6.5"/><path d="M6.5 5.5 H17.5 C19.3 5.5 20.5 8.4 20.5 12 C20.5 15.6 19.3 18.5 17.5 18.5 H6.5"/>') },
  { id: 'fc-display', name: 'Pantalla', nameEn: 'Display', category: 'flowchart', svg: s('<path d="M8 5 H17 A5 7 0 0 1 17 19 H8 L3 12 Z"/>') },
];

function regularPolygon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, sides: number, offsetDeg = -90): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const rad = ((offsetDeg + (360 / sides) * i) * Math.PI) / 180;
    const px = cx + rx * Math.cos(rad);
    const py = cy + ry * Math.sin(rad);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function poly(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pts: readonly [number, number][]): void {
  ctx.beginPath();
  pts.forEach(([nx, ny], i) => {
    const px = x + nx * w;
    const py = y + ny * h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
}

function cornerRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tl: { kind: 'sharp' | 'round' | 'snip'; r: number },
  tr: { kind: 'sharp' | 'round' | 'snip'; r: number },
  br: { kind: 'sharp' | 'round' | 'snip'; r: number },
  bl: { kind: 'sharp' | 'round' | 'snip'; r: number },
): void {
  const m = Math.min(w, h) / 2;
  const rtl = Math.min(tl.r, m);
  const rtr = Math.min(tr.r, m);
  const rbr = Math.min(br.r, m);
  const rbl = Math.min(bl.r, m);

  ctx.beginPath();
  ctx.moveTo(x + rtl, y);
  ctx.lineTo(x + w - rtr, y);
  if (tr.kind === 'round' && rtr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rtr);
  else if (tr.kind === 'snip' && rtr > 0) ctx.lineTo(x + w, y + rtr);
  else ctx.lineTo(x + w, y);

  ctx.lineTo(x + w, y + h - rbr);
  if (br.kind === 'round' && rbr > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rbr, y + h);
  else if (br.kind === 'snip' && rbr > 0) ctx.lineTo(x + w - rbr, y + h);
  else ctx.lineTo(x + w, y + h);

  ctx.lineTo(x + rbl, y + h);
  if (bl.kind === 'round' && rbl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rbl);
  else if (bl.kind === 'snip' && rbl > 0) ctx.lineTo(x, y + h - rbl);
  else ctx.lineTo(x, y + h);

  ctx.lineTo(x, y + rtl);
  if (tl.kind === 'round' && rtl > 0) ctx.quadraticCurveTo(x, y, x + rtl, y);
  else if (tl.kind === 'snip' && rtl > 0) ctx.lineTo(x + rtl, y);
  else ctx.lineTo(x, y);

  ctx.closePath();
}

/** Dibuja cualquiera de las 71 formas vectoriales dentro de `(x, y, w, h)`. */
export function drawCanvasShape(
  ctx: CanvasRenderingContext2D,
  kind: CanvasShapeKind,
  x: number,
  y: number,
  w: number,
  h: number,
  hasFill: boolean,
): void {
  const minD = Math.min(w, h);
  const c = Math.min(18, minD * 0.24);
  const sharp = { kind: 'sharp' as const, r: 0 };
  const round = { kind: 'round' as const, r: c };
  const snip = { kind: 'snip' as const, r: c };
  const fillAndStroke = () => {
    if (hasFill) ctx.fill();
    ctx.stroke();
  };

  switch (kind) {
    case 'rect':
    case 'fc-process':
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      fillAndStroke();
      return;

    case 'rect-rounded':
    case 'fc-alt-process':
      cornerRect(ctx, x, y, w, h, round, round, round, round);
      fillAndStroke();
      return;

    case 'rect-snip-1':
      cornerRect(ctx, x, y, w, h, sharp, snip, sharp, sharp);
      fillAndStroke();
      return;
    case 'rect-snip-same':
      cornerRect(ctx, x, y, w, h, snip, snip, sharp, sharp);
      fillAndStroke();
      return;
    case 'rect-snip-diag':
      cornerRect(ctx, x, y, w, h, sharp, snip, sharp, snip);
      fillAndStroke();
      return;
    case 'rect-snip-round':
      cornerRect(ctx, x, y, w, h, round, snip, sharp, sharp);
      fillAndStroke();
      return;
    case 'rect-round-1':
      cornerRect(ctx, x, y, w, h, sharp, round, sharp, sharp);
      fillAndStroke();
      return;
    case 'rect-round-same':
      cornerRect(ctx, x, y, w, h, round, round, sharp, sharp);
      fillAndStroke();
      return;
    case 'rect-round-diag':
      cornerRect(ctx, x, y, w, h, sharp, round, sharp, round);
      fillAndStroke();
      return;

    case 'oval':
    case 'fc-connector':
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
      fillAndStroke();
      return;

    case 'triangle':
    case 'fc-extract':
      poly(ctx, x, y, w, h, [[0.5, 0], [1, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'right-triangle':
      poly(ctx, x, y, w, h, [[0, 0], [1, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'parallelogram':
    case 'fc-data':
      poly(ctx, x, y, w, h, [[0.2, 0], [1, 0], [0.8, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'trapezoid':
      poly(ctx, x, y, w, h, [[0.2, 0], [0.8, 0], [1, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'diamond':
    case 'fc-decision':
      poly(ctx, x, y, w, h, [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]);
      fillAndStroke();
      return;

    case 'pentagon':
      regularPolygon(ctx, x, y, w, h, 5);
      fillAndStroke();
      return;
    case 'hexagon':
    case 'fc-preparation':
      poly(ctx, x, y, w, h, [[0.2, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0.2, 1], [0, 0.5]]);
      fillAndStroke();
      return;
    case 'heptagon':
      regularPolygon(ctx, x, y, w, h, 7);
      fillAndStroke();
      return;
    case 'octagon':
      regularPolygon(ctx, x, y, w, h, 8, -67.5);
      fillAndStroke();
      return;
    case 'decagon':
      regularPolygon(ctx, x, y, w, h, 10);
      fillAndStroke();
      return;
    case 'dodecagon':
      regularPolygon(ctx, x, y, w, h, 12);
      fillAndStroke();
      return;

    case 'pie': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, -Math.PI / 2, Math.PI, true);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'arc':
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, -Math.PI / 2, 0);
      ctx.stroke();
      return;

    case 'chord':
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, -Math.PI * 0.75, Math.PI * 0.25, true);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'teardrop': {
      const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, cy);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 1.5);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'frame': {
      const t = Math.min(w, h) * 0.2;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.rect(x + w - t, y + t, -(w - t * 2), h - t * 2);
      if (hasFill) ctx.fill('evenodd');
      ctx.stroke();
      return;
    }

    case 'half-frame': {
      const t = Math.min(w, h) * 0.25;
      poly(ctx, x, y, w, h, [[0, 0], [1, 0], [1 - t / w, t / h], [t / w, t / h], [t / w, 1 - t / h], [0, 1]]);
      fillAndStroke();
      return;
    }

    case 'l-shape':
      poly(ctx, x, y, w, h, [[0, 0], [0.32, 0], [0.32, 0.68], [1, 0.68], [1, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'diagonal-stripe':
      poly(ctx, x, y, w, h, [[0, 0.65], [0.65, 0], [1, 0], [0, 1]]);
      fillAndStroke();
      return;

    case 'plus':
      poly(ctx, x, y, w, h, [
        [0.34, 0], [0.66, 0], [0.66, 0.34], [1, 0.34], [1, 0.66], [0.66, 0.66],
        [0.66, 1], [0.34, 1], [0.34, 0.66], [0, 0.66], [0, 0.34], [0.34, 0.34],
      ]);
      fillAndStroke();
      return;

    case 'plaque': {
      const r = Math.min(w, h) * 0.22;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w - r, y + r, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w - r, y + h - r, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x + r, y + h - r, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x + r, y + r, x + r, y);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'cylinder':
    case 'fc-magnetic-disk': {
      const ry = Math.min(h * 0.16, 18);
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + ry, w / 2, ry, 0, Math.PI, 0);
      ctx.lineTo(x + w, y + h - ry);
      ctx.ellipse(x + w / 2, y + h - ry, w / 2, ry, 0, 0, Math.PI);
      ctx.closePath();
      fillAndStroke();
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + ry, w / 2, ry, 0, 0, Math.PI);
      ctx.stroke();
      return;
    }

    case 'fc-magnetic-drum': {
      const rx = Math.min(w * 0.16, 18);
      ctx.beginPath();
      ctx.ellipse(x + rx, y + h / 2, rx, h / 2, 0, Math.PI / 2, Math.PI * 1.5);
      ctx.lineTo(x + w - rx, y);
      ctx.ellipse(x + w - rx, y + h / 2, rx, h / 2, 0, -Math.PI / 2, Math.PI / 2);
      ctx.closePath();
      fillAndStroke();
      ctx.beginPath();
      ctx.ellipse(x + rx, y + h / 2, rx, h / 2, 0, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      return;
    }

    case 'cube': {
      const d = Math.min(w, h) * 0.22;
      ctx.beginPath();
      ctx.moveTo(x, y + d);
      ctx.lineTo(x + d, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h - d);
      ctx.lineTo(x + w - d, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(x, y + d);
      ctx.lineTo(x + w - d, y + d);
      ctx.lineTo(x + w - d, y + h);
      ctx.moveTo(x + w - d, y + d);
      ctx.lineTo(x + w, y);
      ctx.stroke();
      return;
    }

    case 'bevel': {
      const t = Math.min(w, h) * 0.18;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      fillAndStroke();
      ctx.beginPath();
      ctx.rect(x + t, y + t, w - t * 2, h - t * 2);
      ctx.moveTo(x, y); ctx.lineTo(x + t, y + t);
      ctx.moveTo(x + w, y); ctx.lineTo(x + w - t, y + t);
      ctx.moveTo(x, y + h); ctx.lineTo(x + t, y + h - t);
      ctx.moveTo(x + w, y + h); ctx.lineTo(x + w - t, y + h - t);
      ctx.stroke();
      return;
    }

    case 'donut': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.ellipse(cx, cy, w * 0.24, h * 0.24, 0, Math.PI * 2, 0, true);
      if (hasFill) ctx.fill('evenodd');
      ctx.stroke();
      return;
    }

    case 'no-symbol': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.34, cy - h * 0.34);
      ctx.lineTo(cx + w * 0.34, cy + h * 0.34);
      ctx.stroke();
      return;
    }

    case 'block-arc': {
      const cx = x + w / 2, cy = y + h * 0.85;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h * 0.78, 0, Math.PI, 0);
      ctx.ellipse(cx, cy, w * 0.25, h * 0.38, 0, 0, Math.PI, true);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'folded-corner': {
      const f = Math.min(w, h) * 0.24;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h - f);
      ctx.lineTo(x + w - f, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(x + w - f, y + h);
      ctx.lineTo(x + w - f, y + h - f);
      ctx.lineTo(x + w, y + h - f);
      ctx.stroke();
      return;
    }

    case 'smiley': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      fillAndStroke();
      ctx.beginPath();
      ctx.arc(cx - w * 0.16, cy - h * 0.1, Math.max(1.5, minD * 0.04), 0, Math.PI * 2);
      ctx.arc(cx + w * 0.16, cy - h * 0.1, Math.max(1.5, minD * 0.04), 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.08, w * 0.24, h * 0.18, 0, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      return;
    }

    case 'heart': {
      const cx = x + w / 2;
      ctx.beginPath();
      ctx.moveTo(cx, y + h);
      ctx.bezierCurveTo(x + w * 0.05, y + h * 0.65, x, y + h * 0.36, x, y + h * 0.25);
      ctx.bezierCurveTo(x, y + h * 0.02, x + w * 0.42, y - h * 0.02, cx, y + h * 0.24);
      ctx.bezierCurveTo(x + w * 0.58, y - h * 0.02, x + w, y + h * 0.02, x + w, y + h * 0.25);
      ctx.bezierCurveTo(x + w, y + h * 0.36, x + w * 0.95, y + h * 0.65, cx, y + h);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'lightning':
      poly(ctx, x, y, w, h, [[0.56, 0], [0.06, 0.54], [0.46, 0.54], [0.36, 1], [0.94, 0.44], [0.54, 0.44]]);
      fillAndStroke();
      return;

    case 'sun': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.25, h * 0.25, 0, 0, Math.PI * 2);
      fillAndStroke();
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.moveTo(cx + Math.cos(a) * w * 0.33, cy + Math.sin(a) * h * 0.33);
        ctx.lineTo(cx + Math.cos(a) * w * 0.48, cy + Math.sin(a) * h * 0.48);
      }
      ctx.stroke();
      return;
    }

    case 'moon': {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.8, y + h * 0.06);
      ctx.bezierCurveTo(x + w * 0.15, y + h * 0.05, x + w * 0.15, y + h * 0.95, x + w * 0.8, y + h * 0.94);
      ctx.bezierCurveTo(x + w * 0.46, y + h * 0.78, x + w * 0.46, y + h * 0.22, x + w * 0.8, y + h * 0.06);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'cloud':
      ctx.beginPath();
      ctx.moveTo(x + w * 0.22, y + h * 0.82);
      ctx.bezierCurveTo(x - w * 0.02, y + h * 0.82, x - w * 0.02, y + h * 0.42, x + w * 0.22, y + h * 0.4);
      ctx.bezierCurveTo(x + w * 0.26, y + h * 0.12, x + w * 0.68, y + h * 0.12, x + w * 0.72, y + h * 0.38);
      ctx.bezierCurveTo(x + w * 0.98, y + h * 0.38, x + w * 0.98, y + h * 0.82, x + w * 0.76, y + h * 0.82);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'fc-predefined':
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.14, y); ctx.lineTo(x + w * 0.14, y + h);
      ctx.moveTo(x + w * 0.86, y); ctx.lineTo(x + w * 0.86, y + h);
      ctx.stroke();
      return;

    case 'fc-internal-storage':
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(x + w * 0.18, y); ctx.lineTo(x + w * 0.18, y + h);
      ctx.moveTo(x, y + h * 0.22); ctx.lineTo(x + w, y + h * 0.22);
      ctx.stroke();
      return;

    case 'fc-document':
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + h * 0.82);
      ctx.bezierCurveTo(x + w * 0.7, y + h * 0.68, x + w * 0.35, y + h * 1.05, x, y + h * 0.88);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'fc-multidocument': {
      const dx = Math.min(w * 0.08, 10);
      const dy = Math.min(h * 0.08, 10);
      ctx.beginPath();
      ctx.rect(x + dx, y, w - dx, h - dy * 1.5);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(x, y + dy);
      ctx.lineTo(x + w - dx, y + dy);
      ctx.lineTo(x + w - dx, y + h * 0.84);
      ctx.bezierCurveTo(x + w * 0.65, y + h * 0.72, x + w * 0.35, y + h * 1.04, x, y + h * 0.9);
      ctx.closePath();
      fillAndStroke();
      return;
    }

    case 'fc-terminator': {
      const r = Math.min(w, h) / 2;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
      fillAndStroke();
      return;
    }

    case 'fc-manual-input':
      poly(ctx, x, y, w, h, [[0, 0.22], [1, 0], [1, 1], [0, 1]]);
      fillAndStroke();
      return;

    case 'fc-manual-op':
      poly(ctx, x, y, w, h, [[0, 0], [1, 0], [0.82, 1], [0.18, 1]]);
      fillAndStroke();
      return;

    case 'fc-offpage':
      poly(ctx, x, y, w, h, [[0, 0], [1, 0], [1, 0.66], [0.5, 1], [0, 0.66]]);
      fillAndStroke();
      return;

    case 'fc-card':
      poly(ctx, x, y, w, h, [[0.22, 0], [1, 0], [1, 1], [0, 1], [0, 0.22]]);
      fillAndStroke();
      return;

    case 'fc-punched-tape':
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.14);
      ctx.bezierCurveTo(x + w * 0.28, y - h * 0.06, x + w * 0.72, y + h * 0.34, x + w, y + h * 0.14);
      ctx.lineTo(x + w, y + h * 0.86);
      ctx.bezierCurveTo(x + w * 0.72, y + h * 1.06, x + w * 0.28, y + h * 0.66, x, y + h * 0.86);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'fc-summing': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.35, cy - h * 0.35); ctx.lineTo(cx + w * 0.35, cy + h * 0.35);
      ctx.moveTo(cx + w * 0.35, cy - h * 0.35); ctx.lineTo(cx - w * 0.35, cy + h * 0.35);
      ctx.stroke();
      return;
    }

    case 'fc-or': {
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      fillAndStroke();
      ctx.beginPath();
      ctx.moveTo(cx, y); ctx.lineTo(cx, y + h);
      ctx.moveTo(x, cy); ctx.lineTo(x + w, cy);
      ctx.stroke();
      return;
    }

    case 'fc-collate':
      poly(ctx, x, y, w, h, [[0, 0], [1, 0], [0, 1], [1, 1]]);
      fillAndStroke();
      return;

    case 'fc-sort':
      poly(ctx, x, y, w, h, [[0.5, 0], [1, 0.5], [0, 0.5]]);
      fillAndStroke();
      poly(ctx, x, y, w, h, [[0, 0.5], [1, 0.5], [0.5, 1]]);
      fillAndStroke();
      return;

    case 'fc-merge':
      poly(ctx, x, y, w, h, [[0, 0], [1, 0], [0.5, 1]]);
      fillAndStroke();
      return;

    case 'fc-stored-data':
      ctx.beginPath();
      ctx.moveTo(x + w * 0.16, y);
      ctx.lineTo(x + w, y);
      ctx.quadraticCurveTo(x + w * 0.82, y + h / 2, x + w, y + h);
      ctx.lineTo(x + w * 0.16, y + h);
      ctx.quadraticCurveTo(x - w * 0.04, y + h / 2, x + w * 0.16, y);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'fc-delay':
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w * 0.55, y);
      ctx.ellipse(x + w * 0.55, y + h / 2, w * 0.45, h / 2, 0, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      fillAndStroke();
      return;

    case 'fc-display':
      ctx.beginPath();
      ctx.moveTo(x + w * 0.22, y);
      ctx.lineTo(x + w * 0.72, y);
      ctx.ellipse(x + w * 0.72, y + h / 2, w * 0.28, h / 2, 0, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(x + w * 0.22, y + h);
      ctx.lineTo(x, y + h / 2);
      ctx.closePath();
      fillAndStroke();
      return;
  }
}
