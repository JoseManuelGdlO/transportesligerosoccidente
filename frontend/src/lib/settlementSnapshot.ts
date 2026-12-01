import {
  computeNetoPagar,
  computeTrip,
  ingresosComprobadosLiquidacion,
  previewAccountInstallments,
  roundMoney,
  tripFlete,
  type SettlementSummary,
} from "@/lib/calc";
import { applyExtraViaticosToTotals } from "@/lib/extraViaticos";
import type { Driver, SettlementSummaryApi, Trip } from "@/types/tlo";

export type TripInclusionPayload = { id: string; included: boolean };
export type FleteLiquidacionPayload = { id: string; monto: number };

/** Flete que se imprime en la liquidación. Si no hay ajuste, es el flete derivado del viaje. */
export function settlementFlete(
  trip: Pick<Trip, "tarifa" | "flete_liquidacion" | "cartas_porte" | "carta_porte">,
): number {
  if (typeof trip.flete_liquidacion === "number" && Number.isFinite(trip.flete_liquidacion)) {
    return trip.flete_liquidacion;
  }
  return tripFlete(trip as Trip);
}

export function applySettlementFlete(
  summary: SettlementSummaryApi,
  overrides: Record<string, number | null>,
): SettlementSummaryApi {
  return {
    ...summary,
    trips: summary.trips.map((trip) => {
      if (!Object.prototype.hasOwnProperty.call(overrides, trip.id)) return trip;
      const monto = overrides[trip.id];
      if (monto == null) {
        const { flete_liquidacion: _removed, ...rest } = trip;
        return rest;
      }
      return { ...trip, flete_liquidacion: monto };
    }),
  };
}

export function fleteLiquidacionPayload(
  trips: { id: string; flete_liquidacion?: number | null }[],
  overrides: Record<string, number | null>,
): FleteLiquidacionPayload[] {
  const rows: FleteLiquidacionPayload[] = [];
  for (const trip of trips) {
    if (Object.prototype.hasOwnProperty.call(overrides, trip.id)) {
      const monto = overrides[trip.id];
      if (typeof monto === "number" && Number.isFinite(monto)) rows.push({ id: trip.id, monto });
      continue;
    }
    if (typeof trip.flete_liquidacion === "number" && Number.isFinite(trip.flete_liquidacion)) {
      rows.push({ id: trip.id, monto: trip.flete_liquidacion });
    }
  }
  return rows;
}

export function buildFleteLiquidacionFromTrips(
  trips: { id: string; flete_liquidacion?: number | null }[],
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const trip of trips) {
    if (typeof trip.flete_liquidacion === "number" && Number.isFinite(trip.flete_liquidacion)) {
      map[trip.id] = trip.flete_liquidacion;
    }
  }
  return map;
}

/** Completa ruta y cliente en snapshots viejos usando el catálogo actual (mismo criterio que Viajes). */
export function enrichSnapshotTripRoutes(
  snapshot: SettlementSummaryApi,
  catalogTrips: Trip[],
): SettlementSummaryApi {
  if (catalogTrips.length === 0) return snapshot;
  const byId = new Map(catalogTrips.map((t) => [t.id, t]));
  return {
    ...snapshot,
    trips: snapshot.trips.map((t) => {
      const live = byId.get(t.id);
      if (!live) return t;
      return {
        ...t,
        route_nombre: live.route_nombre ?? t.route_nombre,
        ruta_resumen: live.ruta_resumen || t.ruta_resumen,
        paradas: live.paradas?.length ? live.paradas : t.paradas,
        origen: live.origen || t.origen,
        destino: live.destino || t.destino,
        client_id: live.client_id || t.client_id,
        client_nombre: live.client_nombre || t.client_nombre,
        num_factura: live.num_factura?.trim() || t.num_factura,
        carta_porte: live.carta_porte ?? t.carta_porte,
        cartas_porte: live.cartas_porte?.length ? live.cartas_porte : t.cartas_porte,
      };
    }),
  };
}

/**
 * La liquidación en vivo pinta la comisión del viaje guardado en catálogo
 * aunque el resumen todavía traiga el cálculo automático.
 */
export function overlayLiveComisionOverrides(
  summary: SettlementSummaryApi,
  catalogTrips: Trip[],
): SettlementSummaryApi {
  if (catalogTrips.length === 0) return summary;
  const byId = new Map(catalogTrips.map((t) => [t.id, t.comision_override]));
  let changed = false;
  const trips = summary.trips.map((t) => {
    if (!byId.has(t.id)) return t;
    const live = byId.get(t.id);
    if (live == null || t.comision_override === live) return t;
    changed = true;
    return { ...t, comision_override: live };
  });
  return changed ? { ...summary, trips } : summary;
}

export function buildTripInclusionsFromTrips(trips: { id: string; included?: boolean }[]): Record<string, boolean> {
  return Object.fromEntries(trips.map((t) => [t.id, t.included !== false]));
}

/** Inclusiones al cargar liquidación en vivo: fuera de periodo nace excluido. */
export function buildLiveTripInclusionsFromTrips(
  trips: { id: string; included?: boolean; en_periodo?: boolean }[],
): Record<string, boolean> {
  return Object.fromEntries(
    trips.map((t) => [t.id, t.en_periodo === false ? false : t.included !== false]),
  );
}

export function tripInclusionsPayload(inclusions: Record<string, boolean>): TripInclusionPayload[] {
  return Object.entries(inclusions).map(([id, included]) => ({ id, included }));
}

function withAccountInstallments(
  base: Omit<SettlementSummaryApi, "neto_pagar" | "total_cuenta_abonos" | "account_applications"> & {
    account_items?: SettlementSummaryApi["account_items"];
  },
): Pick<
  SettlementSummaryApi,
  "total_cuenta_abonos" | "account_applications" | "neto_pagar" | "neto_calculado" | "pendiente_arrastrado"
> {
  const netoBase = computeNetoPagar({
    total_comisiones: base.total_comisiones,
    saldo_viaticos: base.saldo_viaticos,
    total_compensaciones: base.total_compensaciones ?? 0,
    total_descuentos: base.total_descuentos,
    total_anticipos: base.total_anticipos,
    total_cuenta_abonos: 0,
  });
  const { applications, total } = previewAccountInstallments(netoBase, base.account_items ?? []);
  const neto_pagar = computeNetoPagar({
    total_comisiones: base.total_comisiones,
    saldo_viaticos: base.saldo_viaticos,
    total_compensaciones: base.total_compensaciones ?? 0,
    total_descuentos: base.total_descuentos,
    total_anticipos: base.total_anticipos,
    total_cuenta_abonos: total,
  });
  return {
    total_cuenta_abonos: total,
    account_applications: applications,
    neto_pagar,
    neto_calculado: neto_pagar,
    pendiente_arrastrado: roundMoney(Math.max(0, -neto_pagar)),
  };
}

export function applyTripInclusions(
  summary: SettlementSummaryApi,
  driver: Driver,
  inclusions: Record<string, boolean>,
): SettlementSummaryApi {
  const trips = summary.trips.map((t) => ({
    ...t,
    included: inclusions[t.id] !== false,
  }));
  const includedTrips = trips.filter((t) => t.included !== false);

  let total_ingresos = 0;
  let total_comisiones = 0;
  let total_km = 0;
  let viaticos_entregados = 0;
  let viaticos_comprobados = 0;
  for (const t of includedTrips) {
    const f = computeTrip(t, driver);
    total_ingresos += f.ingreso;
    total_comisiones += f.comision;
    total_km += f.km_recorridos;
    viaticos_entregados += t.viaticos_entregados || 0;
    viaticos_comprobados += f.gastos_comprobados + ingresosComprobadosLiquidacion(t);
  }
  const extraViaticos = (summary.extra_viaticos ?? []).filter((extra) => extra.en_periodo !== false);
  const viaticos = applyExtraViaticosToTotals(
    { viaticos_entregados, viaticos_comprobados },
    extraViaticos,
  );
  const base = {
    ...summary,
    trips,
    total_ingresos,
    total_comisiones,
    total_km,
    ...viaticos,
  };
  const account = withAccountInstallments(base);

  return {
    ...base,
    ...account,
  };
}

export function snapshotToPdfSummary(snapshot: SettlementSummaryApi): SettlementSummary {
  const includedTrips = snapshot.trips.filter((t) => t.included !== false);
  const excluded = snapshot.trips.filter((t) => t.included === false);
  if (excluded.length === 0) {
    return {
      trips: snapshot.trips,
      total_ingresos: snapshot.total_ingresos,
      total_comisiones: snapshot.total_comisiones,
      total_km: snapshot.total_km,
      viaticos_entregados: snapshot.viaticos_entregados,
      viaticos_comprobados: snapshot.viaticos_comprobados,
      saldo_viaticos: snapshot.saldo_viaticos,
      total_descuentos: snapshot.total_descuentos,
      total_anticipos: snapshot.total_anticipos,
      total_compensaciones: snapshot.total_compensaciones ?? 0,
      total_cuenta_abonos: snapshot.total_cuenta_abonos ?? 0,
      neto_pagar: snapshot.neto_pagar,
      neto_calculado: snapshot.neto_calculado,
      pendiente_arrastrado: snapshot.pendiente_arrastrado,
      pendiente_item_id: snapshot.pendiente_item_id,
      advances: snapshot.advances ?? [],
      discounts: snapshot.discounts ?? [],
      compensations: snapshot.compensations ?? [],
      account_applications: snapshot.account_applications ?? [],
      account_items: snapshot.account_items ?? [],
    };
  }

  const driver = snapshot.driver;
  let total_ingresos = 0;
  let total_comisiones = 0;
  let total_km = 0;
  let viaticos_entregados = 0;
  let viaticos_comprobados = 0;
  for (const t of includedTrips) {
    const f = computeTrip(t, driver);
    total_ingresos += f.ingreso;
    total_comisiones += f.comision;
    total_km += f.km_recorridos;
    viaticos_entregados += t.viaticos_entregados || 0;
    viaticos_comprobados += f.gastos_comprobados + ingresosComprobadosLiquidacion(t);
  }
  const extraViaticos = (snapshot.extra_viaticos ?? []).filter((extra) => extra.en_periodo !== false);
  const viaticos = applyExtraViaticosToTotals(
    { viaticos_entregados, viaticos_comprobados },
    extraViaticos,
  );
  const account = withAccountInstallments({
    ...snapshot,
    total_ingresos,
    total_comisiones,
    total_km,
    ...viaticos,
  });

  return {
    trips: includedTrips,
    total_ingresos,
    total_comisiones,
    total_km,
    ...viaticos,
    total_descuentos: snapshot.total_descuentos,
    total_anticipos: snapshot.total_anticipos,
    total_compensaciones: snapshot.total_compensaciones ?? 0,
    total_cuenta_abonos: account.total_cuenta_abonos,
    neto_pagar: account.neto_pagar,
    neto_calculado: account.neto_calculado,
    pendiente_arrastrado: account.pendiente_arrastrado,
    pendiente_item_id: (account.pendiente_arrastrado ?? 0) > 0 ? snapshot.pendiente_item_id : undefined,
    advances: snapshot.advances ?? [],
    discounts: snapshot.discounts ?? [],
    compensations: snapshot.compensations ?? [],
    account_applications: account.account_applications,
    account_items: snapshot.account_items ?? [],
  };
}

export function resolveSettlementDriver(snapshot: SettlementSummaryApi, drivers: Driver[]): Driver | null {
  const fromSnapshot = snapshot.driver;
  if (fromSnapshot?.id) {
    const catalog = drivers.find((d) => d.id === fromSnapshot.id);
    if (catalog) return catalog;
    return fromSnapshot as Driver;
  }
  return null;
}
