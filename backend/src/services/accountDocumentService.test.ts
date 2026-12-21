import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { Op } from "sequelize";
import {
  AccountClassValue,
  AccountClassVariable,
  AccountDocument,
  AccountDocumentClassification,
  AccountDocumentPayment,
  CartaPorte,
  CfdiPago,
  CfdiPagoDocumento,
  Client,
  Expense,
  FuelLoad,
  FuelTicket,
  MaintenanceRecord,
  Supplier,
  Trip,
  Truck,
  sequelize,
} from "../models";
import {
  addPayment,
  assertMaintenanceCxpSyncAllowed,
  cobranzaAConservar,
  computeAgingBucket,
  computeDisplayEstatus,
  backfillOmiteCxcExistente,
  cxcMontoDesdeTarifa,
  cxcMontoFiscal,
  daysBetween,
  debeSincronizarCxc,
  planCxcDeCartaCancelada,
  cancelCxcDeCarta,
  statementTotalsFromDocuments,
  totalCfdiDesdeXml,
  folioCxcTimbrado,
  backfillTenant,
  cancelDocument,
  listDocuments,
  createDocument,
  updateDocument,
  viajeSyncOmiteMontoYFolio,
  cobranzaAsignada,
  nextDueDate,
  planCxcPorModalidad,
  planMaintenanceCxpSync,
  resolveDueDate,
  toDocumentDto,
  upsertFromExpense,
  upsertFromFuelLoad,
  upsertFromFuelTicket,
  upsertFromMaintenance,
} from "./accountDocumentService";
import type { AccountDocument as AccountDocumentModel } from "../models/AccountDocument";
import type { AccountDocumentPayment as AccountDocumentPaymentModel } from "../models/AccountDocumentPayment";

beforeEach(() => {
  mock.method(AccountDocumentClassification, "findAll", async () => [] as never);
});

function stubDoc(
  overrides: Partial<{
    estatus: "abierta" | "pagada" | "cancelada";
    fecha_vencimiento: string | null;
    monto_original: string;
    fecha_emision: string;
    fecha_ingreso_cobranza: string | null;
  }> = {},
): AccountDocumentModel {
  return {
    id: "doc-1",
    tenant_id: "t1",
    tipo: "cxc",
    entidad_nombre: "Cliente",
    folio: "F-1",
    concepto: "Servicio",
    fecha_emision: overrides.fecha_emision ?? "2026-01-01",
    plazo_credito_dias: 30,
    fecha_vencimiento:
      overrides.fecha_vencimiento !== undefined ? overrides.fecha_vencimiento : "2026-01-31",
    fecha_ingreso_cobranza:
      overrides.fecha_ingreso_cobranza !== undefined ? overrides.fecha_ingreso_cobranza : null,
    monto_original: overrides.monto_original ?? "1000",
    estatus: overrides.estatus ?? "abierta",
    origen: "manual",
  } as AccountDocumentModel;
}

function stubPay(monto: string, fecha = "2026-02-01"): AccountDocumentPaymentModel {
  return {
    id: "pay-1",
    tenant_id: "t1",
    document_id: "doc-1",
    monto,
    fecha,
  } as AccountDocumentPaymentModel;
}

describe("accountDocumentService aging/saldo", () => {
  it("daysBetween calcula días calendario", () => {
    assert.equal(daysBetween("2026-01-01", "2026-01-31"), 30);
    assert.equal(daysBetween("2026-01-31", "2026-02-01"), 1);
  });

  it("resolveDueDate suma plazo o null", () => {
    assert.equal(resolveDueDate("2026-01-01", 15), "2026-01-16");
    assert.equal(resolveDueDate("2026-01-01", null), null);
    assert.equal(resolveDueDate("2026-01-01", undefined), null);
    assert.equal(resolveDueDate(null, 15), null);
    assert.equal(resolveDueDate(undefined, 15), null);
  });

  it("fecha base del vencimiento es cobranza si existe", () => {
    assert.equal(resolveDueDate("2026-03-10", 30), "2026-04-09");
  });

  it("nextDueDate prioriza vencimiento explícito y si no usa cobranza", () => {
    assert.equal(
      nextDueDate({
        fechaEmision: "2026-01-01",
        fechaCobranza: "2026-02-01",
        plazo: 10,
        fechaVencimientoExplicita: "2026-05-01",
      }),
      "2026-05-01",
    );
    assert.equal(
      nextDueDate({
        fechaEmision: "2026-01-01",
        fechaCobranza: "2026-02-01",
        plazo: 10,
      }),
      "2026-02-11",
    );
    assert.equal(
      nextDueDate({
        fechaEmision: "2026-01-01",
        fechaCobranza: null,
        plazo: 10,
      }),
      "2026-01-11",
    );
  });

  it("cobranzaAConservar no pisa una fecha ya guardada", () => {
    assert.equal(cobranzaAConservar("2026-02-01", "2026-03-01", true), "2026-02-01");
    assert.equal(cobranzaAConservar(null, "2026-03-01", true), "2026-03-01");
    assert.equal(cobranzaAConservar("2026-02-01", "2026-03-01", false), "2026-03-01");
    assert.equal(cobranzaAConservar("2026-02-01", null, false), "2026-02-01");
  });

  it("bucket corriente si no hay vencimiento o aún no vence", () => {
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: null }), 100, "2026-03-01"),
      "corriente",
    );
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: "2026-03-10" }), 100, "2026-03-01"),
      "corriente",
    );
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: "2026-03-01" }), 100, "2026-03-01"),
      "corriente",
    );
  });

  it("buckets de vencido 1-30, 31-60 y 90+", () => {
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: "2026-02-01" }), 100, "2026-02-15"),
      "1-30",
    );
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: "2026-01-01" }), 100, "2026-02-15"),
      "31-60",
    );
    assert.equal(
      computeAgingBucket(stubDoc({ fecha_vencimiento: "2025-11-01" }), 100, "2026-02-15"),
      "90+",
    );
  });

  it("sin bucket si pagada, cancelada o saldo 0", () => {
    assert.equal(computeAgingBucket(stubDoc({ estatus: "pagada" }), 0, "2026-03-01"), null);
    assert.equal(computeAgingBucket(stubDoc({ estatus: "cancelada" }), 100, "2026-03-01"), null);
    assert.equal(computeAgingBucket(stubDoc(), 0, "2026-03-01"), null);
  });

  it("display estatus deriva Al día / Vencida / Pagada / Cancelada", () => {
    assert.equal(computeDisplayEstatus("abierta", "corriente"), "Al día");
    assert.equal(computeDisplayEstatus("abierta", "1-30"), "Vencida");
    assert.equal(computeDisplayEstatus("pagada", null), "Pagada");
    assert.equal(computeDisplayEstatus("cancelada", null), "Cancelada");
  });

  it("toDocumentDto calcula abonos y saldo", () => {
    const dto = toDocumentDto(
      stubDoc({ monto_original: "1000.00" }),
      [stubPay("250"), stubPay("100")],
      "2026-02-01",
    );
    assert.equal(dto.abonos, 350);
    assert.equal(dto.saldo_pendiente, 650);
    assert.equal(dto.estatus_display, "Vencida");
    assert.equal(dto.aging_bucket, "1-30");
    assert.deepEqual(dto.conceptos, []);
  });

  it("toDocumentDto marca Al día con saldo y sin vencimiento", () => {
    const dto = toDocumentDto(
      stubDoc({ fecha_vencimiento: null, monto_original: "500" }),
      [],
      "2026-06-01",
    );
    assert.equal(dto.saldo_pendiente, 500);
    assert.equal(dto.estatus_display, "Al día");
    assert.equal(dto.aging_bucket, "corriente");
  });

  it("idempotencia conceptual: misma fuente no duplica bucket al recalcular", () => {
    const first = toDocumentDto(stubDoc({ monto_original: "1000" }), [], "2026-02-10");
    const second = toDocumentDto(stubDoc({ monto_original: "1000" }), [], "2026-02-10");
    assert.equal(first.aging_bucket, second.aging_bucket);
    assert.equal(first.saldo_pendiente, second.saldo_pendiente);
  });

  it("toDocumentDto expone modalidad_cobro del viaje", () => {
    const dto = toDocumentDto(
      stubDoc({ origen: "viaje" } as never),
      [],
      "2026-02-01",
      { modalidad_cobro: "efectivo" },
    );
    assert.equal(dto.modalidad_cobro, "efectivo");
  });

  it("toDocumentDto expone fecha_ingreso_cobranza", () => {
    const dto = toDocumentDto(
      stubDoc({ fecha_ingreso_cobranza: "2026-02-01" } as never),
      [],
      "2026-02-01",
    );
    assert.equal(dto.fecha_ingreso_cobranza, "2026-02-01");
  });
});

describe("cobranzaAsignada", () => {
  it("recalcula cada vencimiento con el plazo del documento", () => {
    assert.deepEqual(cobranzaAsignada({ plazoDocumento: 15, plazoCliente: 30, fecha: "2026-11-01" }), {
      fecha_ingreso_cobranza: "2026-11-01",
      plazo_credito_dias: 15,
      fecha_vencimiento: "2026-11-16",
    });
  });

  it("toma el plazo del cliente si la factura nació sin plazo", () => {
    assert.deepEqual(cobranzaAsignada({ plazoDocumento: null, plazoCliente: 30, fecha: "2026-11-01" }), {
      fecha_ingreso_cobranza: "2026-11-01",
      plazo_credito_dias: 30,
      fecha_vencimiento: "2026-12-01",
    });
  });

  it("deja el vencimiento vacío si nadie definió plazo", () => {
    assert.equal(
      cobranzaAsignada({ plazoDocumento: null, plazoCliente: null, fecha: "2026-11-01" }).fecha_vencimiento,
      null,
    );
  });
});

describe("planCxcPorModalidad", () => {
  const abierta = { estatus: "abierta" as const, carta_porte_id: null };

  it("crea CXC en efectivo si no hay documento", () => {
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "efectivo",
        tarifa: 1500,
        existingAuto: null,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "crear" },
    );
  });

  it("en sin comisión no crea CXC", () => {
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "sin_comision",
        tarifa: 1500,
        existingAuto: null,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "noop" },
    );
  });

  it("actualiza la CXC automática si la tarifa cubre los abonos", () => {
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "efectivo",
        tarifa: 2000,
        existingAuto: abierta,
        abonado: 500,
        paymentCount: 1,
        hasStampedCxc: false,
      }),
      { action: "actualizar" },
    );
  });

  it("rechaza bajar la tarifa por debajo de los abonos", () => {
    const plan = planCxcPorModalidad({
      modalidad: "efectivo",
      tarifa: 100,
      existingAuto: abierta,
      abonado: 500,
      paymentCount: 1,
      hasStampedCxc: false,
    });
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.match(plan.message, /menor a los abonos/);
    }
  });

  it("rechaza pasar a efectivo si ya hay CXC timbrada", () => {
    const plan = planCxcPorModalidad({
      modalidad: "efectivo",
      tarifa: 1500,
      existingAuto: null,
      abonado: 0,
      paymentCount: 0,
      hasStampedCxc: true,
    });
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.match(plan.message, /timbrad/i);
    }
  });

  it("en factura, sin comisión o sin cobro cancela la CXC automática sin abonos", () => {
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "factura",
        tarifa: 1500,
        existingAuto: abierta,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "cancelar" },
    );
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "sin_comision",
        tarifa: 1500,
        existingAuto: abierta,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "cancelar" },
    );
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "sin_cobro",
        tarifa: 0,
        existingAuto: abierta,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "cancelar" },
    );
  });

  it("rechaza salir de efectivo si la CXC automática ya tiene abonos", () => {
    const plan = planCxcPorModalidad({
      modalidad: "factura",
      tarifa: 1500,
      existingAuto: abierta,
      abonado: 200,
      paymentCount: 1,
      hasStampedCxc: false,
    });
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.match(plan.message, /abonos/);
    }
  });

  it("no toca nada en factura si no hay CXC automática", () => {
    assert.deepEqual(
      planCxcPorModalidad({
        modalidad: "factura",
        tarifa: 1500,
        existingAuto: null,
        abonado: 0,
        paymentCount: 0,
        hasStampedCxc: false,
      }),
      { action: "noop" },
    );
  });
});

describe("planMaintenanceCxpSync", () => {
  const abierta = { estatus: "abierta" };

  it("cancela CXP si monto <= 0 y no hay abonos", () => {
    assert.deepEqual(planMaintenanceCxpSync(0, abierta, 0, 0), { action: "cancel" });
  });

  it("rechaza monto <= 0 si hay abonos", () => {
    const plan = planMaintenanceCxpSync(0, abierta, 100, 1);
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.match(plan.message, /0\/negativo/);
    }
  });

  it("rechaza monto menor a abonos y no deja el CXP intacto en silencio", () => {
    const plan = planMaintenanceCxpSync(50, abierta, 100, 1);
    assert.equal(plan.action, "reject");
    if (plan.action === "reject") {
      assert.match(plan.message, /menor a los abonos/);
    }
  });

  it("no toca CXP cancelado o inexistente cuando el monto es 0", () => {
    assert.deepEqual(planMaintenanceCxpSync(0, null, 0, 0), { action: "noop" });
    assert.deepEqual(planMaintenanceCxpSync(0, { estatus: "cancelada" }, 0, 0), {
      action: "noop",
    });
  });

  it("permite upsert si el monto cubre los abonos", () => {
    assert.deepEqual(planMaintenanceCxpSync(150, abierta, 100, 1), { action: "upsert" });
  });
});

describe("assertMaintenanceCxpSyncAllowed / upsertFromMaintenance", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("assert lanza 400 si el nuevo monto es menor a los abonos", async () => {
    mock.method(AccountDocument, "findOne", async () => ({
      id: "cxp-1",
      estatus: "abierta",
    }) as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [{ monto: "400" }] as never);

    await assert.rejects(
      () => assertMaintenanceCxpSyncAllowed("t1", "mant-1", 100),
      (err: Error & { status?: number }) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /menor a los abonos/);
        return true;
      },
    );
  });

  it("assert lanza 400 si se baja a 0 con abonos", async () => {
    mock.method(AccountDocument, "findOne", async () => ({
      id: "cxp-1",
      estatus: "abierta",
    }) as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [{ monto: "50" }] as never);

    await assert.rejects(
      () => assertMaintenanceCxpSyncAllowed("t1", "mant-1", 0),
      (err: Error & { status?: number }) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /0\/negativo/);
        return true;
      },
    );
  });

  it("upsertFromMaintenance cancela el CXP si el monto queda en 0 sin abonos", async () => {
    const doc = {
      id: "cxp-1",
      tenant_id: "t1",
      tipo: "cxp" as const,
      entidad_nombre: "Taller",
      folio: "F-1",
      concepto: "Mantenimiento menor: Ajuste",
      fecha_emision: "2026-01-01",
      plazo_credito_dias: null as number | null,
      fecha_vencimiento: null as string | null,
      monto_original: "400",
      estatus: "abierta" as "abierta" | "pagada" | "cancelada",
      origen: "mantenimiento" as const,
      maintenance_record_id: "mant-1",
      update: async (patch: Record<string, unknown>) => {
        Object.assign(doc, patch);
      },
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);

    const dto = await upsertFromMaintenance({
      id: "mant-1",
      tenant_id: "t1",
      tipo: "menor",
      num_factura: "F-1",
      conceptos: [{ descripcion: "Ajuste", precio: 0 }],
      fecha: "2026-01-01",
      supplier_id: null,
      taller: "Taller",
    } as MaintenanceRecord);

    assert.equal(doc.estatus, "cancelada");
    assert.equal(dto?.estatus, "cancelada");
  });

  it("upsertFromMaintenance reabre y actualiza un CXP cancelado al volver a monto positivo", async () => {
    const doc = {
      id: "cxp-1",
      tenant_id: "t1",
      tipo: "cxp" as const,
      client_id: null,
      supplier_id: "supplier-1",
      entidad_nombre: "Taller anterior",
      folio: "F-OLD",
      concepto: "Mantenimiento menor: Ajuste anterior",
      conceptos: [{ descripcion: "Ajuste anterior", precio: 0 }],
      fecha_emision: "2026-01-01",
      plazo_credito_dias: null as number | null,
      fecha_vencimiento: null as string | null,
      monto_original: "0",
      estatus: "cancelada" as "abierta" | "pagada" | "cancelada",
      origen: "mantenimiento" as const,
      maintenance_record_id: "mant-1",
      update: async (patch: Record<string, unknown>) => {
        Object.assign(doc, patch);
      },
    };
    const supplier = {
      id: "supplier-1",
      razon_social: "Taller actualizado",
      dias_credito: 15,
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(Supplier, "findByPk", async () => supplier as never);
    mock.method(Supplier, "findOne", async () => supplier as never);

    const dto = await upsertFromMaintenance({
      id: "mant-1",
      tenant_id: "t1",
      tipo: "menor",
      num_factura: "F-NEW",
      conceptos: [{ descripcion: "Ajuste nuevo", precio: 250 }],
      fecha: "2026-02-01",
      supplier_id: "supplier-1",
      taller: "Taller actualizado",
    } as MaintenanceRecord);

    assert.equal(doc.estatus, "abierta");
    assert.equal(doc.folio, "F-NEW");
    assert.equal(doc.monto_original, "250");
    assert.deepEqual(doc.conceptos, [{ descripcion: "Ajuste nuevo", precio: 250 }]);
    assert.equal(dto?.estatus, "abierta");
    assert.equal(dto?.monto_original, 250);
  });

  it("upsertFromMaintenance lanza 400 si el monto es menor a los abonos", async () => {
    mock.method(AccountDocument, "findOne", async () => ({
      id: "cxp-1",
      estatus: "abierta",
    }) as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [{ monto: "400" }] as never);

    await assert.rejects(
      () =>
        upsertFromMaintenance({
          id: "mant-1",
          tenant_id: "t1",
          tipo: "menor",
          conceptos: [{ descripcion: "Ajuste", precio: 100 }],
          fecha: "2026-01-01",
          supplier_id: null,
          taller: "Taller",
        } as MaintenanceRecord),
      (err: Error & { status?: number }) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /menor a los abonos/);
        return true;
      },
    );
  });
});

describe("CXC desde ingreso timbrado", () => {
  it("cxcMontoDesdeTarifa aplica IVA 16% y retención 4%", () => {
    assert.equal(cxcMontoDesdeTarifa(1000), 1120);
  });

  it("totalCfdiDesdeXml lee el Total del comprobante, no el de impuestos", () => {
    const xml = `<cfdi:Comprobante Version="4.0" SubTotal="1000.00" Total="950.13" Moneda="MXN"><cfdi:Impuestos TotalImpuestosTrasladados="160.00" TotalImpuestosRetenidos="40.00"/></cfdi:Comprobante>`;
    assert.equal(totalCfdiDesdeXml(xml), 950.13);
    assert.equal(totalCfdiDesdeXml(""), null);
    assert.equal(totalCfdiDesdeXml("<cfdi:Comprobante SubTotal=\"10\"></cfdi:Comprobante>"), null);
  });

  it("cxcMontoFiscal prefiere el XML sobre tarifa y conceptos", () => {
    const xml = `<cfdi:Comprobante Total="950.13"></cfdi:Comprobante>`;
    assert.equal(
      cxcMontoFiscal({
        tarifa: 1000,
        xml,
        conceptos: [{ clave_prod_serv: "78101802", cantidad: 1, clave_unidad: "E54", unidad: "Viaje", descripcion: "Flete", valor_unitario: 1000 }],
      }),
      950.13,
    );
  });

  it("cxcMontoFiscal suma conceptos y respeta exento y objeto 01", () => {
    assert.equal(
      cxcMontoFiscal({
        tarifa: 1100,
        conceptos: [
          { clave_prod_serv: "78101802", cantidad: 1, clave_unidad: "E54", unidad: "Viaje", descripcion: "Flete", valor_unitario: 1000, objeto_imp: "02" },
          { clave_prod_serv: "78101802", cantidad: 1, clave_unidad: "E54", unidad: "Viaje", descripcion: "Maniobra", valor_unitario: 100, objeto_imp: "01" },
        ],
      }),
      1220,
    );
    assert.equal(
      cxcMontoFiscal({
        tarifa: 500,
        conceptos: [
          { clave_prod_serv: "78101802", cantidad: 1, clave_unidad: "E54", unidad: "Viaje", descripcion: "Flete", valor_unitario: 500, objeto_imp: "02" },
        ],
        taxOpts: { exento: true },
      }),
      500,
    );
    assert.equal(cxcMontoFiscal({ tarifa: 1000 }), 1120);
    assert.equal(
      cxcMontoFiscal({
        tarifa: 2844.38,
        conceptos: [
          { clave_prod_serv: "78101802", cantidad: 1, clave_unidad: "E54", unidad: "Viaje", descripcion: "Flete", valor_unitario: 2844.38, objeto_imp: "02" },
        ],
      }),
      3185.7,
    );
  });

  it("folioCxcTimbrado junta serie y folio", () => {
    assert.equal(
      folioCxcTimbrado({ serie: "CP", folio_cfdi: "15" }, "VIAJE-1"),
      "CP-15",
    );
    assert.equal(folioCxcTimbrado({ serie: null, folio_cfdi: "15" }, null), "15");
    assert.equal(folioCxcTimbrado({ serie: null, folio_cfdi: null }, "  F-9 "), "F-9");
  });

  it("planCxcDeCartaCancelada cancela la CXC abierta sin abonos", () => {
    assert.equal(planCxcDeCartaCancelada({ estatus: "abierta", paymentCount: 0 }), "cancelar");
  });

  it("planCxcDeCartaCancelada no toca una CXC ya cancelada", () => {
    assert.equal(planCxcDeCartaCancelada({ estatus: "cancelada", paymentCount: 0 }), "noop");
    assert.equal(planCxcDeCartaCancelada({ estatus: null, paymentCount: 0 }), "noop");
  });

  it("planCxcDeCartaCancelada conserva la CXC si ya tiene abonos", () => {
    assert.equal(planCxcDeCartaCancelada({ estatus: "pagada", paymentCount: 1 }), "conservar");
  });

  it("debeSincronizarCxc exige timbrada de ingreso y monto positivo", () => {
    assert.equal(
      debeSincronizarCxc({ estatus: "timbrada", tipo_comprobante: "ingreso", monto: 10 }),
      true,
    );
    assert.equal(
      debeSincronizarCxc({ estatus: "timbrada", tipo_comprobante: "traslado", monto: 10 }),
      false,
    );
    assert.equal(
      debeSincronizarCxc({ estatus: "borrador", tipo_comprobante: "ingreso", monto: 10 }),
      false,
    );
    assert.equal(
      debeSincronizarCxc({ estatus: "timbrada", tipo_comprobante: "ingreso", monto: 0 }),
      false,
    );
  });

  it("statementTotalsFromDocuments ignora canceladas y suma pagadas por monto original", () => {
    assert.deepEqual(
      statementTotalsFromDocuments([
        { estatus: "abierta", estatus_display: "Al día", saldo_pendiente: 100, monto_original: 100 },
        { estatus: "abierta", estatus_display: "Vencida", saldo_pendiente: 40, monto_original: 40 },
        { estatus: "pagada", estatus_display: "Pagada", saldo_pendiente: 0, monto_original: 80 },
        { estatus: "cancelada", estatus_display: "Cancelada", saldo_pendiente: 0, monto_original: 5 },
      ]),
      { pendiente: 140, vencido: 40, pagadas: 80 },
    );
  });

  it("viajeSyncOmiteMontoYFolio solo en ingreso timbrado", () => {
    assert.equal(
      viajeSyncOmiteMontoYFolio({ estatus: "timbrada", tipo_comprobante: "ingreso" }),
      true,
    );
    assert.equal(
      viajeSyncOmiteMontoYFolio({ estatus: "timbrada", tipo_comprobante: "traslado" }),
      false,
    );
    assert.equal(
      viajeSyncOmiteMontoYFolio({ estatus: "borrador", tipo_comprobante: "ingreso" }),
      false,
    );
    assert.equal(viajeSyncOmiteMontoYFolio(null), false);
  });

  it("backfillOmiteCxcExistente omite si el documento ya existe", () => {
    assert.equal(backfillOmiteCxcExistente(true), true);
  });

  it("backfillOmiteCxcExistente no omite si no hay documento", () => {
    assert.equal(backfillOmiteCxcExistente(false), false);
  });
});

describe("cancelCxcDeCarta", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("marca cancelada la CXC de la factura sin abonos", async () => {
    const doc = {
      id: "cxc-1",
      tenant_id: "t1",
      folio: "CP-4844",
      estatus: "abierta" as "abierta" | "pagada" | "cancelada",
      update: async (patch: Record<string, unknown>) => {
        Object.assign(doc, patch);
      },
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);

    const result = await cancelCxcDeCarta("t1", "carta-4844");

    assert.equal(result, "cancelada");
    assert.equal(doc.estatus, "cancelada");
  });
});

describe("CXP sin proveedor de catálogo", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  function mockCreate() {
    const created: Record<string, unknown>[] = [];
    mock.method(AccountDocument, "findOne", async () => null);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(AccountDocument, "create", async (values: Record<string, unknown>) => {
      created.push(values);
      return values;
    });
    return created;
  }

  it("ticket foráneo sin proveedor no inserta en suppliers", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    const dto = await upsertFromFuelTicket({
      id: "ticket-1",
      tenant_id: "t1",
      importe_total: "500",
      litros: "20",
      ubicacion: "Pemex Lagos",
      fecha: "2026-04-01",
      folio: "T-9",
      es_foraneo: true,
      supplier_id: null,
      update: async () => undefined,
    } as unknown as FuelTicket);

    assert.equal(created.length, 1);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Pemex Lagos");
    assert.equal(created[0]?.plazo_credito_dias, null);
    assert.equal(dto?.entidad_nombre, "Pemex Lagos");
    assert.equal(dto?.supplier_id, undefined);
  });

  it("ticket foráneo ligado a proveedor auto lo desvincula", async () => {
    const created = mockCreate();
    const ticket = {
      id: "ticket-2",
      tenant_id: "t1",
      importe_total: "800",
      litros: "40",
      ubicacion: "Gasolinera Norte",
      fecha: "2026-04-02",
      folio: null,
      es_foraneo: true,
      supplier_id: "sup-auto" as string | null,
      update: async (patch: { supplier_id?: string | null }) => {
        if (patch.supplier_id !== undefined) ticket.supplier_id = patch.supplier_id;
      },
    };
    mock.method(Supplier, "findByPk", async () => ({
      id: "sup-auto",
      origen: "auto",
      razon_social: "Gasolinera Norte",
      dias_credito: 15,
    }));
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });

    await upsertFromFuelTicket(ticket as unknown as FuelTicket);

    assert.equal(ticket.supplier_id, null);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Gasolinera Norte");
  });

  it("ticket de empresa sin proveedor no inserta en suppliers", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    const dto = await upsertFromFuelTicket({
      id: "ticket-3",
      tenant_id: "t1",
      importe_total: "300",
      litros: "10",
      ubicacion: "Pemex Base",
      fecha: "2026-04-03",
      folio: "T-3",
      es_foraneo: false,
      supplier_id: null,
      update: async () => undefined,
    } as unknown as FuelTicket);

    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Pemex Base");
    assert.equal(dto?.supplier_id, undefined);
  });

  it("ticket de empresa ligado a proveedor auto lo desvincula", async () => {
    const created = mockCreate();
    const ticket = {
      id: "ticket-4",
      tenant_id: "t1",
      importe_total: "200",
      litros: "8",
      ubicacion: "Pemex Base",
      fecha: "2026-04-03",
      folio: "T-4",
      es_foraneo: false,
      supplier_id: "sup-auto" as string | null,
      update: async (patch: { supplier_id?: string | null }) => {
        if (patch.supplier_id !== undefined) ticket.supplier_id = patch.supplier_id;
      },
    };
    mock.method(Supplier, "findByPk", async () => ({
      id: "sup-auto",
      origen: "auto",
      razon_social: "Pemex Base",
      dias_credito: 0,
    }));
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });

    await upsertFromFuelTicket(ticket as unknown as FuelTicket);

    assert.equal(ticket.supplier_id, null);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Pemex Base");
  });

  it("editar una cuenta de combustible no reescribe el ticket", async () => {
    const doc = {
      id: "doc-fuel",
      tenant_id: "t1",
      tipo: "cxp" as const,
      origen: "combustible" as const,
      fuel_ticket_id: "tk-1",
      fuel_supplier_invoice_id: null,
      fuel_load_id: null,
      estatus: "abierta" as const,
      folio: "FOLIO-VIEJO",
      concepto: "Diesel",
      conceptos: [{ descripcion: "Diesel", precio: 100 }],
      fecha_emision: "2026-04-01",
      fecha_ingreso_cobranza: null,
      plazo_credito_dias: null,
      fecha_vencimiento: null,
      monto_original: "100",
      entidad_nombre: "Gasolinera",
      client_id: null,
      supplier_id: null,
      trip_id: null,
      update: mock.fn(async (patch: Record<string, unknown>) => {
        Object.assign(doc, patch);
      }),
      reload: mock.fn(async () => undefined),
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => {
      throw new Error("no debe leer el ticket");
    });
    const ticketUpdate = mock.method(FuelTicket, "update", async () => {
      throw new Error("no debe escribir el ticket");
    });

    const dto = await updateDocument("t1", "doc-fuel", { folio: "NUEVO", monto_original: 250 });

    assert.equal(dto.folio, "NUEVO");
    assert.equal(dto.monto_original, 250);
    assert.equal(doc.update.mock.callCount(), 1);
    assert.equal(ticketFindOne.mock.callCount(), 0);
    assert.equal(ticketUpdate.mock.callCount(), 0);
  });

  it("carga foránea no crea proveedor", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    await upsertFromFuelLoad({
      id: "load-1",
      tenant_id: "t1",
      litros: "15",
      precio_litro: "20",
      ubicacion: "Ruta",
      estacion_nombre: "Oxxo Gas",
      es_foraneo: true,
      fuel_ticket_id: null,
      fecha: new Date("2026-04-04T12:00:00Z"),
    } as FuelLoad);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Oxxo Gas");
  });

  it("carga de empresa sin proveedor no crea fila de catálogo", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    await upsertFromFuelLoad({
      id: "load-2",
      tenant_id: "t1",
      litros: "12",
      precio_litro: "25",
      ubicacion: "Base",
      estacion_nombre: "Pemex Base",
      es_foraneo: false,
      fuel_ticket_id: null,
      fecha: new Date("2026-04-04T12:00:00Z"),
    } as FuelLoad);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(created[0]?.entidad_nombre, "Pemex Base");
  });

  it("mantenimiento sin proveedor no crea fila de catálogo", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    const dto = await upsertFromMaintenance({
      id: "mant-9",
      tenant_id: "t1",
      tipo: "menor",
      num_factura: null,
      conceptos: [{ descripcion: "Balata", precio: 100 }],
      fecha: "2026-04-05",
      supplier_id: null,
      taller: "Taller de paso",
    } as MaintenanceRecord);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(dto?.entidad_nombre, "Taller de paso");
    assert.equal(dto?.supplier_id, undefined);
  });

  it("gasto sin proveedor no crea fila Gasto categoría", async () => {
    const created = mockCreate();
    mock.method(Supplier, "create", async () => {
      throw new Error("no debía crear proveedor");
    });
    const dto = await upsertFromExpense({
      id: "exp-1",
      tenant_id: "t1",
      tipo: "gasto",
      categoria: "casetas",
      descripcion: "Caseta Lagos",
      monto: "120",
      fecha: new Date("2026-04-06T12:00:00Z"),
      supplier_id: null,
    } as Expense);
    assert.equal(created[0]?.supplier_id, null);
    assert.equal(dto?.entidad_nombre, "Caseta Lagos");
  });

  it("el check de cuenta por cobrar crea CXC con categoría, unidad y plazo del cliente", async () => {
    const created = mockCreate();
    mock.method(Trip, "findOne", async () => ({ id: "trip-1", client_id: "cli-1", truck_id: "trk-1" }));
    mock.method(Truck, "findByPk", async () => ({ numero_economico: "TLO-01" }));
    mock.method(Client, "findOne", async () => ({
      id: "cli-1",
      razon_social: "Cliente Demo",
      dias_credito: 20,
    }));
    await upsertFromExpense({
      id: "exp-cxc",
      tenant_id: "t1",
      trip_id: "trip-1",
      tipo: "gasto",
      categoria: "casetas",
      descripcion: "Caseta Lagos",
      monto: "120",
      fecha: new Date("2026-04-06T12:00:00Z"),
      supplier_id: null,
      pagado: true,
      genera_cxc: true,
    } as Expense);
    assert.equal(created.length, 1);
    assert.equal(created[0]?.tipo, "cxc");
    assert.equal(created[0]?.categoria, "casetas");
    assert.equal(created[0]?.unidad, "TLO-01");
    assert.equal(created[0]?.plazo_credito_dias, 20);
    assert.equal(created[0]?.client_id, "cli-1");
    assert.equal(created[0]?.entidad_nombre, "Cliente Demo");
  });

  it("gasto ya pagado no genera CXP", async () => {
    const created = mockCreate();
    const dto = await upsertFromExpense({
      id: "exp-pagado",
      tenant_id: "t1",
      tipo: "gasto",
      categoria: "comidas",
      descripcion: "Comida pagada",
      monto: "80",
      fecha: new Date("2026-04-06T12:00:00Z"),
      supplier_id: null,
      pagado: true,
      forma_pago: "01",
    } as Expense);
    assert.equal(dto, null);
    assert.equal(created.length, 0);
  });

  it("CXP de gasto guarda unidad del viaje aunque no genere CXC", async () => {
    const created = mockCreate();
    mock.method(Trip, "findOne", async () => ({ id: "trip-2", client_id: "cli-1", truck_id: "trk-2" }));
    mock.method(Truck, "findByPk", async () => ({ numero_economico: "TLO-22" }));
    const dto = await upsertFromExpense({
      id: "exp-cxp-unidad",
      tenant_id: "t1",
      trip_id: "trip-2",
      tipo: "gasto",
      categoria: "hospedaje",
      descripcion: "Hotel",
      monto: "500",
      fecha: new Date("2026-04-06T12:00:00Z"),
      supplier_id: null,
      pagado: false,
      genera_cxc: false,
    } as Expense);
    assert.equal(dto?.tipo, "cxp");
    assert.equal(created[0]?.tipo, "cxp");
    assert.equal(created[0]?.categoria, "hospedaje");
    assert.equal(created[0]?.unidad, "TLO-22");
  });
});

const PPD_XML = `<?xml version="1.0"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Serie="I" Folio="15" Fecha="2026-05-01T10:00:00" SubTotal="10000" Total="11200" Moneda="MXN" TipoDeComprobante="I" MetodoPago="PPD" FormaPago="99" LugarExpedicion="44100">
  <cfdi:Conceptos>
    <cfdi:Concepto Importe="10000" ObjetoImp="02">
      <cfdi:Impuestos>
        <cfdi:Traslados>
          <cfdi:Traslado Base="10000" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1600"/>
        </cfdi:Traslados>
      </cfdi:Impuestos>
    </cfdi:Concepto>
  </cfdi:Conceptos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" UUID="D9BE138A-9449-11EE-9430-00155D012007"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

describe("addPayment y complemento PPD", () => {
  const tx = { LOCK: { UPDATE: "UPDATE" } };

  beforeEach(() => {
    mock.method(sequelize, "transaction", async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it("CXC de viaje con XML PPD rechaza el abono directo", async () => {
    const doc = {
      id: "doc-ppd",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "viaje" as const,
      estatus: "abierta" as const,
      client_id: "client-1",
      trip_id: "trip-1",
      monto_original: "11200",
      entidad_nombre: "ESCUELA",
      folio: "15",
      concepto: "Flete",
      fecha_emision: "2026-05-01",
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(CartaPorte, "findOne", async () => ({ xml_timbrado: PPD_XML }) as never);
    const created = mock.method(AccountDocumentPayment, "create", async () => {
      throw new Error("no debía crear el abono");
    });

    await assert.rejects(
      () => addPayment("t1", "doc-ppd", { monto: 100, fecha: "2026-10-15" }),
      (err: Error & { status?: number }) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /Esta factura PPD se cobra con complemento de pago/);
        return true;
      },
    );
    assert.equal(created.mock.calls.length, 0);
  });

  it("con sin_timbrar aplica el abono PPD y lo marca como pago externo", async () => {
    const doc = {
      id: "doc-ppd",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "viaje" as const,
      estatus: "abierta" as const,
      client_id: "client-1",
      trip_id: "trip-1",
      monto_original: "11200",
      entidad_nombre: "ESCUELA",
      folio: "15",
      concepto: "Flete",
      fecha_emision: "2026-05-01",
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(CartaPorte, "findOne", async () => ({ xml_timbrado: PPD_XML }) as never);
    mock.method(Trip, "findAll", async () => [] as never);
    const created = mock.method(AccountDocumentPayment, "create", async () => ({ id: "pay-ext" }) as never);

    const dto = await addPayment("t1", "doc-ppd", {
      monto: 11200,
      fecha: "2026-10-15",
      sin_timbrar: true,
    });

    assert.equal(created.mock.calls.length, 1);
    const payload = created.mock.calls[0]?.arguments[0] as { pago_externo?: boolean; nota?: string };
    assert.equal(payload.pago_externo, true);
    assert.match(payload.nota ?? "", /Sicofi/);
    assert.equal(dto.id, "doc-ppd");
  });

  it("origen manual sigue creando el abono", async () => {
    const doc = {
      id: "doc-manual",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "manual" as const,
      estatus: "abierta" as "abierta" | "pagada" | "cancelada",
      client_id: "client-1",
      monto_original: "1000",
      entidad_nombre: "Cliente",
      folio: "F-1",
      concepto: "Servicio",
      fecha_emision: "2026-01-01",
      fecha_vencimiento: "2026-02-01",
      update: async (patch: Record<string, unknown>) => {
        Object.assign(doc, patch);
      },
    };
    const findDoc = mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    const created = mock.method(AccountDocumentPayment, "create", async () => ({ id: "pay-new" }) as never);

    const dto = await addPayment("t1", "doc-manual", { monto: 100, fecha: "2026-10-15" });

    assert.equal(created.mock.calls.length, 1);
    const lockedRead = findDoc.mock.calls[0]?.arguments[0] as { lock?: string; transaction?: unknown };
    assert.equal(lockedRead.lock, "UPDATE");
    assert.equal(lockedRead.transaction, tx);
    assert.equal(
      (created.mock.calls[0]?.arguments[1] as { transaction?: unknown } | undefined)?.transaction,
      tx,
    );
    assert.equal(dto.id, "doc-manual");
    assert.equal(dto.origen, "manual");
  });

  it("un documento cancelado rechaza el abono y no lo crea", async () => {
    const doc = {
      id: "doc-cancelada",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "manual" as const,
      estatus: "cancelada" as const,
      client_id: "client-1",
      monto_original: "1000",
      entidad_nombre: "Cliente",
      folio: "F-1",
      concepto: "Servicio",
      fecha_emision: "2026-01-01",
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    const created = mock.method(AccountDocumentPayment, "create", async () => {
      throw new Error("no debía crear el abono");
    });

    await assert.rejects(
      () => addPayment("t1", "doc-cancelada", { monto: 100, fecha: "2026-10-15" }),
      (err: Error & { status?: number }) => {
        assert.equal(err.status, 400);
        assert.equal(err.message, "Documento cancelado");
        return true;
      },
    );
    assert.equal(created.mock.calls.length, 0);
  });

  it("un abono que cubre el saldo marca pagada solo si la fila sigue abierta", async () => {
    const doc = {
      id: "doc-cubre",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "manual" as const,
      estatus: "abierta" as "abierta" | "pagada" | "cancelada",
      client_id: "client-1",
      monto_original: "1000",
      entidad_nombre: "Cliente",
      folio: "F-1",
      concepto: "Servicio",
      fecha_emision: "2026-01-01",
      fecha_vencimiento: "2026-02-01",
    };
    mock.method(AccountDocument, "findOne", async () => doc as never);
    let paymentReads = 0;
    mock.method(AccountDocumentPayment, "findAll", async () => {
      paymentReads += 1;
      if (paymentReads === 1) return [] as never;
      return [{ id: "pay-full", monto: "1000", fecha: "2026-10-15" }] as never;
    });
    mock.method(AccountDocumentPayment, "create", async () => ({ id: "pay-full" }) as never);
    const updated = mock.method(AccountDocument, "update", async () => [1] as never);

    const dto = await addPayment("t1", "doc-cubre", { monto: 1000, fecha: "2026-10-15" });

    assert.equal(updated.mock.calls.length, 1);
    const [patch, opts] = updated.mock.calls[0]?.arguments as [
      { estatus?: string },
      { where?: { id?: string; estatus?: string }; transaction?: unknown },
    ];
    assert.equal(patch.estatus, "pagada");
    assert.deepEqual(opts.where, { id: "doc-cubre", estatus: "abierta" });
    assert.equal(opts.transaction, tx);
    assert.equal(dto.estatus, "pagada");
  });
});

describe("búsqueda de cuentas por UUID", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("incluye factura, complemento y el id del documento", async () => {
    mock.method(Client, "findAll", async () => [] as never);
    mock.method(Trip, "findAll", async () => [{ id: "trip-1", modalidad_cobro: "factura" }] as never);
    mock.method(CartaPorte, "findAll", async () => [{ trip_id: "trip-1" }] as never);
    mock.method(CfdiPago, "findAll", async () => [{ id: "pago-1" }] as never);
    mock.method(CfdiPagoDocumento, "findAll", async () => [] as never);
    mock.method(AccountDocumentPayment, "findAll", async (opts: { where?: { cfdi_pago_id?: unknown } }) => {
      if (opts?.where && "cfdi_pago_id" in opts.where) return [{ document_id: "doc-pago" }] as never;
      return [] as never;
    });
    let where: Record<PropertyKey, unknown> | undefined;
    mock.method(AccountDocument, "findAll", async (opts: { where: Record<PropertyKey, unknown> }) => {
      where = opts.where;
      return [
        {
          id: "doc-factura",
          tipo: "cxc",
          entidad_nombre: "Cliente",
          folio: "A-1",
          concepto: "Flete",
          conceptos: null,
          fecha_emision: "2026-01-01",
          fecha_ingreso_cobranza: null,
          plazo_credito_dias: null,
          fecha_vencimiento: null,
          monto_original: "100",
          estatus: "abierta",
          origen: "viaje",
          trip_id: "trip-1",
        },
      ] as never;
    });

    const rows = await listDocuments("t1", { q: "D9BE138A" });
    const or = where?.[Op.or] as Array<Record<string, unknown>>;

    assert.equal(rows.length, 1);
    assert.equal((or.find((clause) => "folio" in clause)?.folio as { [Op.like]?: string })?.[Op.like], "%D9BE138A%");
    assert.deepEqual((or.find((clause) => "trip_id" in clause)?.trip_id as { [Op.in]?: string[] })?.[Op.in], [
      "trip-1",
    ]);
    assert.deepEqual(
      (
        or.find((clause) => {
          const id = clause.id as { [Op.in]?: string[] } | undefined;
          return Boolean(id?.[Op.in]);
        })?.id as { [Op.in]?: string[] }
      )?.[Op.in],
      ["doc-pago"],
    );
    assert.equal(
      (
        or.find((clause) => {
          const id = clause.id as { [Op.like]?: string } | undefined;
          return Boolean(id?.[Op.like]);
        })?.id as { [Op.like]?: string }
      )?.[Op.like],
      "%D9BE138A%",
    );
  });

  it("encuentra documentos por alias del cliente", async () => {
    mock.method(CartaPorte, "findAll", async () => [] as never);
    mock.method(CfdiPago, "findAll", async () => [] as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(CfdiPagoDocumento, "findAll", async () => [] as never);
    mock.method(Client, "findAll", async () => [{ id: "client-alias" }] as never);
    let where: Record<PropertyKey, unknown> | undefined;
    mock.method(AccountDocument, "findAll", async (opts: { where: Record<PropertyKey, unknown> }) => {
      where = opts.where;
      return [] as never;
    });

    await listDocuments("t1", { q: "Bajío" });
    const or = where?.[Op.or] as Array<Record<string, unknown>>;
    assert.deepEqual(
      (or.find((clause) => "client_id" in clause)?.client_id as { [Op.in]?: string[] })?.[Op.in],
      ["client-alias"],
    );
  });

  it("encuentra la cuenta por el UUID cancelado aunque el abono ya no apunte al complemento", async () => {
    mock.method(Client, "findAll", async () => [] as never);
    mock.method(Trip, "findAll", async () => [] as never);
    mock.method(CartaPorte, "findAll", async () => [] as never);
    mock.method(CfdiPago, "findAll", async () => [{ id: "pago-cancelado" }] as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(CfdiPagoDocumento, "findAll", async () => [{ account_document_id: "doc-suelto" }] as never);
    let where: Record<PropertyKey, unknown> | undefined;
    mock.method(AccountDocument, "findAll", async (opts: { where: Record<PropertyKey, unknown> }) => {
      where = opts.where;
      return [] as never;
    });

    await listDocuments("t1", { q: "0ca71ac8" });
    const or = where?.[Op.or] as Array<Record<string, unknown>>;
    const ids = (
      or.find((clause) => {
        const id = clause.id as { [Op.in]?: string[] } | undefined;
        return Boolean(id?.[Op.in]);
      })?.id as { [Op.in]?: string[] }
    )?.[Op.in];

    assert.deepEqual(ids, ["doc-suelto"]);
  });
});

describe("clasificación en la cuenta", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  function docEditable() {
    const doc = {
      id: "doc-1",
      tenant_id: "t1",
      tipo: "cxc" as const,
      origen: "manual" as const,
      estatus: "abierta" as const,
      client_id: null,
      supplier_id: null,
      entidad_nombre: "Cliente",
      folio: "F-1",
      concepto: "Servicio",
      conceptos: [{ descripcion: "Servicio", precio: 100 }],
      fecha_emision: "2026-01-01",
      fecha_ingreso_cobranza: null,
      plazo_credito_dias: null,
      fecha_vencimiento: null,
      monto_original: "100",
      trip_id: null,
      carta_porte_id: null,
      update: async (data: Record<string, unknown>) => {
        Object.assign(doc, data);
      },
      reload: async () => doc,
    };
    return doc;
  }

  it("asigna dos variables al crear la cuenta", async () => {
    mock.method(AccountDocument, "create", async (values: Record<string, unknown>) => values);
    mock.method(AccountClassVariable, "findOne", async (opts: { where: { id: string } }) =>
      opts.where.id === "var-banco" || opts.where.id === "var-desvio"
        ? { id: opts.where.id, estatus: "activo" }
        : null,
    );
    mock.method(AccountClassValue, "findOne", async (opts: { where: { id: string; variable_id: string } }) => {
      const ok =
        (opts.where.id === "val-bbva" && opts.where.variable_id === "var-banco") ||
        (opts.where.id === "val-si" && opts.where.variable_id === "var-desvio");
      return ok ? { id: opts.where.id, estatus: "activo" } : null;
    });
    mock.method(AccountDocumentClassification, "findOne", async () => null);
    const created: Array<Record<string, unknown>> = [];
    mock.method(AccountDocumentClassification, "create", async (values: Record<string, unknown>) => {
      created.push(values);
      return values;
    });
    mock.method(AccountDocumentClassification, "findAll", async () => [
      {
        account_document_id: created[0]?.account_document_id,
        variable_id: "var-banco",
        value_id: "val-bbva",
        variable: { nombre: "Cuenta bancaria", estatus: "activo" },
        valor: { nombre: "BBVA", estatus: "activo" },
      },
      {
        account_document_id: created[0]?.account_document_id,
        variable_id: "var-desvio",
        value_id: "val-si",
        variable: { nombre: "Desvío", estatus: "activo" },
        valor: { nombre: "Sí", estatus: "activo" },
      },
    ] as never);

    const dto = await createDocument("t1", {
      tipo: "cxc",
      entidad_nombre: "Cliente",
      folio: "F-1",
      concepto: "Servicio",
      fecha_emision: "2026-01-01",
      monto_original: 100,
      clasificaciones: [
        { variable_id: "var-banco", valor_id: "val-bbva" },
        { variable_id: "var-desvio", valor_id: "val-si" },
      ],
    });

    assert.equal(created.length, 2);
    assert.deepEqual(
      created.map((row) => row.variable_id),
      ["var-banco", "var-desvio"],
    );
    assert.equal(dto.clasificaciones.length, 2);
  });

  it("quita una variable con valor nulo y un patch sin el arreglo no la toca", async () => {
    const doc = docEditable();
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(AccountClassVariable, "findOne", async () => ({ id: "var-banco", estatus: "activo" }));
    let destroyed = false;
    mock.method(AccountDocumentClassification, "findOne", async () => ({
      value_id: "val-bbva",
      destroy: async () => {
        destroyed = true;
      },
    }) as never);
    mock.method(AccountDocumentClassification, "findAll", async () => [] as never);

    await updateDocument("t1", "doc-1", {
      clasificaciones: [{ variable_id: "var-banco", valor_id: null }],
    });
    assert.equal(destroyed, true);

    destroyed = false;
    let lookups = 0;
    mock.method(AccountClassVariable, "findOne", async () => {
      lookups += 1;
      return null;
    });
    await updateDocument("t1", "doc-1", { folio: "F-2" });
    assert.equal(lookups, 0);
    assert.equal(destroyed, false);
    assert.equal(doc.folio, "F-2");
  });

  it("adjunta las clasificaciones del listado con una sola consulta", async () => {
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);
    mock.method(AccountDocument, "findAll", async () => [
      {
        id: "doc-1",
        tipo: "cxp",
        entidad_nombre: "Proveedor",
        folio: "P-1",
        concepto: "Refacción",
        conceptos: null,
        fecha_emision: "2026-01-01",
        fecha_ingreso_cobranza: null,
        plazo_credito_dias: null,
        fecha_vencimiento: null,
        monto_original: "80",
        estatus: "abierta",
        origen: "manual",
        trip_id: null,
        carta_porte_id: null,
      },
      {
        id: "doc-2",
        tipo: "cxp",
        entidad_nombre: "Otro",
        folio: "P-2",
        concepto: "Hospedaje",
        conceptos: null,
        fecha_emision: "2026-01-02",
        fecha_ingreso_cobranza: null,
        plazo_credito_dias: null,
        fecha_vencimiento: null,
        monto_original: "40",
        estatus: "abierta",
        origen: "manual",
        trip_id: null,
        carta_porte_id: null,
      },
    ] as never);
    let calls = 0;
    mock.method(AccountDocumentClassification, "findAll", async (opts: { where: { account_document_id: { [Op.in]?: string[] } } }) => {
      calls += 1;
      assert.deepEqual(opts.where.account_document_id[Op.in], ["doc-1", "doc-2"]);
      return [
        {
          account_document_id: "doc-1",
          variable_id: "var-banco",
          value_id: "val-bbva",
          variable: { nombre: "Cuenta bancaria", estatus: "activo" },
          valor: { nombre: "BBVA México", estatus: "activo" },
        },
      ] as never;
    });

    const rows = await listDocuments("t1", { tipo: "cxp" });

    assert.equal(calls, 1);
    assert.equal(rows[0]?.clasificaciones[0]?.valor_nombre, "BBVA México");
    assert.deepEqual(rows[1]?.clasificaciones, []);
  });
});

describe("backfillTenant", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("no lee tickets de combustible", async () => {
    const ticketFindAll = mock.method(FuelTicket, "findAll", async () => []);
    mock.method(Trip, "findAll", async () => []);
    mock.method(FuelLoad, "findAll", async () => []);
    mock.method(MaintenanceRecord, "findAll", async () => []);
    mock.method(Expense, "findAll", async () => []);

    const result = await backfillTenant("t1");

    assert.deepEqual(result, { cxc: 0, cxp: 0 });
    assert.equal(ticketFindAll.mock.callCount(), 0);
  });
});

describe("cuenta ligada a factura de combustible", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  function documentoDeFactura() {
    return {
      id: "doc-1",
      tenant_id: "t1",
      tipo: "cxp" as const,
      origen: "manual" as const,
      estatus: "abierta" as const,
      fuel_supplier_invoice_id: "inv-1",
      folio: "A-1",
      concepto: "Diesel",
      monto_original: "100",
      fecha_emision: "2026-04-01",
      update: mock.fn(async () => undefined),
    };
  }

  it("updateDocument rechaza la factura conciliada y no llama doc.update", async () => {
    const doc = documentoDeFactura();
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);

    await assert.rejects(
      () => updateDocument("t1", "doc-1", { folio: "OTRO", monto_original: 10 }),
      (err: Error & { status?: number }) => {
        assert.equal(err.message, "La factura conciliada no se edita desde la cuenta por pagar");
        assert.equal(err.status, 400);
        return true;
      },
    );
    assert.equal(doc.update.mock.callCount(), 0);
  });

  it("cancelDocument rechaza la factura conciliada y no llama doc.update", async () => {
    const doc = documentoDeFactura();
    mock.method(AccountDocument, "findOne", async () => doc as never);
    mock.method(AccountDocumentPayment, "findAll", async () => [] as never);

    await assert.rejects(
      () => cancelDocument("t1", "doc-1"),
      (err: Error & { status?: number }) => {
        assert.equal(err.message, "La factura conciliada no se edita desde la cuenta por pagar");
        assert.equal(err.status, 400);
        return true;
      },
    );
    assert.equal(doc.update.mock.callCount(), 0);
  });
});
