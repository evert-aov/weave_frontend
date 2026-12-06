# 22 — Funcionalidades implementadas (Fases 1 a 4)

Este capítulo resume las capacidades añadidas al frontend Angular en las Fases 1 a 4, manteniendo el presupuesto de arranque estricto (`npm run check:startup`): todos los modales, paneles auxiliares y motores pesados se cargan de forma diferida (`@defer (on immediate)` o rutas `loadComponent`) y la interfaz emplea únicamente iconos vectoriales `<app-icon>` (sin emojis).

---

## Fase 1 — Navegación rápida, Versiones, Papelera, Vista Dividida y Resiliencia Offline

- **Paleta de Comandos (`Ctrl+K`) y Búsqueda Global**:
  - `src/app/shared/components/command-palette/`: búsqueda full-text sobre la API `/api/notes/search` con filtros de estado, tipo y favoritos, además de comandos rápidos del espacio de trabajo.
- **Historial de Versiones y Papelera**:
  - `src/app/shared/components/version-history-modal/`: listado de snapshots, comparación textual y restauración con respaldo preventivo.
  - `src/app/layout/sidebar/`: vista de **Papelera** (`layout.sidebarViewMode() === 'trash'`) con restauración individual, borrado definitivo y vaciado completo.
- **Favoritos, Estados y Etiquetas**:
  - Controles de estrella (`isFavorite`), estado (`draft` | `review` | `final`) y filtrado rápido en la barra lateral y editor.
- **Vista Dividida**:
  - `src/app/core/services/split-view.service.ts` y `src/app/layout/split-document-pane/`: permite abrir dos documentos lado a lado con divisor redimensionable.
- **Exportación JSON, Respaldo y Modo Offline / PWA**:
  - `src/app/export/services/json-export.strategy.ts`: estrategia de exportación JSON integrada en `ExportService`.
  - `src/app/core/services/offline-sync.service.ts`: cola de mutaciones persistida en `IndexedDB` con reintento automático al recuperar conexión.
  - `public/manifest.webmanifest` vinculado desde `src/index.html`.

---

## Fase 2 — Conocimiento Conectado, Embeds Vivos y Presentaciones Nativas

- **Backlinks, Autocompletado `[[...]]` y Grafo de Conocimiento**:
  - `src/app/blocks/text-block/`: autocompletado interactivo al escribir `[[` para insertar referencias internas a otros documentos.
  - `src/app/shared/components/knowledge-graph-modal/`: grafo de nodos y enlaces renderizado en HTML5 Canvas 2D con navegación directa al documento al hacer clic.
- **Embeds Vivos desde Excel**:
  - `src/app/blocks/live-embed-block/` y `src/app/shared/utils/live-sheet-embed.ts`: bloque `/embed` para incrustar rangos de hojas de cálculo (`sheet`) con sincronización en vivo, y tablas sincronizadas en Word (`data-weave-live-source`).
- **Editor Nativo de Presentaciones (`weave-slides`)**:
  - `src/app/editor/pure-slide-editor/`: modelo propio (`slide-deck.model.ts`), renderizador Canvas 2D (`slide-canvas-renderer.ts`), generador automático de diapositivas desde Word/Excel/Bloques/LaTeX (`slide-deck-generator.ts`), modo presentación a pantalla completa y adaptador de edición IA.

---

## Fase 3 — RAG por Espacio, Revisión Visual Diff y Edición IA en Canvas

- **RAG Semántico por Espacio y Citas Clicables**:
  - `src/app/core/services/ai.service.ts` y `src/app/layout/ai-assistant-sidebar/`: botones **RAG Espacio** e **Indexar** que llaman a `/api/ai/rag/index-space` y `/api/ai/rag/query`. Las respuestas muestran chips de fuentes citadas que abren el documento correspondiente al hacer clic.
  - Cuando `ragSpaceMode()` está desactivado (por defecto), `sendMessage()` conserva la ruta síncrona directa a `POST /api/ai/chat`.
- **Revisión Visual Diff antes de aplicar cambios IA**:
  - Toggle **Revisar cambios (Diff)** en la barra del asistente IA (`reviewBeforeApply`).
  - `src/app/shared/components/ai-edit-diff-modal/`: calcula diff línea por línea (`computeLineDiff`), formatea JSON legible para destinos `*:control` (`formatDiffValue`) y permite aprobar solo un subconjunto de cambios o descartarlos.
- **Edición IA en Pizarra Canvas (`canvas:control`)**:
  - `src/app/editor/pure-canvas-editor/engine/ai-canvas-control.ts`: serializa un resumen compacto de la escena (`buildCanvasControlSummary`) y aplica operaciones (`addElements`, `updateElements`, `deleteElements`, `connectElements`, `clearCanvas`) respetando enlaces de flechas (`syncBoundArrows`).
  - `WeaveCanvasComponent.getSceneSnapshot()` / `replaceSceneFromAi()` conservan historial de deshacer (`Ctrl+Z`).
  - `PureCanvasEditorComponent` registra el adaptador `canvas:control` en `AiDocumentService`.

---

## Fase 4 — Bibliografía Global, LaTeX Multi-archivo, Código Ejecutable y Colaboración

- **Biblioteca Bibliográfica Global**:
  - `src/app/core/services/bibliography.service.ts` y `src/app/shared/components/bibliography-modal/` (cargado con `@defer`): búsqueda, alta manual, resolución automática por **DOI** y **ISBN**, importación `.bib`/`.ris`, exportación `.bib` y copia de citas en formato **APA**, **IEEE** y `\cite{clave}`.
- **LaTeX Multi-archivo, BibTeX y SyncTeX**:
  - `src/app/editor/pure-latex-editor/`: barra de archivos del proyecto (`main.tex`, archivos auxiliares `.tex`/`.bib`/`.sty` e imágenes/activos en `base64`), botón **BibTeX** para generar/actualizar `references.bib` directamente desde `BibliographyService`.
  - `src/app/shared/latex/latex-preview.component.ts` y `weave-code-editor.component.ts`: envío de archivos auxiliares y `enableSyncTex`, salto **SyncTeX PDF** (`#page=N`) y salto inverso **Pág → Lín** al editor.
- **Bloques de Código Ejecutables (JS / TS / Python)**:
  - `src/app/blocks/code-block/code-runner.service.ts` y `code-block.component.*`: ejecución aislada en Web Workers para JavaScript y TypeScript (timeout 8 s) y worker dedicado con carga perezosa de **Pyodide** únicamente al pulsar **Ejecutar** en Python (timeout 25 s), con panel de consola (`stdout`, `stderr`, valor de retorno y tiempo en `ms`).
- **Hojas de Cálculo (`pure-sheet-editor`)**:
  - Verificados los motores nativos de exportación de gráficos OOXML (`xlsx-charts.ts`), validación de datos con listas desplegables (`xlsx-ooxml-workbook.ts`, `ExcelDataValidationModalComponent`) y tablas dinámicas (`xlsx-ooxml.ts`, `ExcelPivotModalComponent`).
- **Enlaces Compartidos y Comentarios al Margen**:
  - `src/app/core/services/collaboration.service.ts`
  - `src/app/shared/components/share-document-modal/` (`@defer`): creación de enlaces `/shared/:token` con permiso de solo lectura o comentarios, expiración y revocación.
  - `src/app/shared/components/comments-drawer/` (`@defer`): panel lateral de hilos de comentarios con citas ancladas, respuestas anidadas y resolución.
  - `src/app/pages/shared-document/`: vista pública perezosa (`/shared/:token` en `app.routes.ts`) para lectura y comentarios externos sin requerir sesión JWT.

---

## Verificación

```sh
# Pruebas focalizadas con límite de workers
npm test -- --watch=false --runner-config=vitest-spreadsheet.config.mts --include=src/app/core/services/ai.service.spec.ts --include=src/app/core/services/bibliography.service.spec.ts --include=src/app/core/services/collaboration.service.spec.ts --include=src/app/blocks/code-block/code-runner.service.spec.ts

# Build de producción + control automático de bundle inicial
npm run build
```
