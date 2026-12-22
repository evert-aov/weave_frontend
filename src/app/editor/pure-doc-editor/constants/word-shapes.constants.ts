import { ShapeDefinition } from '../models/word-insert.model';

// ==================== SHAPES MATCHING IMAGE 1 ====================
export const SHAPE_ITEMS: ShapeDefinition[] = [
  // --- Recently Used ---
  {
    id: 'line',
    name: 'Línea',
    category: 'lines',
    viewBox: '0 0 24 24',
    svgInner: '<line x1="3" y1="21" x2="21" y2="3" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round"/>',
    generateHtml: () => `
      <div class="word-shape-container" contenteditable="false" style="display:inline-block;margin:10px 14px;vertical-align:middle;text-align:center;">
        <svg width="120" height="40" viewBox="0 0 120 40"><line x1="5" y1="20" x2="115" y2="20" stroke="#2563eb" stroke-width="3" stroke-linecap="round"/></svg>
      </div>
    `,
  },
  {
    id: 'arrow-line',
    name: 'Flecha',
    category: 'lines',
    viewBox: '0 0 24 24',
    svgInner: '<line x1="3" y1="21" x2="20" y2="4" stroke="#2563eb" stroke-width="2.5"/><polygon points="21,3 14,5 19,10" fill="#2563eb"/>',
    generateHtml: () => `
      <div class="word-shape-container" contenteditable="false" style="display:inline-block;margin:10px 14px;vertical-align:middle;text-align:center;">
        <svg width="130" height="40" viewBox="0 0 130 40"><line x1="5" y1="20" x2="115" y2="20" stroke="#2563eb" stroke-width="3"/><polygon points="125,20 110,12 110,28" fill="#2563eb"/></svg>
      </div>
    `,
  },
  {
    id: 'double-arrow',
    name: 'Flecha doble',
    category: 'lines',
    viewBox: '0 0 24 24',
    svgInner: '<line x1="5" y1="19" x2="19" y2="5" stroke="#2563eb" stroke-width="2"/><polygon points="21,3 15,4 20,9" fill="#2563eb"/><polygon points="3,21 9,20 4,15" fill="#2563eb"/>',
    generateHtml: () => `
      <div class="word-shape-container" contenteditable="false" style="display:inline-block;margin:10px 14px;vertical-align:middle;text-align:center;">
        <svg width="130" height="40" viewBox="0 0 130 40"><line x1="15" y1="20" x2="115" y2="20" stroke="#2563eb" stroke-width="3"/><polygon points="125,20 110,12 110,28" fill="#2563eb"/><polygon points="5,20 20,12 20,28" fill="#2563eb"/></svg>
      </div>
    `,
  },
  {
    id: 'elbow-connector',
    name: 'Conector en ángulo',
    category: 'lines',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M4 4 h10 v16" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round"/>',
    generateHtml: () => `
      <div class="word-shape-container" contenteditable="false" style="display:inline-block;margin:10px 14px;vertical-align:middle;text-align:center;">
        <svg width="80" height="80" viewBox="0 0 80 80"><path d="M10 10 h50 v60" fill="none" stroke="#2563eb" stroke-width="3" stroke-linecap="round"/></svg>
      </div>
    `,
  },

  // --- Rectangles ---
  {
    id: 'rect',
    name: 'Rectángulo',
    category: 'rectangles',
    viewBox: '0 0 24 24',
    svgInner: '<rect x="3" y="5" width="18" height="14" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;">
        <div style="min-width:140px;min-height:70px;background:#eff6ff;border:2px solid #2563eb;border-radius:2px;padding:8px 12px;display:flex;align-items:center;justify-content:center;text-align:center;color:#1e3a8a;font-weight:600;font-size:13px;" contenteditable="true">
          [Rectángulo]
        </div>
      </div>
    `,
  },
  {
    id: 'rounded-rect',
    name: 'Rectángulo redondeado',
    category: 'rectangles',
    viewBox: '0 0 24 24',
    svgInner: '<rect x="3" y="5" width="18" height="14" rx="4" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;">
        <div style="min-width:140px;min-height:70px;background:#eff6ff;border:2px solid #2563eb;border-radius:12px;padding:8px 12px;display:flex;align-items:center;justify-content:center;text-align:center;color:#1e3a8a;font-weight:600;font-size:13px;" contenteditable="true">
          [Redondeado]
        </div>
      </div>
    `,
  },
  {
    id: 'snip-corner-rect',
    name: 'Esquinas cortadas',
    category: 'rectangles',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="7,5 21,5 21,15 17,19 3,19 3,9" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;">
        <div style="min-width:140px;min-height:70px;background:#eff6ff;border:2px solid #2563eb;clip-path:polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);padding:12px;display:flex;align-items:center;justify-content:center;text-align:center;color:#1e3a8a;font-weight:600;font-size:13px;" contenteditable="true">
          [Cortado]
        </div>
      </div>
    `,
  },

  // --- Basic Shapes ---
  {
    id: 'text-box',
    name: 'Cuadro de texto [A]',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<rect x="3" y="3" width="18" height="18" rx="2" fill="#f8fafc" stroke="#64748b" stroke-dasharray="2 2" stroke-width="1.8"/><text x="12" y="16" font-size="12" font-weight="bold" fill="#2563eb" text-anchor="middle">A</text>',
    generateHtml: () => `
      <div class="word-text-box" contenteditable="false" style="display:inline-block;margin:12px 0;width:100%;max-width:320px;">
        <div style="border:1.5px dashed #3b82f6;background:#f8fafc;padding:12px;border-radius:6px;" contenteditable="true">
          <strong>Cuadro de texto:</strong> Escribe tu texto libre aquí.
        </div>
      </div>
    `,
  },
  {
    id: 'oval',
    name: 'Óvalo / Círculo',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<ellipse cx="12" cy="12" rx="9" ry="7" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;">
        <div style="width:110px;height:80px;background:#eff6ff;border:2px solid #2563eb;border-radius:50%;display:flex;align-items:center;justify-content:center;text-align:center;color:#1e3a8a;font-weight:600;font-size:12px;padding:6px;" contenteditable="true">
          [Óvalo]
        </div>
      </div>
    `,
  },
  {
    id: 'triangle',
    name: 'Triángulo isósceles',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="12,3 21,20 3,20" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="100" height="90" viewBox="0 0 100 90">
          <polygon points="50,6 95,84 5,84" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
          <text x="50" y="60" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="12">[Triángulo]</text>
        </svg>
      </div>
    `,
  },
  {
    id: 'diamond',
    name: 'Rombo / Diamante',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="12,3 21,12 12,21 3,12" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="100" height="100" viewBox="0 0 100 100">
          <polygon points="50,5 95,50 50,95 5,50" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
          <text x="50" y="54" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="12">[Rombo]</text>
        </svg>
      </div>
    `,
  },
  {
    id: 'cylinder',
    name: 'Cilindro',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<ellipse cx="12" cy="6" rx="7" ry="3" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/><path d="M5 6 v12 c0 1.6 3.1 3 7 3 s7 -1.4 7 -3 v-12" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="90" height="100" viewBox="0 0 90 100">
          <path d="M15 20 v60 c0 10 26 10 30 10 s30 0 30 -10 v-60" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
          <ellipse cx="45" cy="20" rx="30" ry="12" fill="#dbeafe" stroke="#2563eb" stroke-width="3"/>
          <text x="45" y="60" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="11">[Cilindro]</text>
        </svg>
      </div>
    `,
  },
  {
    id: 'cube',
    name: 'Cubo 3D',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="12,2 21,7 12,12 3,7" fill="#bfdbfe" stroke="#2563eb" stroke-width="1.8"/><polygon points="3,7 12,12 12,22 3,17" fill="#93c5fd" stroke="#2563eb" stroke-width="1.8"/><polygon points="21,7 12,12 12,22 21,17" fill="#60a5fa" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="100" height="100" viewBox="0 0 100 100">
          <polygon points="50,10 90,30 50,50 10,30" fill="#bfdbfe" stroke="#2563eb" stroke-width="2.5"/>
          <polygon points="10,30 50,50 50,90 10,70" fill="#93c5fd" stroke="#2563eb" stroke-width="2.5"/>
          <polygon points="90,30 50,50 50,90 90,70" fill="#60a5fa" stroke="#2563eb" stroke-width="2.5"/>
          <text x="50" y="66" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="11">[Cubo]</text>
        </svg>
      </div>
    `,
  },
  {
    id: 'heart',
    name: 'Corazón',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M12 21 C6 15 3 11 3 7.5 C3 4.5 5.5 2.5 8.5 2.5 C10.2 2.5 11.5 3.3 12 4.5 C12.5 3.3 13.8 2.5 15.5 2.5 C18.5 2.5 21 4.5 21 7.5 C21 11 18 15 12 21 Z" fill="#fecdd3" stroke="#e11d48" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="80" height="80" viewBox="0 0 24 24">
          <path d="M12 21 C6 15 3 11 3 7.5 C3 4.5 5.5 2.5 8.5 2.5 C10.2 2.5 11.5 3.3 12 4.5 C12.5 3.3 13.8 2.5 15.5 2.5 C18.5 2.5 21 4.5 21 7.5 C21 11 18 15 12 21 Z" fill="#ffe4e6" stroke="#e11d48" stroke-width="2"/>
        </svg>
      </div>
    `,
  },
  {
    id: 'lightning',
    name: 'Rayo',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="13,2 4,13 11,13 10,22 20,10 13,10" fill="#fef08a" stroke="#ca8a04" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="60" height="90" viewBox="0 0 24 24">
          <polygon points="13,2 4,13 11,13 10,22 20,10 13,10" fill="#fef08a" stroke="#ca8a04" stroke-width="2"/>
        </svg>
      </div>
    `,
  },
  {
    id: 'cloud',
    name: 'Nube',
    category: 'basic',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M5 18 A4 4 0 0 1 5 10 A6 6 0 0 1 17 8 A5 5 0 0 1 20 14 A4 4 0 0 1 18 18 Z" fill="#e0f2fe" stroke="#0284c7" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="100" height="70" viewBox="0 0 24 24">
          <path d="M5 18 A4 4 0 0 1 5 10 A6 6 0 0 1 17 8 A5 5 0 0 1 20 14 A4 4 0 0 1 18 18 Z" fill="#e0f2fe" stroke="#0284c7" stroke-width="2"/>
        </svg>
      </div>
    `,
  },

  // --- Block Arrows ---
  {
    id: 'block-arrow-right',
    name: 'Flecha derecha',
    category: 'arrows',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="2,8 14,8 14,3 22,12 14,21 14,16 2,16" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="120" height="60" viewBox="0 0 24 24">
          <polygon points="2,8 14,8 14,3 22,12 14,21 14,16 2,16" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5"/>
        </svg>
      </div>
    `,
  },
  {
    id: 'block-arrow-left',
    name: 'Flecha izquierda',
    category: 'arrows',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="22,8 10,8 10,3 2,12 10,21 10,16 22,16" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="120" height="60" viewBox="0 0 24 24">
          <polygon points="22,8 10,8 10,3 2,12 10,21 10,16 22,16" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5"/>
        </svg>
      </div>
    `,
  },
  {
    id: 'block-arrow-bidirectional',
    name: 'Flecha doble horizontal',
    category: 'arrows',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="2,12 8,6 8,9 16,9 16,6 22,12 16,18 16,15 8,15 8,18" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="130" height="50" viewBox="0 0 24 24">
          <polygon points="2,12 8,6 8,9 16,9 16,6 22,12 16,18 16,15 8,15 8,18" fill="#dbeafe" stroke="#2563eb" stroke-width="1.5"/>
        </svg>
      </div>
    `,
  },

  // --- Equation Shapes ---
  {
    id: 'eq-plus',
    name: 'Signo más (+)',
    category: 'equation',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="9,2 15,2 15,9 22,9 22,15 15,15 15,22 9,22 9,15 2,15 2,9 9,9" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="60" height="60" viewBox="0 0 24 24"><polygon points="9,2 15,2 15,9 22,9 22,15 15,15 15,22 9,22 9,15 2,15 2,9 9,9" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/></svg>
      </div>
    `,
  },
  {
    id: 'eq-multiply',
    name: 'Multiplicación (×)',
    category: 'equation',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M4 4 L20 20 M20 4 L4 20" stroke="#2563eb" stroke-width="4" stroke-linecap="round"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="50" height="50" viewBox="0 0 24 24"><path d="M4 4 L20 20 M20 4 L4 20" stroke="#2563eb" stroke-width="4" stroke-linecap="round"/></svg>
      </div>
    `,
  },

  // --- Flowchart ---
  {
    id: 'fc-process',
    name: 'Proceso (Rectángulo)',
    category: 'flowchart',
    viewBox: '0 0 24 24',
    svgInner: '<rect x="3" y="6" width="18" height="12" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-flowchart-node" contenteditable="false" style="display:inline-block;margin:8px;padding:8px 16px;background:#eff6ff;border:2px solid #2563eb;border-radius:4px;font-size:12px;font-weight:600;color:#1e3a8a;" contenteditable="true">
        Proceso
      </div>
    `,
  },
  {
    id: 'fc-decision',
    name: 'Decisión (Rombo)',
    category: 'flowchart',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="12,3 21,12 12,21 3,12" fill="#eff6ff" stroke="#1d4ed8" stroke-width="2"/>',
    generateHtml: () => `
      <div class="word-flowchart-node" contenteditable="false" style="display:inline-block;margin:8px;text-align:center;">
        <svg width="90" height="90" viewBox="0 0 100 100">
          <polygon points="50,6 94,50 50,94 6,50" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
          <text x="50" y="54" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="11">¿Decisión?</text>
        </svg>
      </div>
    `,
  },
  {
    id: 'fc-document',
    name: 'Documento',
    category: 'flowchart',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M3 4 h18 v12 c-4 -3 -6 3 -9 1 c-3 -2 -6 2 -9 0 Z" fill="#eff6ff" stroke="#1d4ed8" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-flowchart-node" contenteditable="false" style="display:inline-block;margin:8px;text-align:center;">
        <svg width="100" height="70" viewBox="0 0 100 70">
          <path d="M5 5 h90 v46 c-20 -10 -30 10 -45 5 c-15 -6 -30 8 -45 0 Z" fill="#eff6ff" stroke="#2563eb" stroke-width="3"/>
          <text x="50" y="34" text-anchor="middle" fill="#1e3a8a" font-weight="bold" font-size="12">[Documento]</text>
        </svg>
      </div>
    `,
  },

  // --- Stars and Banners ---
  {
    id: 'star-5',
    name: 'Estrella de 5 puntas',
    category: 'stars',
    viewBox: '0 0 24 24',
    svgInner: '<polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" fill="#fef08a" stroke="#ca8a04" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:10px 12px;vertical-align:middle;text-align:center;">
        <svg width="70" height="70" viewBox="0 0 24 24">
          <polygon points="12,2 15,9 22,9 17,14 19,21 12,17 5,21 7,14 2,9 9,9" fill="#fef08a" stroke="#ca8a04" stroke-width="1.8"/>
        </svg>
      </div>
    `,
  },
  {
    id: 'banner-up',
    name: 'Cinta / Banner',
    category: 'stars',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M4 7 L20 7 L17 11 L20 15 L4 15 L7 11 Z" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-shape-box" contenteditable="false" style="display:inline-block;margin:12px;vertical-align:middle;text-align:center;">
        <div style="background:#2563eb;color:white;padding:8px 32px;clip-path:polygon(16px 0, calc(100% - 16px) 0, 100% 50%, calc(100% - 16px) 100%, 16px 100%, 0 50%);font-weight:bold;font-size:13px;display:inline-block;" contenteditable="true">
          ★ CINTA DESTACADA ★
        </div>
      </div>
    `,
  },

  // --- Callouts ---
  {
    id: 'callout-rounded',
    name: 'Llamada redondeada',
    category: 'callouts',
    viewBox: '0 0 24 24',
    svgInner: '<path d="M4 4 h16 a3 3 0 0 1 3 3 v7 a3 3 0 0 1 -3 3 h-7 l-4 4 v-4 h-5 a3 3 0 0 1 -3 -3 v-7 a3 3 0 0 1 3 -3 Z" fill="#eff6ff" stroke="#2563eb" stroke-width="1.8"/>',
    generateHtml: () => `
      <div class="word-callout-bubble" contenteditable="false" style="display:inline-block;margin:12px 0;max-width:320px;">
        <div style="position:relative;background:#eff6ff;border:2px solid #2563eb;border-radius:12px;padding:12px 16px;color:#1e3a8a;font-size:13px;" contenteditable="true">
          ¡Escribe aquí tu comentario o bocadillo de diálogo!
          <div style="position:absolute;bottom:-10px;left:24px;width:0;height:0;border-left:10px solid transparent;border-right:10px solid transparent;border-top:10px solid #2563eb;"></div>
        </div>
      </div>
    `,
  },
];

// ==================== SYMBOLS ====================
