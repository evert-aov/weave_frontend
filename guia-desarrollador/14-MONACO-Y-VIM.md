# 14 — Editor nativo de código, LaTeX y Vim

[Volver al índice](README.md)

## Experiencia de edición

Los bloques de código (`CodeBlockComponent`), los bloques LaTeX (`LatexBlockComponent`) y el
documento LaTeX puro (`PureLatexEditorComponent`) usan el editor nativo propio de Weave
[`WeaveCodeEditorComponent`](../src/app/shared/code-editor/weave-code-editor.component.ts) —en LaTeX
a través de [`NativeLatexEditorComponent`](../src/app/shared/latex/native-latex-editor.component.ts)—,
sin dependencias de `monaco-editor`, `@monaco-editor/loader` ni `monaco-vim`. Las fórmulas conservan su
vista previa inmediata con KaTeX y los documentos completos conservan la compilación PDF explícita.

En **Editar**, el botón **Vim** activa o desactiva el modo modal nativo
([`NativeVimController`](../src/app/shared/code-editor/native-vim.ts)). Se muestra la barra de
estado del editor (`-- NORMAL --`, `-- INSERT --`, `-- VISUAL --`, `/` búsqueda). La preferencia se
guarda en `weave_latex_vim`; el contenido continúa guardándose mediante `NotesService` y el
backend. En modo lectura se desactiva el controlador Vim y el `<textarea>` subyacente pasa a
`readOnly`. Volver a editar recupera la preferencia.

Atajos y comandos soportados al activar Vim:

- `i`, `a`, `A`, `I`, `o`, `O` entran en inserción; `Esc` vuelve al modo normal.
- `h`, `j`, `k`, `l`, `w`, `b`, `e`, `0`, `^`, `$`, `gg`, `G` navegan; `v` activa selección visual.
- `x`, `dd`, `yy`, `p`, `u`, `Ctrl+R` realizan borrado, copiado/pegado interno y deshacer/rehacer.
- `/` inicia búsqueda incremental en el contenido, con `n`/`N` para navegar coincidencias.
- En inserción LaTeX, `\fr` propone `\frac{}{}`; `Tab` acepta y recorre sus argumentos.
- `Ctrl+Enter` conserva la acción del editor: confirmar el bloque o compilar el documento.

La persistencia sigue siendo automática; el controlador Vim no está conectado a un sistema de
archivos ni a un shell del servidor. No se define un comando Ex `:w` propio.

Las fórmulas básicas ofrecen botones SVG para izquierda, centro y derecha. Se guarda
`content.alignment` (`left | center | right`); los valores ausentes o inválidos se normalizan a
centro. La vista previa, la lectura y HTML/PDF aplican el valor al contenedor y lo heredan en los dos
niveles de KaTeX. En LaTeX avanzado la alineación la define el código fuente.

## Arquitectura nativa (cero dependencias externas)

El editor no descarga scripts ni workers AMD ni copia assets externos en `angular.json`. Se monta
de forma síncrona sobre elementos HTML estándar (`<pre>` sincronizado con tokens resaltados +
`<textarea>` transparente + gutter de líneas) estilizados con las variables CSS semánticas del tema.

- [`code-highlighter.ts`](../src/app/shared/code-editor/code-highlighter.ts): tokenizador propio
  (`highlightCodeToHtml`) con escape HTML seguro para `python`, `typescript`, `javascript`, `json`,
  `html`, `css`, `sql`, `latex-math`, `latex-document` y `plaintext`.
- [`weave-code-editor.component.ts`](../src/app/shared/code-editor/weave-code-editor.component.ts):
  numeración de líneas, autoindentación, cierre automático de pares (`()`, `[]`, `{}`, `""`, `''`),
  sangría con `Tab`/`Shift+Tab`, historial local de deshacer/rehacer, posición de cursor `Ln/Col`,
  atribución `Sanitizer` de HTML y sincronización de scroll entre el fondo resaltado, el textarea y
  el gutter.
- [`native-vim.ts`](../src/app/shared/code-editor/native-vim.ts): máquina de estados modal Vim
  (`normal`, `insert`, `visual`, `search`) acoplada directamente al `<textarea>`.
- [`native-latex-editor.component.ts`](../src/app/shared/latex/native-latex-editor.component.ts):
  envoltorio LaTeX con barra opcional, pantalla completa (`appFullscreenPanel`), autocompletado
  mediante [`LatexAutocompleteDirective`](../src/app/shared/latex/latex-autocomplete.directive.ts),
  barra Vim e inserción envolvente (`insertSource`).
- [`editor-keybindings.service.ts`](../src/app/shared/code-editor/editor-keybindings.service.ts):
  preferencia local `weave_latex_vim` compartida entre editores LaTeX.

La directiva [`DocumentReferencesDirective`](../src/app/shared/directives/document-references.directive.ts)
deja pasar `Ctrl+I`/`Ctrl+O` dentro de `.weave-code-shell` para que no interfieran con la edición,
conservando la navegación interna fuera del editor. En modo inserción Vim o modo normal de editor,
`Tab` da prioridad a `LatexAutocompleteDirective` cuando hay sugerencias o tab-stops activos.

## Texto enriquecido y vista previa

Los bloques de texto usan Tiptap/ProseMirror con su barra de herramientas y una vista previa
renderizada de solo lectura. No usan Vim ni CodeMirror en el workspace. LaTeX conserva su editor
nativo con preferencia Vim independiente. Consultar
[Texto enriquecido y vista previa](15-MARKDOWN-Y-VISTA-EN-VIVO.md).

## Pruebas y alcance de validación

```sh
npm --prefix frontend run test:startup
npx --prefix frontend ng test --watch=false --include="**/native-latex-editor.spec.ts" --include="**/latex-*.spec.ts" --include="**/document-references.directive.spec.ts"
npm --prefix frontend run build
```

[`native-latex-editor.spec.ts`](../src/app/shared/latex/native-latex-editor.spec.ts) verifica el
montaje síncrono, preservación del eco del padre, alternancia y persistencia Vim, desactivación en
`readonly`, atajo `Ctrl+Enter`, `insertSource` y escape seguro HTML en el resaltador de sintaxis.
