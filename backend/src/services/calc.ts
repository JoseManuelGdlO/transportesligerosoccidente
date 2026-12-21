import type { Trip } from "../models/Trip";
import type { Driver } from "../models/Driver";
import { parseModalidadCobro } from "../types/modalidadCobro";
import { num } from "../utils/numbers";

export interface TripFinancials {
  ingreso: number;
  diesel_total: number;
  diesel_litros: number;
  gastos_total: number;
  gastos_comprobados: number;
  gastos_no_comprobados: number;
  comision: number;
  costo_total: number;
  utilidad: number;
  margen_pct: number;
  km_recorridos: number;
  costo_por_km: number;
  ingreso_por_km: number;
  rendimiento_real: number;
  costo_diesel_por_km: number;
}

type CartaFlete = {
  estatus?: string;
  tipo_comprobante?: string | null;
  folio_cfdi?: string | null;
  timbrado_at?: Date | string | null;
  client_id?: string | null;
  cfdi_conceptos?: { valor_unitario?: unknown; cantidad?: unknown }[] | null;
};

export type TripConCartas = Trip & {
  cartasPorte?: CartaFlete[];
  cartas_porte?: CartaFlete[];
  carta_porte?: CartaFlete;
};

function timestampCarta(value: Date | string | null | undefined): number {
  if (value == null) return 0;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function tripCartasFuente(trip: TripConCartas): CartaFlete[] {
  if (Array.isArray(trip.cartasPorte)) return trip.cartasPorte;
  if (Array.isArray(trip.cartas_porte)) return trip.cartas_porte;
  if (trip.carta_porte) return [trip.carta_porte];
  return [];
}

/** CFDIs de ingreso timbrados, del más viejo al más nuevo. */
export function cartasIngresoTimbradas(trip: TripConCartas): CartaFlete[] {
  return tripCartasFuente(trip)
    .filter((c) => c.estatus === "timbrada" && c.tipo_comprobante === "ingreso")
    .sort((a, b) => timestampCarta(a.timbrado_at) - timestampCarta(b.timbrado_at));
}

function importeConceptos(
  conceptos: { valor_unitario?: unknown; cantidad?: unknown }[] | null | undefined,
): number | null {
  if (!conceptos?.length) return null;
  return roundMoney(
    conceptos.reduce((s, c) => s + num(c.valor_unitario) * num(c.cantidad || 1), 0),
  );
}

/**
 * Flete que suma ingreso y comisión %.
 * Con 2+ facturas de ingreso timbradas (todas con conceptos) es la suma de importes.
 * En cualquier otro caso es la tarifa pactada del viaje.
 */
export function tripFlete(trip: TripConCartas): number {
  const cartas = cartasIngresoTimbradas(trip);
  if (cartas.length < 2) return num(trip.tarifa);
  let total = 0;
  for (const carta of cartas) {
    const importe = importeConceptos(carta.cfdi_conceptos);
    if (importe == null) return num(trip.tarifa);
    total = roundMoney(total + importe);
  }
  return total;
}

export function driverCommissionRate(driver: Driver, trip: Trip): number {
  const isForaneo = trip.tipo_viaje === "foraneo";
  const local = driver.comision_valor_local ?? driver.comision_valor;
  const foraneo = driver.comision_valor_foraneo ?? driver.comision_valor;
  return num(isForaneo ? foraneo : local);
}

export function computeCommission(trip: Trip, driver?: Driver | null): number {
  const modalidad = parseModalidadCobro(trip.modalidad_cobro);
  if (modalidad === "sin_comision") return 0;
  if (trip.comision_override != null && String(trip.comision_override) !== "") {
    return num(trip.comision_override);
  }
  if (modalidad === "sin_cobro") return 0;
  if (!driver) return 0;
  const rate = driverCommissionRate(driver, trip);
  if (driver.comision_tipo === "porcentaje") {
    return (tripFlete(trip) * rate) / 100;
  }
  return rate;
}

type ExpenseRow = {
  tipo?: string;
  visible_en_liquidacion?: boolean;
  monto: unknown;
  monto_comprobado?: unknown;
};

function clampMontoComprobado(e: ExpenseRow): number {
  const monto = num(e.monto);
  const comprobado = num(e.monto_comprobado);
  return Math.min(Math.max(0, comprobado), monto);
}

function ingresosComprobadosLiquidacion(expRows: ExpenseRow[]): number {
  return expRows
    .filter((e) => e.tipo === "ingreso" && e.visible_en_liquidacion)
    .reduce((a, e) => a + clampMontoComprobado(e), 0);
}

export function computeTrip(
  trip: Trip & { fuel?: { litros: unknown; precio_litro: unknown }[]; expenses?: ExpenseRow[] },
  driver?: Driver | null,
): TripFinancials {
  const fuelRows = trip.fuel ?? [];
  const diesel_litros = fuelRows.reduce((a, f) => a + num(f.litros), 0);
  const diesel_total = fuelRows.reduce((a, f) => a + num(f.litros) * num(f.precio_litro), 0);
  const expRows = trip.expenses ?? [];
  const gastoRows = expRows.filter((e) => e.tipo !== "ingreso");
  const ingresoRows = expRows.filter((e) => e.tipo === "ingreso");
  const ingresos_extra = ingresoRows.reduce((a, e) => a + num(e.monto), 0);
  const modalidad = parseModalidadCobro(trip.modalidad_cobro);
  const tarifaCobra = modalidad === "sin_cobro" || modalidad === "sin_comision" ? 0 : tripFlete(trip);
  const ingreso = tarifaCobra + ingresos_extra;
  const gastos_comprobados = gastoRows.reduce((a, e) => a + clampMontoComprobado(e), 0);
  const gastos_no_comprobados = gastoRows.reduce((a, e) => a + (num(e.monto) - clampMontoComprobado(e)), 0);
  const gastos_total = gastos_comprobados;
  const comision = computeCommission(trip, driver);
  const costo_total = diesel_total + gastos_total + comision;
  const utilidad = ingreso - costo_total;
  const margen_pct = ingreso > 0 ? (utilidad / ingreso) * 100 : 0;
  const km_recorridos =
    trip.km_final != null && trip.km_inicial != null ? Math.max(0, Number(trip.km_final) - Number(trip.km_inicial)) : 0;
  const costo_por_km = km_recorridos > 0 ? costo_total / km_recorridos : 0;
  const ingreso_por_km = km_recorridos > 0 ? ingreso / km_recorridos : 0;
  const rendimiento_real = diesel_litros > 0 ? km_recorridos / diesel_litros : 0;
  const costo_diesel_por_km = km_recorridos > 0 ? diesel_total / km_recorridos : 0;
  return {
    ingreso,
    diesel_total,
    diesel_litros,
    gastos_total,
    gastos_comprobados,
    gastos_no_comprobados,
    comision,
    costo_total,
    utilidad,
    margen_pct,
    km_recorridos,
    costo_por_km,
    ingreso_por_km,
    rendimiento_real,
    costo_diesel_por_km,
  };
}

export interface SettlementSummary {
  trips: Trip[];
  total_ingresos: number;
  total_comisiones: number;
  total_km: number;
  viaticos_entregados: number;
  viaticos_comprobados: number;
  saldo_viaticos: number;
  total_descuentos: number;
  total_anticipos: number;
  total_compensaciones: number;
  total_cuenta_abonos: number;
  neto_pagar: number;
}

/** Monto comprobado en exceso de viáticos entregados (suma al neto). */
export function viaticosAFavor(saldoViaticos: number): number {
  return Math.max(0, saldoViaticos);
}

/** Viáticos entregados sin comprobar (solo para etiquetas/PDF). */
export function viaticosNoComprobado(saldoViaticos: number): number {
  return Math.max(0, -saldoViaticos);
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function roundMoney6(n: number): number {
  return Number(n.toFixed(6));
}

export function cabeEn6Decimales(n: number): boolean {
  return Number.isFinite(n) && Math.abs(n - roundMoney6(n)) < 1e-9;
}

export interface AccountItemBalance {
  id: string;
  tipo: "incidencia" | "prestamo" | "pendiente" | string;
  concepto: string;
  monto_original: number;
  cuota_liquidacion: number;
  saldo: number;
  fecha: string;
  descuento_activo?: boolean;
}

/** Snapshots viejos o MySQL 0/1: ausente o distinto de false cuenta como activo. */
export function isDescuentoActivo(value: unknown): boolean {
  return value !== false && value !== 0 && value !== "0";
}

export interface AccountApplication {
  item_id: string;
  tipo: string;
  concepto: string;
  monto: number;
  saldo_antes: number;
  saldo_despues: number;
}

/**
 * Aplica cuotas FIFO sobre el neto disponible (nunca negativo).
 * Por cada adeudo: min(cuota, saldo, disponible restante).
 */
export function previewAccountInstallments(
  netoDisponible: number,
  items: AccountItemBalance[],
): { applications: AccountApplication[]; total: number } {
  let disponible = roundMoney(Math.max(0, netoDisponible));
  const applications: AccountApplication[] = [];
  const ordered = [...items]
    .filter((i) => i.saldo > 0 && i.cuota_liquidacion > 0 && isDescuentoActivo(i.descuento_activo))
    .sort((a, b) => {
      const byFecha = a.fecha.localeCompare(b.fecha);
      if (byFecha !== 0) return byFecha;
      return a.id.localeCompare(b.id);
    });

  for (const item of ordered) {
    if (disponible <= 0) break;
    const saldo = roundMoney(item.saldo);
    const cuota = roundMoney(item.cuota_liquidacion);
    const monto = roundMoney(Math.min(cuota, saldo, disponible));
    if (monto <= 0) continue;
    applications.push({
      item_id: item.id,
      tipo: item.tipo,
      concepto: item.concepto,
      monto,
      saldo_antes: saldo,
      saldo_despues: roundMoney(saldo - monto),
    });
    disponible = roundMoney(disponible - monto);
  }

  const total = roundMoney(applications.reduce((a, x) => a + x.monto, 0));
  return { applications, total };
}

export function computeNetoPagar(opts: {
  total_comisiones: number;
  saldo_viaticos: number;
  total_compensaciones?: number;
  total_descuentos?: number;
  total_anticipos?: number;
  total_cuenta_abonos?: number;
}): number {
  const total_compensaciones = opts.total_compensaciones ?? 0;
  const total_descuentos = opts.total_descuentos ?? 0;
  const total_anticipos = opts.total_anticipos ?? 0;
  const total_cuenta_abonos = opts.total_cuenta_abonos ?? 0;
  return roundMoney(
    opts.total_comisiones +
      total_compensaciones +
      opts.saldo_viaticos -
      total_descuentos -
      total_anticipos -
      total_cuenta_abonos,
  );
}

export interface EligibleSettlementTrip {
  trip: Trip & { fuel?: unknown[]; expenses?: unknown[] };
  en_periodo: boolean;
}

export function filterEligibleSettlementTrips(
  driver: Driver,
  trips: (Trip & { fuel?: unknown[]; expenses?: unknown[] })[],
  inicio: Date,
  fin: Date,
): EligibleSettlementTrip[] {
  return trips
    .filter((t) => {
      if (t.driver_id !== driver.id) return false;
      const d = new Date(t.fecha_salida as unknown as string);
      return d <= fin;
    })
    .map((trip) => {
      const d = new Date(trip.fecha_salida as unknown as string);
      return { trip, en_periodo: d >= inicio && d <= fin };
    });
}

export function computeSettlementTotals(
  driver: Driver,
  trips: (Trip & { fuel?: unknown[]; expenses?: unknown[] })[],
  opts?: {
    total_descuentos?: number;
    total_anticipos?: number;
    total_compensaciones?: number;
    total_cuenta_abonos?: number;
  },
): Omit<SettlementSummary, "trips"> {
  let total_ingresos = 0;
  let total_comisiones = 0;
  let total_km = 0;
  let viaticos_entregados = 0;
  let viaticos_comprobados = 0;
  for (const t of trips) {
    const f = computeTrip(t, driver);
    total_ingresos += f.ingreso;
    total_comisiones += f.comision;
    total_km += f.km_recorridos;
    viaticos_entregados += num(t.viaticos_entregados);
    viaticos_comprobados += f.gastos_comprobados + ingresosComprobadosLiquidacion(t.expenses ?? []);
  }
  const saldo_viaticos = viaticos_comprobados - viaticos_entregados;
  const total_descuentos = opts?.total_descuentos ?? 0;
  const total_anticipos = opts?.total_anticipos ?? 0;
  const total_compensaciones = opts?.total_compensaciones ?? 0;
  const total_cuenta_abonos = opts?.total_cuenta_abonos ?? 0;
  const neto_pagar = computeNetoPagar({
    total_comisiones,
    saldo_viaticos,
    total_compensaciones,
    total_descuentos,
    total_anticipos,
    total_cuenta_abonos,
  });
  return {
    total_ingresos,
    total_comisiones,
    total_km,
    viaticos_entregados,
    viaticos_comprobados,
    saldo_viaticos,
    total_descuentos,
    total_anticipos,
    total_compensaciones,
    total_cuenta_abonos,
    neto_pagar,
  };
}

export function computeSettlement(
  driver: Driver,
  trips: (Trip & { fuel?: unknown[]; expenses?: unknown[] })[],
  inicio: Date,
  fin: Date,
  opts?: {
    total_descuentos?: number;
    total_anticipos?: number;
    total_compensaciones?: number;
    total_cuenta_abonos?: number;
  },
): SettlementSummary {
  const eligible = filterEligibleSettlementTrips(driver, trips, inicio, fin);
  const includedTrips = eligible.map((e) => e.trip);
  const totals = computeSettlementTotals(driver, includedTrips, opts);
  return {
    trips: includedTrips,
    ...totals,
  };
}

