import { Op, fn, col } from "sequelize";
import { Driver, Trip, Truck, sequelize } from "../models";
import type { Trip as TripModel } from "../models/Trip";
import type { Driver as DriverModel } from "../models/Driver";
import { computeTrip } from "./calc";
import { tripHasStatusSlug, tripIsClosed } from "./tripStatusService";
import { tripRouteLabelFromModel } from "./tripRouteLabel";
import { eachDay, mxDay, mxEnd, mxStart } from "../utils/mxDay";
import {
  hydrateTripsForList,
  statusExistsSql,
  toTripListItem,
  TRIP_PAGE_INCLUDE,
} from "./tripListService";

export type WeekDashboard = {
  en_curso: number;
  cerrados: number;
  ingresos: number;
  costos: number;
  utilidad: number;
  margen: number;
  negativos: {
    id: string;
    folio: string;
    ruta: string;
    cliente: string;
    operador: string;
    unidad: string;
    ingreso: number;
    costo: number;
    utilidad: number;
    margen: number;
  }[];
  utilidad_por_dia: { fecha: string; utilidad: number }[];
  operadores_activos: number;
  flota: { activo: number; taller: number; baja: number; total: number };
  en_curso_recientes: Record<string, unknown>[];
};

function inWeek(trip: TripModel, start: Date, end: Date): boolean {
  const salida = new Date(trip.fecha_salida);
  if (salida >= start && salida <= end) return true;
  if (trip.fecha_llegada) {
    const llegada = new Date(trip.fecha_llegada);
    if (llegada >= start && llegada <= end) return true;
  }
  return tripHasStatusSlug(trip, "en_curso") && salida <= end;
}

function closedInWeek(trip: TripModel, start: Date, end: Date): boolean {
  if (!tripIsClosed(trip) || !trip.fecha_llegada) return false;
  const llegada = new Date(trip.fecha_llegada);
  return llegada >= start && llegada <= end;
}

function chartDay(trip: TripModel, start: Date, end: Date): string {
  if (closedInWeek(trip, start, end) && trip.fecha_llegada) return mxDay(trip.fecha_llegada);
  return mxDay(trip.fecha_salida);
}

function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function weekDashboard(tenantId: string, inicio: string, fin: string): Promise<WeekDashboard> {
  const start = mxStart(inicio);
  const end = mxEnd(fin);
  const openSql = statusExistsSql(tenantId, "en_curso")!;
  const weekRows = await Trip.findAll({
    where: {
      tenant_id: tenantId,
      [Op.or]: [
        { fecha_salida: { [Op.between]: [start, end] } },
        { fecha_llegada: { [Op.between]: [start, end] } },
        {
          [Op.and]: [{ fecha_salida: { [Op.lte]: end } }, sequelize.literal(openSql)],
        },
      ],
    },
    include: TRIP_PAGE_INCLUDE,
  });
  const scoped = weekRows.filter((trip) => inWeek(trip, start, end));
  const enriched = scoped.map((trip) => {
    const driver = (trip as TripModel & { Driver?: DriverModel | null }).Driver ?? null;
    return { trip, fin: computeTrip(trip, driver) };
  });
  const ingresos = enriched.reduce((sum, row) => sum + row.fin.ingreso, 0);
  const costos = enriched.reduce((sum, row) => sum + row.fin.costo_total, 0);
  const utilidad = ingresos - costos;
  const margen = ingresos > 0 ? (utilidad / ingresos) * 100 : 0;
  const negativos = enriched
    .filter((row) => closedInWeek(row.trip, start, end) && row.fin.utilidad < 0)
    .sort((a, b) => a.fin.utilidad - b.fin.utilidad)
    .map((row) => {
      const client = (row.trip as TripModel & { Client?: { razon_social?: string } | null }).Client;
      const driver = (row.trip as TripModel & { Driver?: { nombre?: string } | null }).Driver;
      const truck = (row.trip as TripModel & { Truck?: { numero_economico?: string } | null }).Truck;
      return {
        id: String(row.trip.id),
        folio: row.trip.folio,
        ruta: tripRouteLabelFromModel(row.trip),
        cliente: client?.razon_social?.trim() || "—",
        operador: driver?.nombre?.trim() || "—",
        unidad: truck?.numero_economico?.trim() || "—",
        ingreso: row.fin.ingreso,
        costo: row.fin.costo_total,
        utilidad: row.fin.utilidad,
        margen: row.fin.margen_pct,
      };
    });

  const byDay = new Map<string, number>();
  for (const day of eachDay(inicio, fin)) byDay.set(day, 0);
  for (const row of enriched) {
    const key = chartDay(row.trip, start, end);
    if (!byDay.has(key)) continue;
    byDay.set(key, (byDay.get(key) ?? 0) + row.fin.utilidad);
  }

  const enCurso = await Trip.count({
    where: { tenant_id: tenantId, [Op.and]: [sequelize.literal(openSql)] },
  });
  const openIds = await Trip.findAll({
    where: { tenant_id: tenantId, [Op.and]: [sequelize.literal(openSql)] },
    attributes: ["id"],
    order: [["fecha_salida", "DESC"]],
    limit: 5,
  });
  const openTrips = await hydrateTripsForList(
    tenantId,
    openIds.map((row) => String(row.id)),
  );
  const en_curso_recientes = openTrips.map((trip) => {
    const item = toTripListItem(trip);
    const fuel = (trip as TripModel & { fuel?: { fuel_ticket_id?: string | null }[] }).fuel ?? [];
    if (fuel.some((row) => row.fuel_ticket_id)) {
      item.fuel = [
        {
          id: "prorrateo",
          litros: 0,
          precio_litro: 0,
          ubicacion: "",
          fecha: item.fecha_salida,
          fuel_ticket_id: "1",
          es_foraneo: false,
        },
      ];
    }
    return item;
  });

  const flotaRows = (await Truck.findAll({
    attributes: ["estatus", [fn("COUNT", col("id")), "total"]],
    where: { tenant_id: tenantId },
    group: ["estatus"],
    raw: true,
  })) as unknown as { estatus: string; total: string | number }[];
  const flota = { activo: 0, taller: 0, baja: 0, total: 0 };
  for (const row of flotaRows) {
    const n = Number(row.total) || 0;
    if (row.estatus === "activo" || row.estatus === "taller" || row.estatus === "baja") {
      flota[row.estatus] = n;
    }
    flota.total += n;
  }
  const operadores_activos = await Driver.count({
    where: { tenant_id: tenantId, estatus: "activo" },
  });

  return {
    en_curso: enCurso,
    cerrados: scoped.filter((trip) => closedInWeek(trip, start, end)).length,
    ingresos: roundMoney(ingresos),
    costos: roundMoney(costos),
    utilidad: roundMoney(utilidad),
    margen: roundMoney(margen),
    negativos,
    utilidad_por_dia: [...byDay.entries()].map(([fecha, value]) => ({
      fecha,
      utilidad: Math.round(value),
    })),
    operadores_activos,
    flota,
    en_curso_recientes,
  };
}
