import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogUbicacionSelect } from "@/components/tlo/CatalogUbicacionSelect";
import { ClientUbicacionDialog } from "@/components/tlo/ClientUbicacionDialog";
import { ClientCombobox } from "@/components/tlo/ClientCombobox";
import { SatUbicacionCombobox } from "@/components/tlo/SatUbicacionCombobox";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiFetch, readJson } from "@/lib/api";
import {
  cancelarCartaPorte,
  createCartaPorte,
  downloadCartaPortePdfById,
  downloadCartaPorteXmlById,
  fetchCartaPorte,
  fetchCartasPorte,
  fetchDriver,
  fetchTrip,
  fetchTruck,
  fetchTenantUbicaciones,
  lookupSatClaveProducto,
  normalizeTrip,
  patchCartaPorteComentariosById,
  patchCartaPorteCliente,
  patchCartaPorteFolioById,
  previewCartaPorte,
  putCartaPorteConceptos,
  putTripUbicaciones,
  timbrarCartaPorte,
} from "@/lib/tloApi";
import { formatTripRoute, fmtMXNDecimal } from "@/lib/format";
import { keepFilledFiscal } from "@/lib/fiscalPrefill";
import {
  CLEARED_SAT_DOMICILIO,
  useRecalcularDomicilioPorCp,
} from "@/lib/recalcularDomicilioPorCp";
import { materialPeligrosoForCatalog, materialPeligrosoUiMode } from "@/lib/satCatalog";
import {
  cardHighlightClass,
  classifyCartaPorteIssues,
  empresaFiscalHint,
  fieldHighlightClass,
  firstErrorSection,
  timbradoValidationToast,
} from "@/lib/cartaPorteIssues";
import { cxcSyncNotice } from "@/lib/cxcSyncNotice";
import { aplicarParteEnFormulario, avisoParteDistinta, partesConOtroNombre } from "@/lib/cartaPorteReceptor";
import { correoComplementoBody } from "@/lib/paymentComplement";
import { condicionesPagoDesdeDias } from "@/lib/condicionesPago";
import type {
  CartaPorteRecord,
  ClientUbicacion,
  Driver,
  SatClaveProducto,
  Trip,
  TripCfdiConcepto,
  TripMercancia,
  TripUbicacion,
  Truck,
} from "@/types/tlo";
import { useAuth } from "@/context/AuthContext";
import { useCatalogs } from "@/context/TloContext";
import { driverById, truckById } from "@/lib/calc";
import { cn } from "@/lib/utils";
import {
  FileCheck,
  Plus,
  Trash2,
  Save,
  Stamp,
  AlertCircle,
  Download,
  Loader2,
  Truck as TruckIcon,
  User,
  Ban,
} from "lucide-react";
import { toast } from "sonner";
import { tripIsClosed, tripIsOpen } from "@/lib/tripStatus";
import { SatClaveProductoCombobox } from "@/components/tlo/SatClaveProductoCombobox";

/** c_ClaveProdServCP (Carta Porte) por defecto: Varilla corrugada. No usar 781018xx (CFDI servicio de transporte). 
 * ClaveProdServ CFDI ingreso: transporte de carga regional/nacional. 
*/
const DEFAULT_CLAVE_BIENES_TRANSP = "30102404";
const DEFAULT_CFDI_CLAVE_PROD_SERV = "78101802";
const DEFAULT_CFDI_CLAVE_UNIDAD = "E54";
const DEFAULT_CFDI_UNIDAD = "Viaje";

function cartasDeTrip(trip: Trip): CartaPorteRecord[] {
  if (trip.cartas_porte?.length) return trip.cartas_porte;
  return trip.carta_porte ? [trip.carta_porte] : [];
}

function pickDefaultCartaId(cartas: CartaPorteRecord[]): string | undefined {
  const borrador = [...cartas].reverse().find((c) => c.estatus === "borrador" || c.estatus === "error");
  if (borrador) return borrador.id;
  const timbradas = cartas.filter((c) => c.estatus === "timbrada");
  return timbradas[timbradas.length - 1]?.id ?? cartas[cartas.length - 1]?.id;
}

function cartaLabel(carta: CartaPorteRecord): string {
  return `Folio ${carta.folio_cfdi?.trim() || "sin folio"} · ${carta.estatus}`;
}

function mergeCartaIntoTrip(trip: Trip, record: CartaPorteRecord): Trip {
  const existing = cartasDeTrip(trip);
  const mergeOne = (carta: CartaPorteRecord): CartaPorteRecord => ({
    ...carta,
    ...record,
    ubicaciones: record.ubicaciones ?? carta.ubicaciones,
    mercancias: record.mercancias ?? carta.mercancias,
  });
  const cartas_porte = existing.some((c) => c.id === record.id)
    ? existing.map((c) => (c.id === record.id ? mergeOne(c) : c))
    : [...existing, record];
  return {
    ...trip,
    cartas_porte,
    carta_porte: trip.carta_porte?.id === record.id ? mergeOne(trip.carta_porte) : trip.carta_porte,
  };
}

function seedCfdiConceptos(trip: Trip, truck?: Truck, carta?: CartaPorteRecord): TripCfdiConcepto[] {
  if (carta?.cfdi_conceptos && carta.cfdi_conceptos.length > 0) {
    return carta.cfdi_conceptos.map((c) => ({ ...c }));
  }
  if (trip.cfdi_conceptos && trip.cfdi_conceptos.length > 0) {
    return trip.cfdi_conceptos.map((c) => ({ ...c }));
  }
  const equipo = truck?.numero_economico || truck?.placas || "";
  const ruta = formatTripRoute(trip);
  return [
    {
      clave_prod_serv: DEFAULT_CFDI_CLAVE_PROD_SERV,
      cantidad: 1,
      clave_unidad: DEFAULT_CFDI_CLAVE_UNIDAD,
      unidad: DEFAULT_CFDI_UNIDAD,
      descripcion: `Flete de ${ruta} Ref: ${trip.folio} Equipo: ${equipo}`,
      valor_unitario: Number(trip.tarifa) || 0,
      objeto_imp: "02",
    },
  ];
}

function emptyCfdiConcepto(): TripCfdiConcepto {
  return {
    clave_prod_serv: DEFAULT_CFDI_CLAVE_PROD_SERV,
    cantidad: 1,
    clave_unidad: DEFAULT_CFDI_CLAVE_UNIDAD,
    unidad: DEFAULT_CFDI_UNIDAD,
    descripcion: "",
    valor_unitario: 0,
    objeto_imp: "02",
  };
}

function conceptosSnapshot(rows: TripCfdiConcepto[]): string {
  return JSON.stringify(
    rows.map((c) => ({
      clave_prod_serv: c.clave_prod_serv,
      cantidad: c.cantidad,
      clave_unidad: c.clave_unidad,
      unidad: c.unidad,
      descripcion: c.descripcion,
      valor_unitario: c.valor_unitario,
      objeto_imp: c.objeto_imp ?? "02",
    })),
  );
}

const MOTIVOS_CANCELACION = [
  { value: "01", label: "01 — Comprobante emitido con errores con relación" },
  { value: "02", label: "02 — Comprobante emitido con errores sin relación" },
  { value: "03", label: "03 — No se llevó a cabo la operación" },
  { value: "04", label: "04 — Operación nominativa relacionada en una factura global" },
] as const;

type Props = {
  trip: Trip;
  clientId?: string;
  clientRfc?: string;
  clientName?: string;
  driver?: Driver;
  truck?: Truck;
  onTripUpdated: (trip: Trip) => void;
};

function formDesdeUbicacion(
  ubic: TripUbicacion | undefined,
  fallback: {
    rfc: string;
    nombre: string;
    calle: string;
    fecha: string;
    distancia?: number | "";
  },
) {
  return {
    ...emptyUbic(),
    rfc: ubic?.rfc || fallback.rfc,
    nombre: ubic?.nombre || fallback.nombre,
    calle: ubic?.calle || fallback.calle,
    colonia: ubic?.colonia || "",
    colonia_clave: ubic?.colonia_clave || "",
    municipio: ubic?.municipio || "",
    municipio_clave: ubic?.municipio_clave || "",
    localidad: ubic?.localidad || "",
    localidad_clave: ubic?.localidad_clave || "",
    estado: ubic?.estado || "",
    cp: ubic?.cp || "",
    numero_exterior: ubic?.numero_exterior || "",
    numero_interior: ubic?.numero_interior || "",
    pais: ubic?.pais || "MEX",
    client_ubicacion_id: ubic?.client_ubicacion_id,
    fecha_hora: fallback.fecha,
    distancia_km: fallback.distancia ?? "",
  };
}

const emptyUbic = () => ({
  rfc: "",
  nombre: "",
  calle: "",
  colonia: "",
  colonia_clave: "",
  municipio: "",
  municipio_clave: "",
  localidad: "",
  localidad_clave: "",
  estado: "",
  cp: "",
  numero_exterior: "",
  numero_interior: "",
  pais: "MEX",
  fecha_hora: new Date().toISOString().slice(0, 16),
  distancia_km: "" as string | number,
  client_ubicacion_id: "" as string | undefined,
});

const AUTOSAVE_MS = 400;

const SAT_ERROR_CODE = /\b(?:CFDI\d{3,}|CP\d{2,})\b/;

/** Separa el origen (SAT o Sicofi) del texto, incluido mensajes ya guardados sin prefijo. */
function splitPacError(message: string): { origin: "SAT" | "Sicofi" | null; text: string } {
  const prefixed = message.match(/^(SAT|Sicofi):\s*([\s\S]*)$/);
  if (prefixed) {
    return { origin: prefixed[1] as "SAT" | "Sicofi", text: prefixed[2] };
  }
  const clean = message.replace(/^Error:\s*/i, "").trim();
  if (SAT_ERROR_CODE.test(clean)) return { origin: "SAT", text: clean };
  if (/sicofi/i.test(clean)) {
    return { origin: "Sicofi", text: clean.replace(/^Sicofi\s*/i, "").trim() || clean };
  }
  return { origin: null, text: message };
}

type UbicacionDomicilioForm = {
  calle: string;
  numero_exterior: string;
  numero_interior: string;
  estado: string;
  municipio: string;
  municipio_clave: string;
  localidad: string;
  localidad_clave: string;
};

/** Calle, número, municipio y localidad son opcionales. Municipio y localidad usan el estado ya resuelto (catálogo o C.P.). */
function UbicacionDomicilioFields({
  idPrefix,
  form,
  disabled,
  onPatch,
  onBlur,
}: {
  idPrefix: string;
  form: UbicacionDomicilioForm;
  disabled: boolean;
  onPatch: (patch: Partial<UbicacionDomicilioForm>) => void;
  onBlur: () => void;
}) {
  return (
    <>
      <div>
        <Label htmlFor={`${idPrefix}-calle`}>Calle</Label>
        <Input
          id={`${idPrefix}-calle`}
          value={form.calle}
          onChange={(e) => onPatch({ calle: e.target.value })}
          onBlur={onBlur}
          disabled={disabled}
          placeholder="Opcional"
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label htmlFor={`${idPrefix}-numero-exterior`}>No. exterior</Label>
          <Input
            id={`${idPrefix}-numero-exterior`}
            value={form.numero_exterior}
            onChange={(e) => onPatch({ numero_exterior: e.target.value })}
            onBlur={onBlur}
            disabled={disabled}
            placeholder="Opcional"
          />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-numero-interior`}>No. interior</Label>
          <Input
            id={`${idPrefix}-numero-interior`}
            value={form.numero_interior}
            onChange={(e) => onPatch({ numero_interior: e.target.value })}
            onBlur={onBlur}
            disabled={disabled}
            placeholder="Opcional"
          />
        </div>
      </div>
      <div>
        <Label>Municipio</Label>
        <SatUbicacionCombobox
          kind="municipio"
          value={form.municipio_clave}
          descriptionHint={form.municipio}
          estado={form.estado}
          disabled={disabled}
          onSelect={(item) => onPatch({ municipio_clave: item.clave, municipio: item.descripcion })}
          onClear={() => onPatch({ municipio_clave: "", municipio: "" })}
        />
      </div>
      <div>
        <Label>Localidad</Label>
        <SatUbicacionCombobox
          kind="localidad"
          value={form.localidad_clave}
          descriptionHint={form.localidad}
          estado={form.estado}
          disabled={disabled}
          onSelect={(item) => onPatch({ localidad_clave: item.clave, localidad: item.descripcion })}
          onClear={() => onPatch({ localidad_clave: "", localidad: "" })}
        />
      </div>
    </>
  );
}

function CartaPorteErrorNotice({ message }: { message: string }) {
  const { origin, text } = splitPacError(message);
  return (
    <p className="text-destructive flex items-start gap-2">
      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
      <span>
        {origin && (
          <Badge variant="outline" className="mr-2 align-middle border-destructive/40 text-destructive">
            {origin}
          </Badge>
        )}
        {text}
      </span>
    </p>
  );
}

export function TripCartaPorte({
  trip,
  clientId,
  clientRfc,
  clientName,
  driver: driverProp,
  truck: truckProp,
  onTripUpdated,
}: Props) {
  const { hasPermission } = useAuth();
  const { drivers, trucks, clients, upsertDriver, upsertTruck } = useCatalogs(["drivers", "trucks", "clients"]);
  const canTimbrar = hasPermission("cartaporte.timbrar");
  const canCancelar = hasPermission("cartaporte.cancelar");
  const canViewCartaPorte = hasPermission("cartaporte.ver");
  const canEditCatalog = hasPermission("catalogos.editar");
  const cartas = useMemo(() => cartasDeTrip(trip), [trip]);
  const [cartaId, setCartaId] = useState<string | undefined>(() => pickDefaultCartaId(cartasDeTrip(trip)));
  const [creatingCarta, setCreatingCarta] = useState(false);
  const cp = cartas.find((c) => c.id === cartaId) ?? cartas[0];
  const cpTimbrada = cp?.estatus === "timbrada";
  const cartaEditable = cp?.estatus === "borrador" || cp?.estatus === "error";
  const tripFiscalReady = tripIsOpen(trip) || tripIsClosed(trip);
  const canFiscalEdit =
    cartaEditable &&
    tripFiscalReady &&
    (hasPermission("viajes.crear") || hasPermission("cartaporte.timbrar"));
  const canCatalogEdit = hasPermission("catalogos.editar");
  const receptorId = cp?.client_id || clientId || "";
  const receptor = clients.find((c) => c.id === receptorId);
  const receptorRfc =
    receptor?.rfc?.trim() || (receptorId && receptorId === clientId ? clientRfc : "") || "";
  const receptorNombre =
    receptor?.razon_social?.trim() || (receptorId && receptorId === clientId ? clientName : "") || "";
  const [savingCliente, setSavingCliente] = useState(false);
  const [parteConfirmOpen, setParteConfirmOpen] = useState(false);
  const syncPartesTrasClienteRef = useRef<(record: CartaPorteRecord) => void>(() => {});

  const [tipoTimbrado, setTipoTimbrado] = useState<"ingreso" | "traslado">("ingreso");
  const [usoCfdi, setUsoCfdi] = useState("G03");
  const [moneda, setMoneda] = useState("MXN");
  const [tipoCambio, setTipoCambio] = useState("");
  const [metodoPago, setMetodoPago] = useState("PPD");
  const [formaPago, setFormaPago] = useState("99");
  const [condicionesPago, setCondicionesPago] = useState("");
  const condicionesTouched = useRef(false);
  const [comentarios, setComentarios] = useState(cp?.comentarios ?? "");
  const [savingComentarios, setSavingComentarios] = useState(false);
  const [folio, setFolio] = useState(cp?.folio_cfdi ?? "");
  const [savingFolio, setSavingFolio] = useState(false);
  const folioTouched = useRef(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [motivoCancelacion, setMotivoCancelacion] = useState("02");
  const [folioSustitucion, setFolioSustitucion] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [correoConfirmOpen, setCorreoConfirmOpen] = useState(false);
  const [correoEmail, setCorreoEmail] = useState("");
  const clienteCorreo = useMemo(
    () => clients.find((c) => c.id === receptorId)?.email?.trim() ?? "",
    [clients, receptorId],
  );
  const clienteDiasCredito = clients.find((c) => c.id === receptorId)?.dias_credito;
  const correoAutoPrevio = useRef(clienteCorreo);

  useEffect(() => {
    if (condicionesTouched.current) return;
    setCondicionesPago(condicionesPagoDesdeDias(clienteDiasCredito));
  }, [clienteDiasCredito]);

  useEffect(() => {
    setCorreoEmail((actual) => {
      const trimmed = actual.trim();
      if (!trimmed || trimmed === correoAutoPrevio.current) return clienteCorreo;
      return actual;
    });
    correoAutoPrevio.current = clienteCorreo;
  }, [clienteCorreo]);

  const correoTimbrado = () =>
    correoComplementoBody(correoEmail.trim().length > 0, correoEmail, "");

  const timbradoBody = () => {
    const correo = tipoTimbrado === "ingreso" ? correoTimbrado() : { ok: true as const, fields: {} };
    return {
      tipo: tipoTimbrado,
      uso_cfdi: tipoTimbrado === "ingreso" ? usoCfdi : undefined,
      moneda: tipoTimbrado === "ingreso" ? moneda : undefined,
      tipo_cambio:
        tipoTimbrado === "ingreso" && moneda !== "MXN" && tipoCambio
          ? Number(tipoCambio)
          : undefined,
      metodo_pago: tipoTimbrado === "ingreso" ? metodoPago : undefined,
      forma_pago: tipoTimbrado === "ingreso" ? formaPago : undefined,
      condiciones_pago: tipoTimbrado === "ingreso" && condicionesPago ? condicionesPago : undefined,
      comentarios,
      folio: folio.trim() || undefined,
      ...(correo.ok ? correo.fields : {}),
    };
  };

  useEffect(() => {
    if (cartaId && cartas.some((c) => c.id === cartaId)) return;
    setCartaId(pickDefaultCartaId(cartas));
  }, [cartas, cartaId]);

  useEffect(() => {
    if (cartas.length > 0 || trip.carta_porte) return;
    let cancelled = false;
    void fetchCartaPorte(trip.id)
      .then(async () => {
        if (cancelled) return;
        const r = await apiFetch(`/trips/${trip.id}`);
        const j = await readJson<Record<string, unknown>>(r);
        onTripUpdated(normalizeTrip(j));
      })
      .catch(() => {
        // El usuario puede crear la primera factura con el botón.
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bootstrap una sola vez por viaje sin cartas
  }, [trip.id]);

  useEffect(() => {
    setComentarios(cp?.comentarios ?? "");
  }, [trip.id, cp?.id, cp?.comentarios]);

  useEffect(() => {
    setCorreoEmail(clienteCorreo);
    correoAutoPrevio.current = clienteCorreo;
    condicionesTouched.current = false;
    const condiciones = condicionesPagoDesdeDias(clienteDiasCredito);
    if (cp?.tipo_comprobante === "ingreso" || cp?.tipo_comprobante === "traslado") {
      setTipoTimbrado(cp.tipo_comprobante);
      setCondicionesPago(condiciones);
      return;
    }
    setTipoTimbrado("ingreso");
    setUsoCfdi("G03");
    setMoneda("MXN");
    setTipoCambio("");
    setMetodoPago("PPD");
    setFormaPago("99");
    setCondicionesPago(condiciones);
    // Al cambiar de factura, las condiciones salen del cliente de esa carta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cp?.id, cp?.tipo_comprobante]);

  useEffect(() => {
    folioTouched.current = false;
    const propio = cp?.folio_cfdi?.trim() ?? "";
    if (propio) {
      setFolio(propio);
      return;
    }
    if (cp?.folio_sugerido != null) {
      setFolio(String(cp.folio_sugerido));
      return;
    }
    setFolio("");
    if (!cp) return;
    let cancelled = false;
    void fetchCartasPorte(trip.id)
      .then((rows) => {
        if (cancelled || folioTouched.current) return;
        const row = rows.find((r) => r.id === cp.id);
        if (row?.folio_sugerido != null) setFolio(String(row.folio_sugerido));
      })
      .catch(() => {
        // El preview pide el folio si el campo sigue vacío.
      });
    return () => {
      cancelled = true;
    };
  }, [trip.id, cp?.id, cp?.folio_cfdi, cp?.folio_sugerido]);

  const saveComentarios = async () => {
    if (!canTimbrar || !cp) return;
    const next = comentarios.replace(/\|/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (next === (cp.comentarios ?? "")) return;
    setSavingComentarios(true);
    try {
      const record = await patchCartaPorteComentariosById(trip.id, cp.id, next);
      setComentarios(record.comentarios ?? "");
      onTripUpdated(mergeCartaIntoTrip(trip, record));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los comentarios");
    } finally {
      setSavingComentarios(false);
    }
  };

  const saveFolio = async (): Promise<boolean> => {
    if (!canTimbrar || cpTimbrada || !cp) return true;
    const next = folio.trim();
    if (next === (cp.folio_cfdi ?? "")) return true;
    setSavingFolio(true);
    try {
      const record = await patchCartaPorteFolioById(trip.id, cp.id, next);
      setFolio(record.folio_cfdi ?? next);
      onTripUpdated(mergeCartaIntoTrip(trip, record));
      return true;
    } catch (e) {
      const sugerido =
        e instanceof Error && "folio_sugerido" in e
          ? (e as Error & { folio_sugerido?: number }).folio_sugerido
          : undefined;
      if (typeof sugerido === "number") setFolio(String(sugerido));
      toast.error(e instanceof Error ? e.message : "No se pudo guardar el folio");
      return false;
    } finally {
      setSavingFolio(false);
    }
  };

  const saveCliente = async (nextId: string) => {
    if (!canFiscalEdit || !cp || !nextId || nextId === receptorId) return;
    setSavingCliente(true);
    try {
      await flushPendingSaves();
      const record = await patchCartaPorteCliente(trip.id, cp.id, nextId);
      condicionesTouched.current = false;
      syncPartesTrasClienteRef.current(record);
      onTripUpdated(mergeCartaIntoTrip(trip, record));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo cambiar el cliente de la factura");
    } finally {
      setSavingCliente(false);
    }
  };

  const handleNuevaFactura = async () => {
    if (!canTimbrar) return;
    setCreatingCarta(true);
    try {
      await flushPendingSaves();
      const record = await createCartaPorte(trip.id);
      const fresh = await fetchTrip(trip.id);
      onTripUpdated(fresh);
      setCartaId(record.id);
      toast.success("Factura creada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear la factura");
    } finally {
      setCreatingCarta(false);
    }
  };

  const driverLive = driverProp?.id
    ? (driverById(drivers, driverProp.id) ?? driverProp)
    : driverProp;
  const truckLive = truckProp?.id ? (truckById(trucks, truckProp.id) ?? truckProp) : truckProp;

  const cartaUbicaciones = cp?.ubicaciones ?? trip.ubicaciones;
  const cartaMercancias = cp?.mercancias ?? trip.mercancias;
  const fiscalKey = `${cp?.id ?? ""}:${[...(cartaUbicaciones ?? [])]
    .map((u) => u.id)
    .sort()
    .join(",")}`;
  const sortedUbics = useMemo(
    () => [...(cartaUbicaciones ?? [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
    [cartaUbicaciones],
  );
  const fiscalStopCount = 2;
  const origen = sortedUbics.find((u) => u.orden === 1) ?? sortedUbics.find((u) => u.tipo === "Origen");
  const destino =
    sortedUbics.filter((u) => u.orden > 1).pop() ??
    sortedUbics.find((u) => u.tipo === "Destino");

  const tripDistanciaKm = useMemo(() => {
    if (trip.km_final != null && trip.km_inicial != null) {
      return Math.max(0, Number(trip.km_final) - Number(trip.km_inicial));
    }
    return null;
  }, [trip.km_final, trip.km_inicial]);

  const defaultFechaSalida =
    origen?.fecha_hora?.slice(0, 16) || trip.fecha_salida.slice(0, 16);

  const [origenForm, setOrigenForm] = useState({
    ...emptyUbic(),
    rfc: origen?.rfc || receptorRfc || "",
    nombre: origen?.nombre || receptorNombre || "",
    calle: origen?.calle || trip.origen,
    colonia: origen?.colonia || "",
    colonia_clave: origen?.colonia_clave || "",
    municipio: origen?.municipio || "",
    municipio_clave: origen?.municipio_clave || "",
    localidad: origen?.localidad || "",
    localidad_clave: origen?.localidad_clave || "",
    estado: origen?.estado || "",
    cp: origen?.cp || "",
    numero_exterior: origen?.numero_exterior || "",
    numero_interior: origen?.numero_interior || "",
    pais: origen?.pais || "MEX",
    client_ubicacion_id: origen?.client_ubicacion_id,
    fecha_hora: defaultFechaSalida,
  });
  const [destinoForm, setDestinoForm] = useState({
    ...emptyUbic(),
    rfc: destino?.rfc || receptorRfc || "",
    nombre: destino?.nombre || receptorNombre || "",
    calle: destino?.calle || trip.destino,
    colonia: destino?.colonia || "",
    colonia_clave: destino?.colonia_clave || "",
    municipio: destino?.municipio || "",
    municipio_clave: destino?.municipio_clave || "",
    localidad: destino?.localidad || "",
    localidad_clave: destino?.localidad_clave || "",
    estado: destino?.estado || "",
    cp: destino?.cp || "",
    numero_exterior: destino?.numero_exterior || "",
    numero_interior: destino?.numero_interior || "",
    pais: destino?.pais || "MEX",
    client_ubicacion_id: destino?.client_ubicacion_id,
    distancia_km: destino?.distancia_km ?? tripDistanciaKm ?? "",
    // Misma fecha que salida por default: falla validación hasta que el usuario la ajuste
    fecha_hora: destino?.fecha_hora?.slice(0, 16) || defaultFechaSalida,
  });
  const [catalogUbicaciones, setCatalogUbicaciones] = useState<ClientUbicacion[]>([]);
  const skipCatalogEnrichRef = useRef(false);
  const [ubicDialogOpen, setUbicDialogOpen] = useState(false);
  const [ubicDialogTipo, setUbicDialogTipo] = useState<"origen" | "destino">("origen");
  const [ubicDialogInitialValues, setUbicDialogInitialValues] = useState<
    Partial<Omit<ClientUbicacion, "id" | "client_id">>
  >({});
  const [merc, setMerc] = useState({
    descripcion: "",
    cantidad: 1,
    unidad: "H87",
    peso_kg: 0,
    clave_prod_serv: DEFAULT_CLAVE_BIENES_TRANSP,
    material_peligroso: false,
  });
  const [mercCatalog, setMercCatalog] = useState<SatClaveProducto | null>(null);
  const [previewIssues, setPreviewIssues] = useState<string[]>([]);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [pacProveedor, setPacProveedor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [driverFiscal, setDriverFiscal] = useState({
    rfc: "",
    licencia_federal: "",
    licencia: "",
  });
  const [truckFiscal, setTruckFiscal] = useState({
    perm_sct: "",
    num_permiso_sct: "",
    config_vehicular: "",
    peso_bruto_vehicular: "" as string | number,
    aseguradora_resp_civil: "",
    poliza_resp_civil: "",
  });

  const [cfdiConceptos, setCfdiConceptos] = useState<TripCfdiConcepto[]>(() =>
    seedCfdiConceptos(trip, truckProp, cartasDeTrip(trip).find((c) => c.id === cartaId)),
  );
  const [savingConceptos, setSavingConceptos] = useState(false);
  const savedConceptosSnapshotRef = useRef(
    conceptosSnapshot(seedCfdiConceptos(trip, truckProp, cartasDeTrip(trip).find((c) => c.id === cartaId))),
  );

  useEffect(() => {
    const next = seedCfdiConceptos(trip, truckLive, cp);
    setCfdiConceptos(next);
    savedConceptosSnapshotRef.current = conceptosSnapshot(
      cp?.cfdi_conceptos && cp.cfdi_conceptos.length > 0
        ? cp.cfdi_conceptos
        : trip.cfdi_conceptos && trip.cfdi_conceptos.length > 0
          ? trip.cfdi_conceptos
          : next,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resincronizar al cambiar viaje, carta o conceptos persistidos
  }, [trip.id, cp?.id, cp?.cfdi_conceptos, trip.cfdi_conceptos]);

  const conceptosDirty =
    !(cp?.cfdi_conceptos?.length || trip.cfdi_conceptos?.length) ||
    conceptosSnapshot(cfdiConceptos) !== savedConceptosSnapshotRef.current;
  const conceptosSuma = useMemo(
    () =>
      Math.round(
        cfdiConceptos.reduce((s, c) => s + Number(c.valor_unitario || 0) * Number(c.cantidad || 1), 0) *
          100,
      ) / 100,
    [cfdiConceptos],
  );

  const updateCfdiConcepto = (index: number, patch: Partial<TripCfdiConcepto>) => {
    setCfdiConceptos((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const addCfdiConcepto = () => {
    setCfdiConceptos((rows) => [...rows, emptyCfdiConcepto()]);
  };

  const removeCfdiConcepto = (index: number) => {
    setCfdiConceptos((rows) => (rows.length <= 1 ? rows : rows.filter((_, i) => i !== index)));
  };

  const persistCfdiConceptos = async (): Promise<boolean> => {
    if (!canTimbrar || cpTimbrada || !cp) return false;
    const invalid = cfdiConceptos.find(
      (c) => !c.descripcion.trim() || !c.clave_prod_serv.trim() || Number(c.valor_unitario) < 0,
    );
    if (invalid) {
      toast.error("Completa clave, descripción y montos de los conceptos CFDI");
      return false;
    }
    if (conceptosSuma <= 0) {
      toast.error("La suma de conceptos debe ser mayor a 0");
      return false;
    }
    setSavingConceptos(true);
    try {
      const record = await putCartaPorteConceptos(trip.id, cp.id, cfdiConceptos);
      savedConceptosSnapshotRef.current = conceptosSnapshot(record.cfdi_conceptos ?? cfdiConceptos);
      const updated = await fetchTrip(trip.id);
      onTripUpdated(updated);
      toast.success("Conceptos CFDI guardados");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los conceptos");
      return false;
    } finally {
      setSavingConceptos(false);
    }
  };
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedSnapshotRef = useRef<string>("");
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const issueFlags = useMemo(
    () => classifyCartaPorteIssues(previewIssues, fiscalStopCount),
    [previewIssues, fiscalStopCount],
  );

  const materialPeligrosoMode = mercCatalog
    ? materialPeligrosoUiMode(mercCatalog.material_peligroso)
    : "hidden";

  const applyMercCatalog = useCallback((item: SatClaveProducto) => {
    setMercCatalog(item);
    setMerc((prev) => ({
      ...prev,
      clave_prod_serv: item.clave,
      descripcion: prev.descripcion.trim() ? prev.descripcion : item.descripcion,
      material_peligroso: materialPeligrosoForCatalog(item, prev.material_peligroso),
    }));
  }, []);

  const resetMercForm = useCallback(() => {
    setMerc({
      descripcion: "",
      cantidad: 1,
      unidad: "H87",
      peso_kg: 0,
      clave_prod_serv: DEFAULT_CLAVE_BIENES_TRANSP,
      material_peligroso: false,
    });
    void lookupSatClaveProducto(DEFAULT_CLAVE_BIENES_TRANSP).then((row) => {
      if (row) applyMercCatalog(row);
      else setMercCatalog(null);
    });
  }, [applyMercCatalog]);

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/tenant/fiscal")
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { pac_proveedor?: unknown };
        if (!cancelled) {
          setPacProveedor(typeof data.pac_proveedor === "string" ? data.pac_proveedor : null);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void lookupSatClaveProducto(DEFAULT_CLAVE_BIENES_TRANSP).then((row) => {
      if (row) applyMercCatalog(row);
    });
  }, [applyMercCatalog]);

  useEffect(() => {
    setDriverFiscal((prev) => ({
      rfc: keepFilledFiscal(driverLive?.rfc, prev.rfc),
      licencia_federal: keepFilledFiscal(driverLive?.licencia_federal, prev.licencia_federal),
      licencia: keepFilledFiscal(driverLive?.licencia, prev.licencia),
    }));
  }, [driverLive?.id, driverLive?.rfc, driverLive?.licencia_federal, driverLive?.licencia]);

  useEffect(() => {
    const id = driverLive?.id;
    if (!id) return;
    let cancelled = false;
    void fetchDriver(id)
      .then((d) => {
        if (cancelled) return;
        setDriverFiscal((prev) => ({
          rfc: keepFilledFiscal(d.rfc, prev.rfc),
          licencia_federal: keepFilledFiscal(d.licencia_federal, prev.licencia_federal),
          licencia: keepFilledFiscal(d.licencia, prev.licencia),
        }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [driverLive?.id]);

  useEffect(() => {
    setTruckFiscal((prev) => ({
      perm_sct: keepFilledFiscal(truckLive?.perm_sct, prev.perm_sct),
      num_permiso_sct: keepFilledFiscal(truckLive?.num_permiso_sct, prev.num_permiso_sct),
      config_vehicular: keepFilledFiscal(truckLive?.config_vehicular, prev.config_vehicular),
      peso_bruto_vehicular: keepFilledFiscal(
        truckLive?.peso_bruto_vehicular,
        prev.peso_bruto_vehicular,
      ),
      aseguradora_resp_civil: keepFilledFiscal(
        truckLive?.aseguradora_resp_civil,
        prev.aseguradora_resp_civil,
      ),
      poliza_resp_civil: keepFilledFiscal(truckLive?.poliza_resp_civil, prev.poliza_resp_civil),
    }));
  }, [
    truckLive?.id,
    truckLive?.perm_sct,
    truckLive?.num_permiso_sct,
    truckLive?.config_vehicular,
    truckLive?.peso_bruto_vehicular,
    truckLive?.aseguradora_resp_civil,
    truckLive?.poliza_resp_civil,
  ]);

  useEffect(() => {
    const id = truckLive?.id;
    if (!id) return;
    let cancelled = false;
    void fetchTruck(id)
      .then((t) => {
        if (cancelled) return;
        setTruckFiscal((prev) => ({
          perm_sct: keepFilledFiscal(t.perm_sct, prev.perm_sct),
          num_permiso_sct: keepFilledFiscal(t.num_permiso_sct, prev.num_permiso_sct),
          config_vehicular: keepFilledFiscal(t.config_vehicular, prev.config_vehicular),
          peso_bruto_vehicular: keepFilledFiscal(t.peso_bruto_vehicular, prev.peso_bruto_vehicular),
          aseguradora_resp_civil: keepFilledFiscal(
            t.aseguradora_resp_civil,
            prev.aseguradora_resp_civil,
          ),
          poliza_resp_civil: keepFilledFiscal(t.poliza_resp_civil, prev.poliza_resp_civil),
        }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [truckLive?.id]);

  useEffect(() => {
    void fetchTenantUbicaciones()
      .then(setCatalogUbicaciones)
      .catch(() => setCatalogUbicaciones([]));
  }, []);

  useEffect(() => {
    if (skipCatalogEnrichRef.current) {
      skipCatalogEnrichRef.current = false;
      return;
    }
    if (!catalogUbicaciones.length) return;
    const enrichFromCatalog = (
      prev: typeof origenForm,
    ): typeof origenForm => {
      if (!prev.client_ubicacion_id) return prev;
      const u = catalogUbicaciones.find((c) => c.id === prev.client_ubicacion_id);
      if (!u) return prev;
      return {
        ...prev,
        rfc: u.rfc || prev.rfc,
        nombre: u.razon_social || prev.nombre,
        calle: u.calle || prev.calle,
        colonia: u.colonia || prev.colonia,
        colonia_clave: u.colonia_clave || prev.colonia_clave,
        municipio: u.municipio || prev.municipio,
        municipio_clave: u.municipio_clave || prev.municipio_clave,
        localidad: u.localidad || prev.localidad,
        localidad_clave: u.localidad_clave || prev.localidad_clave,
        estado: u.estado || prev.estado,
        cp: u.cp || prev.cp,
        numero_exterior: u.numero_exterior || prev.numero_exterior,
        numero_interior: u.numero_interior || prev.numero_interior,
        pais: u.pais || prev.pais,
      };
    };
    setOrigenForm((prev) => enrichFromCatalog(prev));
    setDestinoForm((prev) => enrichFromCatalog(prev));
  }, [catalogUbicaciones]);

  useEffect(() => {
    lastSavedSnapshotRef.current = buildUbicSnapshot(origenForm, destinoForm);
  }, [trip.id, trip.ubicaciones]);

  useEffect(() => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const ubics = [...(cartaUbicaciones ?? [])].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
    const origenU = ubics.find((u) => u.orden === 1) ?? ubics.find((u) => u.tipo === "Origen");
    const destinoU =
      ubics.filter((u) => (u.orden ?? 0) > 1).pop() ?? ubics.find((u) => u.tipo === "Destino");
    const distancia =
      trip.km_final != null && trip.km_inicial != null
        ? Math.max(0, Number(trip.km_final) - Number(trip.km_inicial))
        : null;
    const fechaSalida = origenU?.fecha_hora?.slice(0, 16) || trip.fecha_salida.slice(0, 16);
    const nextOrigen = formDesdeUbicacion(origenU, {
      rfc: receptorRfc || "",
      nombre: receptorNombre || "",
      calle: trip.origen,
      fecha: fechaSalida,
    });
    const nextDestino = formDesdeUbicacion(destinoU, {
      rfc: receptorRfc || "",
      nombre: receptorNombre || "",
      calle: trip.destino,
      fecha: destinoU?.fecha_hora?.slice(0, 16) || fechaSalida,
      distancia: destinoU?.distancia_km ?? distancia ?? "",
    });
    setOrigenForm(nextOrigen);
    setDestinoForm(nextDestino);
    lastSavedSnapshotRef.current = JSON.stringify({ origen: nextOrigen, destino: nextDestino });
    // Solo al cambiar de factura o de filas guardadas. fiscalKey resume ese cambio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalKey]);

  syncPartesTrasClienteRef.current = (record) => {
    if (!record.ubicaciones) return;
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    const ubics = [...record.ubicaciones].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
    const origenU = ubics.find((u) => u.orden === 1) ?? ubics.find((u) => u.tipo === "Origen");
    const destinoU =
      ubics.filter((u) => (u.orden ?? 0) > 1).pop() ?? ubics.find((u) => u.tipo === "Destino");
    const origenAplicado = origenU ? aplicarParteEnFormulario(origenForm, origenU) : null;
    const destinoAplicado = destinoU ? aplicarParteEnFormulario(destinoForm, destinoU) : null;
    const nextOrigen = origenAplicado?.form ?? origenForm;
    const nextDestino = destinoAplicado?.form ?? destinoForm;
    setOrigenForm(nextOrigen);
    setDestinoForm(nextDestino);
    lastSavedSnapshotRef.current = JSON.stringify({ origen: nextOrigen, destino: nextDestino });
    const cambiadas = [
      origenAplicado?.cambioIdentidad ? "origen" : "",
      destinoAplicado?.cambioIdentidad ? "destino" : "",
    ].filter(Boolean);
    if (cambiadas.length === 0) return;
    const nuevo = clients.find((c) => c.id === record.client_id);
    const quien = nuevo?.razon_social?.trim() || "el cliente de esta factura";
    toast.warning(
      `RFC y razón social de ${cambiadas.join(" y ")} quedaron a nombre de ${quien}. La calle y el CP no cambiaron.`,
    );
  };

  useEffect(() => {
    if (!validationAttempted) return;
    const section = firstErrorSection(issueFlags, fiscalStopCount) ?? (previewIssues.length > 0 ? "avisos" : null);
    if (!section) return;
    sectionRefs.current[section]?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [validationAttempted, issueFlags, fiscalStopCount, previewIssues]);

  const llegadaNoPosterior = useMemo(() => {
    if (!origenForm.fecha_hora || !destinoForm.fecha_hora) return false;
    const salidaMs = new Date(origenForm.fecha_hora).getTime();
    const llegadaMs = new Date(destinoForm.fecha_hora).getTime();
    if (Number.isNaN(salidaMs) || Number.isNaN(llegadaMs)) return false;
    return llegadaMs <= salidaMs;
  }, [origenForm.fecha_hora, destinoForm.fecha_hora]);

  const partesDistintas = useMemo(
    () =>
      partesConOtroNombre(
        [
          { rol: "origen", rfc: origenForm.rfc, nombre: origenForm.nombre },
          { rol: "destino", rfc: destinoForm.rfc, nombre: destinoForm.nombre },
        ],
        { rfc: receptorRfc, nombre: receptorNombre },
      ),
    [origenForm.rfc, origenForm.nombre, destinoForm.rfc, destinoForm.nombre, receptorRfc, receptorNombre],
  );
  const avisoParte = avisoParteDistinta(partesDistintas, receptorNombre);

  const catalogForOrigen = catalogUbicaciones.filter(
    (u) => u.estatus !== "inactivo" && (u.tipo === "Origen" || u.tipo === "Ambos"),
  );
  const catalogForDestino = catalogUbicaciones.filter(
    (u) => u.estatus !== "inactivo" && (u.tipo === "Destino" || u.tipo === "Ambos"),
  );

  const reloadTrip = async () => {
    const r = await apiFetch(`/trips/${trip.id}`);
    const j = await readJson<Record<string, unknown>>(r);
    onTripUpdated(normalizeTrip(j));
  };

  const buildUbicSnapshot = (origen: typeof origenForm, destino: typeof destinoForm) =>
    JSON.stringify({ origen, destino });

  const toPayload = (body: ReturnType<typeof emptyUbic>, orden: number) => ({
    orden,
    rfc: body.rfc || undefined,
    nombre: body.nombre || undefined,
    calle: body.calle || undefined,
    colonia: body.colonia || undefined,
    colonia_clave: body.colonia_clave || undefined,
    municipio: body.municipio || undefined,
    municipio_clave: body.municipio_clave || undefined,
    localidad: body.localidad || undefined,
    localidad_clave: body.localidad_clave || undefined,
    estado: body.estado || undefined,
    cp: body.cp || undefined,
    numero_exterior: body.numero_exterior || undefined,
    numero_interior: body.numero_interior || undefined,
    pais: body.pais || undefined,
    distancia_km:
      orden === 1 || body.distancia_km === "" || body.distancia_km == null
        ? undefined
        : Number(body.distancia_km),
    fecha_hora: body.fecha_hora ? new Date(body.fecha_hora).toISOString() : undefined,
    client_ubicacion_id: body.client_ubicacion_id || undefined,
  });

  const persistUbicaciones = useCallback(async (opts?: { force?: boolean }) => {
    if (!canFiscalEdit || !cp?.id) return;
    const snapshot = buildUbicSnapshot(origenForm, destinoForm);
    if (!opts?.force && snapshot === lastSavedSnapshotRef.current) return;

    try {
      await putTripUbicaciones(trip.id, cp.id, [
        toPayload(origenForm, 1),
        toPayload(destinoForm, fiscalStopCount),
      ]);
      lastSavedSnapshotRef.current = snapshot;
      await reloadTrip();
    } catch {
      toast.error("No se pudieron guardar las ubicaciones");
    }
  }, [canFiscalEdit, cp?.id, destinoForm, fiscalStopCount, origenForm, trip.id]);

  const flushPendingSaves = useCallback(async (opts?: { force?: boolean }) => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    await persistUbicaciones(opts);
  }, [persistUbicaciones]);

  const persistUbicacionesRef = useRef(persistUbicaciones);
  persistUbicacionesRef.current = persistUbicaciones;

  const schedulePersistUbicaciones = useCallback(() => {
    if (!canFiscalEdit) return;
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      void persistUbicacionesRef.current();
    }, AUTOSAVE_MS);
  }, [canFiscalEdit]);

  const onUbicFieldBlur = () => {
    void flushPendingSaves();
  };

  const schedulePersistRef = useRef(schedulePersistUbicaciones);
  schedulePersistRef.current = schedulePersistUbicaciones;
  const [cpSaveTick, setCpSaveTick] = useState(0);

  useRecalcularDomicilioPorCp(origenForm.cp, origenForm.colonia_clave, (patch) => {
    setOrigenForm((prev) => (prev.cp.trim() === patch.cp ? { ...prev, ...patch } : prev));
    setCpSaveTick((tick) => tick + 1);
  });
  useRecalcularDomicilioPorCp(destinoForm.cp, destinoForm.colonia_clave, (patch) => {
    setDestinoForm((prev) => (prev.cp.trim() === patch.cp ? { ...prev, ...patch } : prev));
    setCpSaveTick((tick) => tick + 1);
  });

  useEffect(() => {
    if (cpSaveTick === 0) return;
    schedulePersistRef.current();
  }, [cpSaveTick]);

  const applyCatalogUbicacion = (
    tipo: "origen" | "destino",
    ubicacionId: string,
    catalog = catalogUbicaciones,
  ) => {
    const u = catalog.find((x) => x.id === ubicacionId);
    if (!u) return;
    const patch = {
      rfc: u.rfc || receptorRfc || "",
      nombre: u.razon_social || receptorNombre || "",
      calle: u.calle || "",
      colonia: u.colonia || "",
      colonia_clave: u.colonia_clave || "",
      municipio: u.municipio || "",
      municipio_clave: u.municipio_clave || "",
      localidad: u.localidad || "",
      localidad_clave: u.localidad_clave || "",
      estado: u.estado || "",
      cp: u.cp || "",
      numero_exterior: u.numero_exterior || "",
      numero_interior: u.numero_interior || "",
      pais: u.pais || "MEX",
      client_ubicacion_id: u.id,
    };
    if (tipo === "origen") {
      setOrigenForm((prev) => ({ ...prev, ...patch }));
    } else {
      setDestinoForm((prev) => ({ ...prev, ...patch }));
    }
    schedulePersistUbicaciones();
  };

  const tripUbicFormToCatalogInitial = (
    form: typeof origenForm,
    tipo: "origen" | "destino",
  ): Partial<Omit<ClientUbicacion, "id" | "client_id">> => ({
    nombre:
      form.calle.trim() ||
      form.nombre.trim() ||
      (tipo === "origen" ? "Origen" : "Destino"),
    rfc: form.rfc,
    razon_social: form.nombre,
    tipo: tipo === "origen" ? "Origen" : "Destino",
    calle: form.calle,
    colonia: form.colonia,
    colonia_clave: form.colonia_clave,
    municipio: form.municipio,
    municipio_clave: form.municipio_clave,
    localidad: form.localidad,
    localidad_clave: form.localidad_clave,
    estado: form.estado,
    cp: form.cp,
    numero_exterior: form.numero_exterior,
    numero_interior: form.numero_interior,
    pais: form.pais,
    estatus: "activo",
  });

  const openSaveUbicacionDialog = (tipo: "origen" | "destino") => {
    if (!receptorId) {
      toast.error("Selecciona el cliente de esta factura");
      return;
    }
    const form = tipo === "origen" ? origenForm : destinoForm;
    setUbicDialogTipo(tipo);
    setUbicDialogInitialValues(tripUbicFormToCatalogInitial(form, tipo));
    setUbicDialogOpen(true);
  };

  const onUbicacionCatalogSaved = async (ubicacion: ClientUbicacion, reused = false) => {
    const refreshed = await fetchTenantUbicaciones();
    if (reused) {
      // La fila ya existía: se enlaza el id pero se conserva lo que el usuario escribió.
      // El efecto de enriquecimiento pisaría esos campos con el catálogo, así que se omite una vez.
      skipCatalogEnrichRef.current = true;
      setCatalogUbicaciones(refreshed);
      const link = (prev: typeof origenForm) => ({ ...prev, client_ubicacion_id: ubicacion.id });
      if (ubicDialogTipo === "origen") setOrigenForm(link);
      else setDestinoForm(link);
      // El autoguardado usa el formulario ya enlazado (el cierre actual aún no lo ve).
      schedulePersistUbicaciones();
      return;
    }
    setCatalogUbicaciones(refreshed);
    applyCatalogUbicacion(ubicDialogTipo, ubicacion.id, refreshed);
    await flushPendingSaves();
  };

  const saveDriverFiscal = () => {
    if (!canCatalogEdit || !driverLive?.id) return Promise.resolve();
    const rfc = keepFilledFiscal(driverFiscal.rfc, driverLive.rfc ?? "");
    const licenciaFederal = keepFilledFiscal(
      driverFiscal.licencia_federal,
      driverLive.licencia_federal ?? "",
    );
    const licencia = keepFilledFiscal(driverFiscal.licencia, driverLive.licencia ?? "");
    const changed =
      rfc !== (driverLive.rfc || "") ||
      licenciaFederal !== (driverLive.licencia_federal || "") ||
      licencia !== (driverLive.licencia || "");
    if (!changed) return Promise.resolve();
    return upsertDriver({
      ...driverLive,
      rfc: rfc || undefined,
      licencia_federal: licenciaFederal || undefined,
      licencia: licencia || driverLive.licencia,
    });
  };

  const saveTruckFiscal = () => {
    if (!canCatalogEdit || !truckLive?.id) return Promise.resolve();
    const permSct = keepFilledFiscal(truckFiscal.perm_sct, truckLive.perm_sct ?? "");
    const numPermiso = keepFilledFiscal(truckFiscal.num_permiso_sct, truckLive.num_permiso_sct ?? "");
    const config = keepFilledFiscal(truckFiscal.config_vehicular, truckLive.config_vehicular ?? "");
    const pesoRaw = keepFilledFiscal(
      truckFiscal.peso_bruto_vehicular,
      truckLive.peso_bruto_vehicular ?? "",
    );
    const peso = pesoRaw === "" ? undefined : Number(pesoRaw);
    const aseguradora = keepFilledFiscal(
      truckFiscal.aseguradora_resp_civil,
      truckLive.aseguradora_resp_civil ?? "",
    );
    const poliza = keepFilledFiscal(truckFiscal.poliza_resp_civil, truckLive.poliza_resp_civil ?? "");
    const changed =
      permSct !== (truckLive.perm_sct || "") ||
      numPermiso !== (truckLive.num_permiso_sct || "") ||
      config !== (truckLive.config_vehicular || "") ||
      peso !== truckLive.peso_bruto_vehicular ||
      aseguradora !== (truckLive.aseguradora_resp_civil || "") ||
      poliza !== (truckLive.poliza_resp_civil || "");
    if (!changed) return Promise.resolve();
    return upsertTruck({
      ...truckLive,
      perm_sct: permSct || undefined,
      num_permiso_sct: numPermiso || undefined,
      config_vehicular: config || undefined,
      peso_bruto_vehicular: peso,
      aseguradora_resp_civil: aseguradora || undefined,
      poliza_resp_civil: poliza || undefined,
    });
  };

  const addMercancia = async () => {
    if (!merc.descripcion || merc.peso_kg <= 0) {
      toast.error("Captura descripción y peso");
      return;
    }
    if (!/^\d{8}$/.test(merc.clave_prod_serv.trim())) {
      toast.error("Selecciona una clave BienesTransp válida del catálogo SAT");
      return;
    }
    if (!mercCatalog || mercCatalog.clave !== merc.clave_prod_serv.trim()) {
      toast.error("La clave debe existir en el catálogo c_ClaveProdServCP");
      return;
    }
    const payload: Record<string, unknown> = {
      descripcion: merc.descripcion,
      cantidad: merc.cantidad,
      unidad: merc.unidad,
      peso_kg: merc.peso_kg,
      clave_prod_serv: merc.clave_prod_serv.trim(),
      cantidad_transportada: merc.cantidad,
    };
    if (mercCatalog.material_peligroso === "1") {
      payload.material_peligroso = true;
    } else if (mercCatalog.material_peligroso === "0,1") {
      payload.material_peligroso = merc.material_peligroso;
    }

    if (!cp?.id) return;
    const r = await apiFetch(`/trips/${trip.id}/cartas-porte/${cp.id}/mercancias`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      const j = await readJson<{ error?: string }>(r).catch((): { error?: string } => ({}));
      toast.error(j.error || "No se pudo agregar mercancía");
      return;
    }
    resetMercForm();
    toast.success("Mercancía agregada");
    await reloadTrip();
  };

  const removeMercancia = async (id: string) => {
    if (!cp?.id) return;
    const r = await apiFetch(`/trips/${trip.id}/cartas-porte/${cp.id}/mercancias/${id}`, { method: "DELETE" });
    if (!r.ok) return;
    await reloadTrip();
  };

  const suggestedStampedFilename = useCallback(
    (serie: string | undefined, folioCfdi: string | undefined, ext: "xml" | "pdf") => {
      const safe = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
      const factura = serie && folioCfdi ? `${safe(serie)}-${safe(folioCfdi)}` : "";
      const viaje = trip.folio?.trim() ? safe(trip.folio.trim()) : "";
      if (viaje && factura) return `${viaje}_${factura}.${ext}`;
      if (factura) return `${factura}.${ext}`;
      if (viaje) return `${viaje}-carta-porte.${ext}`;
      return undefined;
    },
    [trip.folio],
  );

  const handleDownloadXml = async (serie?: string, folioCfdi?: string) => {
    if (!cp) return;
    try {
      await downloadCartaPorteXmlById(trip.id, cp.id, suggestedStampedFilename(serie, folioCfdi, "xml"));
      toast.success("XML descargado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descargar el XML");
    }
  };

  const handleDownloadPdf = async (serie?: string, folioCfdi?: string) => {
    if (!cp) return;
    try {
      await downloadCartaPortePdfById(trip.id, cp.id, suggestedStampedFilename(serie, folioCfdi, "pdf"));
      toast.success("PDF descargado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descargar el PDF");
    }
  };

  const handleTimbrar = async (opts?: { confirmarParte?: boolean }) => {
    if (!canTimbrar || !cp) return;
    if (!opts?.confirmarParte && partesDistintas.length > 0) {
      setParteConfirmOpen(true);
      return;
    }
    setParteConfirmOpen(false);
    if (tipoTimbrado === "ingreso") {
      const correo = correoTimbrado();
      if (correo.ok === false) {
        toast.error(correo.error);
        return;
      }
    }
    setLoading(true);
    try {
      // Forzar persist para que el preview/backend valide el estado actual del formulario
      // (p. ej. fechas default iguales que aún no estaban en BD).
      await flushPendingSaves({ force: true });
      await saveDriverFiscal();
      await saveTruckFiscal();
      const folioOk = await saveFolio();
      if (!folioOk) return;

      if (tipoTimbrado === "ingreso" && (conceptosDirty || !cp.cfdi_conceptos?.length)) {
        const ok = await persistCfdiConceptos();
        if (!ok) return;
      }

      const preview = await previewCartaPorte(trip.id, cp.id, timbradoBody());
      const issues = preview.issues || [];
      setPreviewIssues(issues);

      if (!preview.valid) {
        setValidationAttempted(true);
        const notice = timbradoValidationToast(issues);
        toast.warning(notice.title, {
          description: notice.description,
          duration: notice.description ? 12000 : undefined,
          classNames: notice.description ? { description: "whitespace-pre-line" } : undefined,
        });
        return;
      }

      setValidationAttempted(false);
      try {
        const timbrado = await timbrarCartaPorte(trip.id, cp.id, timbradoBody());
        toast.success("Carta porte timbrada");
        const notice = cxcSyncNotice(timbrado.cxc_sync_error);
        if (notice) toast.error(`Factura timbrada, pero no se registró en Cuentas: ${notice}`);
        try {
          await downloadCartaPortePdfById(
            trip.id,
            cp.id,
            suggestedStampedFilename(timbrado.serie, timbrado.folio_cfdi, "pdf"),
          );
        } catch (e) {
          toast.warning(
            e instanceof Error ? e.message : "Timbrado correcto, pero no se pudo descargar el PDF",
          );
        }
        setPreviewIssues([]);
        await reloadTrip();
      } catch (e) {
        const sugerido =
          e instanceof Error && "folio_sugerido" in e
            ? (e as Error & { folio_sugerido?: number }).folio_sugerido
            : undefined;
        if (typeof sugerido === "number") setFolio(String(sugerido));
        toast.error(e instanceof Error ? e.message : "Error al timbrar");
        try {
          await reloadTrip();
        } catch {
          // El toast ya mostró el mensaje de este intento.
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancelar = async () => {
    if (!canCancelar || !cpTimbrada || !cp) return;
    if (!motivoCancelacion) {
      toast.error("Selecciona el motivo de cancelación");
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      const folioSust = folioSustitucion.trim();
      await cancelarCartaPorte(trip.id, cp.id, {
        motivo: motivoCancelacion,
        ...(folioSust ? { folio_sustitucion: folioSust } : {}),
      });
      toast.success("Factura cancelada");
      setCancelOpen(false);
      setFolioSustitucion("");
      setMotivoCancelacion("02");
      await reloadTrip();
    } catch (e) {
      setCancelError(e instanceof Error && e.message.trim() ? e.message : "Error al cancelar la factura");
    } finally {
      setCancelling(false);
    }
  };

  const statusBadge = () => {
    const s = cp?.estatus || "borrador";
    const map: Record<string, string> = {
      borrador: "secondary",
      timbrada: "default",
      cancelada: "outline",
      error: "destructive",
    };
    return <Badge variant={map[s] as "secondary"}>{s}</Badge>;
  };

  const fh = (flag: boolean) => fieldHighlightClass(flag, validationAttempted);
  const ch = (flag: boolean) => cardHighlightClass(flag, validationAttempted);

  const patchOrigen = (patch: Partial<typeof origenForm>) => {
    setOrigenForm((prev) => {
      if (patch.fecha_hora != null) {
        const prevFechaSalida = prev.fecha_hora;
        setDestinoForm((dPrev) => {
          // Si llegada aún refleja la salida (default), mantenerlas alineadas
          if (!dPrev.fecha_hora || dPrev.fecha_hora === prevFechaSalida) {
            return { ...dPrev, fecha_hora: patch.fecha_hora! };
          }
          return dPrev;
        });
      }
      return { ...prev, ...patch };
    });
    schedulePersistUbicaciones();
  };

  const patchDestino = (patch: Partial<typeof destinoForm>) => {
    setDestinoForm((prev) => ({ ...prev, ...patch }));
    schedulePersistUbicaciones();
  };

  const origenLinkedCatalog = !!origenForm.client_ubicacion_id;
  const destinoLinkedCatalog = !!destinoForm.client_ubicacion_id;
  const showSaveOrigenUbic = canFiscalEdit && canEditCatalog && !origenLinkedCatalog;
  const showSaveDestinoUbic = canFiscalEdit && canEditCatalog && !destinoLinkedCatalog;
  const clientesFactura = clients.filter((c) => c.estatus !== "inactivo");
  const receptorExtra =
    receptor && receptor.estatus === "inactivo"
      ? [{ value: receptor.id, label: `${receptor.razon_social} (inactivo)` }]
      : !receptor && receptorId
        ? [{ value: receptorId, label: receptorNombre || "Cliente de la factura" }]
        : [];

  return (
    <div className="space-y-4">
      <Card className="tlo-shadow-md">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <FileCheck className="h-4 w-4" /> Carta Porte SAT
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {cartas.length > 0 && (
              <Select
                value={cp?.id}
                onValueChange={(id) => {
                  void (async () => {
                    await flushPendingSaves();
                    setCartaId(id);
                  })();
                }}
              >
                <SelectTrigger className="w-[220px] h-8 text-xs">
                  <SelectValue placeholder="Selecciona factura" />
                </SelectTrigger>
                <SelectContent>
                  {cartas.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {cartaLabel(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {canTimbrar && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={creatingCarta || loading}
                onClick={() => void handleNuevaFactura()}
              >
                {creatingCarta ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Nueva factura
              </Button>
            )}
            {statusBadge()}
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {validationAttempted && previewIssues.length > 0 && (
            <div
              ref={(el) => {
                sectionRefs.current.avisos = el;
              }}
              className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
            >
              <p className="font-medium text-destructive">No se pudo timbrar</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {previewIssues.map((issue, index) => (
                  <li key={`${issue}-${index}`}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          {issueFlags.hasEmpresaIssues && validationAttempted && (
            <div
              ref={(el) => {
                sectionRefs.current.empresa = el;
              }}
              className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
            >
              <p className="font-medium text-destructive">Datos de empresa incompletos</p>
              <p className="text-muted-foreground mt-1">
                {empresaFiscalHint(pacProveedor)}{" "}
                <Link to="/empresa" className="text-primary underline">
                  Empresa → Datos fiscales
                </Link>
                .
              </p>
            </div>
          )}
          {issueFlags.hasClienteIssues && validationAttempted && (
            <div
              ref={(el) => {
                sectionRefs.current.cliente = el;
              }}
              className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
            >
              <p className="font-medium text-destructive">Datos del cliente incompletos</p>
              <p className="text-muted-foreground mt-1">
                Completa RFC, régimen y código postal fiscal en{" "}
                <Link to="/clientes" className="text-primary underline">
                  Clientes
                </Link>
                .
              </p>
            </div>
          )}
          {issueFlags.hasPacIssues && validationAttempted && (
            <div
              ref={(el) => {
                sectionRefs.current.pac = el;
              }}
              className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
            >
              <p className="font-medium text-destructive">Acceso a Sicofi incompleto</p>
              <p className="text-muted-foreground mt-1">
                Configura usuario y contraseña de Sicofi en{" "}
                <Link to="/empresa" className="text-primary underline">
                  Empresa → Datos fiscales
                </Link>
                .
              </p>
            </div>
          )}
          {issueFlags.hasTripStatusIssue && validationAttempted && (
            <p className="text-destructive text-xs">
              El viaje debe estar en estado <strong>en curso</strong> o <strong>cerrado</strong> para
              timbrar.
            </p>
          )}
          {cp?.id_ccp && (
            <p>
              <span className="text-muted-foreground">IdCCP:</span>{" "}
              <span className="font-mono text-xs">{cp.id_ccp}</span>
            </p>
          )}
          {cp?.uuid && (
            <p>
              <span className="text-muted-foreground">UUID:</span>{" "}
              <span className="font-mono">{cp.uuid}</span>
            </p>
          )}
          {cp && (
            <p>
              <span className="text-muted-foreground">Transporte internacional:</span>{" "}
              {sortedUbics.some((u) => {
                const pais = (u.pais || "MEX").trim().toUpperCase();
                return pais !== "MEX" && pais !== "MX" && pais !== "MEXICO" && pais !== "MÉXICO";
              })
                ? "Sí"
                : "No"}
            </p>
          )}
          {cp?.error_mensaje && <CartaPorteErrorNotice message={cp.error_mensaje} />}
          <div className="rounded-md border bg-muted/50 p-3 space-y-1.5">
            <Label>Cliente de esta factura</Label>
            <ClientCombobox
              clients={clientesFactura}
              value={receptorId}
              disabled={!canFiscalEdit || savingCliente || !cp}
              onChange={(id) => void saveCliente(id)}
              extraOptions={receptorExtra}
              placeholder="Seleccionar cliente…"
            />
            <p className="text-xs text-muted-foreground">
              Es a quién se le cobra esta factura. Si origen o destino todavía tienen el RFC de ese cliente, al cambiarlo se actualizan el RFC y la razón social. La calle no cambia.
            </p>
            {cartaEditable && avisoParte ? (
              <p className="text-xs text-amber-800 dark:text-amber-300">{avisoParte}</p>
            ) : null}
          </div>
          <div className="rounded-md border bg-muted/50 p-3 space-y-1.5">
            <Label htmlFor="cp-folio">Folio</Label>
            <Input
              id="cp-folio"
              inputMode="numeric"
              value={folio}
              disabled={!canTimbrar || cpTimbrada || loading || savingFolio}
              onChange={(e) => {
                folioTouched.current = true;
                setFolio(e.target.value.replace(/\D/g, ""));
              }}
              onBlur={() => void saveFolio()}
            />
            <p className="text-xs text-muted-foreground">
              Es el folio de esta carta. Sicofi lo timbra tal cual. Si ya timbraron en el portal, anota aquí el folio que debe llevar esta factura.
            </p>
          </div>
          <div className="rounded-md border bg-muted/50 p-3 space-y-1.5">
            <Label htmlFor="cp-comentarios">Comentarios</Label>
            <Textarea
              id="cp-comentarios"
              value={comentarios}
              maxLength={100}
              rows={2}
              placeholder="Referencia de remisiones del cliente"
              disabled={!canTimbrar || loading || savingComentarios}
              onChange={(e) => setComentarios(e.target.value.slice(0, 100))}
              onBlur={() => void saveComentarios()}
            />
            <p className="text-xs text-muted-foreground">
              Se envía a Sicofi al timbrar y se imprime debajo del total en letra. Si lo cambias después de timbrar, solo cambia el PDF de este sistema. {comentarios.length}/100
            </p>
          </div>
          {canTimbrar && !cpTimbrada && (
            <div className="grid sm:grid-cols-2 gap-3 rounded-md border bg-muted/50 p-3">
              <div>
                <Label>Tipo de comprobante</Label>
                <Select
                  value={tipoTimbrado}
                  onValueChange={(v) => setTipoTimbrado(v as "ingreso" | "traslado")}
                  disabled={loading}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="traslado">Traslado (T)</SelectItem>
                    <SelectItem value="ingreso">Factura de ingreso (FA)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {tipoTimbrado === "ingreso" && (
                <>
                  <div>
                    <Label>Uso CFDI receptor</Label>
                    <Input value={usoCfdi} onChange={(e) => setUsoCfdi(e.target.value)} placeholder="G03" />
                  </div>
                  <div>
                    <Label>Moneda</Label>
                    <Select value={moneda} onValueChange={setMoneda}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="MXN">MXN</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {moneda !== "MXN" && (
                    <div>
                      <Label>Tipo de cambio</Label>
                      <Input value={tipoCambio} onChange={(e) => setTipoCambio(e.target.value)} placeholder="17.29" />
                    </div>
                  )}
                  <div>
                    <Label>Método pago</Label>
                    <Input value={metodoPago} onChange={(e) => setMetodoPago(e.target.value)} placeholder="PPD" />
                  </div>
                  <div>
                    <Label>Forma pago</Label>
                    <Input value={formaPago} onChange={(e) => setFormaPago(e.target.value)} placeholder="99" />
                  </div>
                  <div className="sm:col-span-2">
                    <Label>Condiciones de pago</Label>
                    <Input
                      value={condicionesPago}
                      onChange={(e) => {
                        condicionesTouched.current = true;
                        setCondicionesPago(e.target.value);
                      }}
                      placeholder="CREDITO 30 DIAS"
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-2 pt-2 border-t">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Label>Conceptos de factura</Label>
                        <p className="text-xs text-muted-foreground">
                          Las líneas se guardan en esta factura.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={addCfdiConcepto}
                          disabled={loading || savingConceptos}
                        >
                          <Plus className="h-4 w-4" />
                          Agregar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void persistCfdiConceptos()}
                          disabled={loading || savingConceptos || !conceptosDirty}
                        >
                          {savingConceptos ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )}
                          Guardar conceptos
                        </Button>
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="min-w-[7rem]">Clave</TableHead>
                            <TableHead className="min-w-[4rem]">Cant.</TableHead>
                            <TableHead className="min-w-[4rem]">Unidad</TableHead>
                            <TableHead className="min-w-[28rem] w-[40%]">Descripción</TableHead>
                            <TableHead className="min-w-[7rem]">Importe</TableHead>
                            <TableHead className="w-10" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {cfdiConceptos.map((row, idx) => (
                            <TableRow key={idx}>
                              <TableCell className="align-top">
                                <Input
                                  value={row.clave_prod_serv}
                                  onChange={(e) =>
                                    updateCfdiConcepto(idx, { clave_prod_serv: e.target.value })
                                  }
                                  className="h-8 font-mono text-xs"
                                />
                              </TableCell>
                              <TableCell className="align-top">
                                <Input
                                  type="number"
                                  min={0.01}
                                  step="0.01"
                                  value={row.cantidad}
                                  onChange={(e) =>
                                    updateCfdiConcepto(idx, {
                                      cantidad: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="h-8"
                                />
                              </TableCell>
                              <TableCell className="align-top">
                                <Input
                                  value={row.clave_unidad}
                                  onChange={(e) =>
                                    updateCfdiConcepto(idx, {
                                      clave_unidad: e.target.value,
                                      unidad:
                                        e.target.value === "E54"
                                          ? "Viaje"
                                          : e.target.value === "E48"
                                            ? "Unidad de servicio"
                                            : row.unidad,
                                    })
                                  }
                                  className="h-8 font-mono text-xs"
                                  title={row.unidad}
                                />
                              </TableCell>
                              <TableCell className="align-top min-w-[28rem] w-[40%]">
                                <Textarea
                                  value={row.descripcion}
                                  onChange={(e) =>
                                    updateCfdiConcepto(idx, { descripcion: e.target.value })
                                  }
                                  rows={3}
                                  className="min-h-[4.5rem] resize-y text-sm"
                                />
                              </TableCell>
                              <TableCell className="align-top">
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={row.valor_unitario}
                                  onChange={(e) =>
                                    updateCfdiConcepto(idx, {
                                      valor_unitario: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="h-8"
                                />
                              </TableCell>
                              <TableCell className="align-top">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-destructive"
                                  disabled={cfdiConceptos.length <= 1 || loading || savingConceptos}
                                  onClick={() => removeCfdiConcepto(idx)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <p className="text-sm">
                      <span className="text-muted-foreground">Suma:</span>{" "}
                      <span className="font-medium">{fmtMXNDecimal(conceptosSuma)}</span>
                      {conceptosDirty ? (
                        <span className="text-amber-700 dark:text-amber-400 text-xs ml-2">
                          (sin guardar)
                        </span>
                      ) : null}
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            {canTimbrar && !cpTimbrada && (
              <Button
                size="sm"
                onClick={() => {
                  if (tipoTimbrado === "ingreso") {
                    if (!correoEmail.trim() && clienteCorreo) setCorreoEmail(clienteCorreo);
                    setCorreoConfirmOpen(true);
                    return;
                  }
                  void handleTimbrar();
                }}
                disabled={loading || savingConceptos}
                className="bg-primary text-primary-foreground"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Timbrando…
                  </>
                ) : (
                  <>
                    <Stamp className="h-4 w-4" />
                    Timbrar
                  </>
                )}
              </Button>
            )}
            {canViewCartaPorte && (cp?.has_xml || cpTimbrada) && (
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void handleDownloadXml(cp?.serie, cp?.folio_cfdi)}
              >
                <Download className="h-4 w-4 mr-1" /> XML
              </Button>
            )}
            {canViewCartaPorte && (cp?.has_pdf || cpTimbrada) && (
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void handleDownloadPdf(cp?.serie, cp?.folio_cfdi)}
              >
                <Download className="h-4 w-4 mr-1" /> PDF
              </Button>
            )}
            {canCancelar && cpTimbrada && (
              <Button
                variant="destructive"
                size="sm"
                disabled={loading || cancelling}
                onClick={() => setCancelOpen(true)}
              >
                <Ban className="h-4 w-4 mr-1" /> Cancelar
              </Button>
            )}
          </div>
          {previewIssues.length > 0 && (
            <ul className="mt-2 text-xs text-warning-foreground bg-warning/10 rounded p-3 list-disc pl-5">
              {previewIssues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card
          ref={(el) => {
            sectionRefs.current.driver = el;
          }}
          className={cn("tlo-shadow-md bg-muted/50", ch(issueFlags.driver.highlight))}
        >
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <User className="h-4 w-4" /> Operador asignado
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <p className="font-medium">{driverLive?.nombre || "—"}</p>
            {issueFlags.driver.unassigned && validationAttempted && (
              <p className="text-xs text-destructive">Asigna un operador al viaje</p>
            )}
            <div>
              <Label>RFC</Label>
              <Input
                value={driverFiscal.rfc}
                onChange={(e) => setDriverFiscal((p) => ({ ...p, rfc: e.target.value.toUpperCase() }))}
                onBlur={saveDriverFiscal}
                disabled={!canCatalogEdit || !driverLive?.id}
                className={fh(issueFlags.driver.rfc)}
              />
              {!driverFiscal.rfc.trim() && driverLive?.id ? (
                <p className="text-xs text-muted-foreground mt-1">
                  No está en la ficha del operador.{" "}
                  <Link to={`/operadores?open=${driverLive.id}`} className="underline">
                    Abrir ficha
                  </Link>
                </p>
              ) : null}
            </div>
            <div>
              <Label>Lic. federal</Label>
              <Input
                value={driverFiscal.licencia_federal}
                onChange={(e) =>
                  setDriverFiscal((p) => ({ ...p, licencia_federal: e.target.value }))
                }
                onBlur={saveDriverFiscal}
                disabled={!canCatalogEdit || !driverLive?.id}
                className={fh(issueFlags.driver.licencia)}
              />
            </div>
            <div>
              <Label>Licencia (alternativa)</Label>
              <Input
                value={driverFiscal.licencia}
                onChange={(e) => setDriverFiscal((p) => ({ ...p, licencia: e.target.value }))}
                onBlur={saveDriverFiscal}
                disabled={!canCatalogEdit || !driverLive?.id}
                className={fh(issueFlags.driver.licencia)}
              />
            </div>
            {!canCatalogEdit && (
              <p className="text-xs text-muted-foreground">Requiere permiso catalogos.editar</p>
            )}
          </CardContent>
        </Card>

        <Card
          ref={(el) => {
            sectionRefs.current.truck = el;
          }}
          className={cn("tlo-shadow-md", ch(issueFlags.truck.highlight))}
        >
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <TruckIcon className="h-4 w-4" /> Unidad asignada
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <p className="font-medium">
              {truckLive?.numero_economico || "—"} · {truckLive?.placas || "—"}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Permiso SCT</Label>
                <Input
                  value={truckFiscal.perm_sct}
                  onChange={(e) => setTruckFiscal((p) => ({ ...p, perm_sct: e.target.value }))}
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.perm_sct)}
                  placeholder="TPAF01"
                />
              </div>
              <div>
                <Label>No. permiso SCT</Label>
                <Input
                  value={truckFiscal.num_permiso_sct}
                  onChange={(e) =>
                    setTruckFiscal((p) => ({ ...p, num_permiso_sct: e.target.value }))
                  }
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.num_permiso_sct)}
                />
              </div>
              <div>
                <Label>Config. vehicular</Label>
                <Input
                  value={truckFiscal.config_vehicular}
                  onChange={(e) =>
                    setTruckFiscal((p) => ({ ...p, config_vehicular: e.target.value }))
                  }
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.config_vehicular)}
                  placeholder="C2"
                />
              </div>
              <div>
                <Label>Peso bruto (kg)</Label>
                <Input
                  type="number"
                  value={truckFiscal.peso_bruto_vehicular}
                  onChange={(e) =>
                    setTruckFiscal((p) => ({
                      ...p,
                      peso_bruto_vehicular: e.target.value,
                    }))
                  }
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.peso_bruto_vehicular)}
                />
              </div>
              <div>
                <Label>Aseguradora RC</Label>
                <Input
                  value={truckFiscal.aseguradora_resp_civil}
                  onChange={(e) =>
                    setTruckFiscal((p) => ({ ...p, aseguradora_resp_civil: e.target.value }))
                  }
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.aseguradora_resp_civil)}
                />
              </div>
              <div>
                <Label>Póliza RC</Label>
                <Input
                  value={truckFiscal.poliza_resp_civil}
                  onChange={(e) =>
                    setTruckFiscal((p) => ({ ...p, poliza_resp_civil: e.target.value }))
                  }
                  onBlur={saveTruckFiscal}
                  disabled={!canCatalogEdit || !truckLive?.id}
                  className={fh(issueFlags.truck.poliza_resp_civil)}
                />
              </div>
            </div>
            {!canCatalogEdit && (
              <p className="text-xs text-muted-foreground">Requiere permiso catalogos.editar</p>
            )}
            {truckLive?.id &&
            (!truckFiscal.perm_sct.trim() ||
              !truckFiscal.num_permiso_sct.trim() ||
              !truckFiscal.config_vehicular.trim() ||
              String(truckFiscal.peso_bruto_vehicular).trim() === "" ||
              !truckFiscal.aseguradora_resp_civil.trim() ||
              !truckFiscal.poliza_resp_civil.trim()) ? (
              <p className="text-xs text-muted-foreground">
                Estos datos salen de la ficha del camión. Si faltan, al salir del campo se guardan en esa unidad.{" "}
                <Link to={`/camiones?open=${truckLive.id}`} className="underline">
                  Abrir ficha
                </Link>
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card
          ref={(el) => {
            sectionRefs.current.origen = el;
          }}
          className={cn("tlo-shadow-md bg-muted/50", ch(issueFlags.origen.highlight))}
        >
          <CardHeader>
            <CardTitle className="text-sm">Ubicación origen</CardTitle>
            {origen?.id_ubicacion_sat && (
              <p className="text-xs text-muted-foreground font-mono">ID: {origen.id_ubicacion_sat}</p>
            )}
          </CardHeader>
          <CardContent className="grid gap-2">
            {catalogForOrigen.length > 0 && canFiscalEdit ? (
              <div>
                <Label>Cargar desde catálogo</Label>
                <CatalogUbicacionSelect
                  rows={catalogForOrigen}
                  value={origenForm.client_ubicacion_id}
                  onChange={(id) => {
                    if (!id) {
                      patchOrigen({ client_ubicacion_id: undefined });
                      return;
                    }
                    applyCatalogUbicacion("origen", id);
                  }}
                />
              </div>
            ) : null}
            {showSaveOrigenUbic ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => openSaveUbicacionDialog("origen")}
              >
                <Save className="h-4 w-4 mr-2" />
                Guardar ubicación
              </Button>
            ) : null}
            <div>
              <Label>RFC</Label>
              <Input
                value={origenForm.rfc}
                onChange={(e) => patchOrigen({ rfc: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit || origenLinkedCatalog}
                readOnly={origenLinkedCatalog}
                className={cn(fh(issueFlags.origen.rfc), origenLinkedCatalog && "bg-muted")}
              />
            </div>
            <div>
              <Label>Razón social</Label>
              <Input
                value={origenForm.nombre}
                onChange={(e) => patchOrigen({ nombre: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit || origenLinkedCatalog}
                readOnly={origenLinkedCatalog}
                className={cn(fh(issueFlags.origen.nombre), origenLinkedCatalog && "bg-muted")}
              />
            </div>
            <div>
              <Label>CP</Label>
              <Input
                value={origenForm.cp}
                onChange={(e) =>
                  patchOrigen({ cp: e.target.value, ...CLEARED_SAT_DOMICILIO })
                }
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit}
                className={fh(issueFlags.origen.cp)}
              />
            </div>
            <UbicacionDomicilioFields
              idPrefix="origen"
              form={origenForm}
              disabled={!canFiscalEdit}
              onPatch={patchOrigen}
              onBlur={onUbicFieldBlur}
            />
            <div>
              <Label>Colonia</Label>
              <SatUbicacionCombobox
                kind="colonia"
                value={origenForm.colonia_clave}
                descriptionHint={origenForm.colonia}
                cp={origenForm.cp}
                disabled={!canFiscalEdit}
                onSelect={(item) =>
                  patchOrigen({ colonia_clave: item.clave, colonia: item.descripcion })
                }
                onClear={() => patchOrigen({ colonia_clave: "", colonia: "" })}
              />
            </div>
            <div>
              <Label>Fecha/hora salida</Label>
              <Input
                type="datetime-local"
                value={origenForm.fecha_hora}
                onChange={(e) => patchOrigen({ fecha_hora: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit}
              />
            </div>
          </CardContent>
        </Card>

        <Card
          ref={(el) => {
            sectionRefs.current.destino = el;
          }}
          className={cn("tlo-shadow-md", ch(issueFlags.stops[fiscalStopCount]?.highlight ?? false))}
        >
          <CardHeader>
            <CardTitle className="text-sm">Ubicación entrega</CardTitle>
            {destino?.id_ubicacion_sat && (
              <p className="text-xs text-muted-foreground font-mono">ID: {destino.id_ubicacion_sat}</p>
            )}
          </CardHeader>
          <CardContent className="grid gap-2">
            {catalogForDestino.length > 0 && canFiscalEdit ? (
              <div>
                <Label>Cargar desde catálogo</Label>
                <CatalogUbicacionSelect
                  rows={catalogForDestino}
                  value={destinoForm.client_ubicacion_id}
                  onChange={(id) => {
                    if (!id) {
                      patchDestino({ client_ubicacion_id: undefined });
                      return;
                    }
                    applyCatalogUbicacion("destino", id);
                  }}
                />
              </div>
            ) : null}
            {showSaveDestinoUbic ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => openSaveUbicacionDialog("destino")}
              >
                <Save className="h-4 w-4 mr-2" />
                Guardar ubicación
              </Button>
            ) : null}
            <div>
              <Label>RFC</Label>
              <Input
                value={destinoForm.rfc}
                onChange={(e) => patchDestino({ rfc: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit || destinoLinkedCatalog}
                readOnly={destinoLinkedCatalog}
                className={cn(
                  fh(issueFlags.stops[fiscalStopCount]?.rfc ?? false),
                  destinoLinkedCatalog && "bg-muted",
                )}
              />
            </div>
            <div>
              <Label>Razón social</Label>
              <Input
                value={destinoForm.nombre}
                onChange={(e) => patchDestino({ nombre: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit || destinoLinkedCatalog}
                readOnly={destinoLinkedCatalog}
                className={cn(
                  fh(issueFlags.stops[fiscalStopCount]?.nombre ?? false),
                  destinoLinkedCatalog && "bg-muted",
                )}
              />
            </div>
            <div>
              <Label>CP</Label>
              <Input
                value={destinoForm.cp}
                onChange={(e) =>
                  patchDestino({ cp: e.target.value, ...CLEARED_SAT_DOMICILIO })
                }
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit}
                className={fh(issueFlags.stops[fiscalStopCount]?.cp ?? false)}
              />
            </div>
            <UbicacionDomicilioFields
              idPrefix="destino"
              form={destinoForm}
              disabled={!canFiscalEdit}
              onPatch={patchDestino}
              onBlur={onUbicFieldBlur}
            />
            <div>
              <Label>Colonia</Label>
              <SatUbicacionCombobox
                kind="colonia"
                value={destinoForm.colonia_clave}
                descriptionHint={destinoForm.colonia}
                cp={destinoForm.cp}
                disabled={!canFiscalEdit}
                onSelect={(item) =>
                  patchDestino({ colonia_clave: item.clave, colonia: item.descripcion })
                }
                onClear={() => patchDestino({ colonia_clave: "", colonia: "" })}
              />
            </div>
            <div>
              <Label>Distancia (km)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={destinoForm.distancia_km}
                onChange={(e) => patchDestino({ distancia_km: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit}
                className={fh(issueFlags.stops[fiscalStopCount]?.distancia_km ?? false)}
              />
            </div>
            <div>
              <Label>Fecha/hora llegada</Label>
              <Input
                type="datetime-local"
                value={destinoForm.fecha_hora}
                onChange={(e) => patchDestino({ fecha_hora: e.target.value })}
                onBlur={onUbicFieldBlur}
                disabled={!canFiscalEdit}
                min={origenForm.fecha_hora || undefined}
                className={cn(
                  fh(issueFlags.stops[fiscalStopCount]?.fecha_hora ?? false),
                  llegadaNoPosterior && "border-destructive ring-1 ring-destructive",
                )}
              />
              {llegadaNoPosterior && (
                <p className="text-xs text-destructive mt-1">
                  Debe ser posterior a la fecha/hora de salida.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card
        ref={(el) => {
          sectionRefs.current.mercancias = el;
        }}
        className={cn(
          "tlo-shadow-md bg-muted/50",
          ch(issueFlags.hasMercanciasIssue || issueFlags.ubicacionesMin),
        )}
      >
        <CardHeader>
          <CardTitle className="text-sm">Mercancías</CardTitle>
        </CardHeader>
        <CardContent>
          {canFiscalEdit && (
            <div className="grid md:grid-cols-6 gap-2 mb-4">
              <div className="md:col-span-2">
                <Label>Descripción</Label>
                <Input
                  value={merc.descripcion}
                  onChange={(e) => setMerc({ ...merc, descripcion: e.target.value })}
                />
              </div>
              <div>
                <Label>Clave bienes transp. (CP)</Label>
                <SatClaveProductoCombobox
                  value={merc.clave_prod_serv}
                  onSelect={applyMercCatalog}
                  onClear={() => {
                    setMercCatalog(null);
                    setMerc((prev) => ({
                      ...prev,
                      clave_prod_serv: "",
                      material_peligroso: false,
                    }));
                  }}
                />
              </div>
              <div>
                <Label>Unidad</Label>
                <Input
                  value={merc.unidad}
                  onChange={(e) => setMerc({ ...merc, unidad: e.target.value })}
                />
              </div>
              <div>
                <Label>Cantidad</Label>
                <Input
                  type="number"
                  value={merc.cantidad}
                  onChange={(e) => setMerc({ ...merc, cantidad: +e.target.value })}
                />
              </div>
              <div>
                <Label>Peso (kg)</Label>
                <Input
                  type="number"
                  value={merc.peso_kg}
                  onChange={(e) => setMerc({ ...merc, peso_kg: +e.target.value })}
                />
              </div>
              <div className="flex items-end">
                <Button onClick={() => void addMercancia()}>
                  <Plus className="h-4 w-4 mr-1" />
                  Agregar
                </Button>
              </div>
              {materialPeligrosoMode !== "hidden" ? (
                <label className="flex items-center gap-2 text-sm md:col-span-6">
                  <Checkbox
                    checked={merc.material_peligroso}
                    disabled={materialPeligrosoMode === "forced_yes"}
                    onCheckedChange={(c) => setMerc({ ...merc, material_peligroso: !!c })}
                  />
                  Material peligroso
                  {materialPeligrosoMode === "forced_yes" ? (
                    <span className="text-xs text-muted-foreground">(obligatorio según catálogo SAT)</span>
                  ) : null}
                </label>
              ) : null}
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Descripción</TableHead>
                <TableHead className="text-right">Cant.</TableHead>
                <TableHead className="text-right">Cant. transp.</TableHead>
                <TableHead className="text-right">Peso kg</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(cartaMercancias || []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-4">
                    Sin mercancías
                  </TableCell>
                </TableRow>
              )}
              {(cartaMercancias || []).map((m: TripMercancia) => (
                <TableRow key={m.id}>
                  <TableCell>{m.descripcion}</TableCell>
                  <TableCell className="text-right">{m.cantidad}</TableCell>
                  <TableCell className="text-right">{m.cantidad_transportada ?? m.cantidad}</TableCell>
                  <TableCell className="text-right">{m.peso_kg}</TableCell>
                  <TableCell className="text-right">
                    {canFiscalEdit && (
                      <Button variant="ghost" size="sm" onClick={() => void removeMercancia(m.id)}>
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

      {receptorId ? (
        <ClientUbicacionDialog
          open={ubicDialogOpen}
          onOpenChange={setUbicDialogOpen}
          clientId={receptorId}
          initialValues={ubicDialogInitialValues}
          onSaved={(ubicacion, reused) => void onUbicacionCatalogSaved(ubicacion, reused)}
        />
      ) : null}

      <AlertDialog open={correoConfirmOpen} onOpenChange={setCorreoConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Timbrar esta factura?</AlertDialogTitle>
            <AlertDialogDescription>
              {correoEmail.trim()
                ? "Se va a timbrar y el comprobante se enviará a este correo."
                : "Se va a timbrar. El correo está vacío, así que no se envía."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cp-correo-confirm">Correo</Label>
            <Input
              id="cp-correo-confirm"
              type="email"
              value={correoEmail}
              disabled={loading}
              placeholder="cliente@empresa.com"
              onChange={(e) => setCorreoEmail(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={loading}
              onClick={(event) => {
                const correo = correoTimbrado();
                if (correo.ok === false) {
                  event.preventDefault();
                  toast.error(correo.error);
                  return;
                }
                void handleTimbrar();
              }}
            >
              Timbrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={parteConfirmOpen} onOpenChange={setParteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Origen o destino siguen a nombre de otro cliente</AlertDialogTitle>
            <AlertDialogDescription className="whitespace-pre-line">
              {avisoParte}
              {"\n\n"}Si timbras así, se le cobra al cliente de esta factura y la mercancía figura a nombre de quien dicen esas filas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Volver a revisar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleTimbrar({ confirmarParte: true })}>
              Timbrar así
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={cancelOpen}
        onOpenChange={(open) => {
          if (cancelling) return;
          setCancelOpen(open);
          if (!open) {
            setFolioSustitucion("");
            setMotivoCancelacion("02");
            setCancelError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar factura</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {cp?.uuid && (
              <p className="text-sm text-muted-foreground break-all">
                UUID: <span className="font-mono text-foreground">{cp.uuid}</span>
              </p>
            )}
            <div className="space-y-2">
              <Label>Motivo de cancelación</Label>
              <Select
                value={motivoCancelacion}
                onValueChange={(value) => {
                  setMotivoCancelacion(value);
                  setCancelError(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona un motivo" />
                </SelectTrigger>
                <SelectContent>
                  {MOTIVOS_CANCELACION.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Folio de sustitución (opcional)</Label>
              <Input
                value={folioSustitucion}
                onChange={(e) => {
                  setFolioSustitucion(e.target.value);
                  setCancelError(null);
                }}
                placeholder="UUID del CFDI que sustituye"
              />
            </div>
            {cancelError && (
              <div
                role="alert"
                className="max-h-32 overflow-y-auto break-all rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {cancelError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={cancelling}
              onClick={() => {
                setCancelOpen(false);
                setFolioSustitucion("");
                setMotivoCancelacion("02");
                setCancelError(null);
              }}
            >
              Cerrar
            </Button>
            <Button
              variant="destructive"
              disabled={cancelling || !motivoCancelacion}
              onClick={() => void handleCancelar()}
            >
              {cancelling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Cancelando…
                </>
              ) : (
                "Confirmar cancelación"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
