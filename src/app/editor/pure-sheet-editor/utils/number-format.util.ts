import type { NumberFormat } from '../models/excel.model';

/**
 * Formatea valores numéricos de celda para visualización (moneda, porcentaje o miles).
 * Retorna `null` si el formato no corresponde a ninguno de esos tipos estándar.
 */
export function formatStandardCellNumber(
  num: number,
  format: NumberFormat | undefined,
  decimals?: number,
): string | null {
  if (format === 'currency') {
    const dec = decimals ?? 2;
    return '$' + num.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  if (format === 'percent') {
    const minDec = decimals ?? 0;
    const maxDec = decimals ?? 2;
    return (
      (num * 100).toLocaleString(undefined, {
        minimumFractionDigits: minDec,
        maximumFractionDigits: maxDec,
      }) + '%'
    );
  }
  if (format === 'comma') {
    const dec = decimals ?? 2;
    return num.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  return null;
}
