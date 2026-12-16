import { Op, type Order, type WhereOptions } from "sequelize";
import { Driver, Trip, Truck, sequelize } from "../models";
import type { Trip as TripModel } from "../models/Trip";
import type { Driver as DriverModel } from "../models/Driver";
import { computeTrip, tripFlete } from "./calc";
import { tripIsClosed } from "./tripStatusService";
import { tripRouteLabelFromModel } from "./tripRouteLabel";
import { mxEnd, mxStart } from "../utils/mxDay";
import { tripToJson } from "../utils/serialize";

export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;
export const IDS_MAX = 100;

/** Atributos de carta porte en el listado. Sin XML ni respuesta del PAC. */
export const CARTA_LIST_ATTRIBUTES = [
  "id",
  "trip_id",
  "client_id",
  "estatus",
  "uuid",
  "serie",
  "folio_cfdi",
  "timbrado_at",
  "tipo_comprobante",
  "cfdi_conceptos",
  "updatedAt",
] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SQL_SORTS = new Set(["folio", "fecha", "operador", "camion"]);

export type TripListParams = {
  page?: string;
  page_size?: string;
  q?: string;
  status?: string;
  driver_id?: string;
  truck_id?: string;
  client_id?: string;
  tipo_viaje?: string;
  modalidad_cobro?: string;
  fecha_desde?: string;
  fecha_hasta?: string;
  sort?: string;
  dir?: string;
  view?: string;
  ids?: string;
};

export type TripListPage = {
  items: Record<string, unknown>[];
  total: number;
  page: number;
  page_size: number;
};

export function parsePage(pageRaw?: string, sizeRaw?: string): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Number.parseInt(pageRaw ?? "1", 10) || 1);
  const requested = Number.parseInt(sizeRaw ?? String(PAGE_SIZE_DEFAULT), 10) || PAGE_SIZE_DEFAULT;
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, requested));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function esc(value: string): string {
  return sequelize.escape(value);
}

function likePattern(raw: string): string {
  const escaped = raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return `%${escaped}%`;
}

/** Fragmento SQL del filtro de estatus. Null si no aplica. */
export function statusExistsSql(tenantId: string, status: string): string | null {
  if (!status || status === "todos") return null;
  if (status === "en_curso" || status === "cerrado") {
    return `EXISTS (
      SELECT 1 FROM trip_status_assignments a
      INNER JOIN trip_statuses s ON s.id = a.trip_status_id
      WHERE a.trip_id = \`Trip\`.\`id\`
        AND s.tenant_id = ${esc(tenantId)}
        AND s.slug = ${esc(status)}
    )`;
  }
  if (status === "liquidado") return "`Trip`.`settlement_id` IS NOT NULL";
  if (status === "no_liquidado") return "`Trip`.`settlement_id` IS NULL";
  if (status === "prorrateado") {
    return "EXISTS (SELECT 1 FROM fuel_loads f WHERE f.trip_id = `Trip`.`id` AND f.fuel_ticket_id IS NOT NULL)";
  }
  if (status === "no_prorrateado") {
    return "NOT EXISTS (SELECT 1 FROM fuel_loads f WHERE f.trip_id = `Trip`.`id` AND f.fuel_ticket_id IS NOT NULL)";
  }
  if (status === "timbrado") {
    return "EXISTS (SELECT 1 FROM cartas_porte c WHERE c.trip_id = `Trip`.`id` AND c.estatus = 'timbrada')";
  }
  if (UUID_RE.test(status)) {
    return `EXISTS (
      SELECT 1 FROM trip_status_assignments a
      WHERE a.trip_id = \`Trip\`.\`id\` AND a.trip_status_id = ${esc(status)}
    )`;
  }
  return null;
}

export function searchExistsSql(q: string, tenantId: string): string {
  const pattern = esc(likePattern(q));
  const tenant = esc(tenantId);
  return `(
    \`Trip\`.\`folio\` LIKE ${pattern}
    OR \`Trip\`.\`origen\` LIKE ${pattern}
    OR \`Trip\`.\`destino\` LIKE ${pattern}
    OR IFNULL(\`Trip\`.\`num_factura\`, '') LIKE ${pattern}
    OR EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = \`Trip\`.\`client_id\`
        AND c.tenant_id = ${tenant}
        AND (c.razon_social LIKE ${pattern} OR IFNULL(c.alias, '') LIKE ${pattern})
    )
    OR EXISTS (
      SELECT 1 FROM routes r
      WHERE r.id = \`Trip\`.\`route_id\`
        AND r.tenant_id = ${tenant}
        AND r.nombre LIKE ${pattern}
    )
    OR EXISTS (
      SELECT 1 FROM trip_stops st
      WHERE st.trip_id = \`Trip\`.\`id\` AND st.etiqueta LIKE ${pattern}
    )
    OR EXISTS (
      SELECT 1 FROM cartas_porte cp
      WHERE cp.trip_id = \`Trip\`.\`id\` AND IFNULL(cp.folio_cfdi, '') LIKE ${pattern}
    )
    OR EXISTS (
      SELECT 1 FROM cartas_porte cp
      INNER JOIN clients c ON c.id = cp.client_id AND c.tenant_id = ${tenant}
      WHERE cp.trip_id = \`Trip\`.\`id\`
        AND cp.estatus = 'timbrada'
        AND cp.tipo_comprobante = 'ingreso'
        AND (c.razon_social LIKE ${pattern} OR IFNULL(c.alias, '') LIKE ${pattern})
    )
  )`;
}

function dayOrUndefined(value?: string): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return value;
}

export function buildTripListWhere(tenantId: string, params: TripListParams): WhereOptions {
  const and: WhereOptions[] = [{ tenant_id: tenantId }];
  if (params.driver_id && UUID_RE.test(params.driver_id)) and.push({ driver_id: params.driver_id });
  if (params.truck_id && UUID_RE.test(params.truck_id)) and.push({ truck_id: params.truck_id });
  if (params.tipo_viaje === "local" || params.tipo_viaje === "foraneo") {
    and.push({ tipo_viaje: params.tipo_viaje });
  }
  if (
    params.modalidad_cobro === "factura" ||
    params.modalidad_cobro === "efectivo" ||
    params.modalidad_cobro === "sin_comision" ||
    params.modalidad_cobro === "sin_cobro"
  ) {
    and.push({ modalidad_cobro: params.modalidad_cobro });
  }
  const desde = dayOrUndefined(params.fecha_desde);
  const hasta = dayOrUndefined(params.fecha_hasta);
  if (desde || hasta) {
    const range: Record<symbol, Date> = {};
    if (desde) range[Op.gte] = mxStart(desde);
    if (hasta) range[Op.lte] = mxEnd(hasta);
    and.push({ fecha_salida: range });
  }
  if (params.client_id && UUID_RE.test(params.client_id)) {
    const id = esc(params.client_id);
    and.push({
      [Op.or]: [
        { client_id: params.client_id },
        sequelize.literal(`EXISTS (
          SELECT 1 FROM cartas_porte cp
          WHERE cp.trip_id = \`Trip\`.\`id\`
            AND cp.client_id = ${id}
            AND cp.estatus = 'timbrada'
            AND cp.tipo_comprobante = 'ingreso'
        )`),
      ],
    });
  }
  const statusSql = params.status ? statusExistsSql(tenantId, params.status) : null;
  if (statusSql) and.push(sequelize.literal(statusSql));
  const q = params.q?.trim();
  if (q) and.push(sequelize.literal(searchExistsSql(q, tenantId)));
  const ids = parseIds(params.ids);
  if (ids) and.push({ id: { [Op.in]: ids } });
  return { [Op.and]: and };
}

function parseIds(raw?: string): string[] | null {
  if (!raw?.trim()) return null;
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => UUID_RE.test(id))
    .slice(0, IDS_MAX);
  return ids.length > 0 ? ids : null;
}

export const TRIP_PAGE_INCLUDE = [
  { association: "fuel" },
  { association: "expenses" },
  { association: "paradas" },
  { association: "statuses", through: { attributes: [] } },
  { association: "cartasPorte", attributes: [...CARTA_LIST_ATTRIBUTES] },
  { association: "Route", attributes: ["id", "nombre"], required: false },
  {
    association: "Driver",
    attributes: ["id", "nombre", "comision_tipo", "comision_valor", "comision_valor_local", "comision_valor_foraneo"],
    required: false,
  },
  { association: "Client", attributes: ["id", "razon_social", "alias"], required: false },
  { association: "Truck", attributes: ["id", "numero_economico"], required: false },
];

const SEQUENCE_INCLUDE = [
  { association: "paradas" },
  { association: "statuses", through: { attributes: [] } },
  { association: "Route", attributes: ["id", "nombre"], required: false },
  { association: "Driver", attributes: ["id", "nombre"], required: false },
  { association: "Truck", attributes: ["id", "numero_economico"], required: false },
];

const OPEN_INCLUDE = [
  { association: "statuses", through: { attributes: [] } },
  { association: "Driver", attributes: ["id", "nombre"], required: false },
  { association: "Truck", attributes: ["id", "numero_economico"], required: false },
];

function facturaKey(trip: TripModel): string {
  const cartas = (trip as TripModel & { cartasPorte?: { estatus?: string; tipo_comprobante?: string | null; folio_cfdi?: string | null }[] }).cartasPorte ?? [];
  const folios = cartas
    .filter((c) => c.estatus === "timbrada" && c.tipo_comprobante === "ingreso")
    .map((c) => (c.folio_cfdi ?? "").trim())
    .filter(Boolean);
  if (folios.length === 0) return (trip.num_factura ?? "").trim();
  return folios.join(", ");
}

function estadoKey(trip: TripModel): string {
  const statuses = (trip as TripModel & { statuses?: { nombre?: string }[] }).statuses ?? [];
  return statuses
    .map((s) => s.nombre ?? "")
    .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }))
    .join(", ");
}

export function sortValue(trip: TripModel, sort: string): string | number | null {
  const driver = (trip as TripModel & { Driver?: DriverModel | null }).Driver ?? null;
  if (sort === "tarifa") return tripFlete(trip);
  if (sort === "utilidad") return tripIsClosed(trip) ? computeTrip(trip, driver).utilidad : null;
  if (sort === "margen") return tripIsClosed(trip) ? computeTrip(trip, driver).margen_pct : null;
  if (sort === "ruta") return tripRouteLabelFromModel(trip);
  if (sort === "factura") return facturaKey(trip);
  return estadoKey(trip);
}

/** Misma regla que la tabla: los vacíos se quedan al final, sin importar la dirección. */
export function compareListSort(
  va: string | number | null,
  vb: string | number | null,
  dir: "ASC" | "DESC",
): number {
  if (va == null && vb == null) return 0;
  if (va == null) return 1;
  if (vb == null) return -1;
  const factor = dir === "ASC" ? 1 : -1;
  if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
  return String(va).localeCompare(String(vb), "es", { numeric: true, sensitivity: "base" }) * factor;
}

export function toTripListItem(trip: TripModel): Record<string, unknown> {
  const driver = (trip as TripModel & { Driver?: DriverModel | null }).Driver ?? null;
  const fin = computeTrip(trip, driver);
  const truck = (trip as TripModel & { Truck?: { numero_economico?: string } | null }).Truck;
  const fuelRows = (trip as TripModel & { fuel?: { fuel_ticket_id?: string | null }[] }).fuel ?? [];
  const json = tripToJson(trip);
  const item: Record<string, unknown> = {
    ...json,
    fuel: [],
    expenses: [],
    ubicaciones: undefined,
    mercancias: undefined,
    truck_numero: truck?.numero_economico ?? undefined,
    utilidad: fin.utilidad,
    margen_pct: fin.margen_pct,
    km_recorridos: fin.km_recorridos,
  };
  if (fuelRows.some((row) => row.fuel_ticket_id)) {
    item.fuel = [
      {
        id: "prorrateo",
        litros: 0,
        precio_litro: 0,
        ubicacion: "",
        fecha: json.fecha_salida,
        fuel_ticket_id: "1",
        es_foraneo: false,
      },
    ];
  }
  return item;
}

export async function hydrateTripsForList(
  tenantId: string,
  ids: string[],
): Promise<TripModel[]> {
  return hydrate(tenantId, ids, "page");
}

async function hydrate(tenantId: string, ids: string[], mode: "page" | "sequence" | "open"): Promise<TripModel[]> {
  if (ids.length === 0) return [];
  const include = mode === "page" ? TRIP_PAGE_INCLUDE : mode === "sequence" ? SEQUENCE_INCLUDE : OPEN_INCLUDE;
  const rows = await Trip.findAll({
    where: { tenant_id: tenantId, id: { [Op.in]: ids } },
    include,
  });
  const byId = new Map(rows.map((row) => [String(row.id), row]));
  return ids.map((id) => byId.get(id)).filter((row): row is TripModel => Boolean(row));
}

function sqlOrder(sort: string | undefined, dir: "ASC" | "DESC"): Order {
  if (sort === "folio") return [["folio", dir]];
  if (sort === "tarifa") return [["tarifa", dir]];
  if (sort === "operador") return [[{ model: Driver, as: "Driver" }, "nombre", dir]];
  if (sort === "camion") return [[{ model: Truck, as: "Truck" }, "numero_economico", dir]];
  return [["fecha_salida", dir], ["folio", dir]];
}

function emptyPage(page: number, pageSize: number): TripListPage {
  return { items: [], total: 0, page, page_size: pageSize };
}

export async function listTripsPage(tenantId: string, params: TripListParams): Promise<TripListPage> {
  if (params.view === "secuencia") {
    if (!params.truck_id || !UUID_RE.test(params.truck_id)) return emptyPage(1, 1);
    const rows = await Trip.findAll({
      where: { tenant_id: tenantId, truck_id: params.truck_id },
      include: SEQUENCE_INCLUDE,
      order: [["fecha_salida", "ASC"], ["folio", "ASC"]],
    });
    return {
      items: rows.map((row) => toTripListItem(row)),
      total: rows.length,
      page: 1,
      page_size: Math.max(1, rows.length),
    };
  }

  if (params.view === "abiertos") {
    const where = buildTripListWhere(tenantId, { ...params, status: "en_curso", q: undefined, ids: undefined });
    const rows = await Trip.findAll({
      where,
      include: OPEN_INCLUDE,
      order: [["fecha_salida", "DESC"]],
    });
    return {
      items: rows.map((row) => toTripListItem(row)),
      total: rows.length,
      page: 1,
      page_size: Math.max(1, rows.length),
    };
  }

  const idsOnly = parseIds(params.ids);
  const { page, pageSize, offset } = idsOnly
    ? { page: 1, pageSize: idsOnly.length, offset: 0 }
    : parsePage(params.page, params.page_size);
  const where = buildTripListWhere(tenantId, params);
  const sort = params.sort ?? "fecha";
  const dir: "ASC" | "DESC" = params.dir === "asc" ? "ASC" : params.dir === "desc" ? "DESC" : sort === "fecha" ? "DESC" : "ASC";

  if (!SQL_SORTS.has(sort) && !idsOnly) {
    const idRows = await Trip.findAll({ where, attributes: ["id"] });
    const hydrated = await hydrate(tenantId, idRows.map((row) => String(row.id)), "page");
    hydrated.sort((a, b) => compareListSort(sortValue(a, sort), sortValue(b, sort), dir));
    const slice = hydrated.slice(offset, offset + pageSize);
    return {
      items: slice.map((row) => toTripListItem(row)),
      total: hydrated.length,
      page,
      page_size: pageSize,
    };
  }

  const total = await Trip.count({ where });
  if (total === 0) return emptyPage(page, pageSize);

  const sortIncludes =
    sort === "operador"
      ? [{ model: Driver, as: "Driver", attributes: [], required: false }]
      : sort === "camion"
        ? [{ model: Truck, as: "Truck", attributes: [], required: false }]
        : [];

  const idRows = await Trip.findAll({
    where,
    attributes: ["id"],
    include: sortIncludes.length ? sortIncludes : undefined,
    order: sqlOrder(sort, dir),
    limit: pageSize,
    offset,
    subQuery: false,
  });
  const hydrated = await hydrate(tenantId, idRows.map((row) => String(row.id)), "page");
  return {
    items: hydrated.map((row) => toTripListItem(row)),
    total,
    page,
    page_size: pageSize,
  };
}

export function listItemCarriesXml(item: Record<string, unknown>): boolean {
  return JSON.stringify(item).includes("xml_timbrado");
}
