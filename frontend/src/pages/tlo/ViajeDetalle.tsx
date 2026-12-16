import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useCatalogs } from "@/context/TloContext";
import {
  computeTrip,
  computeCommissionFromScheme,
  commissionOverride,
  driverById,
  truckById,
  driverCommissionRate,
  tripDriverNombre,
  tripFlete,
  tripFacturasLabel,
  tripClientesLabel,
  tripUsaSumaFacturas,
  cartasIngresoTimbradas,
} from "@/lib/calc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { TripStatusesBadges } from "@/components/tlo/StatusBadge";
import { TripFormSection } from "@/components/tlo/TripFormSection";
import { fmtMXN, fmtMXNDecimal, fmtDate, fmtDateTime, fmtNumber, formatTripRoute } from "@/lib/format";
import { ArrowLeft, Fuel, Receipt, DollarSign, Plus, Trash2, Lock, TrendingUp, TrendingDown, MapPin, Calendar, FileText, Pencil, RotateCcw, HandCoins, StickyNote } from "lucide-react";
import type { AccountDocument, Expense, ExpenseCategory, ExpenseTipo, Supplier, Trip, TripStatusRef } from "@/types/tlo";
import { apiFetch, hasApiConfigured, readJson } from "@/lib/api";
import { fetchAccountDocuments, fetchSuppliers, fetchTripStatuses, normalizeTrip, patchTrip, setTripStatuses } from "@/lib/tloApi";
import { customStatusesFromTrip, tripIsClosed, tripIsOpen, SYSTEM_STATUS_CERRADO, SYSTEM_STATUS_EN_CURSO } from "@/lib/tripStatus";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { downloadTripPdf } from "@/lib/tripPdf";
import { loadPdfLogoDataUrl } from "@/lib/settlementPdf";
import { EditTripDialog } from "@/components/tlo/EditTripDialog";
import { TripCartaPorte } from "@/components/tlo/TripCartaPorte";
import { SupplierCombobox } from "@/components/tlo/SupplierCombobox";
import { FEATURE_CARTA_PORTE } from "@/config/features";
import { llevaTarifa, MODALIDAD_COBRO_LABEL, parseModalidadCobro, permiteTimbrar } from "@/lib/modalidadCobro";
import { ModalFacturas } from "@/components/modal/ModalFacturas";
import { PageLoader } from "@/components/tlo/PageLoading";

type ExpForm = {
  tipo: ExpenseTipo;
  categoria: ExpenseCategory;
  descripcion: string;
  monto: number;
  monto_comprobado: number;
  visible_en_liquidacion: boolean;
  supplier_id: string;
  pagado: boolean;
  forma_pago: string;
  genera_cxc: boolean;
};

const FORMAS_PAGO_GASTO = [
  ["01", "Efectivo"],
  ["02", "Cheque nominativo"],
  ["03", "Transferencia electrónica de fondos"],
  ["04", "Tarjeta de crédito"],
  ["28", "Tarjeta de débito"],
] as const;

const formaPagoLabel = (code?: string | null) =>
  FORMAS_PAGO_GASTO.find(([value]) => value === code)?.[1] ?? code ?? "";

const defaultExpForm = (): ExpForm => ({
  tipo: "gasto",
  categoria: "casetas",
  descripcion: "",
  monto: 0,
  monto_comprobado: 0,
  visible_en_liquidacion: false,
  supplier_id: "",
  pagado: false,
  forma_pago: "",
  genera_cxc: false,
});

export default function ViajeDetalle() {
  const { id } = useParams();
  const nav = useNavigate();
  const { trips, drivers, trucks, clients, addFuel, removeFuel, addExpense, removeExpense, closeTrip, updateTrip, replaceTrip } = useCatalogs(["trucks", "drivers", "clients"]);
  const { tenant, hasPermission } = useAuth();
  const canViewCuentas = hasPermission("cuentas.ver");
  const tripCtx = trips.find(t => t.id === id);
  const [tripOverride, setTripOverride] = useState<Trip | null>(null);
  const [tripLoading, setTripLoading] = useState(() => hasApiConfigured());
  const trip = tripOverride ?? tripCtx;
  const showCartaPorte =
    FEATURE_CARTA_PORTE &&
    hasPermission("cartaporte.ver") &&
    permiteTimbrar(parseModalidadCobro(trip?.modalidad_cobro));
  const [cxcDocs, setCxcDocs] = useState<AccountDocument[]>([]);
  useEffect(() => {
    setTripOverride(null);
  }, [id]);

  const publishTrip = (updated: Trip) => {
    replaceTrip(updated);
    setTripOverride(updated);
  };

  // Un GET en vuelo no puede pisar un guardado más nuevo (la comisión se veía igual aunque el aviso dijera que sí se guardó).
  const tripEpoch = useRef(0);

  const reloadTrip = async () => {
    if (!id || !hasApiConfigured()) return;
    const epoch = tripEpoch.current;
    const r = await apiFetch(`/trips/${id}`);
    if (!r.ok || epoch !== tripEpoch.current) return;
    const j = await readJson<Record<string, unknown>>(r);
    if (epoch !== tripEpoch.current) return;
    publishTrip(normalizeTrip(j));
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!id || !hasApiConfigured()) {
        setTripLoading(false);
        return;
      }
      setTripLoading(true);
      try {
        const r = await apiFetch(`/trips/${id}`);
        if (!r.ok || cancelled) return;
        const j = await readJson<Record<string, unknown>>(r);
        if (cancelled) return;
        publishTrip(normalizeTrip(j));
      } finally {
        if (!cancelled) setTripLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id || !canViewCuentas || !hasApiConfigured()) {
      setCxcDocs([]);
      return;
    }
    void fetchAccountDocuments({ tipo: "cxc" })
      .then((rows) =>
        setCxcDocs(rows.filter((d) => d.trip_id === id && d.estatus !== "cancelada")),
      )
      .catch(() => setCxcDocs([]));
  }, [id, canViewCuentas, trip?.num_factura, trip?.tarifa, trip?.fecha_llegada, trip?.cartas_porte]);

  const [fuelOpen, setFuelOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [fuel, setFuel] = useState({
    litros: 0,
    precio_litro: 26,
    ubicacion: "",
    es_foraneo: false,
    estacion_nombre: "",
  });
  const [fuelReceipt, setFuelReceipt] = useState<File | null>(null);
  const [exp, setExp] = useState<ExpForm>(defaultExpForm);
  const [expenseSuppliers, setExpenseSuppliers] = useState<Supplier[]>([]);
  const [closeData, setCloseData] = useState({
    km_final: 0,
    fecha_llegada: new Date().toISOString().slice(0, 16),
    num_factura: "",
    notas: "",
  });
  const [notasDraft, setNotasDraft] = useState("");
  const [savingNotas, setSavingNotas] = useState(false);
  const [allStatuses, setAllStatuses] = useState<TripStatusRef[]>([SYSTEM_STATUS_EN_CURSO, SYSTEM_STATUS_CERRADO]);
  const [selectedCustomIds, setSelectedCustomIds] = useState<string[]>([]);
  const [savingStatuses, setSavingStatuses] = useState(false);

  useEffect(() => {
    if (!expOpen) return;
    void fetchSuppliers()
      .then((rows) =>
        setExpenseSuppliers(
          rows.filter(
            (s) => (s.origen ?? "manual") === "manual" && (s.estatus ?? "activo") === "activo",
          ),
        ),
      )
      .catch(() => toast.error("No se pudieron cargar los proveedores"));
  }, [expOpen]);

  useEffect(() => {
    void (async () => {
      if (hasApiConfigured()) {
        try {
          setAllStatuses(await fetchTripStatuses());
        } catch {
          /* keep defaults */
        }
      }
    })();
  }, []);

  useEffect(() => {
    if (trip) {
      setSelectedCustomIds(customStatusesFromTrip(trip).map((s) => s.id));
      setNotasDraft(trip.notas ?? "");
    }
  }, [trip?.id, trip?.statuses, trip?.notas]);

  if (!trip && tripLoading) {
    return <PageLoader label="Cargando viaje" />;
  }

  if (!trip) {
    return (
      <div className="text-center py-20">
        <p className="text-muted-foreground">Viaje no encontrado</p>
        <Button variant="link" onClick={() => nav("/viajes")}>Volver a viajes</Button>
      </div>
    );
  }

  const driver = driverById(drivers, trip.driver_id);
  const truck = truckById(trucks, trip.truck_id);
  const client = clients.find(c => c.id === trip.client_id);
  const clientesLabel = tripClientesLabel(trip, clients) || client?.razon_social;
  const flete = tripFlete(trip);
  const facturasLabel = tripFacturasLabel(trip);
  const sumaFacturas = tripUsaSumaFacturas(trip);
  const facturasTimbradas = cartasIngresoTimbradas(trip).length;
  const fin = computeTrip(trip, driver);
  const comisionEsquema = computeCommissionFromScheme(trip, driver);
  const hasComisionManual = commissionOverride(trip) != null;
  const isClosed = tripIsClosed(trip);
  const canFacturar = tripIsOpen(trip) || tripIsClosed(trip);
  const customStatusOptions = allStatuses.filter((s) => !s.is_system && s.activo !== false);
  const canEditTrip = hasPermission("viajes.crear");

  const onTripSaved = (updated: Trip) => {
    publishTrip(updated);
  };

  const saveNotas = async () => {
    const next = notasDraft.trim();
    const prev = (trip.notas ?? "").trim();
    if (next === prev) {
      toast.message("Sin cambios en las notas");
      return;
    }
    setSavingNotas(true);
    try {
      if (hasApiConfigured()) {
        const updated = await patchTrip(trip.id, { notas: next || null });
        onTripSaved(updated);
      } else {
        const updated = { ...trip, notas: next || undefined };
        onTripSaved(updated);
      }
      toast.success("Notas guardadas");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar las notas");
    } finally {
      setSavingNotas(false);
    }
  };

  const saveComisionOverride = async (raw: string) => {
    const trimmed = raw.trim();
    const next = trimmed === "" ? null : Number(trimmed);
    if (next != null && (!Number.isFinite(next) || next < 0)) {
      toast.error("La comisión tiene que ser un monto mayor o igual a cero");
      return;
    }
    const prev = trip.comision_override ?? null;
    if (next === prev) return;

    const previous = trip;
    tripEpoch.current += 1;
    const epoch = tripEpoch.current;
    publishTrip({ ...trip, comision_override: next });
    try {
      if (hasApiConfigured()) {
        const updated = await patchTrip(trip.id, { comision_override: next });
        if (epoch !== tripEpoch.current) return;
        tripEpoch.current += 1;
        publishTrip(updated);
      }
      toast.success(next == null ? "Se restauró la comisión automática" : "Comisión personalizada guardada");
    } catch (e) {
      if (epoch === tripEpoch.current) {
        tripEpoch.current += 1;
        publishTrip(previous);
      }
      toast.error(e instanceof Error ? e.message : "No se pudo guardar la comisión");
    }
  };

  const saveCustomStatuses = async () => {
    setSavingStatuses(true);
    try {
      if (hasApiConfigured()) {
        const updated = await setTripStatuses(trip.id, selectedCustomIds);
        publishTrip(updated);
        toast.success("Estados actualizados");
      } else {
        const custom = allStatuses.filter((s) => selectedCustomIds.includes(s.id));
        const system = trip.statuses.filter((s) => s.is_system);
        publishTrip({ ...trip, statuses: [...system, ...custom] });
        toast.success("Estados actualizados (demo)");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar estados");
    } finally {
      setSavingStatuses(false);
    }
  };

  const toggleCustomStatus = (statusId: string, checked: boolean) => {
    setSelectedCustomIds((prev) =>
      checked ? [...prev, statusId] : prev.filter((id) => id !== statusId),
    );
  };

  const onAddFuel = async () => {
    if (fuel.litros <= 0 || fuel.precio_litro <= 0) { toast.error("Captura litros y precio"); return; }
    if (!fuel.ubicacion.trim()) { toast.error("Captura la estación o ubicación"); return; }
    let comprobante_url: string | undefined;
    if (fuelReceipt && hasApiConfigured()) {
      const fd = new FormData();
      fd.append("file", fuelReceipt);
      const r = await apiFetch(`/trips/${trip.id}/fuel-receipt`, { method: "POST", body: fd });
      if (!r.ok) {
        toast.error("No se pudo subir el comprobante");
        return;
      }
      const j = await readJson<{ comprobante_url: string }>(r);
      comprobante_url = j.comprobante_url;
    }
    const esForaneo = fuel.es_foraneo;
    try {
      await addFuel(trip.id, {
        litros: fuel.litros,
        precio_litro: fuel.precio_litro,
        ubicacion: fuel.ubicacion,
        fecha: new Date().toISOString(),
        es_foraneo: esForaneo,
        estacion_nombre: fuel.estacion_nombre || fuel.ubicacion,
        es_estacion_empresa: !esForaneo,
        comprobante_url,
      });
      setFuel({ litros: 0, precio_litro: 26, ubicacion: "", es_foraneo: false, estacion_nombre: "" });
      setFuelReceipt(null);
      setFuelOpen(false);
      toast.success(
        esForaneo
          ? "Ticket foráneo registrado (pendiente en Combustibles)"
          : "Carga de diesel registrada (ticket pendiente en Combustibles)",
      );
      await reloadTrip();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al registrar diesel");
    }
  };
  const openExpModal = () => {
    setExp(defaultExpForm());
    setExpOpen(true);
  };

  const onAddExp = async () => {
    const descripcion = exp.descripcion.trim();
    if (!descripcion) {
      toast.error(
        exp.tipo === "ingreso"
          ? "Falta la descripción. Escribe de qué se trata este ingreso para poder identificarlo."
          : "Falta la descripción. Escribe en qué se usó este gasto para poder identificarlo.",
      );
      return;
    }
    if (exp.monto <= 0) { toast.error("Captura el monto"); return; }
    if (exp.monto_comprobado < 0 || exp.monto_comprobado > exp.monto) {
      toast.error("El monto comprobado debe estar entre 0 y el monto total");
      return;
    }
    if (exp.tipo === "gasto" && exp.pagado && !exp.forma_pago) {
      toast.error("Selecciona el método de pago");
      return;
    }
    const payload: Omit<Expense, "id"> = {
      ...exp,
      descripcion,
      supplier_id: exp.tipo === "gasto" ? exp.supplier_id || null : null,
      visible_en_liquidacion: exp.tipo === "ingreso" ? exp.visible_en_liquidacion : false,
      pagado: exp.tipo === "gasto" ? exp.pagado : false,
      forma_pago: exp.tipo === "gasto" ? exp.forma_pago || null : null,
      genera_cxc: exp.tipo === "gasto" ? exp.genera_cxc : false,
      fecha: new Date().toISOString(),
    };
    try {
      await addExpense(trip.id, payload);
      setExp(defaultExpForm());
      setExpOpen(false);
      toast.success(
        exp.tipo === "ingreso"
          ? "Ingreso registrado"
          : exp.genera_cxc
            ? "Gasto registrado. Se generó la cuenta por cobrar."
            : exp.pagado
              ? "Gasto registrado. No se generó cuenta por pagar."
              : "Gasto registrado",
      );
      await reloadTrip();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al registrar gasto");
    }
  };
  const onClose = async () => {
    if (closeData.km_final <= trip.km_inicial) {
      toast.error("El km final debe ser mayor al inicial");
      return;
    }
    if (permiteTimbrar(parseModalidadCobro(trip.modalidad_cobro)) && !closeData.num_factura) {
      toast.error("Captura número de factura");
      return;
    }
    try {
      await closeTrip(trip.id, {
        km_final: +closeData.km_final,
        fecha_llegada: new Date(closeData.fecha_llegada).toISOString(),
        ...(permiteTimbrar(parseModalidadCobro(trip.modalidad_cobro))
          ? { num_factura: closeData.num_factura }
          : {}),
        notas: closeData.notas.trim() || undefined,
      });
      setCloseOpen(false);
      toast.success("Viaje cerrado");
      await reloadTrip();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cerrar el viaje");
    }
  };

  const catLabel: Record<ExpenseCategory, string> = {
    casetas: "Casetas", refacciones: "Refacciones", hospedaje: "Hospedaje", comidas: "Comidas", otros: "Otros",
  };

  const gastosList = trip.expenses.filter((e) => e.tipo !== "ingreso");
  const ingresosList = trip.expenses.filter((e) => e.tipo === "ingreso");

  const renderExpenseRows = (rows: Expense[], montoClassName: string) =>
    rows.map((e) => (
      <TableRow key={e.id}>
        <TableCell className="text-sm">{fmtDate(e.fecha)}</TableCell>
        <TableCell><Badge variant="outline">{catLabel[e.categoria]}</Badge></TableCell>
        <TableCell className="text-sm">{e.descripcion}</TableCell>
        <TableCell className="text-sm">{fmtMXN(e.monto_comprobado)}</TableCell>
        <TableCell className="text-sm">
          {e.pagado ? (
            <Badge variant="outline" className="bg-success/10 text-success border-success/30">
              Pagado{formaPagoLabel(e.forma_pago) ? ` · ${formaPagoLabel(e.forma_pago)}` : ""}
            </Badge>
          ) : (
            <span className="text-muted-foreground">
              {formaPagoLabel(e.forma_pago) || "Por pagar"}
            </span>
          )}
          {e.genera_cxc ? (
            <Badge variant="outline" className="ml-2">CXC</Badge>
          ) : null}
        </TableCell>
        <TableCell className={`text-right font-semibold ${montoClassName}`}>{fmtMXN(e.monto)}</TableCell>
        <TableCell className="text-right">
          <Button variant="ghost" size="sm" onClick={async () => { removeExpense(trip.id, e.id); await reloadTrip(); }}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </TableCell>
      </TableRow>
    ));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => nav("/viajes")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Viajes
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold font-mono">{trip.folio}</h2>
              <TripStatusesBadges statuses={trip.statuses ?? []} trip={trip} />
              <Badge variant="outline">{trip.tipo_viaje === "foraneo" ? "Foráneo" : "Local"}</Badge>
              <Badge variant="outline">{MODALIDAD_COBRO_LABEL[parseModalidadCobro(trip.modalidad_cobro)]}</Badge>
            </div>
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <MapPin className="h-3 w-3" /> {formatTripRoute(trip)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              void (async () => {
                const logoDataUrl = tenant?.has_pdf_trip_logo ? await loadPdfLogoDataUrl("trip") : null;
                await downloadTripPdf({
                  tenantNombre: tenant?.nombre ?? "TLO",
                  trip,
                  driver: driver ?? null,
                  truck: truck ?? null,
                  client: client ?? null,
                  clients,
                  template: tenant?.pdf_config?.trip,
                  logoDataUrl,
                });
                toast.success("PDF descargado");
              })();
            }}
          >
            <FileText className="h-4 w-4 mr-2" /> PDF
          </Button>
          {canEditTrip && (
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4 mr-2" /> Editar
            </Button>
          )}
          {isClosed ? (
            <Button
              onClick={() => nav("/viajes?nuevo=1")}
              className="bg-primary text-primary-foreground hover:bg-primary-glow"
            >
              <Plus className="h-4 w-4 mr-2" /> Abrir nuevo viaje
            </Button>
          ) : (
            <Button
              onClick={() => {
                setCloseData({
                  km_final: trip.km_inicial,
                  fecha_llegada: new Date().toISOString().slice(0, 16),
                  num_factura: trip.num_factura ?? "",
                  notas: trip.notas ?? "",
                });
                setCloseOpen(true);
              }}
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              <Lock className="h-4 w-4 mr-2" /> Cerrar viaje
            </Button>
          )}
        </div>
      </div>

      {isClosed && (
        <div className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground">
          Viaje cerrado: puedes <strong>editar</strong> los datos del viaje (botón Editar), registrar <strong>gastos</strong>, <strong>ingresos</strong> y <strong>diesel</strong> (incluye tickets foráneos de estaciones externas).
        </div>
      )}

      {/* Tarjeta de rentabilidad siempre visible */}
      <Card className="tlo-shadow-lg border-0 tlo-gradient-primary text-primary-foreground">
        <CardContent className="p-5">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div>
              <p className="text-xs uppercase tracking-wider opacity-70">Ingreso</p>
              <p className="text-xl font-bold mt-1">{fmtMXN(fin.ingreso)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider opacity-70">Diesel</p>
              <p className="text-xl font-bold mt-1 text-warning">−{fmtMXN(fin.diesel_total)}</p>
              <p className="text-[10px] opacity-60">{fmtNumber(fin.diesel_litros, 1)} L</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider opacity-70">Gastos</p>
              <p className="text-xl font-bold mt-1 text-warning">−{fmtMXN(fin.gastos_total)}</p>
              {fin.gastos_no_comprobados > 0 && (
                <p className="text-[10px] opacity-60">{fmtMXN(fin.gastos_no_comprobados)} sin comprobar</p>
              )}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider opacity-70">Comisión</p>
              <p className="text-xl font-bold mt-1 text-warning">−{fmtMXN(fin.comision)}</p>
            </div>
            <div className="border-l border-white/20 pl-4">
              <p className="text-xs uppercase tracking-wider opacity-70">Utilidad neta</p>
              <p className={`text-2xl font-bold mt-1 ${fin.utilidad >= 0 ? "text-success" : "text-destructive"}`}>
                {fmtMXN(fin.utilidad)}
              </p>
              <div className="flex items-center gap-1 mt-0.5">
                {fin.margen_pct >= 0 ? <TrendingUp className="h-3 w-3 text-success" /> : <TrendingDown className="h-3 w-3 text-destructive" />}
                <span className="text-xs opacity-80">Margen {fin.margen_pct.toFixed(1)}%</span>
              </div>
            </div>
          </div>
          {isClosed && fin.km_recorridos > 0 && (
            <div className="mt-4 pt-4 border-t border-white/20 grid grid-cols-2 md:grid-cols-4 gap-4">
              <div><p className="text-[11px] uppercase opacity-70">Km recorridos</p><p className="font-bold">{fmtNumber(fin.km_recorridos)} km</p></div>
              <div><p className="text-[11px] uppercase opacity-70">$/km</p><p className="font-bold">{fmtMXN(fin.costo_por_km)}</p></div>
              <div>
                <p className="text-[11px] uppercase opacity-70">Rendimiento real</p>
                <p className="font-bold">{fmtNumber(fin.rendimiento_real, 2)} km/l <span className="text-xs opacity-60">vs {truck?.rendimiento_esperado} esperado</span></p>
              </div>
              <div><p className="text-[11px] uppercase opacity-70">Costo diesel/km</p><p className="font-bold">{fmtMXN(fin.costo_diesel_por_km)}</p></div>
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="resumen">
        <TabsList>
          <TabsTrigger value="resumen">Resumen</TabsTrigger>
          <TabsTrigger value="diesel">Diesel ({trip.fuel.length})</TabsTrigger>
          <TabsTrigger value="gastos">Gastos/Ingresos ({trip.expenses.length})</TabsTrigger>
          <TabsTrigger value="comision">Comisión</TabsTrigger>
          <TabsTrigger value="notas" className="gap-1.5">
            <StickyNote className="h-3.5 w-3.5" />
            Notas
            {trip.notas?.trim() ? (
              <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
            ) : null}
          </TabsTrigger>
          {showCartaPorte ? <TabsTrigger value="carta-porte">Carta Porte</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="resumen" className="mt-4">
          <Card className="tlo-shadow-md">
            <CardContent className="p-5 grid md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div><p className="text-xs uppercase text-muted-foreground">Cliente</p><p className="font-medium">{clientesLabel}</p></div>
                <div><p className="text-xs uppercase text-muted-foreground">Operador</p><p className="font-medium">{tripDriverNombre(trip, drivers)}</p></div>
                <div><p className="text-xs uppercase text-muted-foreground">Camión</p><p className="font-medium">{truck?.numero_economico} · {truck?.marca} {truck?.modelo} · {truck?.placas}</p></div>
                <div><p className="text-xs uppercase text-muted-foreground">Tipo de viaje</p><p className="font-medium">{trip.tipo_viaje === "foraneo" ? "Foráneo" : "Local"}</p></div>
                <div><p className="text-xs uppercase text-muted-foreground">Modalidad de cobro</p><p className="font-medium">{MODALIDAD_COBRO_LABEL[parseModalidadCobro(trip.modalidad_cobro)]}</p></div>
                <div><p className="text-xs uppercase text-muted-foreground">Viáticos entregados</p><p className="font-medium">{fmtMXN(trip.viaticos_entregados)}</p></div>
                {parseModalidadCobro(trip.modalidad_cobro) === "sin_cobro" ? (
                  <div><p className="text-xs uppercase text-muted-foreground">Comisión del operador</p><p className="font-medium">{fmtMXN(trip.comision_override ?? 0)}</p></div>
                ) : llevaTarifa(parseModalidadCobro(trip.modalidad_cobro)) ? (
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">Tarifa pactada</p>
                    <p className="font-medium">{fmtMXN(flete)}</p>
                    {sumaFacturas ? (
                      <p className="text-[11px] text-muted-foreground">Suma de {facturasTimbradas} facturas</p>
                    ) : null}
                  </div>
                ) : null}
                {!isClosed && permiteTimbrar(parseModalidadCobro(trip.modalidad_cobro)) && (
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">Número de factura</p>
                    <p className="font-medium font-mono">{facturasLabel || "—"}</p>
                  </div>
                )}
                {customStatusOptions.length > 0 && (
                  <div className="space-y-2 pt-2 border-t">
                    <p className="text-xs uppercase text-muted-foreground">Estados adicionales</p>
                    {customStatusOptions.map((s) => (
                      <label key={s.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={selectedCustomIds.includes(s.id)}
                          onCheckedChange={(v) => toggleCustomStatus(s.id, v === true)}
                        />
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.nombre}
                      </label>
                    ))}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={savingStatuses}
                      onClick={() => void saveCustomStatuses()}
                    >
                      Guardar estados
                    </Button>
                  </div>
                )}
              </div>
              <div className="space-y-3">
                <div className="flex items-start gap-2"><Calendar className="h-4 w-4 mt-0.5 text-muted-foreground" /><div><p className="text-xs uppercase text-muted-foreground">Salida</p><p className="font-medium">{fmtDateTime(trip.fecha_salida)}</p></div></div>
                <div className="flex items-start gap-2"><Calendar className="h-4 w-4 mt-0.5 text-muted-foreground" /><div><p className="text-xs uppercase text-muted-foreground">Llegada</p><p className="font-medium">{fmtDateTime(trip.fecha_llegada)}</p></div></div>
                <div><p className="text-xs uppercase text-muted-foreground">Km inicial → final</p><p className="font-medium font-mono">{fmtNumber(trip.km_inicial)} → {trip.km_final ? fmtNumber(trip.km_final) : "—"}</p></div>
                <div className="md:col-span-2">
                  <p className="text-xs uppercase text-muted-foreground">Ruta</p>
                  <p className="font-medium">{formatTripRoute(trip)}</p>
                </div>
                {isClosed && permiteTimbrar(parseModalidadCobro(trip.modalidad_cobro)) && (
                  <div>
                    <Label>Número de factura</Label>
                    {facturasTimbradas >= 2 ? (
                      <p className="font-medium font-mono mt-1">{facturasLabel || "—"}</p>
                    ) : (
                      <Input
                        defaultValue={trip.num_factura || ""}
                        placeholder="F-8826"
                        onBlur={async (e) => {
                          const v = e.target.value.trim();
                          if (v !== (trip.num_factura || "")) {
                            updateTrip(trip.id, { num_factura: v || undefined });
                            toast.success("Número de factura guardado");
                            await reloadTrip();
                          }
                        }}
                      />
                    )}
                  </div>
                )}
                {canViewCuentas && (
                  <div className="pt-2 border-t space-y-1">
                    <p className="text-xs uppercase text-muted-foreground flex items-center gap-1">
                      <HandCoins className="h-3.5 w-3.5" /> Cuenta por cobrar
                    </p>
                    {cxcDocs.length > 0 ? (
                      <div className="space-y-2">
                        {cxcDocs.map((doc) => (
                          <div key={doc.id} className="space-y-0.5">
                            <p className="text-sm">
                              {doc.folio ? <span className="font-mono">{doc.folio} · </span> : null}
                              {doc.entidad_nombre ? `${doc.entidad_nombre} · ` : null}
                              Saldo {fmtMXNDecimal(doc.saldo_pendiente)} ·{" "}
                              <Badge variant={doc.estatus_display === "Vencida" ? "destructive" : "secondary"}>
                                {doc.estatus_display}
                              </Badge>
                            </p>
                            <Link
                              to={`/cuentas?tipo=cxc&doc=${doc.id}`}
                              className="text-sm text-primary underline-offset-2 hover:underline"
                            >
                              Ver en Cuentas
                            </Link>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {isClosed
                          ? "Aún no hay documento CXC (sincroniza en Cuentas o cierra/actualiza factura)."
                          : "Se generará al cerrar el viaje."}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="diesel" className="mt-4">
          <Card className="tlo-shadow-md">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2"><Fuel className="h-4 w-4" /> Cargas de diesel</CardTitle>
              <Button size="sm" onClick={() => setFuelOpen(true)}><Plus className="h-4 w-4 mr-1" /> Agregar</Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow className="bg-secondary/50"><TableHead>Fecha</TableHead><TableHead>Ubicación</TableHead><TableHead>Tipo</TableHead><TableHead className="text-right">Litros</TableHead><TableHead className="text-right">$/L</TableHead><TableHead className="text-right">Total</TableHead><TableHead></TableHead></TableRow></TableHeader>
                <TableBody>
                  {trip.fuel.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-6">Sin cargas registradas</TableCell></TableRow>}
                  {trip.fuel.map(f => (
                    <TableRow key={f.id}>
                      <TableCell className="text-sm">{fmtDate(f.fecha)}</TableCell>
                      <TableCell className="text-sm">{f.estacion_nombre || f.ubicacion}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {f.es_foraneo ? (
                            <Badge variant="outline" className="text-warning-foreground border-warning/40">Foráneo</Badge>
                          ) : (
                            <Badge variant="outline">Empresa</Badge>
                          )}
                          {f.fuel_ticket_id && (
                            f.ticket_prorrateo_confirmado_at ? (
                              <Badge variant="secondary" className="text-[10px]">Confirmado</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px]">Ticket pendiente</Badge>
                            )
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono">{fmtNumber(f.litros, 1)}</TableCell>
                      <TableCell className="text-right font-mono">{fmtMXN(f.precio_litro)}</TableCell>
                      <TableCell className="text-right font-semibold">{fmtMXN(f.litros * f.precio_litro)}</TableCell>
                      <TableCell className="text-right">
                        {(!f.fuel_ticket_id || f.ticket_prorrateo_confirmado_at == null) && (
                          <Button variant="ghost" size="sm" onClick={async () => {
                            try {
                              await removeFuel(trip.id, f.id);
                              await reloadTrip();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Error al eliminar carga");
                            }
                          }}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="gastos" className="mt-4 space-y-4">
          <Card className="tlo-shadow-md">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2"><Receipt className="h-4 w-4" /> Gastos e ingresos del viaje</CardTitle>
              <Button size="sm" onClick={openExpModal}><Plus className="h-4 w-4 mr-1" /> Agregar</Button>
            </CardHeader>
            <CardContent className="space-y-6 p-4 pt-0">
              <div>
                <h3 className="text-sm font-semibold mb-2">Gastos ({gastosList.length})</h3>
                <Table>
                  <TableHeader>
                    <TableRow className="bg-secondary/50">
                      <TableHead>Fecha</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead>Monto comprobado</TableHead>
                      <TableHead>Pago</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {gastosList.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-6">
                          Sin gastos registrados
                        </TableCell>
                      </TableRow>
                    )}
                    {renderExpenseRows(gastosList, "")}
                  </TableBody>
                </Table>
              </div>
              <div>
                <h3 className="text-sm font-semibold mb-2">Ingresos ({ingresosList.length})</h3>
                <Table>
                  <TableHeader>
                    <TableRow className="bg-secondary/50">
                      <TableHead>Fecha</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead>Monto comprobado</TableHead>
                      <TableHead>Liquidación</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ingresosList.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center text-muted-foreground py-6">
                          Sin ingresos registrados
                        </TableCell>
                      </TableRow>
                    )}
                    {ingresosList.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="text-sm">{fmtDate(e.fecha)}</TableCell>
                        <TableCell><Badge variant="outline">{catLabel[e.categoria]}</Badge></TableCell>
                        <TableCell className="text-sm">{e.descripcion}</TableCell>
                        <TableCell className="text-sm">{fmtMXN(e.monto_comprobado)}</TableCell>
                        <TableCell>
                          {e.visible_en_liquidacion
                            ? <Badge variant="outline" className="bg-primary/10 text-primary border-primary/30">Visible</Badge>
                            : <Badge variant="outline" className="text-muted-foreground">Oculto</Badge>}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-success">{fmtMXN(e.monto)}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={async () => { removeExpense(trip.id, e.id); await reloadTrip(); }}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="comision" className="mt-4">
          <Card className="tlo-shadow-md">
            <CardHeader><CardTitle className="text-base flex items-center gap-2"><DollarSign className="h-4 w-4" /> Comisión del operador</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div><p className="text-muted-foreground">Esquema configurado</p><p className="font-semibold">{driver?.comision_tipo === "porcentaje" ? `Local ${driver.comision_valor_local}% · Foráneo ${driver.comision_valor_foraneo}%` : `Local ${fmtMXN(driver?.comision_valor_local || 0)} · Foráneo ${fmtMXN(driver?.comision_valor_foraneo || 0)}`}</p></div>
                <div><p className="text-muted-foreground">Aplica en este viaje</p><p className="font-semibold">{driver && driver.comision_tipo === "porcentaje" ? `${driverCommissionRate(trip, driver)}%` : fmtMXN(driver ? driverCommissionRate(trip, driver) : 0)}</p></div>
                <div><p className="text-muted-foreground">Tarifa del viaje</p><p className="font-semibold">{fmtMXN(trip.tarifa)}</p></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-md border bg-muted/30 p-4">
                  <p className="text-xs uppercase text-muted-foreground">Según esquema</p>
                  <p className="text-xl font-semibold">{fmtMXN(comisionEsquema)}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {driver && driver.comision_tipo === "porcentaje"
                      ? `${driverCommissionRate(trip, driver)}% sobre tarifa de ${fmtMXN(trip.tarifa)}`
                      : "Monto fijo configurado para este tipo de viaje"}
                  </p>
                </div>
                <div className="rounded-md bg-secondary p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs uppercase text-muted-foreground">Comisión a pagar</p>
                    {hasComisionManual ? (
                      <Badge variant="outline" className="text-xs">Ajuste manual</Badge>
                    ) : null}
                  </div>
                  <p className="text-2xl font-bold">{fmtMXN(fin.comision)}</p>
                  {hasComisionManual ? (
                    <p className="text-xs text-muted-foreground mt-1">
                      {fin.comision >= comisionEsquema ? "+" : ""}
                      {fmtMXN(fin.comision - comisionEsquema)} respecto al cálculo automático
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1">Coincide con el esquema del operador</p>
                  )}
                </div>
              </div>
              <div className="rounded-md border border-dashed p-4 space-y-3">
                <div>
                  <Label htmlFor="comision-personalizada">Comisión personalizada</Label>
                  <p className="text-sm text-muted-foreground mt-1">
                    Úsala cuando el monto del esquema no aplique en este viaje (acuerdo especial, bonificación, descuento, etc.).
                    Si dejas el campo vacío, se aplicará el cálculo automático de {fmtMXN(comisionEsquema)}.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 max-w-lg">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                    <Input
                      id="comision-personalizada"
                      type="number"
                      min={0}
                      step="0.01"
                      className="pl-7"
                      placeholder={String(comisionEsquema)}
                      defaultValue={trip.comision_override ?? ""}
                      key={`comision-${trip.id}-${trip.comision_override ?? "auto"}`}
                      onBlur={(e) => {
                        void saveComisionOverride(e.target.value);
                      }}
                    />
                  </div>
                  {hasComisionManual ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => {
                        void saveComisionOverride("");
                      }}
                    >
                      <RotateCcw className="h-4 w-4 mr-2" />
                      Usar cálculo automático
                    </Button>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notas" className="mt-4">
          <Card className="tlo-shadow-md">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <StickyNote className="h-4 w-4 text-muted-foreground" />
                Notas del viaje
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Observaciones internas (no se incluyen en el PDF del viaje).
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                value={notasDraft}
                onChange={(e) => setNotasDraft(e.target.value)}
                placeholder="Ej. cliente pidió entrega en andén 3, revisar sello…"
                rows={8}
                maxLength={5000}
                disabled={!canEditTrip || savingNotas}
                className="min-h-[180px] resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  {notasDraft.length}/5000 caracteres
                </p>
                {canEditTrip ? (
                  <Button
                    onClick={() => void saveNotas()}
                    disabled={savingNotas || notasDraft.trim() === (trip.notas ?? "").trim()}
                    className="bg-primary text-primary-foreground hover:bg-primary-glow"
                  >
                    {savingNotas ? "Guardando…" : "Guardar notas"}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">Solo lectura</p>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {showCartaPorte ? (
          <TabsContent value="carta-porte" className="mt-4">
            <TripCartaPorte
              trip={trip}
              clientId={trip.client_id}
              clientRfc={client?.rfc}
              clientName={client?.razon_social}
              driver={driver}
              truck={truck}
              onTripUpdated={publishTrip}
            />
          </TabsContent>
        ) : null}
      </Tabs>

      {/* Modal agregar diesel */}
      <Dialog open={fuelOpen} onOpenChange={setFuelOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Agregar carga de diesel</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 flex items-center gap-2 text-sm cursor-pointer border rounded-md p-3">
              <Checkbox checked={fuel.es_foraneo} onCheckedChange={c => setFuel({ ...fuel, es_foraneo: !!c })} />
              Ticket foráneo / estación externa (fuera de red empresa)
            </label>
            <div><Label>Litros</Label><Input type="number" step="0.1" value={fuel.litros} onChange={e => setFuel({ ...fuel, litros: +e.target.value })} /></div>
            <div><Label>Precio por litro</Label><Input type="number" step="0.1" value={fuel.precio_litro} onChange={e => setFuel({ ...fuel, precio_litro: +e.target.value })} /></div>
            <div className="col-span-2"><Label>Estación / ubicación</Label><Input value={fuel.ubicacion} onChange={e => setFuel({ ...fuel, ubicacion: e.target.value, estacion_nombre: e.target.value })} placeholder={fuel.es_foraneo ? "Gasolinera en ruta" : "Pemex GDL Norte"} /></div>
            <div className="col-span-2"><Label>Comprobante (opcional)</Label><Input type="file" accept="image/*,application/pdf" onChange={e => setFuelReceipt(e.target.files?.[0] ?? null)} /></div>
            <div className="col-span-2 bg-secondary p-3 rounded text-sm">Total: <span className="font-bold">{fmtMXN(fuel.litros * fuel.precio_litro)}</span></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setFuelOpen(false)}>Cancelar</Button><Button onClick={onAddFuel}>Registrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal agregar gasto o ingreso */}
      <Dialog
        open={expOpen}
        onOpenChange={(open) => {
          setExpOpen(open);
          if (!open) setExp(defaultExpForm());
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{exp.tipo === "ingreso" ? "Agregar ingreso" : "Agregar gasto"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Tipo</Label>
              <ToggleGroup
                type="single"
                value={exp.tipo}
                onValueChange={(v) => {
                  if (v !== "gasto" && v !== "ingreso") return;
                  setExp({
                    ...exp,
                    tipo: v,
                    visible_en_liquidacion: v === "ingreso" ? exp.visible_en_liquidacion : false,
                    pagado: v === "gasto" ? exp.pagado : false,
                    forma_pago: v === "gasto" ? exp.forma_pago : "",
                    genera_cxc: v === "gasto" ? exp.genera_cxc : false,
                  });
                }}
                className="justify-start"
              >
                <ToggleGroupItem value="gasto" className="px-4">Gasto</ToggleGroupItem>
                <ToggleGroupItem value="ingreso" className="px-4">Ingreso</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div>
              <Label>Categoría</Label>
              <Select value={exp.categoria} onValueChange={(v: ExpenseCategory) => setExp({ ...exp, categoria: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="casetas">Casetas</SelectItem>
                  <SelectItem value="refacciones">Refacciones</SelectItem>
                  <SelectItem value="hospedaje">Hospedaje</SelectItem>
                  <SelectItem value="comidas">Comidas</SelectItem>
                  <SelectItem value="otros">Otros</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>Descripción</Label><Input value={exp.descripcion} onChange={e => setExp({ ...exp, descripcion: e.target.value })} /></div>
            {exp.tipo === "gasto" && (
              <div>
                <Label>Proveedor</Label>
                <SupplierCombobox
                  suppliers={expenseSuppliers}
                  value={exp.supplier_id}
                  onChange={(supplierId) => setExp({ ...exp, supplier_id: supplierId })}
                  placeholder="Opcional — buscar proveedor…"
                />
              </div>
            )}
            <div><Label>Monto (MXN)</Label><Input type="number" min={0} step="1.00" value={exp.monto} onChange={e => setExp({ ...exp, monto: +e.target.value })} /></div>
            <div>
              <Label>Monto comprobado (MXN)</Label>
              <Input
                type="number"
                min={0}
                step="1.00"
                max={exp.monto || undefined}
                value={exp.monto_comprobado}
                onChange={e => setExp({ ...exp, monto_comprobado: +e.target.value })}
              />
            </div>
            {exp.tipo === "gasto" && (
              <>
                <div>
                  <Label>Método de pago</Label>
                  <Select value={exp.forma_pago || undefined} onValueChange={(v) => setExp({ ...exp, forma_pago: v })}>
                    <SelectTrigger><SelectValue placeholder="Selecciona…" /></SelectTrigger>
                    <SelectContent>
                      {FORMAS_PAGO_GASTO.map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={exp.pagado}
                    onCheckedChange={(c) => setExp({ ...exp, pagado: !!c })}
                  />
                  Ya está pagado
                </label>
                {exp.pagado && (
                  <p className="text-xs text-muted-foreground">
                    No se generará cuenta por pagar.
                  </p>
                )}
                <div className="rounded-md border p-3 space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Unidad: {truckById(trucks, trip.truck_id)?.numero_economico || "—"}
                  </p>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox
                      checked={exp.genera_cxc}
                      onCheckedChange={(c) => setExp({ ...exp, genera_cxc: !!c })}
                    />
                    Generar cuenta por cobrar
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Al habilitarlo se crea una cuenta por cobrar al cliente, con esta categoría y la unidad del viaje. El plazo sale de los días de crédito del cliente.
                  </p>
                </div>
              </>
            )}
            {exp.tipo === "ingreso" && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={exp.visible_en_liquidacion}
                  onCheckedChange={c => setExp({ ...exp, visible_en_liquidacion: !!c })}
                />
                Visible en liquidación
              </label>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setExpOpen(false); setExp(defaultExpForm()); }}>Cancelar</Button>
            <Button onClick={onAddExp}>Registrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal cerrar viaje */}
      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent className="max-w-lg gap-0 p-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b">
            <DialogTitle>Cerrar viaje {trip.folio}</DialogTitle>
            <DialogDescription>
              Confirma kilometraje de llegada, factura y notas finales antes de cerrar.
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 py-4 space-y-4">
            <TripFormSection title="Kilometraje" description="El km final debe ser mayor al de salida">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Km de salida</Label>
                  <Input type="number" readOnly value={trip.km_inicial} className="bg-muted" />
                </div>
                <div className="space-y-1.5">
                  <Label>Km final</Label>
                  <Input
                    type="number"
                    value={closeData.km_final}
                    onChange={(e) => setCloseData({ ...closeData, km_final: +e.target.value })}
                  />
                </div>
              </div>
              {closeData.km_final > trip.km_inicial ? (
                <p className="text-xs text-muted-foreground">
                  Recorrido estimado:{" "}
                  <span className="font-medium text-foreground">
                    {fmtNumber(closeData.km_final - trip.km_inicial)} km
                  </span>
                </p>
              ) : null}
            </TripFormSection>

            <TripFormSection title="Cierre administrativo">
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Fecha y hora de llegada</Label>
                  <Input
                    type="datetime-local"
                    value={closeData.fecha_llegada}
                    onChange={(e) => setCloseData({ ...closeData, fecha_llegada: e.target.value })}
                  />
                </div>
                {permiteTimbrar(parseModalidadCobro(trip.modalidad_cobro)) ? (
                  <div className="space-y-1.5">
                    <Label>Número de factura</Label>
                    <Input
                      value={closeData.num_factura}
                      onChange={(e) => setCloseData({ ...closeData, num_factura: e.target.value })}
                      placeholder="F-8826"
                    />
                  </div>
                ) : null}
              </div>
            </TripFormSection>

            <TripFormSection title="Notas" description="Observaciones internas al cerrar (opcional)">
              <Textarea
                value={closeData.notas}
                onChange={(e) => setCloseData({ ...closeData, notas: e.target.value })}
                placeholder="Ej. entrega completa, pendiente factura digital…"
                rows={3}
                maxLength={5000}
              />
            </TripFormSection>
          </div>
          <DialogFooter className="px-6 py-4 border-t bg-muted/30 sm:justify-end gap-2">
            <Button variant="outline" onClick={() => setCloseOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={onClose} className="bg-success text-success-foreground hover:bg-success/90">
              <Lock className="h-4 w-4 mr-2" />
              Cerrar viaje
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canEditTrip && (
        <EditTripDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          trip={trip}
          onSaved={onTripSaved}
        />
      )}
    </div>
  );
}