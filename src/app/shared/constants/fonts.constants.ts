/**
 * Catálogo compartido de fuentes y tamaños para Word, Excel y PDF.
 * Cada pila prioriza la fuente nativa del sistema del usuario si existe
 * y cae a equivalentes métricos / libres OFL auto-hospedados en `public/fonts/`.
 */
export interface FontFamilyOption {
  label: string;
  value: string;
}

export interface FontSizeOption {
  label: string;
  pt: string;
  cmd: string;
}

export const FONT_FAMILIES: FontFamilyOption[] = [
  { label: 'Inter (Predeterminada)', value: 'Inter, "Noto Sans", sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", "Liberation Serif", Times, serif' },
  { label: 'Calibri', value: 'Calibri, "Noto Sans", Candara, Segoe, Optima, sans-serif' },
  { label: 'Aptos', value: 'Aptos, Calibri, "Noto Sans", Inter, sans-serif' },
  { label: 'Arial', value: 'Arial, "Liberation Sans", Helvetica, sans-serif' },
  { label: 'Arial Black', value: '"Arial Black", "Liberation Sans", Arial, sans-serif' },
  { label: 'Segoe UI', value: '"Segoe UI", "Noto Sans", system-ui, -apple-system, sans-serif' },
  { label: 'Noto Sans', value: '"Noto Sans", "Liberation Sans", Arial, sans-serif' },
  { label: 'Roboto', value: 'Roboto, "Noto Sans", "Liberation Sans", Arial, sans-serif' },
  { label: 'Open Sans', value: '"Open Sans", "Noto Sans", Arial, sans-serif' },
  { label: 'Lato', value: 'Lato, "Noto Sans", Arial, sans-serif' },
  { label: 'Montserrat', value: 'Montserrat, "Noto Sans", Arial, sans-serif' },
  { label: 'Cambria', value: 'Cambria, "Liberation Serif", Georgia, serif' },
  { label: 'Georgia', value: 'Georgia, "Liberation Serif", serif' },
  { label: 'Lucida Sans Unicode', value: '"Lucida Sans Unicode", "Lucida Grande", "Noto Sans", sans-serif' },
  { label: 'Computer Modern', value: '"Computer Modern", "Latin Modern Roman", "Liberation Serif", serif' },
  { label: 'Merriweather', value: 'Merriweather, "Liberation Serif", serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, "Noto Sans", sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, "Noto Sans", sans-serif' },
  { label: 'Courier New', value: '"Courier New", "JetBrains Mono", Courier, monospace' },
  { label: 'Fira Code', value: '"Fira Code", "JetBrains Mono", monospace' },
];

export const FONT_SIZES: FontSizeOption[] = [
  { label: '8', pt: '8pt', cmd: '1' },
  { label: '9', pt: '9pt', cmd: '1' },
  { label: '10', pt: '10pt', cmd: '2' },
  { label: '11', pt: '11pt', cmd: '3' },
  { label: '12', pt: '12pt', cmd: '3' },
  { label: '14', pt: '14pt', cmd: '4' },
  { label: '16', pt: '16pt', cmd: '4' },
  { label: '18', pt: '18pt', cmd: '5' },
  { label: '20', pt: '20pt', cmd: '5' },
  { label: '24', pt: '24pt', cmd: '6' },
  { label: '36', pt: '36pt', cmd: '7' },
];
