# 23 — Editor por bloques híbrido y mejoras de usabilidad

[Volver al índice](README.md)

Este capítulo documenta la evolución del editor por bloques hacia un editor híbrido modular sobre **Canvas + JSON**, junto con las mejoras de búsqueda interna, historial de versiones, modos de visualización y redimensionado vertical.

---

## 1. Editor por bloques híbrido (Word Canvas continuo + Excel + Lienzo)

- **Texto por bloque con motor Word Canvas (`blocks/text-block`)**:
  - `TextBlockComponent` reemplaza el editor Tiptap previo mediante `<app-pure-doc-editor [embeddedMode]="true" [hideRibbon]="true" />`.
  - [document-layout.ts](../src/app/editor/pure-doc-editor/engine/document-layout.ts) añade `LayoutOptions.continuous` y [document-engine.ts](../src/app/editor/pure-doc-editor/engine/document-engine.ts) propaga `continuous` para renderizar un lienzo **infinito y no paginado** cuyo alto crece/encoge dinámicamente según el contenido sin cortes artificiales de hoja.
  - [word-persistence.controller.ts](../src/app/editor/pure-doc-editor/controllers/word-persistence.controller.ts) persiste `{ format: 'word-canvas', html, docData }` dentro de `block.content` manteniendo retrocompatibilidad con bloques heredados `richtext` (`html`) y `markdown` (`markdownHtml`), además de registrar campos para IA vía `AiDocumentService`.

- **Hoja de cálculo completa incrustada (`blocks/sheet-block`)**:
  - `SheetBlockComponent` encapsula `<app-pure-sheet-editor [embeddedMode]="true" [hideRibbon]="true" />`, sustituyendo la cuadrícula limitada 12×8 anterior por el motor multi-hoja completo (fórmulas, formato, gráficos, validación, filtros) con aislamiento de atajos globales (`window:keydown` / `window:paste`) al bloque activo.
  - [sheet-workbook.controller.ts](../src/app/editor/pure-sheet-editor/controllers/sheet-workbook.controller.ts) lee tanto hojas modernas (`sheets`) como bloques heredados (`data`) y emite `{ format: 'excel-canvas', sheets, activeSheetId, data, heightPx }`.

- **Cintas de herramientas nativas idénticas**:
  - [word-ribbon-host.component.ts](../src/app/editor/pure-doc-editor/components/word-ribbon-host/word-ribbon-host.component.ts) y [excel-ribbon-host.component.ts](../src/app/editor/pure-sheet-editor/components/excel-ribbon-host/excel-ribbon-host.component.ts) comparten exactamente la misma wiring de `<app-word-ribbon>` y `<app-excel-ribbon>` entre los editores independientes y [DocumentEditorComponent](../src/app/editor/document-editor/document-editor.component.ts), mostrándose automáticamente en la zona superior al enfocar un bloque de Word Canvas o Excel.

---

## 2. Modo Cuaderno vs. Pantalla Completa y Exportación PDF

- **`NotesService.documentWidthMode`** ([notes.service.ts](../src/app/core/services/notes.service.ts)):
  - Valores `'notebook'` (por defecto, hoja centrada `min(860px, 100%)`) y `'full'` (extensión al 100 % del ancho disponible mediante `.full-width` en `document-editor.component.css`).
  - El `ResizeObserver` embebido en `PureDocEditorComponent` reajusta automáticamente el ancho del lienzo Word Canvas al alternar modos.
- **Ajuste automático en exportación PDF** ([pdf-export.strategy.ts](../src/app/export/services/pdf-export.strategy.ts)):
  - Si el documento abierto está en `'full'` al pulsar exportar/imprimir PDF, `PdfExportStrategy.export()` cambia temporalmente `documentWidthMode` a `'notebook'`, espera dos frames de reflujo (`waitForNotebookReflow()`), genera el PDF o vista de impresión en proporciones de cuaderno y restaura `'full'` en el bloque `finally`.

---

## 3. Modo Edición por defecto en todos los documentos

- En `NotesService` (`isReadingMode`), tanto el valor inicial como `clearState()`, `loadNoteById()` y `createNote()` dejan `isReadingMode` en `false` por defecto, abriendo cualquier tipo de documento (`block`, `doc`, `sheet`, `latex`, `canvas`, `slide`) listo para editar mientras se conserva el conmutador manual en pestañas/barra superior.

---

## 4. Redimensionado vertical compartido (`excel`, `canvas`, `code`)

- [BlockVerticalResizeComponent](../src/app/shared/components/block-vertical-resize/block-vertical-resize.component.ts) provee un tirador inferior unificado (`role="separator"`, arrastre táctil/puntero con `pointermove`, teclado `ArrowUp`/`ArrowDown` ±24 px y `Shift` ±64 px, doble clic para restablecer, oculto automáticamente en `isReadingMode()`):
  - **Excel (`sheet-block`)**: rango `180–1200 px` (defecto `460 px`), conectado a `PureSheetEditorComponent.embeddedHeightPx` y `refreshViewport()`.
  - **Lienzo (`canvas-block`)**: rango `200–1200 px` (defecto `560 px`) sobre `.canvas-mount-wrapper`.
  - **Código (`code-block`)**: rango `80–1000 px`; si no se ajusta manualmente conserva altura automática según líneas (`autoHeightPx()`), y doble clic restaura la altura automática.
- La altura ajustada se persiste en `block.content.heightPx`.

---

## 5. Traducciones (`es` / `en`) y optimizaciones complementarias

- Todas las etiquetas nuevas del editor por bloques, controles **Cuaderno** / **Pantalla**, mensajes de búsqueda/reemplazo y manijas de redimensionado están traducidas en [I18nService](../src/app/core/services/i18n.service.ts) bajo claves `block.*` (`es` y `en`).
- **Paleta global `Ctrl+K` oculta temporalmente**: `WorkspaceLayoutService.globalSearchEnabled = false` preserva la implementación interna pero oculta botones/atajo `Ctrl+K`, priorizando la búsqueda dentro de cada documento.
- **Búsqueda interna rápida (Word, Excel y Bloques)**:
  - **Word (`WordSearchController` y `CanvasEditSession.findMatches`)**: búsqueda en vivo a partir de 3 caracteres con `180 ms` de debounce, tope de `1000` resaltados simultáneos, índice de ubicaciones cacheado (`Map<string, NodeLocEntry[]>`) y fast-path ASCII sin mapeo innecesario.
  - **Excel (`ExcelFindReplaceModalComponent` y `PureSheetEditorComponent`)**: búsqueda predeterminada por valores mostrados (`searchIn: 'display'`), foco inmediato en la primera coincidencia y protección en `replaceCurrentFindMatch` / `replaceAllWorkbookMatches` para no sobrescribir fórmulas (`=`).
  - **Bloques (`block-document-search.ts`)**: panel integrado (`Ctrl+F` / `Ctrl+H`) con búsqueda desde 3 caracteres + `180 ms` de debounce y reemplazo sobre HTML/Word `docData.pages`, `code`, `latex`, `mermaid`, `image` y lectura de `sheets`/`data`.
- **Deduplicación canónica de versiones**: ver capítulo de backend [10 — Funcionalidades Fases 1 a 4](../../backend/guia-desarrollador/10-FUNCIONALIDADES-FASES-1-A-4.md).

---

## 6. Puente unificado de exportación por tipo de documento

- [DocumentExportBridgeService](../src/app/export/services/document-export-bridge.service.ts) permite que el botón **Export / Exportar** de la barra superior y [ExportModalComponent](../src/app/export/components/export-modal/export-modal.component.ts) deleguen directamente al motor de exportación nativo del documento activo según `note.docType`:
  - **Word (`doc`)**: `.docx` (`exportWord`), `.pdf` (`exportPdf` vectorial de Word), `.html`, `.md`, `.txt` y respaldo `.json`.
  - **Excel (`sheet`)**: `.xlsx` (`exportXlsxFile`), `.csv` (`exportCsv`), `.pdf` (`PdfExportStrategy` con `renderSheetWorkbookToCanvasPages`) y `.json`.
  - **Lienzo (`canvas`)**: `.png` (`exportPng` de `WeaveCanvasComponent`), `.pdf` (captura de `.weave-canvas-surface`) y `.json`.
  - **Presentaciones (`slide`)**: imprimir/PDF (`printSlides`) y `.json`.
  - **LaTeX (`latex`)**: PDF compilado y código fuente `.tex`.
  - **Bloques (`block`)**: PDF con ajuste automático a modo cuaderno, `.md`, `.html` y `.json`.

---

## 7. Vista Dividida (Split View) con editores reales lado a lado

- [SplitDocumentPaneComponent](../src/app/layout/split-document-pane/split-document-pane.component.ts) reemplaza la vista previa de solo texto/tablas estáticas y monta mediante `@defer (on immediate)` el editor nativo completo del documento secundario (`PureDocEditorComponent` para Word, `PureSheetEditorComponent` para Excel, `PureCanvasEditorComponent` para Lienzo, `PureSlideEditorComponent` para Presentaciones, `PureLatexEditorComponent` para LaTeX y `DocumentEditorComponent [externalNote]` para Bloques).
- `NotesService` expone `getLiveNote`, `commitUpdatedNote` y `noteCacheRevision`, y admite `targetNoteId` en `addBlock`, `updateBlockContent`, `removeBlock`, `moveBlock`, `moveBlockTo` y `updateMeta` para que editar en cualquiera de los dos paneles persista sobre su documento sin pisar el panel opuesto.
- `PureSheetEditorComponent`, `WeaveCanvasComponent` y `DocumentEditorComponent` aíslan los atajos globales (`window:keydown` / `window:paste`) al panel enfocado.
- Selector jerárquico de documentos por **directorios con vista previa al pasar el cursor (`mouseenter`)**: consulta todo el árbol de espacios (`SpacesService.loadSpaces()` y `NotesService.getAllNotesSummary()`); al desplegar muestra primero únicamente los directorios y, al posar el cursor o enfocar un directorio, lista los archivos contenidos en él en la columna derecha.

---

## 8. Ejecución local de bloques de código (`Python`, `JavaScript`, `TypeScript`) sin error de red

- **Pyodide auto-hospedado en el mismo origen (`'self'`)**:
  - `scripts/vendor-pyodide.mjs` (`npm run vendor:pyodide`) instala los artefactos esenciales de `pyodide@0.29.5` en `public/vendor/pyodide/` (`pyodide.js`, `pyodide.asm.js`, `pyodide.asm.wasm`, `python_stdlib.zip`, `pyodide-lock.json`).
  - `public/vendor/pyodide/pyodide-worker.js` actúa como Web Worker real en el mismo origen (`vendor/pyodide/pyodide-worker.js`), eliminando el bloqueo por CSP/CORS/red que ocurría al importar desde `cdn.jsdelivr.net` dentro de un worker `blob:`. Solo recurre a CDN como respaldo si faltaran los archivos locales, y reinicia la promesa si falla la inicialización.
- **Compatibilidad estricta con CSP (`script-src 'self' 'wasm-unsafe-eval'`)**:
  - `CodeRunnerService` (`src/app/blocks/code-block/code-runner.service.ts`) ya no utiliza `new AsyncFunction` / `eval` para JavaScript/TypeScript (`buildJsWorkerSource`), y `stripBasicTypeScriptTypes` limpia también anotaciones de tipo en parámetros de función.
  - `angular.json` (cabeceras de `ng serve`), `nginx-security-headers.conf` y `vercel.json` habilitan `'wasm-unsafe-eval'` en `script-src` para compilar `pyodide.asm.wasm` sin abrir `'unsafe-eval'`, y `nginx.conf` sirve `location ^~ /vendor/` con `try_files $uri =404`.
- **Atajo de teclado**: `Ctrl+Enter` / `Cmd+Enter` en `CodeBlockComponent` (`submitEditor`) ejecuta directamente el bloque activo.

- **Bloque `Embed Excel` con motor nativo y selector gráfico (`LiveEmbedBlockComponent` + `LiveEmbedPickerService`)**:
  - Renderiza tablas y gráficos sincronizados usando directamente `PureSheetEditorComponent` (`compactViewer`, `readOnly`) para conservar fielmente estilos, colores de celda, bordes, formatos numéricos, celdas combinadas (`merges`), anchos de columna y alturas de fila, además de permitir redimensionado vertical con `BlockVerticalResizeComponent`.
  - Al elegir un libro Excel en el bloque (o pulsar **Elegir en Excel**), `LiveEmbedPickerService` redirige al libro origen con un banner superior para cambiar entre hojas, arrastrar el rango deseado (`Hoja!A1:D6`) o elegir un gráfico y confirmar, volviendo automáticamente al documento origen.
  - También soporta notación `Hoja!Rango` (`'Mi Hoja'!B2:F25`) en el campo de rango y evalúa fórmulas (`cell.computed` / `evaluateCellValueCached`) para reflejar valores calculados fieles.

---

## Verificación recomendada

```sh
npm --prefix frontend test -- --watch=false --runner-config=vitest-spreadsheet.config.mts \
  --include=src/app/core/services/notes.service.spec.ts \
  --include=src/app/export/services/pdf-export.strategy.spec.ts \
  --include=src/app/blocks/text-block/text-block.component.spec.ts \
  --include=src/app/blocks/sheet-block/sheet-block.component.spec.ts \
  --include=src/app/editor/document-editor/utils/block-document-search.spec.ts \
  --include=src/app/shared/components/block-vertical-resize/block-vertical-resize.component.spec.ts

npm --prefix frontend run build
```
