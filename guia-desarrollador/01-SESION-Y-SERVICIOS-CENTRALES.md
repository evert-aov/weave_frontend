# 01 — Sesión y servicios centrales

[Volver al índice](README.md)

## Autenticación

El servicio de sesión conserva el access token en memoria. Al recargar el workspace, el guard
renueva la sesión mediante la cookie HttpOnly y conserva el destino del documento. Angular
adjunta el bearer a las rutas protegidas de la API. Ante un 401 comparte la renovación entre
peticiones pendientes y reintenta una vez. Login, registro, renovación y cierre de sesión
usan POST con JSON al mismo origen. El cierre confirmado limpia notas, espacios y chat.

## Servicios

| Servicio | Responsabilidad |
| --- | --- |
| `NotesService` | Lista resumida, documento activo, pestañas, zoom, modo lectura y autoguardado. |
| `SpacesService` | Lista de directorios y operaciones HTTP de su jerarquía. |
| `AuthService` | Sesión y perfil. |
| `ThemeService` | Tema y clase `body.dark`. |
| `I18nService` | Diccionarios `es`/`en`, traducción y preferencia de idioma. |
| `WorkspaceLayoutService` | Anchos de navegación y asistente guardados localmente. |
| `EditorStylesService` | Hojas CSS de herramientas cargadas bajo demanda. |
| `AiService` | Chat, selección de contexto y estado del panel IA. |

La inyección de un servicio puede activar su constructor. Mantener los constructores ligeros
y evitar inicializar motores de documentos o solicitudes de proveedores cloud en esta capa.

## Preferencias y textos

El tema usa `weave_theme`, el idioma `weave_lang`, y los tamaños de panel sus propias claves.
El estado documental real vive en el backend; estas preferencias no son una copia de seguridad.
`I18nService` puede arrancar y cambiar de idioma aunque el almacenamiento local no esté disponible.

Los textos nuevos deben añadirse a ambos diccionarios en
[i18n.service.ts](../src/app/core/services/i18n.service.ts). Todos los editores propios de Weave
(Word, hojas, lienzo, código, LaTeX y diagramas) consumen directamente `I18nService`.
