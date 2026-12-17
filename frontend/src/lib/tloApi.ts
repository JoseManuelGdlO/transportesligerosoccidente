import { apiFetch, readJson } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type {
  CartaPorteRecord,
  Client,
  ClientUbicacion,
  Driver,
  Expense,
  FuelLoad,
  FuelTicket,
  FuelInvoiceDetail,
  FuelInvoiceListItem,
  FuelInvoiceTicketRow,
  FuelProrationReport,
  FuelProrationUnitReport,
  FuelProrationAssignmentInput,
  FuelSummaryRow,
  FuelImportResult,
  MaintenanceReportsSummary,
  ReportsOverview,
  FuelImportPreviewResult,
  Trip,
  TripCfdiConcepto,
  TripMercancia,
  TripUbicacion,
  Truck,
  SystemUser,
  RoleDefinition,
  UserRole,
  Permission,
  ExpenseCategory,
  ExpenseTipo,
  TenantDocumentType,
  DocumentCatalogItem,
  CatalogDocument,
  NotificationItem,
  NotificationSummary,
  DocumentDashboardSummary,
  WeekDashboard,
  DocTypeRow,
  TripStatusRef,
  SatClaveProducto,
  SatColonia,
  SatEstado,
  DomicilioPorCp,
  SatLocalidad,
  SatMunicipio,
  AccountItemType,
  DriverAccountItem,
  DriverAccountSummary,
  AccountClassVariable,
  AccountClassValue,
  AccountClassification,
  AccountClassEstatus,
} from "@/types/tlo";
import {
  SYSTEM_STATUS_CERRADO,
  SYSTEM_STATUS_EN_CURSO,
  tripIsClosed,
} from "@/lib/tripStatus";

const EXPENSE_CATS: ExpenseCategory[] = ["casetas", "refacciones", "hospedaje", "comidas", "otros"];

export function normalizeFuel(raw: Record<string, unknown>): FuelLoad {
  return {
    id: String(raw.id),
    litros: Number(raw.litros ?? 0),
    precio_litro: Number(raw.precio_litro ?? 0),
    ubicacion: String(raw.ubicacion ?? ""),
    fecha: String(raw.fecha ?? new Date().toISOString()),
    es_foraneo: Boolean(raw.es_foraneo),
    estacion_nombre: raw.estacion_nombre != null ? String(raw.estacion_nombre) : undefined,
    es_estacion_empresa: raw.es_estacion_empresa !== false,
    comprobante_url: raw.comprobante_url != null ? String(raw.comprobante_url) : undefined,
    fuel_ticket_id: raw.fuel_ticket_id != null ? String(raw.fuel_ticket_id) : undefined,
  };
}

export function normalizeExpense(raw: Record<string, unknown>): Expense {
  const cat = raw.categoria;
  const categoria = EXPENSE_CATS.includes(cat as ExpenseCategory) ? (cat as ExpenseCategory) : "otros";
  const tipo: ExpenseTipo = raw.tipo === "ingreso" ? "ingreso" : "gasto";
  return {
    id: String(raw.id),
    categoria,
    tipo,
    descripcion: String(raw.descripcion ?? ""),
    monto: Number(raw.monto ?? 0),
    monto_comprobado: raw.monto_comprobado != null ? Number(raw.monto_comprobado) : raw.comprobado ? Number(raw.monto ?? 0) : 0,
    visible_en_liquidacion: tipo === "ingreso" ? Boolean(raw.visible_en_liquidacion) : false,
    fecha: String(raw.fecha ?? new Date().toISOString()),
    supplier_id: raw.supplier_id != null ? String(raw.supplier_id) : null,
    pagado: tipo === "gasto" ? Boolean(raw.pagado) : false,
    forma_pago: tipo === "gasto" && raw.forma_pago != null ? String(raw.forma_pago) : null,
    genera_cxc: tipo === "gasto" ? Boolean(raw.genera_cxc) : false,
  };
}

export function normalizeTripStop(raw: Record<string, unknown>): import("@/types/tlo").TripStop {
  return {
    orden: Number(raw.orden ?? 0),
    etiqueta: String(raw.etiqueta ?? ""),
    client_ubicacion_id:
      raw.client_ubicacion_id != null ? String(raw.client_ubicacion_id) : undefined,
  };
}

export function normalizeRoute(raw: Record<string, unknown>): import("@/types/tlo").RouteCatalog {
  const paradas = Array.isArray(raw.paradas)
    ? (raw.paradas as Record<string, unknown>[]).map(normalizeTripStop)
    : [];
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    client_id: raw.client_id != null ? String(raw.client_id) : undefined,
    client_nombre: raw.client_nombre != null ? String(raw.client_nombre) : undefined,
    tipo_viaje: raw.tipo_viaje === "foraneo" ? "foraneo" : raw.tipo_viaje === "local" ? "local" : undefined,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
    paradas,
    ruta_resumen: String(raw.ruta_resumen ?? paradas.map((p) => p.etiqueta).join(" → ")),
  };
}

export function normalizeTripUbicacion(raw: Record<string, unknown>): TripUbicacion {
  return {
    id: String(raw.id),
    orden: raw.orden != null ? Number(raw.orden) : undefined,
    tipo: raw.tipo === "Destino" ? "Destino" : "Origen",
    rfc: raw.rfc != null ? String(raw.rfc) : undefined,
    nombre: raw.nombre != null ? String(raw.nombre) : undefined,
    fecha_hora: raw.fecha_hora != null ? String(raw.fecha_hora) : undefined,
    calle: raw.calle != null ? String(raw.calle) : undefined,
    colonia: raw.colonia != null ? String(raw.colonia) : undefined,
    colonia_clave: raw.colonia_clave != null ? String(raw.colonia_clave) : undefined,
    municipio: raw.municipio != null ? String(raw.municipio) : undefined,
    municipio_clave: raw.municipio_clave != null ? String(raw.municipio_clave) : undefined,
    localidad: raw.localidad != null ? String(raw.localidad) : undefined,
    localidad_clave: raw.localidad_clave != null ? String(raw.localidad_clave) : undefined,
    estado: raw.estado != null ? String(raw.estado) : undefined,
    cp: raw.cp != null ? String(raw.cp) : undefined,
    numero_exterior: raw.numero_exterior != null ? String(raw.numero_exterior) : undefined,
    numero_interior: raw.numero_interior != null ? String(raw.numero_interior) : undefined,
    pais: raw.pais != null ? String(raw.pais) : undefined,
    id_ubicacion_sat: raw.id_ubicacion_sat != null ? String(raw.id_ubicacion_sat) : undefined,
    client_ubicacion_id: raw.client_ubicacion_id != null ? String(raw.client_ubicacion_id) : undefined,
    distancia_km: raw.distancia_km != null ? Number(raw.distancia_km) : undefined,
  };
}

export function normalizeTripMercancia(raw: Record<string, unknown>): TripMercancia {
  return {
    id: String(raw.id),
    descripcion: String(raw.descripcion ?? ""),
    cantidad: Number(raw.cantidad ?? 1),
    unidad: String(raw.unidad ?? "H87"),
    peso_kg: Number(raw.peso_kg ?? 0),
    clave_prod_serv: raw.clave_prod_serv != null ? String(raw.clave_prod_serv) : undefined,
    material_peligroso: Boolean(raw.material_peligroso),
    embalaje: raw.embalaje != null ? String(raw.embalaje) : undefined,
    cantidad_transportada:
      raw.cantidad_transportada != null ? Number(raw.cantidad_transportada) : undefined,
  };
}

export function normalizeCfdiConceptos(raw: unknown): TripCfdiConcepto[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return (raw as Record<string, unknown>[]).map((c) => ({
    clave_prod_serv: String(c.clave_prod_serv ?? ""),
    cantidad: Number(c.cantidad ?? 1),
    clave_unidad: String(c.clave_unidad ?? ""),
    unidad: String(c.unidad ?? ""),
    descripcion: String(c.descripcion ?? ""),
    valor_unitario: Number(c.valor_unitario ?? 0),
    objeto_imp: c.objeto_imp === "01" || c.objeto_imp === "02" ? c.objeto_imp : undefined,
  }));
}

export function normalizeCartaPorte(raw: Record<string, unknown>): CartaPorteRecord {
  const estatus = raw.estatus;
  const e: CartaPorteRecord["estatus"] =
    estatus === "timbrada" || estatus === "cancelada" || estatus === "error" ? estatus : "borrador";
  return {
    id: String(raw.id),
    trip_id: String(raw.trip_id ?? ""),
    estatus: e,
    uuid: raw.uuid != null ? String(raw.uuid) : undefined,
    serie: raw.serie != null ? String(raw.serie) : undefined,
    folio_cfdi: raw.folio_cfdi != null ? String(raw.folio_cfdi) : undefined,
    pac_proveedor: raw.pac_proveedor != null ? String(raw.pac_proveedor) : undefined,
    error_mensaje: raw.error_mensaje != null ? String(raw.error_mensaje) : undefined,
    timbrado_at: raw.timbrado_at != null ? String(raw.timbrado_at) : undefined,
    has_xml: Boolean(raw.has_xml),
    has_pdf: Boolean(raw.has_pdf),
    id_ccp: raw.id_ccp != null ? String(raw.id_ccp) : undefined,
    transporte_internacional:
      raw.transporte_internacional != null ? Boolean(raw.transporte_internacional) : undefined,
    tipo_comprobante:
      raw.tipo_comprobante === "ingreso" || raw.tipo_comprobante === "traslado"
        ? raw.tipo_comprobante
        : undefined,
    comentarios: raw.comentarios != null ? String(raw.comentarios) : undefined,
    client_id: raw.client_id != null ? String(raw.client_id) : undefined,
    folio_sugerido: typeof raw.folio_sugerido === "number" ? raw.folio_sugerido : undefined,
    cfdi_conceptos: normalizeCfdiConceptos(raw.cfdi_conceptos),
    ubicaciones: Array.isArray(raw.ubicaciones)
      ? (raw.ubicaciones as Record<string, unknown>[]).map(normalizeTripUbicacion)
      : undefined,
    mercancias: Array.isArray(raw.mercancias)
      ? (raw.mercancias as Record<string, unknown>[]).map(normalizeTripMercancia)
      : undefined,
  };
}

export function normalizeTripStatusRef(raw: Record<string, unknown>): TripStatusRef {
  const slug = raw.slug;
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    color: String(raw.color ?? "#6366f1"),
    slug: slug === "cerrado" || slug === "en_curso" ? slug : undefined,
    is_system: Boolean(raw.is_system),
    activo: raw.activo !== false,
  };
}

export function normalizeTrip(raw: Record<string, unknown>): Trip {
  const fuel = Array.isArray(raw.fuel) ? (raw.fuel as Record<string, unknown>[]).map(normalizeFuel) : [];
  const expenses = Array.isArray(raw.expenses)
    ? (raw.expenses as Record<string, unknown>[]).map(normalizeExpense)
    : [];
  const ubicaciones = Array.isArray(raw.ubicaciones)
    ? (raw.ubicaciones as Record<string, unknown>[]).map(normalizeTripUbicacion)
    : undefined;
  const mercancias = Array.isArray(raw.mercancias)
    ? (raw.mercancias as Record<string, unknown>[]).map(normalizeTripMercancia)
    : undefined;
  const carta_porte =
    raw.carta_porte && typeof raw.carta_porte === "object"
      ? normalizeCartaPorte(raw.carta_porte as Record<string, unknown>)
      : undefined;
  const paradas = Array.isArray(raw.paradas)
    ? (raw.paradas as Record<string, unknown>[]).map(normalizeTripStop)
    : undefined;
  const statuses = Array.isArray(raw.statuses)
    ? (raw.statuses as Record<string, unknown>[]).map(normalizeTripStatusRef)
    : raw.estatus === "cerrado"
      ? [SYSTEM_STATUS_CERRADO]
      : [SYSTEM_STATUS_EN_CURSO];
  return {
    id: String(raw.id),
    folio: String(raw.folio ?? ""),
    truck_id: String(raw.truck_id ?? ""),
    driver_id: String(raw.driver_id ?? ""),
    driver_nombre: raw.driver_nombre != null ? String(raw.driver_nombre) : undefined,
    client_id: String(raw.client_id ?? ""),
    client_nombre: raw.client_nombre != null ? String(raw.client_nombre) : undefined,
    route_id: raw.route_id != null ? String(raw.route_id) : undefined,
    route_nombre: raw.route_nombre != null ? String(raw.route_nombre) : undefined,
    origen: String(raw.origen ?? ""),
    destino: String(raw.destino ?? ""),
    paradas,
    ruta_resumen: raw.ruta_resumen != null ? String(raw.ruta_resumen) : undefined,
    fecha_salida: String(raw.fecha_salida ?? ""),
    fecha_llegada: raw.fecha_llegada != null ? String(raw.fecha_llegada) : undefined,
    km_inicial: Number(raw.km_inicial ?? 0),
    km_final: raw.km_final != null ? Number(raw.km_final) : undefined,
    tarifa: Number(raw.tarifa ?? 0),
    viaticos_entregados: Number(raw.viaticos_entregados ?? 0),
    num_factura: raw.num_factura != null ? String(raw.num_factura) : undefined,
    comision_override: raw.comision_override != null ? Number(raw.comision_override) : undefined,
    tipo_viaje: raw.tipo_viaje === "foraneo" ? "foraneo" : "local",
    modalidad_cobro:
      raw.modalidad_cobro === "efectivo" ||
      raw.modalidad_cobro === "sin_comision" ||
      raw.modalidad_cobro === "sin_cobro" ||
      raw.modalidad_cobro === "factura"
        ? raw.modalidad_cobro
        : "factura",
    settlement_id: raw.settlement_id != null ? String(raw.settlement_id) : undefined,
    cfdi_conceptos: normalizeCfdiConceptos(raw.cfdi_conceptos),
    notas: raw.notas != null && String(raw.notas).trim() ? String(raw.notas) : undefined,
    statuses,
    fuel,
    expenses,
    utilidad: raw.utilidad != null && raw.utilidad !== "" ? Number(raw.utilidad) : undefined,
    margen_pct: raw.margen_pct != null && raw.margen_pct !== "" ? Number(raw.margen_pct) : undefined,
    km_recorridos:
      raw.km_recorridos != null && raw.km_recorridos !== "" ? Number(raw.km_recorridos) : undefined,
    truck_numero: raw.truck_numero != null ? String(raw.truck_numero) : undefined,
    ubicaciones,
    mercancias,
    carta_porte,
    cartas_porte: Array.isArray(raw.cartas_porte)
      ? (raw.cartas_porte as Record<string, unknown>[]).map(normalizeCartaPorte)
      : undefined,
  };
}

export function normalizeTruck(raw: Record<string, unknown>): Truck {
  return {
    id: String(raw.id),
    numero_economico: String(raw.numero_economico ?? ""),
    prefijo_folio: raw.prefijo_folio != null ? String(raw.prefijo_folio) : undefined,
    placas: String(raw.placas ?? ""),
    folio_tag: raw.folio_tag != null ? String(raw.folio_tag) : undefined,
    marca: String(raw.marca ?? ""),
    modelo: String(raw.modelo ?? ""),
    anio: Number(raw.anio ?? new Date().getFullYear()),
    rendimiento_esperado: Number(raw.rendimiento_esperado ?? 0),
    costo_km_ref: Number(raw.costo_km_ref ?? 0),
    estatus: (raw.estatus === "taller" || raw.estatus === "baja" ? raw.estatus : "activo") as Truck["estatus"],
    config_vehicular: raw.config_vehicular != null ? String(raw.config_vehicular) : undefined,
    perm_sct: raw.perm_sct != null ? String(raw.perm_sct) : undefined,
    num_permiso_sct: raw.num_permiso_sct != null ? String(raw.num_permiso_sct) : undefined,
    peso_bruto_vehicular: raw.peso_bruto_vehicular != null ? Number(raw.peso_bruto_vehicular) : undefined,
    aseguradora_resp_civil: raw.aseguradora_resp_civil != null ? String(raw.aseguradora_resp_civil) : undefined,
    poliza_resp_civil: raw.poliza_resp_civil != null ? String(raw.poliza_resp_civil) : undefined,
    vin: raw.vin != null ? String(raw.vin) : undefined,
    capacidad_carga_kg: raw.capacidad_carga_kg != null ? Number(raw.capacidad_carga_kg) : undefined,
  };
}

export function normalizeDriver(raw: Record<string, unknown>): Driver {
  const fi = raw.fecha_ingreso;
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    telefono: String(raw.telefono ?? ""),
    licencia: String(raw.licencia ?? ""),
    fecha_ingreso: fi instanceof Date ? fi.toISOString().slice(0, 10) : String(fi ?? "").slice(0, 10),
    comision_tipo: raw.comision_tipo === "fijo" ? "fijo" : "porcentaje",
    comision_valor: Number(raw.comision_valor ?? raw.comision_valor_local ?? 0),
    comision_valor_local: Number(raw.comision_valor_local ?? raw.comision_valor ?? 0),
    comision_valor_foraneo: Number(raw.comision_valor_foraneo ?? raw.comision_valor ?? 0),
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
    rfc: raw.rfc != null ? String(raw.rfc) : undefined,
    licencia_federal: raw.licencia_federal != null ? String(raw.licencia_federal) : undefined,
    tipo_figura: raw.tipo_figura != null ? String(raw.tipo_figura) : undefined,
    curp: raw.curp != null ? String(raw.curp) : undefined,
    email: raw.email != null ? String(raw.email) : undefined,
    numero_empleado: raw.numero_empleado != null ? String(raw.numero_empleado) : undefined,
    calle: raw.calle != null ? String(raw.calle) : undefined,
    numero_exterior: raw.numero_exterior != null ? String(raw.numero_exterior) : undefined,
    numero_interior: raw.numero_interior != null ? String(raw.numero_interior) : undefined,
    colonia: raw.colonia != null ? String(raw.colonia) : undefined,
    localidad: raw.localidad != null ? String(raw.localidad) : undefined,
    municipio: raw.municipio != null ? String(raw.municipio) : undefined,
    estado: raw.estado != null ? String(raw.estado) : undefined,
    cp: raw.cp != null ? String(raw.cp) : undefined,
    pais: raw.pais != null ? String(raw.pais) : undefined,
    truck_id: raw.truck_id != null ? String(raw.truck_id) : undefined,
    puesto: raw.puesto != null ? String(raw.puesto) : undefined,
    motivo_baja: raw.motivo_baja != null ? String(raw.motivo_baja) : undefined,
    fecha_baja: raw.fecha_baja != null ? String(raw.fecha_baja) : undefined,
  };
}

export function normalizeClient(raw: Record<string, unknown>): Client {
  return {
    id: String(raw.id),
    razon_social: String(raw.razon_social ?? ""),
    alias: raw.alias != null && String(raw.alias).trim() !== "" ? String(raw.alias) : undefined,
    rfc: String(raw.rfc ?? ""),
    contacto: String(raw.contacto ?? ""),
    telefono: String(raw.telefono ?? ""),
    calle: raw.calle != null ? String(raw.calle) : undefined,
    colonia: raw.colonia != null ? String(raw.colonia) : undefined,
    colonia_clave: raw.colonia_clave != null ? String(raw.colonia_clave) : undefined,
    municipio: raw.municipio != null ? String(raw.municipio) : undefined,
    municipio_clave: raw.municipio_clave != null ? String(raw.municipio_clave) : undefined,
    estado: raw.estado != null ? String(raw.estado) : undefined,
    cp: raw.cp != null ? String(raw.cp) : undefined,
    pais: raw.pais != null ? String(raw.pais) : undefined,
    numero_exterior: raw.numero_exterior != null ? String(raw.numero_exterior) : undefined,
    numero_interior: raw.numero_interior != null ? String(raw.numero_interior) : undefined,
    localidad: raw.localidad != null ? String(raw.localidad) : undefined,
    localidad_clave: raw.localidad_clave != null ? String(raw.localidad_clave) : undefined,
    email: raw.email != null ? String(raw.email) : undefined,
    regimen_fiscal: raw.regimen_fiscal != null ? String(raw.regimen_fiscal) : undefined,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
    observaciones: raw.observaciones != null ? String(raw.observaciones) : undefined,
    dias_credito:
      raw.dias_credito != null && raw.dias_credito !== ""
        ? Number(raw.dias_credito)
        : undefined,
  };
}

export function normalizeSupplier(raw: Record<string, unknown>): import("@/types/tlo").Supplier {
  return {
    id: String(raw.id),
    razon_social: String(raw.razon_social ?? ""),
    rfc: raw.rfc != null ? String(raw.rfc) : undefined,
    contacto: raw.contacto != null ? String(raw.contacto) : undefined,
    telefono: raw.telefono != null ? String(raw.telefono) : undefined,
    email: raw.email != null ? String(raw.email) : undefined,
    dias_credito:
      raw.dias_credito != null && raw.dias_credito !== ""
        ? Number(raw.dias_credito)
        : undefined,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
    origen: raw.origen === "auto" ? "auto" : "manual",
    observaciones: raw.observaciones != null ? String(raw.observaciones) : undefined,
  };
}

export function normalizeAccountDocument(
  raw: Record<string, unknown>,
): import("@/types/tlo").AccountDocument {
  const tipo = raw.tipo === "cxp" ? "cxp" : "cxc";
  const estatus =
    raw.estatus === "pagada" || raw.estatus === "cancelada" ? raw.estatus : "abierta";
  const origen =
    raw.origen === "viaje" ||
    raw.origen === "combustible" ||
    raw.origen === "mantenimiento" ||
    raw.origen === "gasto"
      ? raw.origen
      : "manual";
  const bucket =
    raw.aging_bucket === "corriente" ||
    raw.aging_bucket === "1-30" ||
    raw.aging_bucket === "31-60" ||
    raw.aging_bucket === "90+"
      ? raw.aging_bucket
      : null;
  const display =
    raw.estatus_display === "Vencida" ||
    raw.estatus_display === "Pagada" ||
    raw.estatus_display === "Cancelada"
      ? raw.estatus_display
      : "Al día";
  const paymentsRaw = Array.isArray(raw.payments) ? raw.payments : [];
  return {
    id: String(raw.id),
    tipo,
    client_id: raw.client_id != null ? String(raw.client_id) : undefined,
    supplier_id: raw.supplier_id != null ? String(raw.supplier_id) : undefined,
    entidad_nombre: String(raw.entidad_nombre ?? ""),
    folio: String(raw.folio ?? ""),
    concepto: String(raw.concepto ?? ""),
    conceptos: Array.isArray(raw.conceptos)
      ? (raw.conceptos as Record<string, unknown>[]).map((c) => ({
          descripcion: String(c.descripcion ?? ""),
          precio: Number(c.precio ?? 0),
        }))
      : [],
    fecha_emision: String(raw.fecha_emision ?? "").slice(0, 10),
    fecha_ingreso_cobranza: raw.fecha_ingreso_cobranza
      ? String(raw.fecha_ingreso_cobranza).slice(0, 10)
      : null,
    plazo_credito_dias:
      raw.plazo_credito_dias != null && raw.plazo_credito_dias !== ""
        ? Number(raw.plazo_credito_dias)
        : null,
    fecha_vencimiento: raw.fecha_vencimiento
      ? String(raw.fecha_vencimiento).slice(0, 10)
      : null,
    monto_original: Number(raw.monto_original ?? 0),
    abonos: Number(raw.abonos ?? 0),
    saldo_pendiente: Number(raw.saldo_pendiente ?? 0),
    estatus,
    estatus_display: display,
    aging_bucket: bucket,
    origen,
    trip_id: raw.trip_id != null ? String(raw.trip_id) : undefined,
    modalidad_cobro:
      raw.modalidad_cobro === "efectivo" ||
      raw.modalidad_cobro === "sin_comision" ||
      raw.modalidad_cobro === "sin_cobro" ||
      raw.modalidad_cobro === "factura"
        ? raw.modalidad_cobro
        : undefined,
    fuel_ticket_id: raw.fuel_ticket_id != null ? String(raw.fuel_ticket_id) : undefined,
    fuel_load_id: raw.fuel_load_id != null ? String(raw.fuel_load_id) : undefined,
    maintenance_record_id:
      raw.maintenance_record_id != null ? String(raw.maintenance_record_id) : undefined,
    expense_id: raw.expense_id != null ? String(raw.expense_id) : undefined,
    categoria: raw.categoria != null ? String(raw.categoria) : null,
    unidad: raw.unidad != null ? String(raw.unidad) : null,
    payments: paymentsRaw.map((p) => {
      const row = p as Record<string, unknown>;
      return {
        id: String(row.id),
        monto: Number(row.monto ?? 0),
        fecha: String(row.fecha ?? "").slice(0, 10),
        nota: row.nota != null ? String(row.nota) : undefined,
        created_at: row.created_at != null ? String(row.created_at) : undefined,
        pago_externo: row.pago_externo === true,
        cfdi_pago_id: row.cfdi_pago_id != null ? String(row.cfdi_pago_id) : undefined,
        uuid: row.uuid != null ? String(row.uuid) : undefined,
      };
    }),
    complementos_cancelados: Array.isArray(raw.complementos_cancelados)
      ? (raw.complementos_cancelados as Record<string, unknown>[]).map((row) => ({
          id: String(row.id),
          serie: String(row.serie ?? ""),
          folio: String(row.folio ?? ""),
          uuid: row.uuid != null && String(row.uuid).trim() ? String(row.uuid) : undefined,
        }))
      : [],
    complemento_disponible:
      typeof raw.complemento_disponible === "boolean" ? raw.complemento_disponible : undefined,
    metodo_pago: raw.metodo_pago != null ? String(raw.metodo_pago) : undefined,
    moneda: raw.moneda != null ? String(raw.moneda) : undefined,
    saldo_sat:
      raw.saldo_sat != null && raw.saldo_sat !== "" ? Number(raw.saldo_sat) : undefined,
    siguiente_parcialidad:
      raw.siguiente_parcialidad != null && raw.siguiente_parcialidad !== ""
        ? Number(raw.siguiente_parcialidad)
        : undefined,
    uuid: raw.uuid != null && String(raw.uuid).trim() ? String(raw.uuid) : undefined,
    clasificaciones: normalizeClasificaciones(raw.clasificaciones),
  };
}

function classEstatus(value: unknown): AccountClassEstatus {
  return value === "inactivo" ? "inactivo" : "activo";
}

function normalizeClasificaciones(raw: unknown): AccountClassification[] {
  if (!Array.isArray(raw)) return [];
  const rows: AccountClassification[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (row.variable_id == null || row.valor_id == null) continue;
    rows.push({
      variable_id: String(row.variable_id),
      valor_id: String(row.valor_id),
      variable_nombre: String(row.variable_nombre ?? ""),
      valor_nombre: String(row.valor_nombre ?? ""),
      variable_estatus: classEstatus(row.variable_estatus),
      valor_estatus: classEstatus(row.valor_estatus),
    });
  }
  return rows;
}

function normalizeClassValue(raw: Record<string, unknown>): AccountClassValue {
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    descripcion: raw.descripcion != null && String(raw.descripcion).trim() ? String(raw.descripcion) : null,
    estatus: classEstatus(raw.estatus),
  };
}

function normalizeClassVariable(raw: Record<string, unknown>): AccountClassVariable {
  const valores = Array.isArray(raw.valores) ? raw.valores : [];
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    estatus: classEstatus(raw.estatus),
    valores: valores
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => normalizeClassValue(item)),
  };
}

export function normalizeClientUbicacion(raw: Record<string, unknown>): ClientUbicacion {
  const tipo =
    raw.tipo === "Origen" || raw.tipo === "Destino" || raw.tipo === "Ambos" ? raw.tipo : "Ambos";
  return {
    id: String(raw.id),
    client_id: String(raw.client_id ?? ""),
    nombre: String(raw.nombre ?? ""),
    rfc: raw.rfc != null ? String(raw.rfc) : undefined,
    razon_social: raw.razon_social != null ? String(raw.razon_social) : undefined,
    client_razon_social:
      raw.client_razon_social != null ? String(raw.client_razon_social) : undefined,
    tipo,
    calle: raw.calle != null ? String(raw.calle) : undefined,
    numero_exterior: raw.numero_exterior != null ? String(raw.numero_exterior) : undefined,
    numero_interior: raw.numero_interior != null ? String(raw.numero_interior) : undefined,
    colonia: raw.colonia != null ? String(raw.colonia) : undefined,
    colonia_clave: raw.colonia_clave != null ? String(raw.colonia_clave) : undefined,
    localidad: raw.localidad != null ? String(raw.localidad) : undefined,
    localidad_clave: raw.localidad_clave != null ? String(raw.localidad_clave) : undefined,
    municipio: raw.municipio != null ? String(raw.municipio) : undefined,
    municipio_clave: raw.municipio_clave != null ? String(raw.municipio_clave) : undefined,
    estado: raw.estado != null ? String(raw.estado) : undefined,
    cp: raw.cp != null ? String(raw.cp) : undefined,
    pais: raw.pais != null ? String(raw.pais) : undefined,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
  };
}

export function normalizeSystemUser(raw: Record<string, unknown>): SystemUser {
  const role = raw.role === "capturista" ? "capturista" : "admin";
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    email: String(raw.email ?? ""),
    role: role as UserRole,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
    ultimo_acceso: raw.ultimo_acceso != null ? String(raw.ultimo_acceso) : undefined,
    creado_en: String(raw.creado_en ?? new Date().toISOString()),
  };
}

export function normalizeRoleDefinition(raw: Record<string, unknown>): RoleDefinition {
  const perms = Array.isArray(raw.permisos) ? (raw.permisos as string[]).filter((p): p is Permission => typeof p === "string") : [];
  return {
    role: (raw.role === "capturista" ? "capturista" : "admin") as UserRole,
    nombre: String(raw.nombre ?? ""),
    descripcion: String(raw.descripcion ?? ""),
    permisos: perms,
  };
}

export async function fetchDriver(id: string): Promise<Driver> {
  const res = await apiFetch(`/drivers/${id}`);
  return normalizeDriver(await readJson<Record<string, unknown>>(res));
}

export async function fetchTruck(id: string): Promise<Truck> {
  const res = await apiFetch(`/trucks/${id}`);
  return normalizeTruck(await readJson<Record<string, unknown>>(res));
}

export async function fetchDrivers(
  estatus: "activo" | "inactivo" | "todos" = "activo",
): Promise<Driver[]> {
  const q = estatus === "activo" ? "" : `?estatus=${estatus}`;
  const res = await apiFetch(`/drivers${q}`);
  const json = await readJson<unknown[]>(res);
  return json.map((x) => normalizeDriver(x as Record<string, unknown>));
}

export async function deactivateDriver(id: string, motivo_baja: string): Promise<Driver> {
  const res = await apiFetch(`/drivers/${id}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motivo_baja }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeDriver(raw);
}

export type TripListQuery = {
  page?: number;
  page_size?: number;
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
  view?: "secuencia" | "abiertos";
  ids?: string;
};

export type TripListPage = {
  items: Trip[];
  total: number;
  page: number;
  page_size: number;
};

function tripListParams(query: TripListQuery): string {
  const params = new URLSearchParams();
  const put = (key: string, value: string | number | undefined) => {
    if (value == null) return;
    const text = String(value).trim();
    if (!text || text === "todos") return;
    params.set(key, text);
  };
  put("page", query.page);
  put("page_size", query.page_size);
  put("q", query.q);
  put("status", query.status);
  put("driver_id", query.driver_id);
  put("truck_id", query.truck_id);
  put("client_id", query.client_id);
  put("tipo_viaje", query.tipo_viaje);
  put("modalidad_cobro", query.modalidad_cobro);
  put("fecha_desde", query.fecha_desde);
  put("fecha_hasta", query.fecha_hasta);
  put("sort", query.sort);
  put("dir", query.dir);
  put("view", query.view);
  put("ids", query.ids);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchTripPage(query: TripListQuery = {}): Promise<TripListPage> {
  const res = await apiFetch(`/trips${tripListParams(query)}`);
  const json = await readJson<{ items?: unknown; total?: unknown; page?: unknown; page_size?: unknown }>(res);
  const items = Array.isArray(json.items)
    ? json.items.map((row) => normalizeTrip(row as Record<string, unknown>))
    : [];
  return {
    items,
    total: Number(json.total ?? items.length),
    page: Number(json.page ?? query.page ?? 1),
    page_size: Number(json.page_size ?? query.page_size ?? items.length),
  };
}

export async function fetchTripSequence(truckId: string): Promise<Trip[]> {
  const page = await fetchTripPage({ view: "secuencia", truck_id: truckId });
  return page.items;
}

export async function fetchOpenTrips(): Promise<Trip[]> {
  const page = await fetchTripPage({ view: "abiertos" });
  return page.items;
}

export async function fetchTripsByIds(ids: string[]): Promise<Trip[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const items: Trip[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const page = await fetchTripPage({ ids: chunk.join(","), page: 1, page_size: chunk.length });
    items.push(...page.items);
  }
  return items;
}

export async function fetchWeekDashboard(inicio: string, fin: string): Promise<WeekDashboard> {
  const params = new URLSearchParams({ inicio, fin });
  const res = await apiFetch(`/dashboard/semana?${params}`);
  const json = await readJson<WeekDashboard>(res);
  return {
    ...json,
    en_curso_recientes: (json.en_curso_recientes ?? []).map((row) =>
      normalizeTrip(row as unknown as Record<string, unknown>),
    ),
  };
}

export function lastClosedKmFromTrips(
  trips: Trip[],
  truckId: string,
  excludeTripId?: string,
): number | null {
  const closed = trips
    .filter(
      (t) =>
        t.truck_id === truckId &&
        tripIsClosed(t) &&
        t.km_final != null &&
        t.id !== excludeTripId,
    )
    // El odómetro solo avanza: el km_final más alto es el último (mismo criterio que el backend).
    .sort((a, b) => (b.km_final ?? 0) - (a.km_final ?? 0));
  return closed[0]?.km_final ?? null;
}

export async function fetchTruckLastKm(
  truckId: string,
  excludeTripId?: string,
): Promise<number | null> {
  const qs = excludeTripId ? `?exclude_trip_id=${encodeURIComponent(excludeTripId)}` : "";
  const r = await apiFetch(`/trucks/${truckId}/last-km${qs}`);
  if (!r.ok) {
    throw new Error(`No se pudo obtener el kilometraje anterior del camión (HTTP ${r.status})`);
  }
  const j = await readJson<{ km_final: number | null }>(r);
  return j.km_final;
}

export async function fetchTruckOdometerResets(truckId: string): Promise<import("@/types/tlo").TruckOdometerReset[]> {
  const r = await apiFetch(`/trucks/${truckId}/odometer-resets`);
  return readJson(r);
}

export async function fetchOdometerResetPreview(
  truckId: string,
  effectiveAtIso: string,
): Promise<import("@/types/tlo").OdometerResetPreview> {
  const qs = `?effective_at=${encodeURIComponent(effectiveAtIso)}`;
  const r = await apiFetch(`/trucks/${truckId}/odometer-resets/preview${qs}`);
  return readJson(r);
}

export async function createTruckOdometerReset(
  truckId: string,
  body: {
    effective_at: string;
    new_km: number;
    motivo: string;
    adjustments: { trip_id: string; km_inicial: number; km_final: number | null }[];
  },
): Promise<import("@/types/tlo").TruckOdometerReset> {
  const r = await apiFetch(`/trucks/${truckId}/odometer-resets`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readJson(r);
}

export async function deleteTruckOdometerReset(truckId: string, resetId: string): Promise<void> {
  const r = await apiFetch(`/trucks/${truckId}/odometer-resets/${resetId}`, { method: "DELETE" });
  if (r.status === 204) return;
  await readJson(r);
}

export async function fetchUsersAndRoles(): Promise<{ systemUsers: SystemUser[]; roles: RoleDefinition[] }> {
  const [uRes, rRes] = await Promise.all([apiFetch("/users"), apiFetch("/roles")]);
  const usersJson = await readJson<unknown[]>(uRes);
  const rolesJson = await readJson<unknown[]>(rRes);
  return {
    systemUsers: usersJson.map((x) => normalizeSystemUser(x as Record<string, unknown>)),
    roles: rolesJson.map((x) => normalizeRoleDefinition(x as Record<string, unknown>)),
  };
}

export function normalizeTenantDocType(raw: Record<string, unknown>): TenantDocumentType {
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    slug: String(raw.slug ?? ""),
    nombre: String(raw.nombre ?? ""),
    aplica_a: raw.aplica_a === "unidad" ? "unidad" : "operador",
    dias_aviso: Number(raw.dias_aviso ?? 30),
    requiere_vigencia: Boolean(raw.requiere_vigencia),
    activo: raw.activo === false ? false : true,
    created_at: raw.created_at != null ? String(raw.created_at) : undefined,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : undefined,
  };
}

export function normalizeCatalogDocument(raw: Record<string, unknown>): CatalogDocument {
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    document_type_id: String(raw.document_type_id ?? ""),
    documentable_type: raw.documentable_type === "truck" ? "truck" : "driver",
    documentable_id: String(raw.documentable_id ?? ""),
    numero: raw.numero != null ? String(raw.numero) : null,
    vigencia_inicio: raw.vigencia_inicio != null ? String(raw.vigencia_inicio).slice(0, 10) : null,
    vigencia_fin: raw.vigencia_fin != null ? String(raw.vigencia_fin).slice(0, 10) : null,
    file_name: raw.file_name != null ? String(raw.file_name) : null,
    mime: raw.mime != null ? String(raw.mime) : null,
    size: raw.size != null ? Number(raw.size) : null,
    notas: raw.notas != null ? String(raw.notas) : null,
    file_url: String(raw.file_url ?? ""),
    created_at: raw.created_at != null ? String(raw.created_at) : undefined,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : undefined,
  };
}

function normalizeDocTypeRow(raw: Record<string, unknown>): DocTypeRow {
  return {
    id: String(raw.id),
    slug: String(raw.slug ?? ""),
    nombre: String(raw.nombre ?? ""),
    aplica_a: raw.aplica_a === "unidad" ? "unidad" : "operador",
    dias_aviso: Number(raw.dias_aviso ?? 30),
    requiere_vigencia: Boolean(raw.requiere_vigencia),
    activo: raw.activo === false ? false : true,
  };
}

export function normalizeDocumentCatalogItem(raw: Record<string, unknown>): DocumentCatalogItem {
  const dt = raw.document_type as Record<string, unknown> | undefined;
  const doc = raw.document;
  const st = raw.status;
  const status =
    st === "vigente" || st === "por_vencer" || st === "vencido" || st === "sin_vigencia" || st === "pendiente"
      ? st
      : "pendiente";
  return {
    document_type: dt ? normalizeDocTypeRow(dt) : normalizeDocTypeRow({}),
    document: doc && typeof doc === "object" ? normalizeCatalogDocument(doc as Record<string, unknown>) : null,
    status,
  };
}

export async function fetchTenantDocumentTypes(): Promise<TenantDocumentType[]> {
  const res = await apiFetch("/document-types");
  const j = await readJson<unknown[]>(res);
  return j.map((x) => normalizeTenantDocType(x as Record<string, unknown>));
}

export async function createDocumentType(body: {
  slug: string;
  nombre: string;
  aplica_a: "operador" | "unidad";
  dias_aviso?: number;
  requiere_vigencia?: boolean;
  activo?: boolean;
}): Promise<TenantDocumentType> {
  const res = await apiFetch("/document-types", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTenantDocType(raw);
}

export async function updateDocumentType(
  id: string,
  body: Partial<{
    slug: string;
    nombre: string;
    aplica_a: "operador" | "unidad";
    dias_aviso: number;
    requiere_vigencia: boolean;
    activo: boolean;
  }>,
): Promise<TenantDocumentType> {
  const res = await apiFetch(`/document-types/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTenantDocType(raw);
}

export async function deleteDocumentType(id: string): Promise<void> {
  const res = await apiFetch(`/document-types/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 204) return;
  await readJson(res);
}

export async function fetchTripStatuses(): Promise<TripStatusRef[]> {
  const res = await apiFetch("/trip-statuses");
  const j = await readJson<unknown[]>(res);
  return j.map((x) => normalizeTripStatusRef(x as Record<string, unknown>));
}

export async function createTripStatus(body: {
  nombre: string;
  color?: string;
  activo?: boolean;
}): Promise<TripStatusRef> {
  const res = await apiFetch("/trip-statuses", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTripStatusRef(raw);
}

export async function updateTripStatus(
  id: string,
  body: Partial<{ nombre: string; color: string; activo: boolean }>,
): Promise<TripStatusRef> {
  const res = await apiFetch(`/trip-statuses/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTripStatusRef(raw);
}

export async function deleteTripStatus(id: string): Promise<void> {
  const res = await apiFetch(`/trip-statuses/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 204) return;
  await readJson(res);
}

export async function setTripStatuses(tripId: string, statusIds: string[]): Promise<Trip> {
  const res = await apiFetch(`/trips/${tripId}/statuses`, {
    method: "PUT",
    body: JSON.stringify({ status_ids: statusIds }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTrip(raw);
}

function buildPatchTripBody(patch: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...patch };
  const paradas = patch.paradas;
  if (Array.isArray(paradas) && paradas.length >= 2) {
    body.paradas = paradas.map((p) => {
      const row = p as { etiqueta: string; client_ubicacion_id?: string };
      return row.client_ubicacion_id
        ? { etiqueta: row.etiqueta, client_ubicacion_id: row.client_ubicacion_id }
        : row.etiqueta;
    });
    delete body.origen;
    delete body.destino;
  }
  return body;
}

export async function fetchTrip(tripId: string): Promise<Trip> {
  const res = await apiFetch(`/trips/${tripId}`);
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTrip(raw);
}

export async function patchTrip(tripId: string, patch: Record<string, unknown>): Promise<Trip> {
  const res = await apiFetch(`/trips/${tripId}`, {
    method: "PATCH",
    body: JSON.stringify(buildPatchTripBody(patch)),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTrip(raw);
}

export async function putTripCfdiConceptos(
  tripId: string,
  conceptos: TripCfdiConcepto[],
): Promise<Trip> {
  const res = await apiFetch(`/trips/${tripId}/cfdi-conceptos`, {
    method: "PUT",
    body: JSON.stringify({ conceptos }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeTrip(raw);
}

export async function patchCartaPorteComentarios(tripId: string, comentarios: string): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/carta-porte/comentarios`, {
    method: "PATCH",
    body: JSON.stringify({ comentarios }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export async function fetchCartaPorte(tripId: string): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/carta-porte`);
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

async function readCartaPorteWithFolioError(
  res: Response,
  fallbackMessage: string,
): Promise<CartaPorteRecord & { cxc_sync_error?: string | null }> {
  const text = await res.text();
  let raw: Record<string, unknown> = {};
  try {
    raw = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  if (!res.ok) {
    const message = typeof raw.error === "string" ? raw.error : fallbackMessage;
    const error = new Error(message) as Error & { folio_sugerido?: number };
    if (typeof raw.folio_sugerido === "number") error.folio_sugerido = raw.folio_sugerido;
    throw error;
  }
  return {
    ...normalizeCartaPorte(raw),
    cxc_sync_error: raw.cxc_sync_error != null ? String(raw.cxc_sync_error) : raw.cxc_sync_error === null ? null : undefined,
  };
}

export async function patchCartaPorteFolio(tripId: string, folio: string): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/carta-porte/folio`, {
    method: "PATCH",
    body: JSON.stringify({ folio }),
  });
  return readCartaPorteWithFolioError(res, "No se pudo guardar el folio");
}

export async function fetchCartasPorte(tripId: string): Promise<CartaPorteRecord[]> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte`);
  const rows = await readJson<unknown[]>(res);
  return Array.isArray(rows) ? rows.map((x) => normalizeCartaPorte(x as Record<string, unknown>)) : [];
}

export async function createCartaPorte(tripId: string): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte`, { method: "POST" });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export type CartaPorteTimbrarBody = {
  tipo?: "ingreso" | "traslado";
  moneda?: string;
  tipo_cambio?: number;
  uso_cfdi?: string;
  metodo_pago?: string;
  forma_pago?: string;
  condiciones_pago?: string;
  comentarios?: string;
  folio?: string | number;
  email?: string;
};

export async function previewCartaPorte(
  tripId: string,
  cartaId: string,
  body: CartaPorteTimbrarBody,
): Promise<{ valid: boolean; issues: string[] }> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/preview`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readJson<{ valid: boolean; issues: string[] }>(res);
}

export async function timbrarCartaPorte(
  tripId: string,
  cartaId: string,
  body: CartaPorteTimbrarBody,
): Promise<CartaPorteRecord & { cxc_sync_error?: string | null }> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/timbrar`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readCartaPorteWithFolioError(res, "Error al timbrar");
}

export async function patchCartaPorteFolioById(
  tripId: string,
  cartaId: string,
  folio: string,
): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/folio`, {
    method: "PATCH",
    body: JSON.stringify({ folio }),
  });
  return readCartaPorteWithFolioError(res, "No se pudo guardar el folio");
}

export async function patchCartaPorteComentariosById(
  tripId: string,
  cartaId: string,
  comentarios: string,
): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/comentarios`, {
    method: "PATCH",
    body: JSON.stringify({ comentarios }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export async function patchCartaPorteCliente(
  tripId: string,
  cartaId: string,
  clientId: string,
): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/cliente`, {
    method: "PATCH",
    body: JSON.stringify({ client_id: clientId }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export async function cancelarCartaPorte(
  tripId: string,
  cartaId: string,
  body: { motivo: string; folio_sustitucion?: string },
): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/cancelar`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export async function putCartaPorteConceptos(
  tripId: string,
  cartaId: string,
  conceptos: TripCfdiConcepto[],
): Promise<CartaPorteRecord> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/conceptos`, {
    method: "PUT",
    body: JSON.stringify({ conceptos }),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCartaPorte(raw);
}

export async function fetchClient(id: string): Promise<Client> {
  const res = await apiFetch(`/clients/${id}`);
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeClient(raw);
}

export async function fetchClientUbicaciones(clientId: string): Promise<ClientUbicacion[]> {
  const res = await apiFetch(`/clients/${clientId}/ubicaciones`);
  const rows = await readJson<unknown[]>(res);
  return Array.isArray(rows) ? rows.map((x) => normalizeClientUbicacion(x as Record<string, unknown>)) : [];
}

export async function fetchTenantUbicaciones(): Promise<ClientUbicacion[]> {
  const res = await apiFetch("/ubicaciones");
  const rows = await readJson<unknown[]>(res);
  return Array.isArray(rows) ? rows.map((x) => normalizeClientUbicacion(x as Record<string, unknown>)) : [];
}

export async function createClientUbicacion(
  clientId: string,
  body: Omit<ClientUbicacion, "id" | "client_id">,
): Promise<{ ubicacion: ClientUbicacion; reused: boolean }> {
  const res = await apiFetch(`/clients/${clientId}/ubicaciones`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return {
    ubicacion: normalizeClientUbicacion(raw),
    reused: raw.reused === true,
  };
}

export async function updateClientUbicacion(
  clientId: string,
  id: string,
  body: Partial<Omit<ClientUbicacion, "id" | "client_id">>,
): Promise<ClientUbicacion> {
  const res = await apiFetch(`/clients/${clientId}/ubicaciones/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeClientUbicacion(raw);
}

export async function deleteClientUbicacion(clientId: string, id: string): Promise<void> {
  const res = await apiFetch(`/clients/${clientId}/ubicaciones/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 204) return;
  await readJson(res);
}

export async function fetchDriverDocumentsCatalog(driverId: string): Promise<DocumentCatalogItem[]> {
  const res = await apiFetch(`/drivers/${driverId}/documents`);
  const j = await readJson<{ items?: unknown[] }>(res);
  const items = Array.isArray(j.items) ? j.items : [];
  return items.map((x) => normalizeDocumentCatalogItem(x as Record<string, unknown>));
}

export async function fetchTruckDocumentsCatalog(truckId: string): Promise<DocumentCatalogItem[]> {
  const res = await apiFetch(`/trucks/${truckId}/documents`);
  const j = await readJson<{ items?: unknown[] }>(res);
  const items = Array.isArray(j.items) ? j.items : [];
  return items.map((x) => normalizeDocumentCatalogItem(x as Record<string, unknown>));
}

export async function postDriverDocument(
  driverId: string,
  form: FormData,
): Promise<CatalogDocument> {
  const res = await apiFetch(`/drivers/${driverId}/documents`, { method: "POST", body: form });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCatalogDocument(raw);
}

export async function postTruckDocument(truckId: string, form: FormData): Promise<CatalogDocument> {
  const res = await apiFetch(`/trucks/${truckId}/documents`, { method: "POST", body: form });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCatalogDocument(raw);
}

export async function patchDocument(documentId: string, form: FormData): Promise<CatalogDocument> {
  const res = await apiFetch(`/documents/${documentId}`, { method: "PATCH", body: form });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeCatalogDocument(raw);
}

export async function deleteDocument(documentId: string): Promise<void> {
  const res = await apiFetch(`/documents/${documentId}`, { method: "DELETE" });
  if (res.ok) return;
  const text = await res.text();
  let msg = res.statusText;
  try {
    const j = JSON.parse(text) as { error?: string };
    if (typeof j.error === "string") msg = j.error;
  } catch {
    /* ignore */
  }
  throw new Error(msg || `HTTP ${res.status}`);
}

export async function fetchDocumentDashboard(): Promise<DocumentDashboardSummary> {
  const res = await apiFetch("/documents/dashboard");
  return readJson<DocumentDashboardSummary>(res);
}

export async function fetchNotificationSummary(): Promise<NotificationSummary> {
  const res = await apiFetch("/notifications/summary");
  const j = await readJson<{ unread?: unknown; revision?: unknown }>(res);
  if (typeof j.unread !== "number" || typeof j.revision !== "string") {
    throw new Error("Resumen de notificaciones inválido");
  }
  return { unread: j.unread, revision: j.revision };
}

export async function fetchNotifications(): Promise<NotificationItem[]> {
  const res = await apiFetch("/notifications");
  const j = await readJson<{ items?: unknown[] }>(res);
  const items = Array.isArray(j.items) ? j.items : [];
  return items.map((x) => {
    const r = x as Record<string, unknown>;
    return {
      id: String(r.id),
      tipo: String(r.tipo ?? ""),
      payload: (typeof r.payload === "object" && r.payload !== null ? r.payload : {}) as Record<string, unknown>,
      document_id: r.document_id != null ? String(r.document_id) : null,
      alert_date: String(r.alert_date ?? ""),
      leida: Boolean(r.leida),
      created_at: r.created_at != null ? String(r.created_at) : undefined,
    };
  });
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await apiFetch(`/notifications/${id}/read`, { method: "PATCH", body: "{}" });
  await readJson(res);
}

export async function markAllNotificationsRead(): Promise<void> {
  const res = await apiFetch("/notifications/mark-all-read", { method: "POST", body: "{}" });
  await readJson(res);
}

export async function fetchPushPublicKey(): Promise<string | null> {
  const res = await apiFetch("/push/public-key");
  if (!res.ok) return null;
  const j = await readJson<{ publicKey?: string }>(res);
  return typeof j.publicKey === "string" ? j.publicKey : null;
}

export async function subscribePush(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const res = await apiFetch("/push/subscribe", {
    method: "POST",
    body: JSON.stringify(subscription),
  });
  await readJson(res);
}

export async function unsubscribePush(endpoint: string) {
  const res = await apiFetch("/push/unsubscribe", {
    method: "POST",
    body: JSON.stringify({ endpoint }),
  });
  await readJson(res);
}

export function normalizeFuelTicket(raw: Record<string, unknown>): FuelTicket {
  const origen = raw.origen;
  const o: FuelTicket["origen"] =
    origen === "import_excel" || origen === "api" ? origen : "manual";
  return {
    id: String(raw.id),
    truck_id: String(raw.truck_id ?? ""),
    fecha: String(raw.fecha ?? "").slice(0, 10),
    hora: raw.hora != null ? fmtTime(String(raw.hora)) || undefined : undefined,
    folio: raw.folio != null ? String(raw.folio) : undefined,
    tag: raw.tag != null ? String(raw.tag) : undefined,
    numero_economico_raw: raw.numero_economico_raw != null ? String(raw.numero_economico_raw) : undefined,
    placas_raw: raw.placas_raw != null ? String(raw.placas_raw) : undefined,
    odometro: Number(raw.odometro ?? 0),
    litros: Number(raw.litros ?? 0),
    precio_litro: Number(raw.precio_litro ?? 0),
    importe_total: Number(raw.importe_total ?? 0),
    ubicacion: String(raw.ubicacion ?? ""),
    origen: o,
    external_id: raw.external_id != null ? String(raw.external_id) : undefined,
    supplier_id: raw.supplier_id != null ? String(raw.supplier_id) : undefined,
    es_foraneo: !!raw.es_foraneo,
    source_trip_id: raw.source_trip_id != null ? String(raw.source_trip_id) : undefined,
    prorrateo_confirmado_at:
      raw.prorrateo_confirmado_at != null ? String(raw.prorrateo_confirmado_at) : null,
    numero_economico: raw.numero_economico != null ? String(raw.numero_economico) : undefined,
    placas: raw.placas != null ? String(raw.placas) : undefined,
  };
}

export async function fetchFuelTickets(params: {
  truck_id?: string;
  inicio?: string;
  fin?: string;
}): Promise<FuelTicket[]> {
  const q = new URLSearchParams();
  if (params.truck_id) q.set("truck_id", params.truck_id);
  if (params.inicio) q.set("inicio", params.inicio);
  if (params.fin) q.set("fin", params.fin);
  const qs = q.toString();
  const res = await apiFetch(`/fuel-tickets${qs ? `?${qs}` : ""}`);
  const j = await readJson<unknown[]>(res);
  return j.map((x) => normalizeFuelTicket(x as Record<string, unknown>));
}

export async function createFuelTicket(body: Omit<FuelTicket, "id" | "numero_economico" | "placas">): Promise<FuelTicket> {
  const res = await apiFetch("/fuel-tickets", { method: "POST", body: JSON.stringify(body) });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeFuelTicket(raw);
}

export async function updateFuelTicket(
  id: string,
  body: Partial<Omit<FuelTicket, "id" | "numero_economico" | "placas">>,
): Promise<FuelTicket> {
  const res = await apiFetch(`/fuel-tickets/${id}`, { method: "PATCH", body: JSON.stringify(body) });
  const raw = await readJson<Record<string, unknown>>(res);
  return normalizeFuelTicket(raw);
}

export async function deleteFuelTicket(id: string): Promise<void> {
  const res = await apiFetch(`/fuel-tickets/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 204) return;
  await readJson(res);
}

export type FuelInvoiceDraftBody = {
  supplier_id: string;
  folio_proveedor: string;
  descripcion: string;
  fecha_emision: string;
  fecha_vencimiento: string | null;
  subtotal: number;
  iva: number;
  total: number;
  proveedor_domicilio: string | null;
};

export async function fetchFuelInvoices(): Promise<FuelInvoiceListItem[]> {
  const res = await apiFetch("/fuel-supplier-invoices");
  return readJson(res);
}

export async function fetchFuelInvoice(id: string): Promise<FuelInvoiceDetail> {
  const res = await apiFetch(`/fuel-supplier-invoices/${id}`);
  return readJson(res);
}

export async function createFuelInvoice(body: FuelInvoiceDraftBody): Promise<FuelInvoiceDetail> {
  const res = await apiFetch("/fuel-supplier-invoices", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function updateFuelInvoice(id: string, body: FuelInvoiceDraftBody): Promise<FuelInvoiceDetail> {
  const res = await apiFetch(`/fuel-supplier-invoices/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function fetchEligibleFuelTickets(
  id: string,
  params: { truck_id?: string; folio?: string; inicio?: string; fin?: string },
): Promise<FuelInvoiceTicketRow[]> {
  const q = new URLSearchParams();
  if (params.truck_id) q.set("truck_id", params.truck_id);
  if (params.folio) q.set("folio", params.folio);
  if (params.inicio) q.set("inicio", params.inicio);
  if (params.fin) q.set("fin", params.fin);
  const qs = q.toString();
  const res = await apiFetch(`/fuel-supplier-invoices/${id}/eligible-tickets${qs ? `?${qs}` : ""}`);
  return readJson(res);
}

export async function setFuelInvoiceTickets(id: string, ticketIds: string[]): Promise<FuelInvoiceDetail> {
  const res = await apiFetch(`/fuel-supplier-invoices/${id}/tickets`, {
    method: "PUT",
    body: JSON.stringify({ ticket_ids: ticketIds }),
  });
  return readJson(res);
}

export async function conciliateFuelInvoice(id: string): Promise<FuelInvoiceDetail> {
  const res = await apiFetch(`/fuel-supplier-invoices/${id}/conciliar`, { method: "POST" });
  return readJson(res);
}

export async function downloadFuelInvoiceGastosPdf(id: string, folioGastos: string): Promise<void> {
  const res = await apiFetch(`/fuel-supplier-invoices/${id}/gastos.pdf`);
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(typeof j.error === "string" ? j.error : "No se pudo descargar el archivo");
  }
  const blob = await res.blob();
  const filename =
    parseContentDispositionFilename(res.headers.get("Content-Disposition")) ||
    `factura-ticket-gastos-${folioGastos}.pdf`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type FuelSyncResult = {
  tenant_id: string;
  tenant_nombre: string;
  inicio: string;
  fin: string;
  status: "ok" | "error" | "skipped";
  import?: FuelImportResult;
  unidades_con_tickets?: number;
  error?: string;
};

export async function syncFuelTickets(params?: { inicio?: string; fin?: string }): Promise<FuelSyncResult> {
  const res = await apiFetch("/fuel-tickets/sync", {
    method: "POST",
    body: JSON.stringify(params ?? {}),
  });
  const data = await readJson<FuelSyncResult>(res);
  if (!res.ok) {
    throw new Error(data.error || "No se pudo sincronizar con el proveedor");
  }
  return data;
}

export async function importFuelTickets(file: File): Promise<FuelImportResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch("/fuel-tickets/import", { method: "POST", body: form });
  return readJson<FuelImportResult>(res);
}

export async function previewFuelImport(file: File): Promise<FuelImportPreviewResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await apiFetch("/fuel-tickets/import/preview", { method: "POST", body: form });
  return readJson<FuelImportPreviewResult>(res);
}

export async function fetchFuelProration(
  inicio: string,
  fin: string,
  estado: "pendiente" | "confirmado" = "pendiente",
  truckId?: string,
): Promise<FuelProrationReport> {
  const q = new URLSearchParams({ inicio, fin, estado });
  if (truckId) q.set("truck_id", truckId);
  const res = await apiFetch(`/reports/fuel/proration?${q}`);
  return readJson<FuelProrationReport>(res);
}

export async function autoProrateFuel(inicio: string, fin: string): Promise<FuelProrationReport> {
  const res = await apiFetch("/fuel-proration/auto", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ inicio, fin }),
  });
  return readJson<FuelProrationReport>(res);
}

export async function saveFuelTicketProrationAssignments(
  ticketId: string,
  inicio: string,
  fin: string,
  tripIds: string[],
): Promise<FuelProrationUnitReport> {
  const res = await apiFetch(`/fuel-tickets/${ticketId}/proration-assignments`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trip_ids: tripIds, inicio, fin }),
  });
  return readJson(res);
}

export async function confirmFuelTicketProration(ticketId: string): Promise<void> {
  const res = await apiFetch(`/fuel-tickets/${ticketId}/confirm-proration`, { method: "POST" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? "No se pudo confirmar el prorrateo");
  }
}

export async function reopenFuelTicketProration(ticketId: string): Promise<void> {
  const res = await apiFetch(`/fuel-tickets/${ticketId}/reopen-proration`, { method: "POST" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? "No se pudo reabrir el prorrateo");
  }
}

export async function deleteConfirmedFuelTicketProration(ticketId: string): Promise<void> {
  const res = await apiFetch(`/fuel-tickets/${ticketId}/confirmed-proration`, { method: "DELETE" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? "No se pudo revertir el prorrateo");
  }
}

export async function saveFuelProrationAssignments(
  truckId: string,
  inicio: string,
  fin: string,
  assignments: FuelProrationAssignmentInput[],
): Promise<FuelProrationUnitReport> {
  const res = await apiFetch("/fuel-proration-assignments", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ truck_id: truckId, inicio, fin, assignments }),
  });
  return readJson(res);
}

export async function fetchFuelSummary(
  inicio: string,
  fin: string,
): Promise<{ inicio: string; fin: string; unidades: FuelSummaryRow[] }> {
  const q = new URLSearchParams({ inicio, fin });
  const res = await apiFetch(`/reports/fuel/summary?${q}`);
  return readJson(res);
}

export async function fetchMaintenanceReports(
  desde: string,
  hasta: string,
): Promise<MaintenanceReportsSummary> {
  const q = new URLSearchParams({ desde, hasta });
  const res = await apiFetch(`/reports/maintenance?${q}`);
  return readJson<MaintenanceReportsSummary>(res);
}

export async function fetchReportsOverview(
  desde: string,
  hasta: string,
  criterioFecha: "salida" | "llegada" = "salida",
): Promise<ReportsOverview> {
  const q = new URLSearchParams({ desde, hasta, criterio_fecha: criterioFecha });
  const res = await apiFetch(`/reports/overview?${q}`);
  return readJson<ReportsOverview>(res);
}

function parseContentDispositionFilename(header: string | null): string | undefined {
  if (!header) return undefined;
  const m = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(header);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1].replace(/"/g, ""));
  } catch {
    return m[1].replace(/"/g, "");
  }
}

export type AuthenticatedBlob = {
  blobUrl: string;
  filename: string;
};

const BLOB_URL_TTL_MS = 60_000;

export async function fetchAuthenticatedBlob(fileUrlPath: string): Promise<AuthenticatedBlob> {
  const path = fileUrlPath.startsWith("/") ? fileUrlPath : `/${fileUrlPath}`;
  const res = await apiFetch(path);
  if (!res.ok) throw new Error("No se pudo abrir el archivo");
  const blob = await res.blob();
  const filename = parseContentDispositionFilename(res.headers.get("Content-Disposition")) || "documento";
  return { blobUrl: URL.createObjectURL(blob), filename };
}

/** Abre la pestaña en el mismo turno del clic. `false` significa que el navegador la bloqueó. */
export function openBlobInNewTab(blobUrl: string): boolean {
  const popup = window.open(blobUrl, "_blank");
  if (!popup) return false;
  popup.opener = null;
  return true;
}

export function releaseBlobUrlLater(blobUrl: string): void {
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), BLOB_URL_TTL_MS);
}

/**
 * Descarga el archivo y abre una pestaña. Si el navegador la bloquea, devuelve el blob
 * para reintentar con otro clic. Quien recibe el blob es dueño de revocar la URL.
 */
export async function openAuthenticatedFile(fileUrlPath: string): Promise<AuthenticatedBlob | null> {
  const file = await fetchAuthenticatedBlob(fileUrlPath);
  if (openBlobInNewTab(file.blobUrl)) {
    releaseBlobUrlLater(file.blobUrl);
    return null;
  }
  return file;
}

async function downloadCartaPorteFile(
  path: string,
  fallbackError: string,
  fallbackName: string,
  suggestedName?: string,
): Promise<void> {
  const res = await apiFetch(path);
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(typeof j.error === "string" ? j.error : fallbackError);
  }
  const blob = await res.blob();
  const filename =
    parseContentDispositionFilename(res.headers.get("Content-Disposition")) ||
    suggestedName ||
    fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadCartaPorteXml(tripId: string, suggestedName?: string): Promise<void> {
  await downloadCartaPorteFile(
    `/trips/${tripId}/carta-porte/xml`,
    "No se pudo descargar el XML",
    `carta-porte-${tripId}.xml`,
    suggestedName,
  );
}

export async function downloadCartaPortePdf(tripId: string, suggestedName?: string): Promise<void> {
  await downloadCartaPorteFile(
    `/trips/${tripId}/carta-porte/pdf`,
    "No se pudo descargar el PDF",
    `carta-porte-${tripId}.pdf`,
    suggestedName,
  );
}

export async function downloadCartaPorteXmlById(
  tripId: string,
  cartaId: string,
  suggestedName?: string,
): Promise<void> {
  await downloadCartaPorteFile(
    `/trips/${tripId}/cartas-porte/${cartaId}/xml`,
    "No se pudo descargar el XML",
    `carta-porte-${cartaId}.xml`,
    suggestedName,
  );
}

export async function downloadCartaPortePdfById(
  tripId: string,
  cartaId: string,
  suggestedName?: string,
): Promise<void> {
  await downloadCartaPorteFile(
    `/trips/${tripId}/cartas-porte/${cartaId}/pdf`,
    "No se pudo descargar el PDF",
    `carta-porte-${cartaId}.pdf`,
    suggestedName,
  );
}

export async function fetchRoutes(opts?: { client_id?: string; all?: boolean }): Promise<
  import("@/types/tlo").RouteCatalog[]
> {
  const q = new URLSearchParams();
  if (opts?.client_id) q.set("client_id", opts.client_id);
  if (opts?.all) q.set("all", "1");
  const suffix = q.toString() ? `?${q}` : "";
  const res = await apiFetch(`/routes${suffix}`);
  const rows = await readJson<Record<string, unknown>[]>(res);
  return rows.map(normalizeRoute);
}

export async function createRouteApi(body: {
  nombre: string;
  client_id?: string | null;
  tipo_viaje?: "local" | "foraneo" | null;
  paradas: { etiqueta: string; client_ubicacion_id?: string | null }[];
}): Promise<import("@/types/tlo").RouteCatalog> {
  const res = await apiFetch("/routes", { method: "POST", body: JSON.stringify(body) });
  const j = await readJson<Record<string, unknown>>(res);
  return normalizeRoute(j);
}

export async function updateRouteApi(
  id: string,
  body: Partial<{
    nombre: string;
    client_id: string | null;
    tipo_viaje: "local" | "foraneo" | null;
    estatus: "activo" | "inactivo";
    paradas: { etiqueta: string; client_ubicacion_id?: string | null }[];
  }>,
): Promise<import("@/types/tlo").RouteCatalog> {
  const res = await apiFetch(`/routes/${id}`, { method: "PATCH", body: JSON.stringify(body) });
  const j = await readJson<Record<string, unknown>>(res);
  return normalizeRoute(j);
}

export async function deleteRouteApi(id: string): Promise<void> {
  const res = await apiFetch(`/routes/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 204) return;
  await readJson(res);
}

export async function putTripUbicaciones(
  tripId: string,
  cartaId: string,
  ubicaciones: Array<Record<string, unknown> & { orden: number }>,
): Promise<TripUbicacion[]> {
  const res = await apiFetch(`/trips/${tripId}/cartas-porte/${cartaId}/ubicaciones`, {
    method: "PUT",
    body: JSON.stringify({ ubicaciones }),
  });
  const rows = await readJson<Record<string, unknown>[]>(res);
  return rows.map(normalizeTripUbicacion);
}

function normalizeSatClaveProducto(raw: Record<string, unknown>): SatClaveProducto {
  const mp = String(raw.material_peligroso ?? "0");
  const material_peligroso =
    mp === "1" || mp === "0,1" ? mp : "0";
  return {
    clave: String(raw.clave ?? ""),
    descripcion: String(raw.descripcion ?? ""),
    material_peligroso,
  };
}

export async function searchSatClavesProducto(q: string, limit = 20): Promise<SatClaveProducto[]> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  const res = await apiFetch(`/sat/claves-productos?${params}`);
  const j = await readJson<{ items: Record<string, unknown>[] }>(res);
  return (j.items ?? []).map(normalizeSatClaveProducto);
}

export async function lookupSatClaveProducto(clave: string): Promise<SatClaveProducto | null> {
  const normalized = clave.trim();
  if (!/^\d{8}$/.test(normalized)) return null;
  const res = await apiFetch(`/sat/claves-productos/${normalized}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    await readJson(res);
    return null;
  }
  const j = await readJson<Record<string, unknown>>(res);
  return normalizeSatClaveProducto(j);
}

function normalizeSatMunicipio(raw: Record<string, unknown>): SatMunicipio {
  return {
    clave: String(raw.clave ?? ""),
    estado: String(raw.estado ?? ""),
    descripcion: String(raw.descripcion ?? ""),
  };
}

function normalizeSatLocalidad(raw: Record<string, unknown>): SatLocalidad {
  return {
    clave: String(raw.clave ?? ""),
    estado: String(raw.estado ?? ""),
    descripcion: String(raw.descripcion ?? ""),
  };
}

function normalizeSatColonia(raw: Record<string, unknown>): SatColonia {
  return {
    clave: String(raw.clave ?? ""),
    codigo_postal: String(raw.codigo_postal ?? ""),
    nombre: String(raw.nombre ?? ""),
  };
}

export async function searchSatMunicipios(
  q: string,
  estado: string,
  limit = 20,
): Promise<SatMunicipio[]> {
  const params = new URLSearchParams({ q, estado, limit: String(limit) });
  const res = await apiFetch(`/sat/municipios?${params}`);
  const j = await readJson<{ items: Record<string, unknown>[] }>(res);
  return (j.items ?? []).map(normalizeSatMunicipio);
}

export async function lookupSatMunicipio(
  estado: string,
  clave: string,
): Promise<SatMunicipio | null> {
  const estadoNorm = estado.trim().toUpperCase();
  const claveNorm = clave.trim();
  if (!estadoNorm || !claveNorm) return null;
  const res = await apiFetch(`/sat/municipios/${encodeURIComponent(estadoNorm)}/${encodeURIComponent(claveNorm)}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    await readJson(res);
    return null;
  }
  return normalizeSatMunicipio(await readJson<Record<string, unknown>>(res));
}

export async function searchSatLocalidades(
  q: string,
  estado: string,
  limit = 20,
): Promise<SatLocalidad[]> {
  const params = new URLSearchParams({ q, estado, limit: String(limit) });
  const res = await apiFetch(`/sat/localidades?${params}`);
  const j = await readJson<{ items: Record<string, unknown>[] }>(res);
  return (j.items ?? []).map(normalizeSatLocalidad);
}

export async function lookupSatLocalidad(
  estado: string,
  clave: string,
): Promise<SatLocalidad | null> {
  const estadoNorm = estado.trim().toUpperCase();
  const claveNorm = clave.trim();
  if (!estadoNorm || !claveNorm) return null;
  const res = await apiFetch(`/sat/localidades/${encodeURIComponent(estadoNorm)}/${encodeURIComponent(claveNorm)}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    await readJson(res);
    return null;
  }
  return normalizeSatLocalidad(await readJson<Record<string, unknown>>(res));
}

export async function searchSatColonias(q: string, cp: string, limit = 20): Promise<SatColonia[]> {
  const params = new URLSearchParams({ q, cp, limit: String(limit) });
  const res = await apiFetch(`/sat/colonias?${params}`);
  const j = await readJson<{ items: Record<string, unknown>[] }>(res);
  return (j.items ?? []).map(normalizeSatColonia);
}

export async function lookupDomicilioPorCp(cp: string): Promise<DomicilioPorCp | null> {
  const cpNorm = cp.trim();
  if (!/^\d{5}$/.test(cpNorm)) return null;
  const res = await apiFetch(`/sat/codigos-postales/${cpNorm}`);
  if (res.status === 404) return null;
  return readJson<DomicilioPorCp>(res);
}

export async function lookupSatColonia(cp: string, clave: string): Promise<SatColonia | null> {
  const cpNorm = cp.trim();
  const claveNorm = clave.trim();
  if (!/^\d{5}$/.test(cpNorm) || !claveNorm) return null;
  const res = await apiFetch(`/sat/colonias/${cpNorm}/${encodeURIComponent(claveNorm)}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    await readJson(res);
    return null;
  }
  return normalizeSatColonia(await readJson<Record<string, unknown>>(res));
}

function normalizeSatEstado(raw: Record<string, unknown>): SatEstado {
  const municipio_clave = raw.municipio_clave != null ? String(raw.municipio_clave) : undefined;
  const municipio = raw.municipio != null ? String(raw.municipio) : undefined;
  return {
    clave: String(raw.clave ?? ""),
    descripcion: String(raw.descripcion ?? ""),
    ...(municipio_clave ? { municipio_clave } : {}),
    ...(municipio ? { municipio } : {}),
  };
}

export async function searchSatEstados(q: string, limit = 20): Promise<SatEstado[]> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  const res = await apiFetch(`/sat/estados?${params}`);
  const j = await readJson<{ items: Record<string, unknown>[] }>(res);
  return (j.items ?? []).map(normalizeSatEstado);
}

export async function lookupSatEstado(
  clave: string,
  municipioClave?: string,
): Promise<SatEstado | null> {
  const claveNorm = clave.trim().toUpperCase();
  if (!claveNorm) return null;
  const params = municipioClave?.trim()
    ? `?municipio_clave=${encodeURIComponent(municipioClave.trim())}`
    : "";
  const res = await apiFetch(`/sat/estados/${encodeURIComponent(claveNorm)}${params}`);
  if (res.status === 404) return null;
  if (!res.ok) {
    await readJson(res);
    return null;
  }
  return normalizeSatEstado(await readJson<Record<string, unknown>>(res));
}

/* —— Cuenta por operador —— */

export async function fetchDriverAccount(driverId: string): Promise<DriverAccountSummary> {
  const res = await apiFetch(`/drivers/${driverId}/account`);
  return readJson<DriverAccountSummary>(res);
}

export async function createDriverAccountItem(
  driverId: string,
  data: {
    tipo: AccountItemType;
    concepto: string;
    monto_original: number;
    cuota_liquidacion: number;
    fecha: string;
    descuento_activo?: boolean;
  },
): Promise<DriverAccountItem> {
  const res = await apiFetch(`/drivers/${driverId}/account/items`, {
    method: "POST",
    body: JSON.stringify(data),
  });
  return readJson<DriverAccountItem>(res);
}

export async function patchDriverAccountItem(
  driverId: string,
  itemId: string,
  data: {
    descuento_activo?: boolean;
    monto_original?: number;
    cuota_liquidacion?: number;
  },
): Promise<DriverAccountItem> {
  const res = await apiFetch(`/drivers/${driverId}/account/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
  return readJson<DriverAccountItem>(res);
}

export async function createDriverAccountPayment(
  driverId: string,
  itemId: string,
  data: { monto: number; fecha: string; nota?: string },
): Promise<{ id: string; monto: number; saldo_despues: number }> {
  const res = await apiFetch(`/drivers/${driverId}/account/items/${itemId}/payments`, {
    method: "POST",
    body: JSON.stringify(data),
  });
  return readJson(res);
}

export async function cancelDriverAccountItem(
  driverId: string,
  itemId: string,
): Promise<{ id: string; estatus: string }> {
  const res = await apiFetch(`/drivers/${driverId}/account/items/${itemId}/cancel`, {
    method: "POST",
  });
  return readJson(res);
}

/* —— CXC / CXP —— */

function normalizeMaintenanceRecord(raw: Record<string, unknown>): import("@/types/tlo").MaintenanceRecordRow {
  return {
    id: String(raw.id),
    truck_id: String(raw.truck_id),
    tipo: raw.tipo as import("@/types/tlo").MaintenanceType,
    km_odometro: Number(raw.km_odometro) || 0,
    fecha: String(raw.fecha ?? "").slice(0, 10),
    costo: Number(raw.costo) || 0,
    descripcion: String(raw.descripcion ?? ""),
    num_factura: raw.num_factura != null && String(raw.num_factura).trim()
      ? String(raw.num_factura)
      : undefined,
    conceptos: Array.isArray(raw.conceptos)
      ? (raw.conceptos as Record<string, unknown>[]).map((c) => ({
          descripcion: String(c.descripcion ?? ""),
          precio: Number(c.precio ?? 0),
        }))
      : [],
    taller: raw.taller != null ? String(raw.taller) : undefined,
    supplier_id: raw.supplier_id != null ? String(raw.supplier_id) : undefined,
    category_id: raw.category_id != null ? String(raw.category_id) : undefined,
    factura_url: raw.factura_url != null ? String(raw.factura_url) : undefined,
    factura_nombre: raw.factura_nombre != null ? String(raw.factura_nombre) : undefined,
    factura_mime: raw.factura_mime != null ? String(raw.factura_mime) : undefined,
  };
}

export async function fetchMaintenanceRecords(
  truckId?: string,
): Promise<import("@/types/tlo").MaintenanceRecordRow[]> {
  const qs = truckId ? `?truck_id=${encodeURIComponent(truckId)}` : "";
  const res = await apiFetch(`/maintenance/records${qs}`);
  const data = await readJson<unknown[]>(res);
  return data.map((r) => normalizeMaintenanceRecord(r as Record<string, unknown>));
}

type MaintenanceRecordPayload = {
  truck_id: string;
  tipo: import("@/types/tlo").MaintenanceType;
  km_odometro: number;
  fecha: string;
  num_factura?: string | null;
  conceptos: { descripcion: string; precio: number }[];
  taller?: string;
  supplier_id?: string | null;
  category_id?: string | null;
};

export async function createMaintenanceRecordApi(
  body: MaintenanceRecordPayload,
): Promise<import("@/types/tlo").MaintenanceRecordRow> {
  const res = await apiFetch("/maintenance/records", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return normalizeMaintenanceRecord(await readJson(res));
}

export async function updateMaintenanceRecordApi(
  id: string,
  body: MaintenanceRecordPayload,
): Promise<import("@/types/tlo").MaintenanceRecordRow> {
  const res = await apiFetch(`/maintenance/records/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return normalizeMaintenanceRecord(await readJson(res));
}

export async function uploadMaintenanceInvoice(
  recordId: string,
  file: File,
): Promise<import("@/types/tlo").MaintenanceRecordRow> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await apiFetch(`/maintenance/records/${recordId}/factura`, {
    method: "POST",
    body: fd,
  });
  return normalizeMaintenanceRecord(await readJson(res));
}

export async function deleteMaintenanceInvoice(
  recordId: string,
): Promise<import("@/types/tlo").MaintenanceRecordRow> {
  const res = await apiFetch(`/maintenance/records/${recordId}/factura`, { method: "DELETE" });
  return normalizeMaintenanceRecord(await readJson(res));
}

function normalizeMaintenanceCategory(
  raw: Record<string, unknown>,
): import("@/types/tlo").MaintenanceCategory {
  return {
    id: String(raw.id),
    nombre: String(raw.nombre ?? ""),
    descripcion: raw.descripcion != null ? String(raw.descripcion) : undefined,
    estatus: raw.estatus === "inactivo" ? "inactivo" : "activo",
  };
}

export async function fetchMaintenanceCategories(): Promise<
  import("@/types/tlo").MaintenanceCategory[]
> {
  const res = await apiFetch("/maintenance/categories");
  const data = await readJson<unknown[]>(res);
  return data.map((r) => normalizeMaintenanceCategory(r as Record<string, unknown>));
}

export async function upsertMaintenanceCategoryApi(
  body: Partial<import("@/types/tlo").MaintenanceCategory> & { nombre: string },
): Promise<import("@/types/tlo").MaintenanceCategory> {
  const payload = {
    nombre: body.nombre,
    descripcion: body.descripcion || null,
    estatus: body.estatus ?? "activo",
  };
  if (body.id) {
    const res = await apiFetch(`/maintenance/categories/${body.id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return normalizeMaintenanceCategory(await readJson(res));
  }
  const res = await apiFetch("/maintenance/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeMaintenanceCategory(await readJson(res));
}

export async function deleteMaintenanceCategoryApi(id: string): Promise<void> {
  await apiFetch(`/maintenance/categories/${id}`, { method: "DELETE" });
}

export async function fetchSuppliers(): Promise<import("@/types/tlo").Supplier[]> {
  const res = await apiFetch("/suppliers");
  const data = await readJson<unknown[]>(res);
  return data.map((r) => normalizeSupplier(r as Record<string, unknown>));
}

export async function upsertSupplierApi(
  body: Partial<import("@/types/tlo").Supplier> & { razon_social: string },
): Promise<import("@/types/tlo").Supplier> {
  const payload = {
    razon_social: body.razon_social,
    rfc: body.rfc || null,
    contacto: body.contacto || null,
    telefono: body.telefono || null,
    email: body.email || null,
    dias_credito: body.dias_credito ?? null,
    estatus: body.estatus ?? "activo",
    observaciones: body.observaciones || null,
  };
  if (body.id) {
    const res = await apiFetch(`/suppliers/${body.id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return normalizeSupplier(await readJson(res));
  }
  const res = await apiFetch("/suppliers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeSupplier(await readJson(res));
}

export async function deleteSupplierApi(id: string): Promise<void> {
  await apiFetch(`/suppliers/${id}`, { method: "DELETE" });
}

export async function fetchAutoSupplierReview(): Promise<import("@/types/tlo").AutoSupplierReview[]> {
  const res = await apiFetch("/suppliers/auto-review");
  return readJson(res);
}

export async function detachAutoSupplierFuelApi(
  id: string,
): Promise<{ inactivated: boolean; tickets: number; documentos: number }> {
  const res = await apiFetch(`/suppliers/${id}/detach-fuel`, { method: "POST" });
  return readJson(res);
}

export async function mergeAutoSupplierApi(
  id: string,
  targetId: string,
): Promise<{ razon_social: string }> {
  const res = await apiFetch(`/suppliers/${id}/merge`, {
    method: "POST",
    body: JSON.stringify({ target_id: targetId }),
  });
  return readJson(res);
}

export async function fetchAccountDocuments(params: {
  tipo?: "cxc" | "cxp";
  estatus?: string;
  bucket?: string;
  q?: string;
  desde?: string;
  hasta?: string;
} = {}): Promise<import("@/types/tlo").AccountDocument[]> {
  const qs = new URLSearchParams();
  if (params.tipo) qs.set("tipo", params.tipo);
  if (params.estatus) qs.set("estatus", params.estatus);
  if (params.bucket) qs.set("bucket", params.bucket);
  if (params.q) qs.set("q", params.q);
  if (params.desde) qs.set("desde", params.desde);
  if (params.hasta) qs.set("hasta", params.hasta);
  const res = await apiFetch(`/account-documents?${qs.toString()}`);
  const data = await readJson<unknown[]>(res);
  return data.map((r) => normalizeAccountDocument(r as Record<string, unknown>));
}

export async function fetchAccountClassifications(): Promise<AccountClassVariable[]> {
  const res = await apiFetch("/account-classifications");
  const data = await readJson<unknown[]>(res);
  return data
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
    .map((row) => normalizeClassVariable(row));
}

export async function createAccountClassVariable(nombre: string): Promise<AccountClassVariable> {
  const res = await apiFetch("/account-classifications/variables", {
    method: "POST",
    body: JSON.stringify({ nombre }),
  });
  return normalizeClassVariable(await readJson(res));
}

export async function patchAccountClassVariable(
  id: string,
  body: { nombre?: string; estatus?: AccountClassEstatus },
): Promise<AccountClassVariable> {
  const res = await apiFetch(`/account-classifications/variables/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return normalizeClassVariable(await readJson(res));
}

export async function deleteAccountClassVariable(id: string): Promise<void> {
  const res = await apiFetch(`/account-classifications/variables/${id}`, { method: "DELETE" });
  await readJson(res);
}

export async function createAccountClassValue(
  variableId: string,
  body: { nombre: string; descripcion?: string | null },
): Promise<AccountClassValue> {
  const res = await apiFetch(`/account-classifications/variables/${variableId}/values`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return normalizeClassValue(await readJson(res));
}

export async function patchAccountClassValue(
  id: string,
  body: { nombre?: string; descripcion?: string | null; estatus?: AccountClassEstatus },
): Promise<AccountClassValue> {
  const res = await apiFetch(`/account-classifications/values/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return normalizeClassValue(await readJson(res));
}

export async function deleteAccountClassValue(id: string): Promise<void> {
  const res = await apiFetch(`/account-classifications/values/${id}`, { method: "DELETE" });
  await readJson(res);
}

export async function fetchCobranzaReport(tipo: "cxc" | "cxp"): Promise<Record<string, unknown>[]> {
  const res = await apiFetch(`/account-documents/cobranza-report?tipo=${tipo}`);
  const data = await readJson<unknown[]>(res);
  return data.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
}

export async function fetchAccountAging(
  tipo: "cxc" | "cxp",
): Promise<import("@/types/tlo").AgingSummary> {
  const res = await apiFetch(`/account-documents/aging?tipo=${tipo}`);
  const raw = await readJson<Record<string, unknown>>(res);
  const totalsRaw = (raw.totals ?? {}) as Record<string, { count?: number; saldo?: number }>;
  const statementRaw = (raw.statement ?? {}) as {
    pendiente?: number;
    vencido?: number;
    pagadas?: number;
  };
  return {
    tipo: raw.tipo === "cxp" ? "cxp" : "cxc",
    statement: {
      pendiente: Number(statementRaw.pendiente ?? 0),
      vencido: Number(statementRaw.vencido ?? 0),
      pagadas: Number(statementRaw.pagadas ?? 0),
    },
    totals: {
      corriente: {
        count: Number(totalsRaw.corriente?.count ?? 0),
        saldo: Number(totalsRaw.corriente?.saldo ?? 0),
      },
      "1-30": {
        count: Number(totalsRaw["1-30"]?.count ?? 0),
        saldo: Number(totalsRaw["1-30"]?.saldo ?? 0),
      },
      "31-60": {
        count: Number(totalsRaw["31-60"]?.count ?? 0),
        saldo: Number(totalsRaw["31-60"]?.saldo ?? 0),
      },
      "90+": {
        count: Number(totalsRaw["90+"]?.count ?? 0),
        saldo: Number(totalsRaw["90+"]?.saldo ?? 0),
      },
    },
    documents: Array.isArray(raw.documents)
      ? raw.documents.map((d) => normalizeAccountDocument(d as Record<string, unknown>))
      : [],
  };
}

export async function fetchAccountDocument(
  id: string,
): Promise<import("@/types/tlo").AccountDocument> {
  const res = await apiFetch(`/account-documents/${id}`);
  return normalizeAccountDocument(await readJson(res));
}

export async function createAccountDocumentApi(
  body: Record<string, unknown>,
): Promise<import("@/types/tlo").AccountDocument> {
  const res = await apiFetch("/account-documents", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return normalizeAccountDocument(await readJson(res));
}

export async function patchAccountDocumentApi(
  id: string,
  body: Record<string, unknown>,
): Promise<import("@/types/tlo").AccountDocument> {
  const res = await apiFetch(`/account-documents/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return normalizeAccountDocument(await readJson(res));
}

export async function addAccountPaymentApi(
  id: string,
  body: { monto: number; fecha: string; nota?: string; sin_timbrar?: boolean },
): Promise<import("@/types/tlo").AccountDocument> {
  const res = await apiFetch(`/account-documents/${id}/payments`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return normalizeAccountDocument(await readJson(res));
}

export async function cancelAccountDocumentApi(
  id: string,
): Promise<import("@/types/tlo").AccountDocument> {
  const res = await apiFetch(`/account-documents/${id}/cancel`, { method: "POST" });
  return normalizeAccountDocument(await readJson(res));
}

export async function assignFechaCobranzaApi(body: {
  ids: string[];
  fecha_ingreso_cobranza: string;
}): Promise<{ updated: number }> {
  const res = await apiFetch("/account-documents/cobranza", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readJson(res);
}

export async function backfillAccountDocumentsApi(): Promise<{ cxc: number; cxp: number }> {
  const res = await apiFetch("/account-documents/backfill", { method: "POST" });
  return readJson(res);
}

export interface PaymentComplementDto {
  id: string;
  estatus: "timbrado" | "error";
  uuid?: string;
  serie?: string;
  folio?: string;
  monto?: number;
  error_mensaje?: string;
}

export interface PaymentComplementResult {
  status: number;
  dto: PaymentComplementDto;
}

export interface PaymentComplementBatchFailure {
  document_id: string;
  complemento_id?: string;
  error: string;
}

export interface PaymentComplementBatchResult {
  timbrados: PaymentComplementDto[];
  fallidos: PaymentComplementBatchFailure[];
}

export interface PaymentComplementCreateBody {
  client_id: string;
  fecha_pago: string;
  forma_pago_p: string;
  moneda_p: string;
  tipo_cambio_p: number;
  num_operacion?: string;
  comentarios?: string;
  email?: string;
  email_mensaje?: string;
  documentos: { document_id: string; monto: number }[];
}

export interface PaymentComplementFromPaymentsBody {
  client_id: string;
  fecha_pago: string;
  forma_pago_p: string;
  moneda_p: string;
  tipo_cambio_p: number;
  num_operacion?: string;
  comentarios?: string;
  email?: string;
  email_mensaje?: string;
  payment_ids: string[];
}

function paymentComplementErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const flat = error as { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> };
    const form = flat.formErrors?.filter(Boolean) ?? [];
    if (form.length) return form.join("; ");
    for (const msgs of Object.values(flat.fieldErrors ?? {})) {
      if (msgs?.length) return msgs.join("; ");
    }
  }
  return fallback;
}

async function readPaymentComplementResult(res: Response): Promise<PaymentComplementResult> {
  if (res.status === 201 || res.status === 422) {
    const dto = (await res.json()) as PaymentComplementDto;
    return { status: res.status, dto };
  }
  const j = (await res.json().catch(() => ({}))) as { error?: unknown };
  throw new Error(paymentComplementErrorMessage(j.error, "No se pudo timbrar el complemento"));
}

export async function createPaymentComplementApi(
  body: PaymentComplementCreateBody,
): Promise<PaymentComplementResult> {
  const res = await apiFetch("/account-documents/payment-complements", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readPaymentComplementResult(res);
}

export async function createPaymentComplementsEachApi(
  body: PaymentComplementCreateBody,
): Promise<PaymentComplementBatchResult> {
  const res = await apiFetch("/account-documents/payment-complements/each", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (res.status === 200) return (await res.json()) as PaymentComplementBatchResult;
  const j = (await res.json().catch(() => ({}))) as { error?: unknown };
  throw new Error(paymentComplementErrorMessage(j.error, "No se pudieron timbrar los complementos"));
}

export async function createComplementFromPaymentsApi(
  body: PaymentComplementFromPaymentsBody,
): Promise<PaymentComplementResult> {
  const res = await apiFetch("/account-documents/payment-complements/from-payments", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return readPaymentComplementResult(res);
}

export async function retryPaymentComplementApi(id: string): Promise<PaymentComplementResult> {
  const res = await apiFetch(`/payment-complements/${id}/retry`, { method: "POST" });
  return readPaymentComplementResult(res);
}

export async function discardPaymentComplementApi(id: string): Promise<void> {
  const res = await apiFetch(`/payment-complements/${id}/discard`, { method: "POST" });
  if (res.status === 204 || res.ok) return;
  const j = (await res.json().catch(() => ({}))) as { error?: unknown };
  throw new Error(paymentComplementErrorMessage(j.error, "No se pudo descartar el complemento"));
}

export async function cancelPaymentComplementApi(
  id: string,
  body: { motivo: string; folio_sustitucion?: string },
): Promise<void> {
  const res = await apiFetch(`/payment-complements/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: unknown };
    throw new Error(paymentComplementErrorMessage(j.error, "No se pudo cancelar el complemento"));
  }
}

export async function downloadPaymentComplementFile(id: string, kind: "xml" | "pdf"): Promise<void> {
  const res = await apiFetch(`/payment-complements/${id}/${kind}`);
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(typeof j.error === "string" ? j.error : "No se pudo descargar el archivo");
  }
  const blob = await res.blob();
  const filename =
    parseContentDispositionFilename(res.headers.get("Content-Disposition")) ||
    `complemento-${id}.${kind}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

