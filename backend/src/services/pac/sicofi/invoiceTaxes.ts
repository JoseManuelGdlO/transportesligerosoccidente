import type { ImpuestoLinea } from "./types";

/** Tasas opcionales para el cálculo de impuestos de factura de ingreso. */
export interface InvoiceTaxOpts {
  /** Tasa de IVA (default 0.16). */
  ivaTasa?: number;
  /** Tasa de retención ISR/IVA transporte (default 0.04). */
  retencionTasa?: number;
  /** Si true, no se calculan traslados ni retenciones. */
  exento?: boolean;
}

/** Desglose de impuestos y totales para un concepto de flete. */
export interface InvoiceTaxResult {
  subtotal: number;
  iva: number;
  retencion: number;
  total: number;
  traslados: ImpuestoLinea[];
  retenciones: ImpuestoLinea[];
}

/**
 * Redondeo half-up estable. El sesgo de 1e-8 corrige productos binarios
 * como 4317.60 × 0.16, que en IEEE quedan en 690.8159999999999.
 */
function roundTo(n: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(n * factor + Math.sign(n) * 1e-8) / factor;
}

/** Base y total del comprobante: MXN admite 2 decimales. */
export function roundMonedaCfdi(n: number): number {
  return roundTo(n, 2);
}

function round2(n: number): number {
  return roundMonedaCfdi(n);
}

/** Importe de impuesto por partida: el XML admite hasta 6 decimales (Anexo 20). */
function round6(n: number): number {
  return roundTo(n, 6);
}

/**
 * Total del comprobante (CFDI40119).
 *
 * El SAT compara `Total` contra subtotal − descuento + impuestos ya
 * expresados en los decimales de la moneda. MXN usa 2. Cada acumulado
 * (trasladados, retenidos) se redondea a centavos y después se combinan.
 * Redondear el neto con 6 decimales se desvía un centavo cuando el
 * tercer decimal de un impuesto cae del lado contrario al del otro.
 */
export function totalComprobanteCfdi(
  subtotal: number,
  impuestosTrasladados: number,
  impuestosRetenidos: number,
): number {
  return round2(round2(subtotal) + round2(impuestosTrasladados) - round2(impuestosRetenidos));
}

/**
 * Calcula IVA (impuesto 002) y retención para la tarifa de un viaje de ingreso.
 *
 * La base queda a 2 decimales. El IVA y la retención de la partida conservan
 * hasta 6 decimales (`Base × tasa`), porque el SAT compara ese importe
 * contra el producto exacto. El total del comprobante usa
 * `totalComprobanteCfdi`: cada impuesto baja a centavos antes de sumarse.
 *
 * Defaults: IVA 16%, retención 4%.
 *
 * @param tarifa - Monto base del flete (subtotal).
 * @param opts - Tasas y flag de exento.
 * @returns Líneas de traslado/retención listas para `ConceptoCFDI40`.
 */
export function computeTripInvoiceTaxes(tarifa: number, opts: InvoiceTaxOpts = {}): InvoiceTaxResult {
  const subtotal = round2(Math.max(0, tarifa));
  if (opts.exento || subtotal === 0) {
    return { subtotal, iva: 0, retencion: 0, total: subtotal, traslados: [], retenciones: [] };
  }
  const ivaTasa = opts.ivaTasa ?? 0.16;
  const retTasa = opts.retencionTasa ?? 0.04;
  const iva = round6(subtotal * ivaTasa);
  const retencion = round6(subtotal * retTasa);
  const total = totalComprobanteCfdi(subtotal, iva, retencion);
  const traslados: ImpuestoLinea[] = [
    {
      Base: subtotal,
      Impuesto: "002",
      TipoFactor: "Tasa",
      TasaOCuota: ivaTasa,
      Importe: iva,
    },
  ];
  const retenciones: ImpuestoLinea[] = [
    {
      Base: subtotal,
      Impuesto: "002",
      TipoFactor: "Tasa",
      TasaOCuota: retTasa,
      Importe: retencion,
    },
  ];
  return { subtotal, iva, retencion, total, traslados, retenciones };
}
