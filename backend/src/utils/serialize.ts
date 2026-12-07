import type { FuelLoad } from "../models/FuelLoad";
import type { FuelTicket } from "../models/FuelTicket";
import type { Expense } from "../models/Expense";
import type { Trip } from "../models/Trip";
import type { Truck } from "../models/Truck";
import type { Driver } from "../models/Driver";
import type { Client } from "../models/Client";
import type { Supplier } from "../models/Supplier";
import type { User } from "../models/User";
import type { Role } from "../models/Role";
import type { Permission } from "../models/Permission";
import type { Settlement } from "../models/Settlement";
import type { Tenant } from "../models/Tenant";
import type { TripUbicacion } from "../models/TripUbicacion";
import type { TripMercancia } from "../models/TripMercancia";
import type { CartaPorte } from "../models/CartaPorte";
import { cartaVisible } from "../services/cartaPorteSelection";
import type { ClientUbicacion } from "../models/ClientUbicacion";
import type { Route } from "../models/Route";
import type { RouteStop } from "../models/RouteStop";
import type { TripStop } from "../models/TripStop";
import type { TripStatus } from "../models/TripStatus";
import { num, iso } from "./numbers";
import { formatRutaResumen } from "../services/tripStopService";

export function fuelTicketToJson(
  ft: FuelTicket,
  truck?: { numero_economico?: string; placas?: string },
): Record<string, unknown> {
  const p = ft.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    truck_id: p.truck_id,
    fecha:
      typeof p.fecha === "string"
        ? p.fecha
        : (iso(p.fecha) ?? "").slice(0, 10),
    hora: p.hora != null ? String(p.hora).slice(0, 8) : undefined,
    folio: p.folio ?? undefined,
    tag: p.tag ?? undefined,
    numero_economico_raw: p.numero_economico_raw ?? undefined,
    placas_raw: p.placas_raw ?? undefined,
    odometro: p.odometro,
    litros: num(p.litros),
    precio_litro: num(p.precio_litro),
    importe_total: num(p.importe_total),
    ubicacion: p.ubicacion,
    origen: p.origen,
    external_id: p.external_id ?? undefined,
    supplier_id: p.supplier_id ?? undefined,
    es_foraneo: !!p.es_foraneo,
    source_trip_id: p.source_trip_id ?? undefined,
    prorrateo_confirmado_at: p.prorrateo_confirmado_at
      ? iso(p.prorrateo_confirmado_at as Date | string)
      : null,
    numero_economico: truck?.numero_economico,
    placas: truck?.placas,
  };
}

export function fuelToJson(f: FuelLoad): Record<string, unknown> {
  const p = f.get({ plain: true }) as Record<string, unknown>;
  const ticket = (f as FuelLoad & { FuelTicket?: FuelTicket }).FuelTicket;
  const ticketPlain = ticket
    ? ((ticket.get ? ticket.get({ plain: true }) : ticket) as Record<string, unknown>)
    : null;
  return {
    id: p.id,
    litros: num(p.litros),
    precio_litro: num(p.precio_litro),
    ubicacion: p.ubicacion,
    fecha: iso(p.fecha),
    es_foraneo: !!p.es_foraneo,
    estacion_nombre: p.estacion_nombre ?? undefined,
    es_estacion_empresa: p.es_estacion_empresa !== false,
    comprobante_url: p.comprobante_url ?? undefined,
    fuel_ticket_id: p.fuel_ticket_id ?? undefined,
    ticket_prorrateo_confirmado_at: ticketPlain?.prorrateo_confirmado_at
      ? iso(ticketPlain.prorrateo_confirmado_at as Date | string)
      : ticketPlain
        ? null
        : undefined,
  };
}

export function expenseToJson(e: Expense): Record<string, unknown> {
  const p = e.get({ plain: true }) as Record<string, unknown>;
  const tipo = p.tipo === "ingreso" ? "ingreso" : "gasto";
  return {
    id: p.id,
    categoria: p.categoria,
    tipo,
    descripcion: p.descripcion,
    monto: num(p.monto),
    monto_comprobado: num(p.monto_comprobado),
    visible_en_liquidacion: tipo === "ingreso" ? Boolean(p.visible_en_liquidacion) : false,
    fecha: iso(p.fecha),
    supplier_id: p.supplier_id ?? undefined,
    pagado: tipo === "gasto" ? Boolean(p.pagado) : false,
    forma_pago: tipo === "gasto" && p.forma_pago ? String(p.forma_pago) : undefined,
    genera_cxc: tipo === "gasto" ? Boolean(p.genera_cxc) : false,
  };
}

export function tripStopToJson(s: TripStop): Record<string, unknown> {
  const p = s.get({ plain: true }) as Record<string, unknown>;
  return {
    orden: p.orden,
    etiqueta: p.etiqueta,
    client_ubicacion_id: p.client_ubicacion_id ?? undefined,
  };
}

export function routeStopToJson(s: RouteStop): Record<string, unknown> {
  const p = s.get({ plain: true }) as Record<string, unknown>;
  return {
    orden: p.orden,
    etiqueta: p.etiqueta,
    client_ubicacion_id: p.client_ubicacion_id ?? undefined,
  };
}

export function routeToJson(r: Route): Record<string, unknown> {
  const stops = (r as Route & { stops?: RouteStop[] }).stops ?? [];
  const sorted = [...stops].sort((a, b) => a.orden - b.orden);
  const paradas = sorted.map((s) => routeStopToJson(s));
  const client = (r as Route & { Client?: Client }).Client;
  return {
    id: r.id,
    nombre: r.nombre,
    client_id: r.client_id ?? undefined,
    client_nombre: client?.razon_social,
    tipo_viaje: r.tipo_viaje ?? undefined,
    estatus: r.estatus,
    paradas,
    ruta_resumen: formatRutaResumen(sorted),
  };
}

export function tripUbicacionToJson(u: TripUbicacion): Record<string, unknown> {
  const p = u.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    orden: p.orden,
    tipo: p.tipo,
    rfc: p.rfc ?? undefined,
    nombre: p.nombre ?? undefined,
    fecha_hora: p.fecha_hora ? iso(p.fecha_hora) : undefined,
    calle: p.calle ?? undefined,
    colonia: p.colonia ?? undefined,
    colonia_clave: p.colonia_clave ?? undefined,
    municipio: p.municipio ?? undefined,
    municipio_clave: p.municipio_clave ?? undefined,
    localidad: p.localidad ?? undefined,
    localidad_clave: p.localidad_clave ?? undefined,
    estado: p.estado ?? undefined,
    cp: p.cp ?? undefined,
    numero_exterior: p.numero_exterior ?? undefined,
    pais: p.pais ?? undefined,
    id_ubicacion_sat: p.id_ubicacion_sat ?? undefined,
    numero_interior: p.numero_interior ?? undefined,
    client_ubicacion_id: p.client_ubicacion_id ?? undefined,
    distancia_km: p.distancia_km != null ? num(p.distancia_km) : undefined,
  };
}

export function tripMercanciaToJson(m: TripMercancia): Record<string, unknown> {
  const p = m.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    descripcion: p.descripcion,
    cantidad: num(p.cantidad),
    unidad: p.unidad,
    peso_kg: num(p.peso_kg),
    clave_prod_serv: p.clave_prod_serv ?? undefined,
    material_peligroso: !!p.material_peligroso,
    embalaje: p.embalaje ?? undefined,
    cantidad_transportada:
      p.cantidad_transportada != null ? num(p.cantidad_transportada) : undefined,
  };
}

export function cartaPorteToJson(cp: CartaPorte): Record<string, unknown> {
  const p = cp.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    trip_id: p.trip_id,
    client_id: p.client_id ?? undefined,
    estatus: p.estatus,
    uuid: p.uuid ?? undefined,
    serie: p.serie ?? undefined,
    folio_cfdi: p.folio_cfdi ?? undefined,
    pac_proveedor: p.pac_proveedor ?? undefined,
    error_mensaje: p.error_mensaje ?? undefined,
    timbrado_at: p.timbrado_at ? iso(p.timbrado_at) : undefined,
    has_xml: !!p.xml_timbrado,
    has_pdf: Boolean(p.pdf_path),
    id_ccp: p.id_ccp ?? undefined,
    transporte_internacional: p.transporte_internacional != null ? !!p.transporte_internacional : undefined,
    tipo_comprobante: p.tipo_comprobante ?? undefined,
    comentarios: p.comentarios != null ? String(p.comentarios) : undefined,
    cfdi_conceptos: Array.isArray(p.cfdi_conceptos) ? p.cfdi_conceptos : undefined,
  };
}

export function tripStatusToJson(s: TripStatus): Record<string, unknown> {
  const p = s.get({ plain: true }) as Record<string, unknown>;
  return {
    id: String(p.id),
    nombre: p.nombre,
    color: p.color,
    slug: p.slug ?? undefined,
    is_system: !!p.is_system,
    activo: p.activo !== false,
  };
}

export function tripToJson(t: Trip): Record<string, unknown> {
  const fuel = (t as Trip & { fuel?: FuelLoad[] }).fuel ?? [];
  const expenses = (t as Trip & { expenses?: Expense[] }).expenses ?? [];
  const paradasRows = (t as Trip & { paradas?: TripStop[] }).paradas ?? [];
  const paradasSorted = [...paradasRows].sort((a, b) => a.orden - b.orden);
  const paradas = paradasSorted.map((row) => tripStopToJson(row));
  const route = (t as Trip & { Route?: Route | null }).Route;
  const routeNombre = route?.nombre?.trim() || undefined;
  const rutaResumen =
    paradasSorted.length > 0 ? formatRutaResumen(paradasSorted) : `${t.origen} → ${t.destino}`;
  const ubicacionesAssoc = (t as Trip & { ubicaciones?: TripUbicacion[] }).ubicaciones;
  const mercanciasAssoc = (t as Trip & { mercancias?: TripMercancia[] }).mercancias;
  const fiscalLoaded = Array.isArray(ubicacionesAssoc) || Array.isArray(mercanciasAssoc);
  const ubicacionesRaw = ubicacionesAssoc ?? [];
  const mercanciasRaw = mercanciasAssoc ?? [];
  const cartas = (t as Trip & { cartasPorte?: CartaPorte[] }).cartasPorte ?? [];
  const visible = cartaVisible(cartas);
  const deCarta = <T extends { carta_porte_id?: string | null }>(rows: T[], cartaId: string | null) =>
    rows.filter((row) => (row.carta_porte_id ?? null) === cartaId);
  const ubicacionesDe = (cartaId: string | null) =>
    [...deCarta(ubicacionesRaw, cartaId)].sort((a, b) => a.orden - b.orden).map((row) => tripUbicacionToJson(row));
  const mercanciasDe = (cartaId: string | null) =>
    deCarta(mercanciasRaw, cartaId).map((row) => tripMercanciaToJson(row));
  const ubicaciones = fiscalLoaded ? ubicacionesDe(visible?.id ?? null) : undefined;
  const mercancias = fiscalLoaded ? mercanciasDe(visible?.id ?? null) : undefined;
  const fiscalDeCarta = (cartaId: string) =>
    fiscalLoaded
      ? { ubicaciones: ubicacionesDe(cartaId), mercancias: mercanciasDe(cartaId) }
      : {};
  const statusesRaw = (t as Trip & { statuses?: TripStatus[] }).statuses ?? [];
  const statuses = statusesRaw.map((row) => tripStatusToJson(row));
  const client = (t as Trip & { Client?: Client }).Client;
  const driver = (t as Trip & { Driver?: Driver }).Driver;
  return {
    id: String(t.id),
    folio: t.folio,
    truck_id: String(t.truck_id),
    driver_id: String(t.driver_id),
    driver_nombre: driver?.nombre ?? undefined,
    client_id: String(t.client_id),
    client_nombre: client?.razon_social ?? undefined,
    route_id: t.route_id ?? undefined,
    route_nombre: routeNombre,
    origen: t.origen,
    destino: t.destino,
    paradas,
    ruta_resumen: rutaResumen,
    fecha_salida: iso(t.fecha_salida),
    fecha_llegada: t.fecha_llegada ? iso(t.fecha_llegada) : undefined,
    km_inicial: t.km_inicial,
    km_final: t.km_final ?? undefined,
    tarifa: num(t.tarifa),
    viaticos_entregados: num(t.viaticos_entregados),
    num_factura: t.num_factura ?? undefined,
    comision_override: t.comision_override != null ? num(t.comision_override) : undefined,
    tipo_viaje: t.tipo_viaje ?? "local",
    modalidad_cobro: t.modalidad_cobro ?? "factura",
    settlement_id: t.settlement_id ?? undefined,
    cfdi_conceptos: Array.isArray(t.cfdi_conceptos) ? t.cfdi_conceptos : undefined,
    notas: t.notas?.trim() ? t.notas : undefined,
    statuses,
    fuel: fuel.map((row) => fuelToJson(row)),
    expenses: expenses.map((row) => expenseToJson(row)),
    ubicaciones,
    mercancias,
    carta_porte: visible ? { ...cartaPorteToJson(visible), ...fiscalDeCarta(visible.id) } : undefined,
    cartas_porte: cartas.map((carta) => ({ ...cartaPorteToJson(carta), ...fiscalDeCarta(carta.id) })),
  };
}

export function truckToJson(t: Truck): Record<string, unknown> {
  const p = t.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    numero_economico: p.numero_economico,
    prefijo_folio: p.prefijo_folio,
    placas: p.placas,
    folio_tag: p.folio_tag ?? undefined,
    marca: p.marca,
    modelo: p.modelo,
    anio: p.anio,
    rendimiento_esperado: num(p.rendimiento_esperado),
    costo_km_ref: num(p.costo_km_ref),
    estatus: p.estatus,
    config_vehicular: p.config_vehicular ?? undefined,
    perm_sct: p.perm_sct ?? undefined,
    num_permiso_sct: p.num_permiso_sct ?? undefined,
    peso_bruto_vehicular: p.peso_bruto_vehicular != null ? num(p.peso_bruto_vehicular) : undefined,
    aseguradora_resp_civil: p.aseguradora_resp_civil ?? undefined,
    poliza_resp_civil: p.poliza_resp_civil ?? undefined,
    vin: p.vin ?? undefined,
    capacidad_carga_kg: p.capacidad_carga_kg != null ? num(p.capacidad_carga_kg) : undefined,
  };
}

export function driverToJson(d: Driver): Record<string, unknown> {
  const p = d.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    nombre: p.nombre,
    telefono: p.telefono,
    licencia: p.licencia,
    fecha_ingreso: p.fecha_ingreso,
    comision_tipo: p.comision_tipo,
    comision_valor: num(p.comision_valor),
    comision_valor_local: num(p.comision_valor_local ?? p.comision_valor),
    comision_valor_foraneo: num(p.comision_valor_foraneo ?? p.comision_valor),
    estatus: p.estatus,
    rfc: p.rfc ?? undefined,
    licencia_federal: p.licencia_federal ?? undefined,
    tipo_figura: p.tipo_figura ?? undefined,
    curp: p.curp ?? undefined,
    email: p.email ?? undefined,
    numero_empleado: p.numero_empleado ?? undefined,
    calle: p.calle ?? undefined,
    numero_exterior: p.numero_exterior ?? undefined,
    numero_interior: p.numero_interior ?? undefined,
    colonia: p.colonia ?? undefined,
    localidad: p.localidad ?? undefined,
    municipio: p.municipio ?? undefined,
    estado: p.estado ?? undefined,
    cp: p.cp ?? undefined,
    pais: p.pais ?? undefined,
    truck_id: p.truck_id ?? undefined,
    puesto: p.puesto ?? undefined,
    motivo_baja: p.motivo_baja != null ? String(p.motivo_baja) : undefined,
    fecha_baja: p.fecha_baja != null ? iso(p.fecha_baja as Date | string) : undefined,
  };
}

export function clientToJson(c: Client): Record<string, unknown> {
  const p = c.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    razon_social: p.razon_social,
    alias: p.alias != null && String(p.alias).trim() !== "" ? String(p.alias) : undefined,
    rfc: p.rfc,
    contacto: p.contacto,
    telefono: p.telefono,
    calle: p.calle ?? undefined,
    colonia: p.colonia ?? undefined,
    colonia_clave: p.colonia_clave ?? undefined,
    municipio: p.municipio ?? undefined,
    municipio_clave: p.municipio_clave ?? undefined,
    estado: p.estado ?? undefined,
    cp: p.cp ?? undefined,
    pais: p.pais ?? undefined,
    numero_exterior: p.numero_exterior ?? undefined,
    numero_interior: p.numero_interior ?? undefined,
    localidad: p.localidad ?? undefined,
    localidad_clave: p.localidad_clave ?? undefined,
    email: p.email ?? undefined,
    regimen_fiscal: p.regimen_fiscal ?? undefined,
    estatus: p.estatus ?? undefined,
    observaciones: p.observaciones ?? undefined,
    dias_credito: p.dias_credito != null ? Number(p.dias_credito) : undefined,
  };
}

export function supplierToJson(s: Supplier): Record<string, unknown> {
  const p = s.get({ plain: true }) as Record<string, unknown>;
  return {
    id: p.id,
    razon_social: p.razon_social,
    rfc: p.rfc ?? undefined,
    contacto: p.contacto ?? undefined,
    telefono: p.telefono ?? undefined,
    email: p.email ?? undefined,
    dias_credito: p.dias_credito != null ? Number(p.dias_credito) : undefined,
    estatus: p.estatus ?? undefined,
    origen: p.origen === "auto" ? "auto" : "manual",
    observaciones: p.observaciones ?? undefined,
  };
}

export function clientUbicacionToJson(
  u: ClientUbicacion & { Client?: Client },
): Record<string, unknown> {
  const p = u.get({ plain: true }) as Record<string, unknown>;
  const clientRazonSocial = u.Client?.razon_social ?? undefined;
  return {
    id: p.id,
    client_id: p.client_id,
    nombre: typeof p.nombre === "string" ? p.nombre.trim().toUpperCase() : p.nombre,
    rfc: p.rfc ?? undefined,
    razon_social:
      typeof p.razon_social === "string" ? p.razon_social.trim().toUpperCase() : p.razon_social ?? undefined,
    tipo: p.tipo,
    calle: typeof p.calle === "string" ? p.calle.trim().toUpperCase() : p.calle ?? undefined,
    numero_exterior: p.numero_exterior ?? undefined,
    numero_interior: p.numero_interior ?? undefined,
    colonia: p.colonia ?? undefined,
    colonia_clave: p.colonia_clave ?? undefined,
    localidad: p.localidad ?? undefined,
    localidad_clave: p.localidad_clave ?? undefined,
    municipio: p.municipio ?? undefined,
    municipio_clave: p.municipio_clave ?? undefined,
    estado: p.estado ?? undefined,
    cp: p.cp ?? undefined,
    pais: p.pais ?? undefined,
    estatus: p.estatus ?? undefined,
    ...(clientRazonSocial ? { client_razon_social: clientRazonSocial } : {}),
  };
}

export function tenantFiscalToJson(t: Tenant): Record<string, unknown> {
  const p = t.get({ plain: true }) as Record<string, unknown>;
  return {
    rfc: p.rfc ?? undefined,
    razon_social: p.razon_social ?? undefined,
    regimen_fiscal: p.regimen_fiscal ?? undefined,
    cp_fiscal: p.cp_fiscal ?? undefined,
    calle_fiscal: p.calle_fiscal ?? undefined,
    colonia_fiscal: p.colonia_fiscal ?? undefined,
    municipio_fiscal: p.municipio_fiscal ?? undefined,
    estado_fiscal: p.estado_fiscal ?? undefined,
    pac_proveedor: p.pac_proveedor ?? undefined,
    pac_url: p.pac_url ?? undefined,
    pac_usuario: p.pac_usuario ?? undefined,
    has_pac_token: !!p.pac_token_enc,
    has_csd: !!(p.csd_cer_path && p.csd_key_path),
    cfdi_serie: p.cfdi_serie ?? undefined,
    cfdi_serie_pago: p.cfdi_serie_pago ?? undefined,
    metodo_pago_default: p.metodo_pago_default ?? undefined,
    forma_pago_default: p.forma_pago_default ?? undefined,
    uso_cfdi_default: p.uso_cfdi_default ?? undefined,
    iva_tasa_default: p.iva_tasa_default != null ? num(p.iva_tasa_default) : undefined,
    retencion_tasa_default: p.retencion_tasa_default != null ? num(p.retencion_tasa_default) : undefined,
    condiciones_pago_default: p.condiciones_pago_default ?? undefined,
  };
}

export function userToJson(u: User, roleSlug: string): Record<string, unknown> {
  const p = u.get({ plain: true }) as Record<string, unknown> & { creado_en?: Date; createdAt?: Date };
  const creado = p.creado_en ?? p.createdAt;
  return {
    id: p.id,
    nombre: p.nombre,
    email: p.email,
    role: roleSlug,
    estatus: p.estatus,
    ultimo_acceso: p.ultimo_acceso ? iso(p.ultimo_acceso) : undefined,
    creado_en: creado ? iso(creado) : undefined,
  };
}

export function roleDefinitionToJson(role: Role, perms: Permission[]): Record<string, unknown> {
  const r = role.get({ plain: true }) as Record<string, unknown>;
  return {
    role: r.slug,
    nombre: r.nombre,
    descripcion: r.descripcion ?? "",
    permisos: perms.map((p) => p.slug),
  };
}

export function settlementToJson(s: Settlement): Record<string, unknown> {
  const p = s.get({ plain: true }) as Record<string, unknown>;
  const driver = (s as Settlement & { Driver?: Driver }).Driver;
  return {
    id: p.id,
    driver_id: p.driver_id,
    driver_nombre: driver?.nombre ?? undefined,
    fecha_inicio: p.fecha_inicio,
    fecha_fin: p.fecha_fin,
    cerrado: p.cerrado,
    cerrado_at: p.cerrado_at ? iso(p.cerrado_at) : undefined,
    snapshot: p.snapshot ?? undefined,
  };
}

export type PdfBrandingJson = {
  titulo: string;
  color_header: string;
  color_header_text: string;
  color_accent: string;
  pie_pagina: string;
};

export type BlockInstanceJson = {
  id: string;
  enabled: boolean;
  props?: Record<string, unknown>;
};

export type PdfOrientationJson = "horizontal" | "vertical";

export type PdfTemplateJson = {
  orientacion: PdfOrientationJson;
  branding: PdfBrandingJson;
  sections: {
    header: BlockInstanceJson[];
    body: BlockInstanceJson[];
    footer: BlockInstanceJson[];
  };
};

export type PdfTemplatesConfigJson = {
  version: 2;
  settlement: PdfTemplateJson;
  trip: PdfTemplateJson;
};

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

const DEFAULT_BRANDING_SETTLEMENT: PdfBrandingJson = {
  titulo: "Liquidación Semanal",
  color_header: "#212529",
  color_header_text: "#ffffff",
  color_accent: "#2563eb",
  pie_pagina: "",
};

const DEFAULT_SETTLEMENT_COMPANY_TEXT =
  "RAZÓN SOCIAL S.A. DE C.V.\nDirección, número exterior\nColonia, CP: 00000\nMunicipio, Estado\nRFC: XXXXXXXXXXX\nTels. 00-00000000";

const DEFAULT_BRANDING_TRIP: PdfBrandingJson = {
  titulo: "Análisis de Viaje",
  color_header: "#212529",
  color_header_text: "#ffffff",
  color_accent: "#2563eb",
  pie_pagina: "",
};

const DEFAULT_TRIP_COMPANY_TEXT =
  "RAZÓN SOCIAL S.A. DE C.V.\nDirección, número exterior\nColonia, CP: 00000\nMunicipio, Estado\nRFC: XXXXXXXXXXX\nTels. 00-00000000";

export const DEFAULT_TEMPLATE_SETTLEMENT: PdfTemplateJson = {
  orientacion: "horizontal",
  branding: { ...DEFAULT_BRANDING_SETTLEMENT },
  sections: {
    header: [
      { id: "logo", enabled: true, props: { align: "right" } },
      { id: "title", enabled: true, props: { align: "left", size: "lg" } },
      {
        id: "company_fiscal_block",
        enabled: true,
        props: { align: "right", text: DEFAULT_SETTLEMENT_COMPANY_TEXT },
      },
      { id: "period_label", enabled: true, props: { align: "left", label: "Periodo" } },
      { id: "settlement_meta", enabled: true },
    ],
    body: [
      { id: "trips_table", enabled: true },
      { id: "viaticos_summary", enabled: true },
      { id: "net_box", enabled: true },
    ],
    footer: [
      { id: "footer_text", enabled: true, props: { align: "center" } },
      { id: "generated_at", enabled: true, props: { align: "left" } },
      { id: "page_counter", enabled: true, props: { align: "right" } },
    ],
  },
};

export const DEFAULT_TEMPLATE_TRIP: PdfTemplateJson = {
  orientacion: "horizontal",
  branding: { ...DEFAULT_BRANDING_TRIP },
  sections: {
    header: [
      { id: "logo", enabled: true, props: { align: "right" } },
      { id: "title", enabled: true, props: { align: "left", size: "lg" } },
      {
        id: "company_fiscal_block",
        enabled: true,
        props: { align: "right", text: DEFAULT_TRIP_COMPANY_TEXT },
      },
      { id: "period_label", enabled: true, props: { align: "left", label: "Fecha" } },
    ],
    body: [
      { id: "trip_info_grid", enabled: true },
      { id: "providers_breakdown_table", enabled: true },
      { id: "trip_total_box", enabled: true },
    ],
    footer: [
      { id: "footer_text", enabled: true, props: { align: "center" } },
      { id: "generated_at", enabled: true, props: { align: "left" } },
      { id: "page_counter", enabled: true, props: { align: "right" } },
    ],
  },
};

export const DEFAULT_PDF_CONFIG: PdfTemplatesConfigJson = {
  version: 2,
  settlement: DEFAULT_TEMPLATE_SETTLEMENT,
  trip: DEFAULT_TEMPLATE_TRIP,
};

function normalizeBranding(raw: unknown, fallback: PdfBrandingJson): PdfBrandingJson {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    titulo:
      typeof o.titulo === "string" && o.titulo.trim()
        ? o.titulo.trim().slice(0, 80)
        : fallback.titulo,
    color_header:
      typeof o.color_header === "string" && HEX_RE.test(o.color_header)
        ? o.color_header
        : fallback.color_header,
    color_header_text:
      typeof o.color_header_text === "string" && HEX_RE.test(o.color_header_text)
        ? o.color_header_text
        : fallback.color_header_text,
    color_accent:
      typeof o.color_accent === "string" && HEX_RE.test(o.color_accent)
        ? o.color_accent
        : fallback.color_accent,
    pie_pagina: typeof o.pie_pagina === "string" ? o.pie_pagina.slice(0, 200) : "",
  };
}

function normalizeBlocks(raw: unknown): BlockInstanceJson[] {
  if (!Array.isArray(raw)) return [];
  const out: BlockInstanceJson[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== "string" || !o.id) continue;
    const block: BlockInstanceJson = {
      id: o.id.slice(0, 64),
      enabled: o.enabled !== false,
    };
    if (o.props && typeof o.props === "object" && !Array.isArray(o.props)) {
      block.props = o.props as Record<string, unknown>;
    }
    out.push(block);
  }
  return out;
}

function normalizeOrientation(raw: unknown, fallback: PdfOrientationJson): PdfOrientationJson {
  if (raw === "horizontal" || raw === "vertical") return raw;
  return fallback;
}

function normalizeTemplate(raw: unknown, fallback: PdfTemplateJson): PdfTemplateJson {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const sectionsRaw =
    o.sections && typeof o.sections === "object" ? (o.sections as Record<string, unknown>) : {};
  const header = normalizeBlocks(sectionsRaw.header);
  const body = normalizeBlocks(sectionsRaw.body);
  const footer = normalizeBlocks(sectionsRaw.footer);
  return {
    orientacion: normalizeOrientation(o.orientacion, fallback.orientacion),
    branding: normalizeBranding(o.branding, fallback.branding),
    sections: {
      header: header.length > 0 ? header : fallback.sections.header,
      body: body.length > 0 ? body : fallback.sections.body,
      footer: footer.length > 0 ? footer : fallback.sections.footer,
    },
  };
}

export function normalizePdfConfig(raw: unknown): PdfTemplatesConfigJson {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const isV2 = (o.version === 2) || ("settlement" in o) || ("trip" in o);

  if (isV2) {
    return {
      version: 2,
      settlement: normalizeTemplate(o.settlement, DEFAULT_TEMPLATE_SETTLEMENT),
      trip: normalizeTemplate(o.trip, DEFAULT_TEMPLATE_TRIP),
    };
  }

  const settlementBranding: PdfBrandingJson = {
    titulo:
      typeof o.titulo === "string" && o.titulo.trim()
        ? o.titulo.trim().slice(0, 80)
        : DEFAULT_BRANDING_SETTLEMENT.titulo,
    color_header:
      typeof o.color_header === "string" && HEX_RE.test(o.color_header)
        ? o.color_header
        : DEFAULT_BRANDING_SETTLEMENT.color_header,
    color_header_text:
      typeof o.color_header_text === "string" && HEX_RE.test(o.color_header_text)
        ? o.color_header_text
        : DEFAULT_BRANDING_SETTLEMENT.color_header_text,
    color_accent: DEFAULT_BRANDING_SETTLEMENT.color_accent,
    pie_pagina: typeof o.pie_pagina === "string" ? o.pie_pagina.slice(0, 200) : "",
  };
  return {
    version: 2,
    settlement: {
      orientacion: DEFAULT_TEMPLATE_SETTLEMENT.orientacion,
      branding: settlementBranding,
      sections: { ...DEFAULT_TEMPLATE_SETTLEMENT.sections },
    },
    trip: {
      orientacion: DEFAULT_TEMPLATE_TRIP.orientacion,
      branding: { ...DEFAULT_BRANDING_TRIP },
      sections: { ...DEFAULT_TEMPLATE_TRIP.sections },
    },
  };
}

export function tenantToJson(t: Tenant): Record<string, unknown> {
  const p = t.get({ plain: true }) as Record<string, unknown>;
  const pdfConfig = normalizePdfConfig(p.pdf_config);
  return {
    id: p.id,
    slug: p.slug,
    nombre: p.nombre,
    estatus: p.estatus,
    logo_url: p.logo_url ?? undefined,
    color_primary: p.color_primary ?? undefined,
    color_accent: p.color_accent ?? undefined,
    color_sidebar: p.color_sidebar ?? undefined,
    pdf_config: pdfConfig,
    has_pdf_logo: Boolean(p.pdf_logo_path),
    has_pdf_trip_logo: Boolean(p.pdf_trip_logo_path),
  };
}
