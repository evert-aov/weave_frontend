import { SmartArtItem } from '../models/word-insert.model';

const SMARTART_HEADER_ICON_SVG = '<svg class="word-doc-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>';
const SMARTART_CAMERA_SVG = '<svg class="word-doc-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>';
const SMARTART_IDEA_SVG = '<svg class="word-doc-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>';

const smartArtHeader = (label: string, centered = false): string =>
  `<div style="font-size:11px;font-weight:700;color:#64748b;letter-spacing:0.05em;text-transform:uppercase;margin-bottom:12px;padding-bottom:6px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:6px;${centered ? 'justify-content:center;' : ''}">${SMARTART_HEADER_ICON_SVG}<span>${label}</span></div>`;

export const SMARTART_ITEMS: SmartArtItem[] = [
  // ==================== LIST ====================
  {
    id: 'basic-block-list',
    category: 'list',
    name: 'Lista de bloques básica',
    description: 'Se usa para mostrar bloques de información no secuenciales o agrupados. Maximiza el espacio de visualización horizontal y vertical.',
    iconName: 'layout-grid',
    previewBlocks: [
      { color: '#ea580c', label: 'Nivel 1' },
      { color: '#475569', label: 'Nivel 2' },
      { color: '#eab308', label: 'Nivel 3' },
      { color: '#2563eb', label: 'Nivel 4' },
      { color: '#16a34a', label: 'Nivel 5' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="basic-block-list" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-family:inherit;">
        ${smartArtHeader('SmartArt: Lista de bloques básica')}
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));gap:12px;">
          <div style="background:#ea580c;color:white;border-radius:8px;padding:12px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
            <div contenteditable="true" style="font-weight:700;font-size:14px;margin-bottom:6px;outline:none;">[Elemento 1]</div>
            <div contenteditable="true" style="font-size:12px;opacity:0.95;outline:none;">Descripción detallada del primer bloque clave.</div>
          </div>
          <div style="background:#475569;color:white;border-radius:8px;padding:12px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
            <div contenteditable="true" style="font-weight:700;font-size:14px;margin-bottom:6px;outline:none;">[Elemento 2]</div>
            <div contenteditable="true" style="font-size:12px;opacity:0.95;outline:none;">Descripción del segundo bloque de información.</div>
          </div>
          <div style="background:#eab308;color:#713f12;border-radius:8px;padding:12px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
            <div contenteditable="true" style="font-weight:700;font-size:14px;margin-bottom:6px;outline:none;">[Elemento 3]</div>
            <div contenteditable="true" style="font-size:12px;opacity:0.95;outline:none;">Puntos clave del tercer componente agrupado.</div>
          </div>
          <div style="background:#2563eb;color:white;border-radius:8px;padding:12px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
            <div contenteditable="true" style="font-weight:700;font-size:14px;margin-bottom:6px;outline:none;">[Elemento 4]</div>
            <div contenteditable="true" style="font-size:12px;opacity:0.95;outline:none;">Información adicional y datos de soporte.</div>
          </div>
          <div style="background:#16a34a;color:white;border-radius:8px;padding:12px;box-shadow:0 2px 4px rgba(0,0,0,0.06);">
            <div contenteditable="true" style="font-weight:700;font-size:14px;margin-bottom:6px;outline:none;">[Elemento 5]</div>
            <div contenteditable="true" style="font-size:12px;opacity:0.95;outline:none;">Conclusión o resultado del conjunto analizado.</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },
  {
    id: 'hexagon-list',
    category: 'list',
    name: 'Lista de hexágonos',
    description: 'Se usa para mostrar una serie de ideas o valores interconectados que forman una unidad coherente.',
    iconName: 'shapes',
    previewBlocks: [
      { color: '#0284c7', label: 'H1' },
      { color: '#0d9488', label: 'H2' },
      { color: '#d97706', label: 'H3' },
      { color: '#9333ea', label: 'H4' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="hexagon-list" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Lista de hexágonos')}
        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:14px;">
          <div style="width:140px;background:#0284c7;color:white;padding:14px 10px;text-align:center;border-radius:12px;clip-path:polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);min-height:120px;display:flex;flex-direction:column;justify-content:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">[Idea 1]</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Detalle 1</div>
          </div>
          <div style="width:140px;background:#0d9488;color:white;padding:14px 10px;text-align:center;border-radius:12px;clip-path:polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);min-height:120px;display:flex;flex-direction:column;justify-content:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">[Idea 2]</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Detalle 2</div>
          </div>
          <div style="width:140px;background:#d97706;color:white;padding:14px 10px;text-align:center;border-radius:12px;clip-path:polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);min-height:120px;display:flex;flex-direction:column;justify-content:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">[Idea 3]</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Detalle 3</div>
          </div>
          <div style="width:140px;background:#9333ea;color:white;padding:14px 10px;text-align:center;border-radius:12px;clip-path:polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);min-height:120px;display:flex;flex-direction:column;justify-content:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">[Idea 4]</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Detalle 4</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },
  {
    id: 'vertical-bullet-list',
    category: 'list',
    name: 'Lista vertical con viñetas',
    description: 'Se usa para mostrar una lista de conceptos principales con viñetas subordinadas en tarjetas estilizadas.',
    iconName: 'list',
    previewBlocks: [
      { color: '#3b82f6', label: 'Sección A' },
      { color: '#6366f1', label: 'Sección B' },
      { color: '#8b5cf6', label: 'Sección C' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="vertical-bullet-list" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Lista vertical con viñetas')}
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:stretch;border:1px solid #bfdbfe;border-radius:8px;overflow:hidden;background:white;">
            <div style="background:#2563eb;color:white;font-weight:bold;padding:12px 18px;min-width:120px;display:flex;align-items:center;justify-content:center;" contenteditable="true">[Tema A]</div>
            <div style="padding:10px 14px;flex:1;" contenteditable="true">• Punto clave principal<br/>• Detalle complementario</div>
          </div>
          <div style="display:flex;align-items:stretch;border:1px solid #c7d2fe;border-radius:8px;overflow:hidden;background:white;">
            <div style="background:#4f46e5;color:white;font-weight:bold;padding:12px 18px;min-width:120px;display:flex;align-items:center;justify-content:center;" contenteditable="true">[Tema B]</div>
            <div style="padding:10px 14px;flex:1;" contenteditable="true">• Punto clave principal<br/>• Detalle complementario</div>
          </div>
          <div style="display:flex;align-items:stretch;border:1px solid #ddd6fe;border-radius:8px;overflow:hidden;background:white;">
            <div style="background:#7c3aed;color:white;font-weight:bold;padding:12px 18px;min-width:120px;display:flex;align-items:center;justify-content:center;" contenteditable="true">[Tema C]</div>
            <div style="padding:10px 14px;flex:1;" contenteditable="true">• Punto clave principal<br/>• Detalle complementario</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== PROCESS ====================
  {
    id: 'basic-process',
    category: 'process',
    name: 'Proceso básico',
    description: 'Se usa para mostrar una progresión paso a paso de tareas o fases en una secuencia horizontal.',
    iconName: 'git-commit',
    previewBlocks: [
      { color: '#2563eb', label: 'Paso 1' },
      { color: '#0284c7', label: 'Paso 2' },
      { color: '#0d9488', label: 'Paso 3' },
      { color: '#16a34a', label: 'Paso 4' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="basic-process" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Proceso básico secuencial')}
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div style="flex:1;min-width:130px;background:#2563eb;color:white;padding:12px 8px;border-radius:8px;text-align:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">Paso 1</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Iniciación y alcance</div>
          </div>
          <span style="font-size:18px;color:#94a3b8;font-weight:bold;">➔</span>
          <div style="flex:1;min-width:130px;background:#0284c7;color:white;padding:12px 8px;border-radius:8px;text-align:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">Paso 2</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Diseño y análisis</div>
          </div>
          <span style="font-size:18px;color:#94a3b8;font-weight:bold;">➔</span>
          <div style="flex:1;min-width:130px;background:#0d9488;color:white;padding:12px 8px;border-radius:8px;text-align:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">Paso 3</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Ejecución y pruebas</div>
          </div>
          <span style="font-size:18px;color:#94a3b8;font-weight:bold;">➔</span>
          <div style="flex:1;min-width:130px;background:#16a34a;color:white;padding:12px 8px;border-radius:8px;text-align:center;">
            <div contenteditable="true" style="font-weight:700;font-size:13px;outline:none;">Paso 4</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Entrega final</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },
  {
    id: 'timeline-process',
    category: 'process',
    name: 'Línea de tiempo de hitos',
    description: 'Se usa para mostrar una secuencia cronológica con fechas e hitos clave destacados.',
    iconName: 'calendar',
    previewBlocks: [
      { color: '#3b82f6', label: 'Q1' },
      { color: '#8b5cf6', label: 'Q2' },
      { color: '#ec4899', label: 'Q3' },
      { color: '#10b981', label: 'Q4' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="timeline-process" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Línea de tiempo de hitos')}
        <div style="position:relative;padding:10px 0;">
          <div style="height:4px;background:#cbd5e1;position:absolute;top:28px;left:5%;right:5%;z-index:1;"></div>
          <div style="display:flex;justify-content:space-between;position:relative;z-index:2;flex-wrap:wrap;gap:12px;">
            <div style="text-align:center;flex:1;min-width:100px;">
              <div style="width:36px;height:36px;background:#2563eb;color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;font-weight:bold;font-size:12px;">Q1</div>
              <div contenteditable="true" style="font-weight:700;font-size:12px;margin-top:8px;outline:none;">Fase 1</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Planificación</div>
            </div>
            <div style="text-align:center;flex:1;min-width:100px;">
              <div style="width:36px;height:36px;background:#7c3aed;color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;font-weight:bold;font-size:12px;">Q2</div>
              <div contenteditable="true" style="font-weight:700;font-size:12px;margin-top:8px;outline:none;">Fase 2</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Desarrollo</div>
            </div>
            <div style="text-align:center;flex:1;min-width:100px;">
              <div style="width:36px;height:36px;background:#db2777;color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;font-weight:bold;font-size:12px;">Q3</div>
              <div contenteditable="true" style="font-weight:700;font-size:12px;margin-top:8px;outline:none;">Fase 3</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Validación</div>
            </div>
            <div style="text-align:center;flex:1;min-width:100px;">
              <div style="width:36px;height:36px;background:#059669;color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;font-weight:bold;font-size:12px;">Q4</div>
              <div contenteditable="true" style="font-weight:700;font-size:12px;margin-top:8px;outline:none;">Fase 4</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Lanzamiento</div>
            </div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== CYCLE ====================
  {
    id: 'basic-cycle',
    category: 'cycle',
    name: 'Ciclo básico',
    description: 'Se usa para representar una secuencia continua de fases o eventos en un flujo circular cerrado.',
    iconName: 'refresh-cw',
    previewBlocks: [
      { color: '#2563eb', label: 'Planear' },
      { color: '#0d9488', label: 'Hacer' },
      { color: '#d97706', label: 'Verificar' },
      { color: '#dc2626', label: 'Actuar' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="basic-cycle" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;">
        ${smartArtHeader('SmartArt: Ciclo continuo (PDCA)', true)}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:380px;margin:0 auto;">
          <div style="background:#2563eb;color:white;padding:14px;border-radius:10px;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">1. PLANEAR</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Definir objetivos</div>
          </div>
          <div style="background:#0d9488;color:white;padding:14px;border-radius:10px;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">2. HACER</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Implementar acciones</div>
          </div>
          <div style="background:#dc2626;color:white;padding:14px;border-radius:10px;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">4. ACTUAR</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Estandarizar y mejorar</div>
          </div>
          <div style="background:#d97706;color:white;padding:14px;border-radius:10px;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">3. VERIFICAR</div>
            <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Evaluar resultados</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== HIERARCHY ====================
  {
    id: 'organization-chart',
    category: 'hierarchy',
    name: 'Organigrama jerárquico',
    description: 'Se usa para mostrar relaciones de autoridad, estructura de empresas o taxonomías de conceptos.',
    iconName: 'network',
    previewBlocks: [
      { color: '#1e3a8a', label: 'Dirección' },
      { color: '#2563eb', label: 'Gerencias' },
      { color: '#38bdf8', label: 'Equipos' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="organization-chart" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;">
        ${smartArtHeader('SmartArt: Organigrama jerárquico', true)}
        <div style="display:inline-block;background:#1e3a8a;color:white;padding:10px 24px;border-radius:8px;margin-bottom:12px;box-shadow:0 2px 4px rgba(0,0,0,0.08);">
          <div contenteditable="true" style="font-weight:bold;font-size:14px;outline:none;">[Dirección General]</div>
          <div contenteditable="true" style="font-size:11px;opacity:0.9;outline:none;">Liderazgo ejecutivo</div>
        </div>
        <div style="width:2px;height:14px;background:#94a3b8;margin:0 auto;"></div>
        <div style="height:2px;background:#94a3b8;max-width:360px;margin:0 auto 12px;"></div>
        <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;">
          <div style="background:#2563eb;color:white;padding:10px 14px;border-radius:8px;min-width:110px;">
            <div contenteditable="true" style="font-weight:bold;font-size:12px;outline:none;">[Operaciones]</div>
            <div contenteditable="true" style="font-size:10px;opacity:0.9;outline:none;">Equipo A</div>
          </div>
          <div style="background:#2563eb;color:white;padding:10px 14px;border-radius:8px;min-width:110px;">
            <div contenteditable="true" style="font-weight:bold;font-size:12px;outline:none;">[Tecnología]</div>
            <div contenteditable="true" style="font-size:10px;opacity:0.9;outline:none;">Equipo B</div>
          </div>
          <div style="background:#2563eb;color:white;padding:10px 14px;border-radius:8px;min-width:110px;">
            <div contenteditable="true" style="font-weight:bold;font-size:12px;outline:none;">[Finanzas]</div>
            <div contenteditable="true" style="font-size:10px;opacity:0.9;outline:none;">Equipo C</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== RELATIONSHIP ====================
  {
    id: 'venn-diagram',
    category: 'relationship',
    name: 'Diagrama de Venn (3 Áreas)',
    description: 'Se usa para mostrar áreas de solapamiento e intersección entre diferentes conceptos o conjuntos.',
    iconName: 'layers',
    previewBlocks: [
      { color: '#3b82f6', label: 'Conjunto A' },
      { color: '#ec4899', label: 'Conjunto B' },
      { color: '#eab308', label: 'Conjunto C' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="venn-diagram" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;">
        ${smartArtHeader('SmartArt: Diagrama de Venn de intersección', true)}
        <div style="position:relative;width:240px;height:180px;margin:0 auto;">
          <div style="position:absolute;top:0;left:45px;width:110px;height:110px;border-radius:50%;background:rgba(37,99,235,0.45);border:2px solid #2563eb;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:11px;color:#1e3a8a;" contenteditable="true">A</div>
          <div style="position:absolute;bottom:0;left:0;width:110px;height:110px;border-radius:50%;background:rgba(219,39,119,0.45);border:2px solid #db2777;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:11px;color:#831843;" contenteditable="true">B</div>
          <div style="position:absolute;bottom:0;right:0;width:110px;height:110px;border-radius:50%;background:rgba(234,179,8,0.45);border:2px solid #eab308;display:flex;align-items:center;justify-content:center;font-weight:bold;font-size:11px;color:#713f12;" contenteditable="true">C</div>
          <div style="position:absolute;top:70px;left:95px;font-weight:bold;font-size:10px;color:#0f172a;" contenteditable="true">A∩B∩C</div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== MATRIX ====================
  {
    id: 'basic-matrix',
    category: 'matrix',
    name: 'Matriz 2x2 (FODA / Prioridad)',
    description: 'Se usa para clasificar información en cuatro cuadrantes basados en dos dimensiones o factores críticos.',
    iconName: 'layout-grid',
    previewBlocks: [
      { color: '#16a34a', label: 'Q1' },
      { color: '#2563eb', label: 'Q2' },
      { color: '#d97706', label: 'Q3' },
      { color: '#dc2626', label: 'Q4' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="basic-matrix" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Matriz 2x2 de cuadrantes')}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:440px;margin:0 auto;">
          <div style="background:#dcfce7;border:1.5px solid #16a34a;border-radius:8px;padding:12px;color:#14532d;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Fortalezas / Q1]</div>
            <div contenteditable="true" style="font-size:11px;outline:none;">• Ventaja competitiva<br/>• Capacidades clave</div>
          </div>
          <div style="background:#dbeafe;border:1.5px solid #2563eb;border-radius:8px;padding:12px;color:#1e3a8a;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Oportunidades / Q2]</div>
            <div contenteditable="true" style="font-size:11px;outline:none;">• Nuevos mercados<br/>• Expansión tecnológica</div>
          </div>
          <div style="background:#fef3c7;border:1.5px solid #d97706;border-radius:8px;padding:12px;color:#78350f;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Debilidades / Q3]</div>
            <div contenteditable="true" style="font-size:11px;outline:none;">• Limitaciones operativas<br/>• Costos altos</div>
          </div>
          <div style="background:#fee2e2;border:1.5px solid #dc2626;border-radius:8px;padding:12px;color:#7f1d1d;">
            <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Amenazas / Q4]</div>
            <div contenteditable="true" style="font-size:11px;outline:none;">• Competencia emergente<br/>• Riesgos externos</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== PYRAMID ====================
  {
    id: 'basic-pyramid',
    category: 'pyramid',
    name: 'Pirámide escalonada',
    description: 'Se usa para mostrar relaciones proporcionales o niveles de jerarquía donde la base soporta la cúspide.',
    iconName: 'triangle',
    previewBlocks: [
      { color: '#7c3aed', label: 'Cúspide' },
      { color: '#2563eb', label: 'Medio' },
      { color: '#0d9488', label: 'Base' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="basic-pyramid" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;">
        ${smartArtHeader('SmartArt: Pirámide jerárquica', true)}
        <div style="display:flex;flex-direction:column;align-items:center;gap:8px;max-width:360px;margin:0 auto;">
          <div style="width:140px;background:#7c3aed;color:white;padding:10px;border-radius:8px 8px 0 0;font-weight:bold;font-size:12px;">
            <div contenteditable="true" style="outline:none;">NIVEL ESTRATÉGICO</div>
          </div>
          <div style="width:230px;background:#2563eb;color:white;padding:10px;font-weight:bold;font-size:12px;">
            <div contenteditable="true" style="outline:none;">NIVEL TÁCTICO</div>
          </div>
          <div style="width:320px;background:#0d9488;color:white;padding:10px;border-radius:0 0 8px 8px;font-weight:bold;font-size:12px;">
            <div contenteditable="true" style="outline:none;">NIVEL OPERATIVO Y BASE</div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },

  // ==================== PICTURE ====================
  {
    id: 'picture-accent-list',
    category: 'picture',
    name: 'Lista con imágenes destacadas',
    description: 'Se usa para presentar perfiles, productos o conceptos vinculados a una foto o ilustración gráfica.',
    iconName: 'image',
    previewBlocks: [
      { color: '#3b82f6', label: 'Item 1' },
      { color: '#10b981', label: 'Item 2' },
      { color: '#f59e0b', label: 'Item 3' },
    ],
    generateHtml: () => `
      <div class="word-smartart-container" data-smartart="picture-accent-list" contenteditable="false" style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        ${smartArtHeader('SmartArt: Lista con imágenes / iconos')}
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:12px;">
          <div style="background:white;border:1px solid #cbd5e1;border-radius:8px;padding:14px;display:flex;align-items:center;gap:12px;">
            <div style="width:48px;height:48px;background:#dbeafe;color:#2563eb;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${SMARTART_CAMERA_SVG}</div>
            <div>
              <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Perfil o Objeto 1]</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Descripción detallada.</div>
            </div>
          </div>
          <div style="background:white;border:1px solid #cbd5e1;border-radius:8px;padding:14px;display:flex;align-items:center;gap:12px;">
            <div style="width:48px;height:48px;background:#dcfce7;color:#16a34a;border-radius:8px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${SMARTART_IDEA_SVG}</div>
            <div>
              <div contenteditable="true" style="font-weight:bold;font-size:13px;outline:none;">[Perfil o Objeto 2]</div>
              <div contenteditable="true" style="font-size:11px;color:#64748b;outline:none;">Descripción detallada.</div>
            </div>
          </div>
        </div>
      </div><p><br/></p>
    `,
  },
];
