/**
 * Catálogo compartido de fuentes y tamaños para Word, Excel y PDF.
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
  { label: 'Inter (Predeterminada)', value: 'Inter, sans-serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Calibri', value: 'Calibri, Candara, Segoe, Optima, sans-serif' },
  { label: 'Aptos', value: 'Aptos, Calibri, Inter, sans-serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Arial Black', value: '"Arial Black", Arial, sans-serif' },
  { label: 'Cambria', value: 'Cambria, Georgia, serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Lucida Sans Unicode', value: '"Lucida Sans Unicode", "Lucida Grande", sans-serif' },
  { label: 'Computer Modern', value: '"Computer Modern", "Latin Modern Roman", serif' },
  { label: 'Merriweather', value: 'Merriweather, serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Tahoma', value: 'Tahoma, Geneva, sans-serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
  { label: 'Fira Code', value: '"Fira Code", monospace' },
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
