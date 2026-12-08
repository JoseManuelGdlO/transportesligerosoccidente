import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/context/AuthContext";
import {
  COLUMNAS_DEFECTO,
  COLUMNAS_REPORTE,
  FILTRO_COLUMNAS_VACIO,
  SALDOS_ALCANCE_LABEL,
  buildAccountStatementPdf,
  coincideEstatusFactura,
  docsConSaldo,
  empresaLineasParaSaldos,
  enRangoFecha,
  entidadKey,
  fmtPdfDate,
  groupSaldos,
  filtrarPorClasificacion,
  filtrosClasificacionActivos,
  rowFromAccountDocument,
  statementWorkbook,
  sumaPagos,
  type FiltroColumnas,
  type PagoDetalle,
  type SaldosAlcance,
  type ColumnaClasificacion,
  type SaldosColumna,
  type SaldosEstatusFiltro,
  type SaldosOrden,
} from "@/lib/accountStatementPdf";
import { normalizeCobranzaRow, type CobranzaRow } from "@/lib/cobranzaReport";
import { downloadWorkbook } from "@/lib/exportXlsx";
import { isoDay } from "@/lib/format";
import { loadPdfLogoDataUrl } from "@/lib/settlementPdf";
import { ModalidadCobroSelect } from "@/components/tlo/ModalidadCobroSelect";
import { parseModalidadCobro } from "@/lib/modalidadCobro";
import { fetchAccountClassifications, fetchAccountDocuments, fetchCobranzaReport } from "@/lib/tloApi";
import type { AccountClassVariable, AccountDocument, AccountDocumentTipo } from "@/types/tlo";
import { toast } from "sonner";

interface AccountStatementPdfDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tipo: AccountDocumentTipo;
  listedDocs: AccountDocument[];
}

const ESTATUS_LABEL: Record<SaldosEstatusFiltro, string> = {
  todos: "Todos",
  abierta: "Abierta",
  al_dia: "Al día",
  vencida: "Vencida",
  pagada: "Pagada",
  cancelada: "Cancelada",
};

function rangoInvalido(desde: string, hasta: string): boolean {
  return Boolean(desde && hasta && desde > hasta);
}

function etiquetaRango(desde: string, hasta: string): string {
  if (desde && hasta) return `${fmtPdfDate(desde)} al ${fmtPdfDate(hasta)}`;
  if (desde) return `desde ${fmtPdfDate(desde)}`;
  if (hasta) return `hasta ${fmtPdfDate(hasta)}`;
  return "";
}

const RANGOS_FECHA: { id: string; label: string; desde: keyof FiltroColumnas; hasta: keyof FiltroColumnas }[] = [
  { id: "expedicion", label: "Expedición", desde: "expedicionDesde", hasta: "expedicionHasta" },
  { id: "recepcion", label: "Recepción", desde: "recepcionDesde", hasta: "recepcionHasta" },
  { id: "vencimiento", label: "Vencimiento", desde: "vencimientoDesde", hasta: "vencimientoHasta" },
  { id: "pago", label: "Pago", desde: "pagoDesde", hasta: "pagoHasta" },
];

const ESTADOS: { id: SaldosEstatusFiltro; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "abierta", label: "Abierta" },
  { id: "al_dia", label: "Al día" },
  { id: "vencida", label: "Vencida" },
  { id: "pagada", label: "Pagada" },
  { id: "cancelada", label: "Cancelada" },
];

const GRUPOS_COLUMNAS: { titulo: string; ids: SaldosColumna[] }[] = [
  { titulo: "Documento", ids: ["tipo", "folio", "expedicion", "recepcion", "vencimiento", "atraso", "estado"] },
  { titulo: "Importes", ids: ["neto", "pagos", "saldo", "saldoMn", "moneda"] },
  { titulo: "Pago", ids: ["fechaPago", "forma", "complemento", "uuid"] },
];

const COLUMNA_POR_ID = new Map(COLUMNAS_REPORTE.map((col) => [col.id, col]));

function Seccion({ titulo, hint, children }: { titulo: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold tracking-tight">{titulo}</h3>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function AccountStatementPdfDialog({
  open,
  onOpenChange,
  tipo,
  listedDocs,
}: AccountStatementPdfDialogProps) {
  const { tenant } = useAuth();
  const [alcance, setAlcance] = useState<SaldosAlcance>("activos");
  const [orden, setOrden] = useState<SaldosOrden>("folio");
  const [modalidadFilter, setModalidadFilter] = useState("todos");
  const [fechaCorte, setFechaCorte] = useState(() => isoDay(new Date()));
  const [columnas, setColumnas] = useState<SaldosColumna[]>(COLUMNAS_DEFECTO);
  const [filtro, setFiltro] = useState<FiltroColumnas>(FILTRO_COLUMNAS_VACIO);
  const [catalogo, setCatalogo] = useState<AccountClassVariable[]>([]);
  const [clases, setClases] = useState<ColumnaClasificacion[]>([]);
  const [remote, setRemote] = useState<AccountDocument[]>([]);
  const [pagos, setPagos] = useState<CobranzaRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingPagos, setLoadingPagos] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [fechasAbiertas, setFechasAbiertas] = useState(false);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [seenOpen, setSeenOpen] = useState(open);
  if (open !== seenOpen) {
    setSeenOpen(open);
    if (open) {
      setAlcance("activos");
      setOrden("folio");
      setModalidadFilter("todos");
      setFechaCorte(isoDay(new Date()));
      setColumnas(COLUMNAS_DEFECTO);
      setFiltro(FILTRO_COLUMNAS_VACIO);
      setFechasAbiertas(false);
      setRemote([]);
      setPagos([]);
      setLoading(true);
      setLoadingPagos(true);
    }
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadPdfLogoDataUrl("settlement").then((url) => {
      if (!cancelled) setLogoDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchAccountClassifications()
      .then((rows) => {
        if (cancelled) return;
        const activas = rows
          .filter((variable) => variable.estatus !== "inactivo")
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
        setCatalogo(rows);
        setClases((prev) =>
          activas.map((variable) => {
            const anterior = prev.find((col) => col.variableId === variable.id);
            const visible = anterior?.visible ?? false;
            return {
              variableId: variable.id,
              label: variable.nombre,
              visible,
              valorId: visible ? (anterior?.valorId ?? null) : null,
            };
          }),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setCatalogo([]);
          setClases([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || alcance === "pantalla") return;
    let cancelled = false;
    setLoading(true);
    void fetchAccountDocuments({ tipo })
      .then((list) => {
        if (!cancelled) setRemote(list);
      })
      .catch((e) => {
        if (!cancelled) {
          setRemote([]);
          toast.error(e instanceof Error ? e.message : "No se pudieron cargar los documentos");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, alcance, tipo]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingPagos(true);
    void fetchCobranzaReport(tipo)
      .then((list) => {
        if (!cancelled) setPagos(list.map(normalizeCobranzaRow));
      })
      .catch((e) => {
        if (!cancelled) {
          setPagos([]);
          toast.error(e instanceof Error ? e.message : "No se pudieron cargar los pagos");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPagos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tipo]);

  const ver = (id: SaldosColumna) => columnas.includes(id);
  const emisionMal = rangoInvalido(filtro.expedicionDesde, filtro.expedicionHasta);
  const recepcionMal = rangoInvalido(filtro.recepcionDesde, filtro.recepcionHasta);
  const vencimientoMal = rangoInvalido(filtro.vencimientoDesde, filtro.vencimientoHasta);
  const pagoMal = rangoInvalido(filtro.pagoDesde, filtro.pagoHasta);
  const filtroMal = emisionMal || recepcionMal || vencimientoMal || pagoMal;
  const source = alcance === "pantalla" ? listedDocs : remote;
  const pool = useMemo(() => {
    const sinSaldo = filtro.estado === "pagada" || filtro.estado === "cancelada";
    let docs = alcance === "activos" && !sinSaldo ? docsConSaldo(source) : source;
    if (tipo === "cxc" && modalidadFilter !== "todos") {
      docs = docs.filter((doc) => parseModalidadCobro(doc.modalidad_cobro) === modalidadFilter);
    }
    if (filtro.estado !== "todos") {
      docs = docs.filter((doc) => coincideEstatusFactura(doc, filtro.estado));
    }
    if (ver("folio") && filtro.folio.trim()) {
      const q = filtro.folio.trim().toLowerCase();
      docs = docs.filter((doc) => doc.folio.toLowerCase().includes(q));
    }
    docs = docs.filter((doc) => enRangoFecha(doc.fecha_emision, filtro.expedicionDesde, filtro.expedicionHasta));
    docs = docs.filter((doc) =>
      enRangoFecha(doc.fecha_ingreso_cobranza, filtro.recepcionDesde, filtro.recepcionHasta),
    );
    docs = docs.filter((doc) =>
      enRangoFecha(doc.fecha_vencimiento, filtro.vencimientoDesde, filtro.vencimientoHasta),
    );
    docs = filtrarPorClasificacion(docs, filtrosClasificacionActivos(clases));
    return docs;
  }, [alcance, source, tipo, modalidadFilter, columnas, filtro, clases]);

  const entities = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of pool) {
      const id = entidadKey(doc);
      if (!map.has(id)) map.set(id, doc.entidad_nombre.trim() || "Sin nombre");
    }
    return [...map.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  }, [pool]);

  const classKey = filtrosClasificacionActivos(clases)
    .map((item) => `${item.variableId}=${item.valorId}`)
    .join("|");
  const selectionKey = `${alcance}\0${filtro.estado}\0${filtro.expedicionDesde}\0${filtro.expedicionHasta}\0${filtro.recepcionDesde}\0${filtro.recepcionHasta}\0${filtro.vencimientoDesde}\0${filtro.vencimientoHasta}\0${classKey}\0${entities.map((e) => e.id).join("\0")}`;
  const [appliedKey, setAppliedKey] = useState(selectionKey);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  if (appliedKey !== selectionKey) {
    setAppliedKey(selectionKey);
    setSelected(new Set(entities.map((e) => e.id)));
  }

  const entidadEtiqueta = tipo === "cxc" ? "Cliente" : "Proveedor";
  const allChecked = entities.length > 0 && entities.every((e) => selected.has(e.id));
  const someChecked = entities.some((e) => selected.has(e.id));
  const rangoPago = Boolean(filtro.pagoDesde || filtro.pagoHasta);
  const pidePagos = rangoPago || ver("fechaPago") || ver("forma") || ver("complemento") || ver("uuid");
  const esperaPagos = pidePagos && loadingPagos;
  const filtraPagos =
    rangoPago ||
    (ver("forma") && Boolean(filtro.forma.trim())) ||
    (ver("complemento") && Boolean(filtro.complemento.trim())) ||
    (ver("uuid") && Boolean(filtro.uuid.trim()));

  const armar = () => {
    if (!fechaCorte) {
      toast.error("Indica la fecha de corte");
      return null;
    }
    if (filtroMal) {
      toast.error("La fecha inicial no puede ser posterior a la final");
      return null;
    }
    if (columnas.length === 0 && !clases.some((col) => col.visible)) {
      toast.error("Elige al menos una columna");
      return null;
    }
    if (selected.size === 0) {
      toast.error(`Selecciona al menos un ${entidadEtiqueta.toLowerCase()}`);
      return null;
    }
    const detallePorDoc = new Map<string, PagoDetalle[]>();
    const uuidPorDoc = new Map<string, string>();
    for (const pago of pagos) {
      if (pago.uuid_factura && !uuidPorDoc.has(pago.document_id)) uuidPorDoc.set(pago.document_id, pago.uuid_factura);
      const enFecha = enRangoFecha(pago.fecha_pago, filtro.pagoDesde, filtro.pagoHasta);
      const enForma = !ver("forma") || !filtro.forma.trim() || pago.forma_pago.toLowerCase().includes(filtro.forma.trim().toLowerCase());
      const enComplemento =
        !ver("complemento") ||
        !filtro.complemento.trim() ||
        pago.folio_complemento.toLowerCase().includes(filtro.complemento.trim().toLowerCase());
      const enUuid =
        !ver("uuid") ||
        !filtro.uuid.trim() ||
        pago.uuid_factura.toLowerCase().includes(filtro.uuid.trim().toLowerCase()) ||
        pago.uuid_complemento.toLowerCase().includes(filtro.uuid.trim().toLowerCase());
      if (!enFecha || !enForma || !enComplemento || !enUuid) continue;
      const list = detallePorDoc.get(pago.document_id) ?? [];
      list.push({
        fecha: pago.fecha_pago,
        monto: pago.monto,
        forma_pago: pago.forma_pago,
        folio_complemento: pago.folio_complemento,
        uuid_factura: pago.uuid_factura,
        uuid_complemento: pago.uuid_complemento,
      });
      detallePorDoc.set(pago.document_id, list);
    }
    const chosen = pool.filter((doc) => {
      if (!selected.has(entidadKey(doc))) return false;
      if (!filtraPagos) return true;
      if (ver("uuid") && filtro.uuid.trim() && (doc.uuid ?? "").toLowerCase().includes(filtro.uuid.trim().toLowerCase())) {
        return true;
      }
      return (detallePorDoc.get(doc.id) ?? []).length > 0;
    });
    if (chosen.length === 0) {
      toast.error("No hay documentos para ese criterio");
      return null;
    }
    const rows = chosen.map((doc) => {
      const base = rowFromAccountDocument(doc);
      const detalle = detallePorDoc.get(doc.id) ?? [];
      const restringePagos =
        rangoPago ||
        (ver("forma") && Boolean(filtro.forma.trim())) ||
        (ver("complemento") && Boolean(filtro.complemento.trim())) ||
        (ver("uuid") && Boolean(filtro.uuid.trim()) && detalle.length > 0);
      return {
        ...base,
        uuid_factura: base.uuid_factura || uuidPorDoc.get(doc.id) || "",
        abonos: restringePagos ? sumaPagos(detalle) : base.abonos,
        pagos_detalle: detalle,
      };
    });
    const { grupos, totales } = groupSaldos(rows, orden);
    const todos = entities.every((e) => selected.has(e.id));
    const notas: string[] = [];
    const emision = etiquetaRango(filtro.expedicionDesde, filtro.expedicionHasta);
    const recepcion = etiquetaRango(filtro.recepcionDesde, filtro.recepcionHasta);
    const vencimiento = etiquetaRango(filtro.vencimientoDesde, filtro.vencimientoHasta);
    const pagado = etiquetaRango(filtro.pagoDesde, filtro.pagoHasta);
    if (emision) notas.push(`Expedición: ${emision}`);
    if (recepcion) notas.push(`Recepción: ${recepcion}`);
    if (vencimiento) notas.push(`Vencimiento: ${vencimiento}`);
    if (pagado) notas.push(`Pago: ${pagado}`);
    if (filtro.estado !== "todos") notas.push(`Estado: ${ESTATUS_LABEL[filtro.estado]}`);
    for (const item of filtrosClasificacionActivos(clases)) {
      const variable = catalogo.find((row) => row.id === item.variableId);
      const valor = variable?.valores.find((row) => row.id === item.valorId);
      if (variable && valor) notas.push(`${variable.nombre}: ${valor.nombre}`);
    }
    const titulo = tipo === "cxc" ? "Saldos de Clientes" : "Saldos de Proveedores";
    const empresaLineas = empresaLineasParaSaldos(tenant?.pdf_config, tenant?.nombre ?? "");
    const clasificacion = clases
      .filter((col) => col.visible)
      .map((col) => ({ variableId: col.variableId, label: col.label }));
    return { grupos, totales, todos, notas, titulo, empresaLineas, clasificacion };
  };

  const generar = () => {
    const armado = armar();
    if (!armado) return;
    const pdf = buildAccountStatementPdf({
      titulo: armado.titulo,
      fechaCorte,
      alcanceLabel: SALDOS_ALCANCE_LABEL[alcance],
      entidadEtiqueta: tipo === "cxc" ? "CLIENTE" : "PROVEEDOR",
      seleccionLabel: armado.todos
        ? null
        : entities.filter((e) => selected.has(e.id)).map((e) => e.nombre).join(", "),
      empresaLineas: armado.empresaLineas,
      logoDataUrl,
      grupos: armado.grupos,
      totales: armado.totales,
      columnas,
      clasificacion: armado.clasificacion,
      notas: armado.notas,
    });
    const prefix = tipo === "cxc" ? "saldos-clientes" : "saldos-proveedores";
    pdf.save(`${prefix}-${fechaCorte}.pdf`);
    onOpenChange(false);
  };

  const exportar = () => {
    const armado = armar();
    if (!armado) return;
    const prefix = tipo === "cxc" ? "saldos-clientes" : "saldos-proveedores";
    setExporting(true);
    void downloadWorkbook(`${prefix}-${fechaCorte}.xlsx`, [
      statementWorkbook({
        titulo: armado.titulo,
        subtitle: [`Fecha de corte: ${fmtPdfDate(fechaCorte)}`, ...armado.notas].join(". "),
        grupos: armado.grupos,
        totales: armado.totales,
        fechaCorte,
        columnas,
        clasificacion: armado.clasificacion,
      }),
    ])
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : "No se pudo exportar el Excel");
      })
      .finally(() => setExporting(false));
  };

  const opcionesClasificacion = (variableId: string) => {
    const variable = catalogo.find((row) => row.id === variableId);
    if (!variable) return [];
    const inactivosAsignados = new Set<string>();
    for (const doc of source) {
      for (const row of doc.clasificaciones ?? []) {
        if (row.variable_id === variableId && row.valor_estatus === "inactivo") inactivosAsignados.add(row.valor_id);
      }
    }
    return variable.valores
      .filter((valor) => valor.estatus !== "inactivo" || inactivosAsignados.has(valor.id))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  };

  const listo = (alcance === "pantalla" || !loading) && !esperaPagos && !filtroMal && entities.length > 0;
  const rangosFechaActivos = RANGOS_FECHA.filter((rango) => filtro[rango.desde] || filtro[rango.hasta]).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="space-y-1 border-b px-6 py-4 pr-12">
          <DialogTitle>Estado de saldos</DialogTitle>
          <DialogDescription>El PDF y el Excel salen con las columnas y los filtros de esta pantalla.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-2 lg:overflow-hidden">
          <div className="space-y-6 border-b p-6 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            <Seccion titulo="Corte y alcance">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="saldos-fecha-corte">Fecha de corte</Label>
                  <Input
                    id="saldos-fecha-corte"
                    type="date"
                    value={fechaCorte}
                    onChange={(e) => setFechaCorte(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Documentos</Label>
                  <Select value={alcance} onValueChange={(v) => setAlcance(v as SaldosAlcance)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="activos">Con saldo (activos)</SelectItem>
                      <SelectItem value="todos">Todos los documentos</SelectItem>
                      <SelectItem value="pantalla">Los de esta pantalla</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Ordenar por</Label>
                  <Select value={orden} onValueChange={(v) => setOrden(v as SaldosOrden)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="folio">Folio de factura</SelectItem>
                      <SelectItem value="expedicion">Fecha de expedición</SelectItem>
                      <SelectItem value="recepcion">Recepción de documento</SelectItem>
                      <SelectItem value="vencimiento">Fecha de vencimiento</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {tipo === "cxc" ? (
                  <div className="space-y-1.5">
                    <Label>Modalidad de cobro</Label>
                    <ModalidadCobroSelect value={modalidadFilter} onChange={setModalidadFilter} includeTodas />
                  </div>
                ) : null}
              </div>
            </Seccion>
            <Collapsible open={fechasAbiertas} onOpenChange={setFechasAbiertas}>
              <CollapsibleTrigger asChild>
                <button type="button" className="flex w-full items-center justify-between gap-3 text-left">
                  <span className="space-y-1">
                    <span className="block text-sm font-semibold tracking-tight">Fechas</span>
                    <span className="block text-xs text-muted-foreground">
                      {rangosFechaActivos > 0
                        ? `${rangosFechaActivos} ${rangosFechaActivos === 1 ? "rango activo" : "rangos activos"}`
                        : "Opcional. Ábrela solo si quieres acotar el reporte."}
                    </span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${fechasAbiertas ? "rotate-180" : ""}`}
                  />
                </button>
              </CollapsibleTrigger>
              {!fechasAbiertas && filtroMal ? (
                <p className="pt-2 text-sm text-destructive">La fecha inicial no puede ser posterior a la final.</p>
              ) : null}
              <CollapsibleContent className="space-y-3 pt-3">
                {RANGOS_FECHA.map((rango) => (
                  <div key={rango.id} className="space-y-1.5">
                    <p className="text-sm font-medium">{rango.label}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor={`saldos-${rango.id}-desde`} className="text-xs text-muted-foreground">
                          Desde
                        </Label>
                        <Input
                          id={`saldos-${rango.id}-desde`}
                          type="date"
                          value={filtro[rango.desde]}
                          onChange={(e) => setFiltro((prev) => ({ ...prev, [rango.desde]: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`saldos-${rango.id}-hasta`} className="text-xs text-muted-foreground">
                          Hasta
                        </Label>
                        <Input
                          id={`saldos-${rango.id}-hasta`}
                          type="date"
                          value={filtro[rango.hasta]}
                          onChange={(e) => setFiltro((prev) => ({ ...prev, [rango.hasta]: e.target.value }))}
                        />
                      </div>
                    </div>
                  </div>
                ))}
                {filtroMal ? (
                  <p className="text-sm text-destructive">La fecha inicial no puede ser posterior a la final.</p>
                ) : null}
              </CollapsibleContent>
            </Collapsible>
            <Seccion titulo="Estado de la factura" hint="Abierta incluye al día y vencida.">
              <div role="group" aria-label="Estado de la factura" className="flex flex-wrap gap-2">
                {ESTADOS.map((estado) => (
                  <Button
                    key={estado.id}
                    type="button"
                    size="sm"
                    variant={filtro.estado === estado.id ? "default" : "outline"}
                    aria-pressed={filtro.estado === estado.id}
                    onClick={() => setFiltro((prev) => ({ ...prev, estado: estado.id }))}
                  >
                    {estado.label}
                  </Button>
                ))}
              </div>
              {alcance === "activos" && (filtro.estado === "pagada" || filtro.estado === "cancelada") ? (
                <p className="text-xs text-muted-foreground">
                  Estas facturas ya no tienen saldo, así que se listan igual.
                </p>
              ) : null}
            </Seccion>
            <Seccion titulo={tipo === "cxc" ? "Clientes" : "Proveedores"}>
              {alcance !== "pantalla" && loading ? (
                <p className="text-sm text-muted-foreground">Cargando…</p>
              ) : entities.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay documentos con este estado.</p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                    <Checkbox
                      checked={allChecked ? true : someChecked ? "indeterminate" : false}
                      onCheckedChange={(v) => {
                        setSelected(v === true ? new Set(entities.map((e) => e.id)) : new Set());
                      }}
                    />
                    Todos
                  </label>
                  {entities.map((entity) => (
                    <label key={entity.id} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={selected.has(entity.id)}
                        onCheckedChange={(v) => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (v === true) next.add(entity.id);
                            else next.delete(entity.id);
                            return next;
                          });
                        }}
                      />
                      <span className="min-w-0 truncate">{entity.nombre}</span>
                    </label>
                  ))}
                </div>
              )}
            </Seccion>
          </div>
          <div className="p-6 lg:overflow-y-auto">
            <Seccion titulo="Columnas" hint="Marca lo que quieres ver en el reporte.">
              <div className="space-y-5">
                {GRUPOS_COLUMNAS.map((grupo) => (
                  <div key={grupo.titulo} className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{grupo.titulo}</p>
                    <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-2">
                      {grupo.ids.map((id) => {
                        const col = COLUMNA_POR_ID.get(id);
                        if (!col) return null;
                        return (
                          <label key={col.id} className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox
                              checked={ver(col.id)}
                              onCheckedChange={(value) => {
                                setColumnas((prev) =>
                                  value === true ? [...prev, col.id] : prev.filter((item) => item !== col.id),
                                );
                              }}
                            />
                            {col.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {clases.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Clasificación</p>
                    <div className="grid gap-2 rounded-md border p-3">
                      {clases.map((col) => (
                        <div key={col.variableId} className="flex flex-wrap items-center gap-2 text-sm">
                          <label className="flex cursor-pointer items-center gap-2">
                            <Checkbox
                              checked={col.visible}
                              onCheckedChange={(value) => {
                                const visible = value === true;
                                setClases((prev) =>
                                  prev.map((item) =>
                                    item.variableId === col.variableId
                                      ? { ...item, visible, valorId: visible ? item.valorId : null }
                                      : item,
                                  ),
                                );
                              }}
                            />
                            {col.label}
                          </label>
                          {col.visible ? (
                            <Select
                              value={col.valorId ?? "__todos__"}
                              onValueChange={(value) => {
                                setClases((prev) =>
                                  prev.map((item) =>
                                    item.variableId === col.variableId
                                      ? { ...item, valorId: value === "__todos__" ? null : value }
                                      : item,
                                  ),
                                );
                              }}
                            >
                              <SelectTrigger className="h-8 w-52">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__todos__">Todos</SelectItem>
                                {opcionesClasificacion(col.variableId).map((valor) => (
                                  <SelectItem key={valor.id} value={valor.id}>
                                    {valor.estatus === "inactivo" ? `${valor.nombre} (inactivo)` : valor.nombre}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </Seccion>
          </div>
        </div>
        <DialogFooter className="border-t px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="outline" onClick={exportar} disabled={!listo || exporting}>
            {exporting ? "Exportando…" : "Excel"}
          </Button>
          <Button onClick={generar} disabled={!listo}>
            Generar PDF
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
