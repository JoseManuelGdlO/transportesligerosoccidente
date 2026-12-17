import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  FuelLoad,
  FuelProrationAssignment,
  FuelSupplierInvoiceTicket,
  FuelTicket,
  Trip,
  sequelize,
} from "../models";
import type { FuelTicket as FuelTicketModel } from "../models/FuelTicket";
import type { Trip as TripModel } from "../models/Trip";
import {
  applyManualAssignments,
  buildProratedBlock,
  buildProrationBlocks,
  buildTankBlocks,
  confirmTicketProration,
  deleteConfirmedTicketProration,
  partitionPeriodTrips,
  reopenTicketProration,
  resumenFromBlocks,
  splitFuelPeriod,
  sumLitersForPeriod,
  ticketTimestampMs,
  ticketWindowEndMs,
  tripKmRecorridos,
  tripRutaLabel,
  tripTimestampMs,
  tripsInWindow,
  utcWallClockMs,
  type FuelPeriodPart,
  type ProratedTicketBlock,
} from "./fuelProrationService";
import { deleteFuelTicket, updateFuelTicket } from "./fuelTicketService";

function mockTicket(partial: {
  id: string;
  truck_id: string;
  fecha: string;
  hora?: string | null;
  litros?: string;
  precio_litro?: string;
  importe_total?: string;
  es_foraneo?: boolean;
}): FuelTicketModel {
  return {
    id: partial.id,
    truck_id: partial.truck_id,
    fecha: partial.fecha as unknown as Date,
    hora: partial.hora ?? null,
    litros: partial.litros ?? "100",
    precio_litro: partial.precio_litro ?? "30",
    importe_total: partial.importe_total ?? "3000",
    es_foraneo: partial.es_foraneo ?? false,
    odometro: 0,
    ubicacion: "X",
  } as unknown as FuelTicketModel;
}

function mockTrip(partial: {
  id: string;
  truck_id: string;
  fecha_salida: string;
  km_inicial: number;
  km_final?: number | null;
  folio?: string;
}): TripModel {
  return {
    id: partial.id,
    truck_id: partial.truck_id,
    fecha_salida: new Date(partial.fecha_salida),
    km_inicial: partial.km_inicial,
    km_final: partial.km_final ?? null,
    folio: partial.folio ?? partial.id,
    origen: "A",
    destino: "B",
  } as TripModel;
}

describe("utcWallClockMs", () => {
  it("interpreta fecha y hora como reloj UTC", () => {
    assert.equal(utcWallClockMs("2026-06-02", "08:30:00"), Date.parse("2026-06-02T08:30:00.000Z"));
    assert.equal(utcWallClockMs("2026-06-02"), Date.parse("2026-06-02T00:00:00.000Z"));
  });
});

describe("ticketTimestampMs", () => {
  it("ordena dos tickets del mismo día por hora", () => {
    const morning = mockTicket({ id: "1", truck_id: "t1", fecha: "2026-06-02", hora: "08:00:00" });
    const afternoon = mockTicket({ id: "2", truck_id: "t1", fecha: "2026-06-02", hora: "14:00:00" });
    assert.ok(ticketTimestampMs(morning) < ticketTimestampMs(afternoon));
  });

  it("usa 00:00:00 cuando el ticket no tiene hora", () => {
    const noHora = mockTicket({ id: "1", truck_id: "t1", fecha: "2026-06-02" });
    assert.equal(ticketTimestampMs(noHora), utcWallClockMs("2026-06-02", "00:00:00"));
  });
});

describe("tripTimestampMs", () => {
  it("extrae hora del ISO del viaje con convención UTC", () => {
    const trip = mockTrip({
      id: "v1",
      truck_id: "t1",
      fecha_salida: "2026-06-02T15:30:00.000Z",
      km_inicial: 0,
      km_final: 10,
    });
    assert.equal(tripTimestampMs(trip), utcWallClockMs("2026-06-02", "15:30:00"));
  });

  it("usa medianoche UTC para viaje solo-fecha", () => {
    const trip = mockTrip({
      id: "v1",
      truck_id: "t1",
      fecha_salida: "2026-06-02T00:00:00.000Z",
      km_inicial: 0,
      km_final: 10,
    });
    assert.equal(tripTimestampMs(trip), utcWallClockMs("2026-06-02", "00:00:00"));
  });
});

describe("ticketWindowEndMs", () => {
  it("usa la hora del siguiente ticket cuando comparten día", () => {
    const am = mockTicket({ id: "1", truck_id: "t1", fecha: "2026-06-02", hora: "08:00:00" });
    const pm = mockTicket({ id: "2", truck_id: "t1", fecha: "2026-06-02", hora: "14:00:00" });
    assert.equal(ticketWindowEndMs(am, pm, "2026-06-30"), ticketTimestampMs(pm));
  });

  it("usa fin de día del ticket cuando el siguiente es otro día", () => {
    const t1 = mockTicket({ id: "1", truck_id: "t1", fecha: "2026-06-02", hora: "08:00:00" });
    const t2 = mockTicket({ id: "2", truck_id: "t1", fecha: "2026-06-05", hora: "10:00:00" });
    assert.equal(ticketWindowEndMs(t1, t2, "2026-06-30"), Date.parse("2026-06-02T23:59:59.999Z"));
  });

  it("usa fin de período cuando no hay siguiente ticket", () => {
    const t1 = mockTicket({ id: "1", truck_id: "t1", fecha: "2026-06-02", hora: "08:00:00" });
    assert.equal(ticketWindowEndMs(t1, null, "2026-06-30"), Date.parse("2026-06-30T23:59:59.999Z"));
  });
});

describe("tripsInWindow", () => {
  const truckId = "truck-1";
  const trips = [
    mockTrip({ id: "v1", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 0, km_final: 50 }),
    mockTrip({ id: "v2", truck_id: truckId, fecha_salida: "2026-06-02T15:00:00.000Z", km_inicial: 50, km_final: 100 }),
    mockTrip({ id: "v3", truck_id: truckId, fecha_salida: "2026-06-15T10:00:00.000Z", km_inicial: 100, km_final: 200 }),
  ];

  it("asigna viajes distintos a dos tickets del mismo día", () => {
    const ticketAm = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });
    const ticketPm = mockTicket({ id: "tk2", truck_id: truckId, fecha: "2026-06-02", hora: "14:00:00" });
    const throughAm = ticketTimestampMs(ticketPm);
    const throughPm = Date.parse("2026-06-30T23:59:59.999Z");

    const window1 = tripsInWindow(trips, truckId, ticketTimestampMs(ticketAm), throughAm);
    assert.deepEqual(window1.map((t) => String(t.id)), ["v1"]);

    const window2 = tripsInWindow(trips, truckId, throughAm, throughPm);
    assert.deepEqual(window2.map((t) => String(t.id)), ["v2", "v3"]);
  });

  it("incluye viaje en el timestamp exacto del límite superior (through]", () => {
    const boundary = utcWallClockMs("2026-06-02", "14:00:00");
    const atBoundary = mockTrip({
      id: "vb",
      truck_id: truckId,
      fecha_salida: "2026-06-02T14:00:00.000Z",
      km_inicial: 100,
      km_final: 110,
    });
    const window = tripsInWindow([atBoundary], truckId, utcWallClockMs("2026-06-02", "08:00:00"), boundary);
    assert.deepEqual(window.map((t) => String(t.id)), ["vb"]);

    const nextWindow = tripsInWindow([atBoundary], truckId, boundary, Date.parse("2026-06-30T23:59:59.999Z"));
    assert.equal(nextWindow.length, 0);
  });

  it("incluye viajes posteriores al último ticket hasta fin de período", () => {
    const prevEnd = Date.parse("2026-06-02T23:59:59.999Z");
    const window = tripsInWindow(trips, truckId, prevEnd, Date.parse("2026-06-30T23:59:59.999Z"));
    assert.deepEqual(window.map((t) => String(t.id)), ["v3"]);
  });
});

describe("buildProrationBlocks", () => {
  const truckId = "truck-1";
  const fin = "2026-06-30";

  it("sin ticket ancla no absorbe viajes históricos anteriores al primer viaje", () => {
    const trips = [
      mockTrip({ id: "old", truck_id: truckId, fecha_salida: "2024-01-15T10:00:00.000Z", km_inicial: 0, km_final: 100 }),
      mockTrip({ id: "first", truck_id: truckId, fecha_salida: "2026-05-01T00:00:00.000Z", km_inicial: 100, km_final: 200 }),
      mockTrip({ id: "after", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 200, km_final: 250 }),
    ];
    const ticket = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });

    const blocks = buildProrationBlocks([ticket], trips, truckId, fin, null);
    assert.equal(blocks.length, 1);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["after"]);
  });

  it("con ticket ancla arranca la ventana después de la carga previa", () => {
    const anchor = mockTicket({ id: "anchor", truck_id: truckId, fecha: "2026-05-15", hora: "10:00:00" });
    const ticket = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });
    const trips = [
      mockTrip({ id: "beforeAnchor", truck_id: truckId, fecha_salida: "2026-05-10T00:00:00.000Z", km_inicial: 0, km_final: 50 }),
      mockTrip({ id: "afterLoad", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 50, km_final: 100 }),
    ];

    const blocks = buildProrationBlocks([ticket], trips, truckId, fin, anchor);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["afterLoad"]);
  });

  it("parte dos tickets del mismo día por hora de carga", () => {
    const ticketAm = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });
    const ticketPm = mockTicket({ id: "tk2", truck_id: truckId, fecha: "2026-06-02", hora: "14:00:00" });
    const trips = [
      mockTrip({ id: "v0", truck_id: truckId, fecha_salida: "2026-05-01T00:00:00.000Z", km_inicial: 0, km_final: 40 }),
      mockTrip({ id: "v1", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 40, km_final: 90 }),
      mockTrip({ id: "v2", truck_id: truckId, fecha_salida: "2026-06-02T15:00:00.000Z", km_inicial: 90, km_final: 140 }),
    ];

    const blocks = buildProrationBlocks([ticketAm, ticketPm], trips, truckId, fin, null);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["v1"]);
    assert.deepEqual(blocks[1]!.viajes.map((v) => v.trip_id), ["v2"]);
  });

  it("excluye viajes del mismo día anteriores a la hora de carga", () => {
    const ticket = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "14:00:00" });
    const trips = [
      mockTrip({ id: "before", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 0, km_final: 50 }),
      mockTrip({ id: "after", truck_id: truckId, fecha_salida: "2026-06-02T15:00:00.000Z", km_inicial: 50, km_final: 100 }),
    ];

    const blocks = buildProrationBlocks([ticket], trips, truckId, fin, null);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["after"]);
  });

  it("asigna viaje en timestamp exacto del siguiente ticket al ticket anterior", () => {
    const ticketAm = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });
    const ticketPm = mockTicket({ id: "tk2", truck_id: truckId, fecha: "2026-06-02", hora: "14:00:00" });
    const trips = [
      mockTrip({ id: "v0", truck_id: truckId, fecha_salida: "2026-05-01T00:00:00.000Z", km_inicial: 0, km_final: 10 }),
      mockTrip({ id: "atBoundary", truck_id: truckId, fecha_salida: "2026-06-02T14:00:00.000Z", km_inicial: 10, km_final: 30 }),
    ];

    const blocks = buildProrationBlocks([ticketAm, ticketPm], trips, truckId, fin, null);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["atBoundary"]);
    assert.equal(blocks[1]!.viajes.length, 0);
  });

  it("ticket sin hora incluye viajes del mismo día después de medianoche UTC", () => {
    const ticket = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02" });
    const trips = [
      mockTrip({ id: "prior", truck_id: truckId, fecha_salida: "2026-05-01T00:00:00.000Z", km_inicial: 0, km_final: 10 }),
      mockTrip({ id: "sameDay", truck_id: truckId, fecha_salida: "2026-06-02T10:00:00.000Z", km_inicial: 10, km_final: 40 }),
    ];

    const blocks = buildProrationBlocks([ticket], trips, truckId, fin, null);
    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["sameDay"]);
  });
});

describe("tripRutaLabel", () => {
  it("usa el nombre de la ruta del catálogo cuando existe", () => {
    const trip = {
      ...mockTrip({ id: "v1", truck_id: "t1", fecha_salida: "2026-06-02T00:00:00.000Z", km_inicial: 0, km_final: 10 }),
      Route: { nombre: "GDL / LOCAL / GDL" },
    } as unknown as TripModel;
    assert.equal(tripRutaLabel(trip), "GDL → LOCAL → GDL");
  });

  it("cae a origen → destino si no hay ruta de catálogo", () => {
    const trip = mockTrip({ id: "v1", truck_id: "t1", fecha_salida: "2026-06-02T00:00:00.000Z", km_inicial: 0, km_final: 10 });
    assert.equal(tripRutaLabel(trip), "A → B");
  });

  it("usa recorrido de paradas si no hay nombre de catálogo", () => {
    const trip = {
      ...mockTrip({ id: "v1", truck_id: "t1", fecha_salida: "2026-06-02T00:00:00.000Z", km_inicial: 0, km_final: 10 }),
      origen: "GDL",
      destino: "MTY",
      paradas: [
        { etiqueta: "GDL", orden: 1 },
        { etiqueta: "LEON", orden: 2 },
        { etiqueta: "MTY", orden: 3 },
      ],
    } as unknown as TripModel;
    assert.equal(tripRutaLabel(trip), "GDL → LEON → MTY");
  });
});

describe("resumenFromBlocks", () => {
  it("cuenta todos los viajes prorrateados aunque su fecha quede antes del filtro", () => {
    const blocks: ProratedTicketBlock[] = [
      {
        ticket_id: "tk1",
        fecha: "2026-06-02",
        litros: 100,
        precio_litro: 30,
        importe_total: 3000,
        odometro: 0,
        ubicacion: "X",
        km_total_periodo: 151,
        rendimiento_periodo: 1.51,
        sin_asignar: false,
        viajes: [
          {
            trip_id: "v0",
            folio: "F0",
            origen: "A",
            destino: "B",
            ruta: "A > B",
            fecha_salida: "2026-05-30",
            km_recorridos: 1,
            litros_asignados: 0.66,
            costo_asignado: 20,
          },
          {
            trip_id: "v1",
            folio: "F1",
            origen: "A",
            destino: "B",
            ruta: "A > B",
            fecha_salida: "2026-06-02",
            km_recorridos: 100,
            litros_asignados: 66.67,
            costo_asignado: 2000,
          },
          {
            trip_id: "v2",
            folio: "F2",
            origen: "A",
            destino: "B",
            ruta: "A > B",
            fecha_salida: "2026-06-15",
            km_recorridos: 50,
            litros_asignados: 33.33,
            costo_asignado: 1000,
          },
        ],
      },
    ];

    const periodTrips = [
      mockTrip({ id: "v1", truck_id: "t1", fecha_salida: "2026-06-02T00:00:00.000Z", km_inicial: 0, km_final: 100 }),
      mockTrip({ id: "v2", truck_id: "t1", fecha_salida: "2026-06-15T00:00:00.000Z", km_inicial: 100, km_final: 150 }),
    ];

    const resumen = resumenFromBlocks(blocks, 100, periodTrips, [], []);
    assert.equal(resumen.total_viajes, 3);
    assert.equal(resumen.total_km_viajes, 151);
    assert.equal(resumen.viajes_en_periodo, 2);
    assert.equal(resumen.rendimiento, 1.51);
  });
});

describe("applyManualAssignments", () => {
  const truckId = "truck-1";
  const fin = "2026-06-30";

  it("asigna manualmente viajes fuera de ventana al ticket del período (caso TL004)", () => {
    const ticket = mockTicket({
      id: "tk1",
      truck_id: truckId,
      fecha: "2026-06-02",
      hora: "08:00:00",
      litros: "191.33",
    });
    const trips = [
      mockTrip({
        id: "v1",
        truck_id: truckId,
        fecha_salida: "2026-06-02T09:00:00.000Z",
        km_inicial: 0,
        km_final: 1,
        folio: "TL004-1",
      }),
      mockTrip({
        id: "v2",
        truck_id: truckId,
        fecha_salida: "2026-06-02T10:00:00.000Z",
        km_inicial: 1,
        km_final: 88,
        folio: "TL004-2",
      }),
      mockTrip({
        id: "v3",
        truck_id: truckId,
        fecha_salida: "2026-06-03T09:00:00.000Z",
        km_inicial: 88,
        km_final: 190,
        folio: "TL004-3",
      }),
      mockTrip({
        id: "v4",
        truck_id: truckId,
        fecha_salida: "2026-06-03T11:00:00.000Z",
        km_inicial: 190,
        km_final: 330,
        folio: "TL004-4",
      }),
    ];

    const anchor = mockTicket({
      id: "anchor",
      truck_id: truckId,
      fecha: "2026-06-02",
      hora: "18:00:00",
    });
    const autoBlocks = buildProrationBlocks([ticket], trips, truckId, fin, anchor);
    assert.deepEqual(autoBlocks[0]!.viajes.map((v) => v.trip_id), ["v3", "v4"]);

    const manualMap = new Map([
      ["v1", "tk1"],
      ["v2", "tk1"],
    ]);
    const blocks = applyManualAssignments(autoBlocks, [ticket], manualMap, trips);

    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["v1", "v2", "v3", "v4"]);
    assert.equal(blocks[0]!.viajes.find((v) => v.trip_id === "v1")?.asignacion_manual, true);
    assert.equal(blocks[0]!.viajes.find((v) => v.trip_id === "v3")?.asignacion_manual, undefined);
    assert.equal(blocks[0]!.km_total_periodo, 330);
    const litrosSum = blocks[0]!.viajes.reduce((s, v) => s + v.litros_asignados, 0);
    assert.ok(Math.abs(litrosSum - 191.33) < 0.1);
  });

  it("devuelve bloques sin cambios cuando no hay overrides", () => {
    const ticket = mockTicket({ id: "tk1", truck_id: truckId, fecha: "2026-06-02", hora: "08:00:00" });
    const trips = [
      mockTrip({ id: "v1", truck_id: truckId, fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 0, km_final: 50 }),
    ];
    const autoBlocks = buildProrationBlocks([ticket], trips, truckId, fin, null);
    const blocks = applyManualAssignments(autoBlocks, [ticket], new Map(), trips);
    assert.deepEqual(blocks, autoBlocks);
  });

  it("ignora override manual a ticket fuera del período (viaje permanece en bloque auto)", () => {
    const ticket = mockTicket({
      id: "tk1",
      truck_id: truckId,
      fecha: "2026-06-02",
      hora: "08:00:00",
      litros: "100",
    });
    const trips = [
      mockTrip({
        id: "v1",
        truck_id: truckId,
        fecha_salida: "2026-06-02T09:00:00.000Z",
        km_inicial: 0,
        km_final: 50,
        folio: "V1",
      }),
    ];
    const autoBlocks = buildProrationBlocks([ticket], trips, truckId, fin, null);
    assert.deepEqual(autoBlocks[0]!.viajes.map((v) => v.trip_id), ["v1"]);

    const manualMap = new Map([["v1", "tk-outside-period"]]);
    const blocks = applyManualAssignments(autoBlocks, [ticket], manualMap, trips);

    assert.deepEqual(blocks[0]!.viajes.map((v) => v.trip_id), ["v1"]);
    assert.equal(blocks[0]!.viajes[0]?.asignacion_manual, undefined);
  });
});

describe("buildProratedBlock", () => {
  it("incluye prorrateo_confirmado_at cuando el ticket está confirmado", () => {
    const confirmedAt = new Date("2026-06-03T12:00:00.000Z");
    const ticket = {
      ...mockTicket({ id: "tk1", truck_id: "t1", fecha: "2026-06-02" }),
      prorrateo_confirmado_at: confirmedAt,
    } as unknown as FuelTicketModel;
    const trips = [
      mockTrip({
        id: "v1",
        truck_id: "t1",
        fecha_salida: "2026-06-02T09:00:00.000Z",
        km_inicial: 0,
        km_final: 100,
      }),
    ];
    const block = buildProratedBlock(ticket, trips);
    assert.equal(block.prorrateo_confirmado_at, confirmedAt.toISOString());
    assert.equal(block.viajes.length, 1);
    assert.equal(block.viajes[0]!.litros_asignados, 100);
  });

  it("ordena viajes por fecha de salida y folio (caso TL007)", () => {
    const ticket = mockTicket({
      id: "tk1",
      truck_id: "t1",
      fecha: "2026-07-03",
      litros: "299.06",
    });
    const trips = [
      mockTrip({
        id: "v19",
        truck_id: "t1",
        folio: "TL007-19",
        fecha_salida: "2026-07-01T00:00:00.000Z",
        km_inicial: 0,
        km_final: 133,
      }),
      mockTrip({
        id: "v17",
        truck_id: "t1",
        folio: "TL007-17",
        fecha_salida: "2026-06-30T00:00:00.000Z",
        km_inicial: 133,
        km_final: 235,
      }),
      mockTrip({
        id: "v21",
        truck_id: "t1",
        folio: "TL007-21",
        fecha_salida: "2026-07-03T00:00:00.000Z",
        km_inicial: 235,
        km_final: 447,
      }),
      mockTrip({
        id: "v20",
        truck_id: "t1",
        folio: "TL007-20",
        fecha_salida: "2026-07-02T00:00:00.000Z",
        km_inicial: 447,
        km_final: 515,
      }),
      mockTrip({
        id: "v18",
        truck_id: "t1",
        folio: "TL007-18",
        fecha_salida: "2026-06-30T00:00:00.000Z",
        km_inicial: 515,
        km_final: 581,
      }),
    ];
    const block = buildProratedBlock(ticket, trips);
    assert.deepEqual(
      block.viajes.map((v) => v.folio),
      ["TL007-17", "TL007-18", "TL007-19", "TL007-20", "TL007-21"],
    );
  });

  it("buildProratedBlock cierra la suma de litros con el ticket", () => {
    const ticket = mockTicket({
      id: "tk",
      truck_id: "t1",
      fecha: "2026-06-02",
      hora: "08:00:00",
      litros: "100",
      importe_total: "100",
    });
    const trips = [
      mockTrip({ id: "a", truck_id: "t1", fecha_salida: "2026-06-02T09:00:00.000Z", km_inicial: 0, km_final: 1, folio: "A" }),
      mockTrip({ id: "b", truck_id: "t1", fecha_salida: "2026-06-02T10:00:00.000Z", km_inicial: 0, km_final: 1, folio: "B" }),
      mockTrip({ id: "c", truck_id: "t1", fecha_salida: "2026-06-02T11:00:00.000Z", km_inicial: 0, km_final: 1, folio: "C" }),
    ];
    const block = buildProratedBlock(ticket, trips);
    const litros = block.viajes.reduce((s, v) => s + v.litros_asignados, 0);
    const costo = block.viajes.reduce((s, v) => s + v.costo_asignado, 0);
    assert.equal(Math.round(litros * 100) / 100, 100);
    assert.equal(Math.round(costo * 100) / 100, 100);
    assert.deepEqual(
      block.viajes.map((v) => v.fecha_salida),
      ["2026-06-02T09:00:00.000Z", "2026-06-02T10:00:00.000Z", "2026-06-02T11:00:00.000Z"],
    );
  });
});

describe("confirmTicketProration", () => {
  it("crea fuel_loads por viaje al confirmar", async () => {
    const tenantId = "tenant-1";
    const ticketId = "tk1";
    const tripId = "v1";

    const ticket = {
      id: ticketId,
      tenant_id: tenantId,
      truck_id: "truck-1",
      fecha: "2026-06-02",
      hora: "10:00:00",
      litros: "100",
      precio_litro: "30",
      importe_total: "3000",
      odometro: 1000,
      ubicacion: "Pemex GDL",
      prorrateo_confirmado_at: null,
      source_trip_id: null,
      es_foraneo: false,
      update: mock.fn(async () => {}),
    };

    const assignment = {
      trip_id: tripId,
      fuel_ticket_id: ticketId,
      update: mock.fn(async () => {}),
      destroy: mock.fn(async () => {}),
    };

    const trip = mockTrip({
      id: tripId,
      truck_id: "truck-1",
      fecha_salida: "2026-06-02T09:00:00.000Z",
      km_inicial: 0,
      km_final: 100,
    });

    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
    const assignmentFindAll = mock.method(FuelProrationAssignment, "findAll", async () => [assignment] as never);
    const tripFindAll = mock.method(Trip, "findAll", async () => [trip] as never);
    const fuelLoadFindOne = mock.method(FuelLoad, "findOne", async () => null);
    const fuelLoadCreate = mock.method(FuelLoad, "create", async (row: Record<string, unknown>) => row as never);
    const transaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
      await fn({ tx: true });
    });

    await confirmTicketProration(tenantId, ticketId);

    assert.equal(fuelLoadCreate.mock.callCount(), 1);
    const created = fuelLoadCreate.mock.calls[0]!.arguments[0] as {
      trip_id: string;
      fuel_ticket_id: string;
      litros: string;
      precio_litro: string;
      ubicacion: string;
      es_foraneo: boolean;
      es_estacion_empresa: boolean;
    };
    assert.equal(created.trip_id, tripId);
    assert.equal(created.fuel_ticket_id, ticketId);
    assert.equal(created.litros, "100");
    assert.equal(created.precio_litro, "30");
    assert.equal(created.ubicacion, "Pemex GDL");
    assert.equal(created.es_foraneo, false);
    assert.equal(created.es_estacion_empresa, true);
    assert.equal(ticket.update.mock.callCount(), 1);

    ticketFindOne.mock.restore();
    assignmentFindAll.mock.restore();
    tripFindAll.mock.restore();
    fuelLoadFindOne.mock.restore();
    fuelLoadCreate.mock.restore();
    transaction.mock.restore();
  });

  it("no duplica fuel_load si ya existe para el mismo ticket y viaje", async () => {
    const tenantId = "tenant-1";
    const ticketId = "tk1";
    const tripId = "v1";

    const ticket = {
      id: ticketId,
      tenant_id: tenantId,
      truck_id: "truck-1",
      fecha: "2026-06-02",
      hora: null,
      litros: "100",
      precio_litro: "30",
      importe_total: "3000",
      odometro: 1000,
      ubicacion: "Pemex GDL",
      prorrateo_confirmado_at: null,
      source_trip_id: null,
      es_foraneo: false,
      update: mock.fn(async () => {}),
    };

    const assignment = {
      trip_id: tripId,
      fuel_ticket_id: ticketId,
      update: mock.fn(async () => {}),
      destroy: mock.fn(async () => {}),
    };

    const trip = mockTrip({
      id: tripId,
      truck_id: "truck-1",
      fecha_salida: "2026-06-02T09:00:00.000Z",
      km_inicial: 0,
      km_final: 50,
    });

    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
    const assignmentFindAll = mock.method(FuelProrationAssignment, "findAll", async () => [assignment] as never);
    const tripFindAll = mock.method(Trip, "findAll", async () => [trip] as never);
    const fuelLoadFindOne = mock.method(FuelLoad, "findOne", async () => ({ id: "existing", update: mock.fn(async () => {}) }) as never);
    const fuelLoadCreate = mock.method(FuelLoad, "create", async () => {
      throw new Error("no debe crear");
    });
    const transaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
      await fn({});
    });

    await confirmTicketProration(tenantId, ticketId);

    assert.equal(fuelLoadCreate.mock.callCount(), 0);

    ticketFindOne.mock.restore();
    assignmentFindAll.mock.restore();
    tripFindAll.mock.restore();
    fuelLoadFindOne.mock.restore();
    fuelLoadCreate.mock.restore();
    transaction.mock.restore();
  });

  it("ticket desde viaje confirma la parte de cada viaje del tanque", async () => {
    const tenantId = "tenant-1";
    const ticketId = "tk-src";

    const ticket = {
      id: ticketId,
      tenant_id: tenantId,
      truck_id: "truck-1",
      fecha: "2026-06-04",
      hora: "12:00:00",
      litros: "150",
      precio_litro: "27.1",
      importe_total: "4065",
      odometro: 1200,
      ubicacion: "Ruta",
      prorrateo_confirmado_at: null,
      source_trip_id: "ida",
      es_foraneo: true,
      update: mock.fn(async () => {}),
    };

    const idaAssignment = {
      trip_id: "ida",
      fuel_ticket_id: ticketId,
      litros_asignados: null,
      costo_asignado: null,
      update: mock.fn(async () => {}),
      destroy: mock.fn(async () => {}),
    };
    const regresoAssignment = {
      trip_id: "regreso",
      fuel_ticket_id: ticketId,
      litros_asignados: null,
      costo_asignado: null,
      update: mock.fn(async () => {}),
      destroy: mock.fn(async () => {}),
    };

    const ida = mockTrip({
      id: "ida",
      truck_id: "truck-1",
      fecha_salida: "2026-06-02T10:00:00.000Z",
      km_inicial: 0,
      km_final: 1273,
      folio: "TLO11-77",
    });
    const regreso = mockTrip({
      id: "regreso",
      truck_id: "truck-1",
      fecha_salida: "2026-06-05T08:00:00.000Z",
      km_inicial: 1273,
      km_final: 2159,
      folio: "TLO11-78",
    });

    const existingLoad = { update: mock.fn(async () => {}) };

    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
    const assignmentFindAll = mock.method(FuelProrationAssignment, "findAll", async () =>
      [idaAssignment, regresoAssignment] as never,
    );
    const tripFindAll = mock.method(Trip, "findAll", async () => [regreso, ida] as never);
    const fuelLoadFindOne = mock.method(FuelLoad, "findOne", async (opts: { where?: { trip_id?: string } }) => {
      if (opts?.where?.trip_id === "ida") return existingLoad as never;
      return null;
    });
    const fuelLoadCreate = mock.method(FuelLoad, "create", async (row: Record<string, unknown>) => row as never);
    const transaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
      await fn({});
    });

    await confirmTicketProration(tenantId, ticketId);

    const idaPatch = (idaAssignment.update.mock.calls[0]?.arguments as unknown as [
      { litros_asignados: string; costo_asignado: string },
    ])[0];
    const regresoPatch = (regresoAssignment.update.mock.calls[0]?.arguments as unknown as [
      { litros_asignados: string; costo_asignado: string },
    ])[0];
    assert.equal(idaPatch.litros_asignados, "88.44");
    assert.equal(idaPatch.costo_asignado, "2396.82");
    assert.equal(regresoPatch.litros_asignados, "61.56");
    assert.equal(regresoPatch.costo_asignado, "1668.18");

    assert.equal(fuelLoadCreate.mock.callCount(), 1);
    const created = fuelLoadCreate.mock.calls[0]!.arguments[0] as {
      trip_id: string;
      litros: string;
      es_foraneo: boolean;
      es_estacion_empresa: boolean;
    };
    assert.equal(created.trip_id, "regreso");
    assert.equal(created.litros, "61.56");
    assert.equal(created.es_foraneo, true);
    assert.equal(created.es_estacion_empresa, false);

    const loadPatch = (existingLoad.update.mock.calls[0]?.arguments as unknown as [{ litros: string }])[0];
    assert.equal(loadPatch.litros, "88.44");

    ticketFindOne.mock.restore();
    assignmentFindAll.mock.restore();
    tripFindAll.mock.restore();
    fuelLoadFindOne.mock.restore();
    fuelLoadCreate.mock.restore();
    transaction.mock.restore();
  });
});

const MENSAJE_FOLIO_EN_BORRADOR =
  "El folio 501 está en la factura R-100. Quítalo de esa factura antes de continuar.";
const MENSAJE_FACTURA_CONCILIADA = "La factura R-100 ya está conciliada.";

function invoiceLink(estatus: "borrador" | "conciliada") {
  return {
    FuelSupplierInvoice: {
      folio_proveedor: "R-100",
      estatus,
    },
  };
}

async function expectFolioLigadoBloqueado(opts: {
  estatus: "borrador" | "conciliada";
  message: string;
  transaction?: unknown;
  run: () => Promise<void>;
}) {
  const ticket = {
    id: "tk1",
    tenant_id: "tenant-1",
    folio: "501",
    prorrateo_confirmado_at: new Date("2026-06-03T12:00:00.000Z"),
    update: mock.fn(async () => {}),
    destroy: mock.fn(async () => {}),
  };
  const fuelLoadDestroy = mock.method(FuelLoad, "destroy", async () => 1);
  const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
  const invoiceLinkFindOne = mock.method(
    FuelSupplierInvoiceTicket,
    "findOne",
    async () => invoiceLink(opts.estatus) as never,
  );
  const dbTransaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
    await fn({ tx: true });
  });

  try {
    await assert.rejects(
      () => opts.run(),
      (err: Error & { status?: number }) => {
        assert.equal(err.message, opts.message);
        assert.equal(err.status, 400);
        return true;
      },
    );
    assert.equal(fuelLoadDestroy.mock.callCount(), 0);
    assert.equal(ticket.destroy.mock.callCount(), 0);
    assert.equal(ticket.update.mock.callCount(), 0);
    const query = invoiceLinkFindOne.mock.calls[0]!.arguments[0] as {
      transaction?: unknown;
      where?: { tenant_id?: string; fuel_ticket_id?: string };
    };
    assert.equal(query.transaction, opts.transaction);
    if (opts.estatus === "borrador" && opts.transaction) {
      assert.equal(query.where?.tenant_id, ticket.tenant_id);
      assert.equal(query.where?.fuel_ticket_id, ticket.id);
    }
  } finally {
    fuelLoadDestroy.mock.restore();
    ticketFindOne.mock.restore();
    invoiceLinkFindOne.mock.restore();
    dbTransaction.mock.restore();
  }
}

describe("reopenTicketProration", () => {
  it("elimina fuel_loads, limpia valores calculados y desconfirma el ticket", async () => {
    const tenantId = "tenant-1";
    const ticketId = "tk1";
    const confirmedAt = new Date("2026-06-03T12:00:00.000Z");

    const ticket = {
      id: ticketId,
      tenant_id: tenantId,
      prorrateo_confirmado_at: confirmedAt,
      update: mock.fn(async (_patch: { prorrateo_confirmado_at: null }) => {}),
    };

    const fuelLoadDestroy = mock.method(FuelLoad, "destroy", async () => 1);
    const assignmentUpdate = mock.method(FuelProrationAssignment, "update", async () => [1] as never);
    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
    const invoiceLinkFindOne = mock.method(FuelSupplierInvoiceTicket, "findOne", async () => null);
    const transaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
      await fn({ tx: true });
    });

    await reopenTicketProration(tenantId, ticketId);

    assert.equal(fuelLoadDestroy.mock.callCount(), 1);
    assert.deepEqual(fuelLoadDestroy.mock.calls[0]!.arguments[0]!.where, {
      tenant_id: tenantId,
      fuel_ticket_id: ticketId,
    });
    assert.equal(assignmentUpdate.mock.callCount(), 1);
    assert.deepEqual(assignmentUpdate.mock.calls[0]!.arguments[0], {
      km_recorridos: null,
      litros_asignados: null,
      costo_asignado: null,
    });
    assert.equal(ticket.update.mock.callCount(), 1);
    assert.deepEqual(ticket.update.mock.calls[0]!.arguments[0], { prorrateo_confirmado_at: null });

    fuelLoadDestroy.mock.restore();
    assignmentUpdate.mock.restore();
    ticketFindOne.mock.restore();
    invoiceLinkFindOne.mock.restore();
    transaction.mock.restore();
  });

  it("rechaza ticket no confirmado", async () => {
    mock.method(FuelTicket, "findOne", async () =>
      ({
        id: "tk1",
        prorrateo_confirmado_at: null,
      }) as never,
    );

    await assert.rejects(
      () => reopenTicketProration("tenant-1", "tk1"),
      (err: Error & { status?: number }) => {
        assert.equal(err.message, "El ticket no está confirmado");
        assert.equal(err.status, 400);
        return true;
      },
    );
  });

  it("rechaza reabrir un folio ligado a una factura en borrador", async () => {
    const tx = { id: "reopen-tx" };
    await expectFolioLigadoBloqueado({
      estatus: "borrador",
      message: MENSAJE_FOLIO_EN_BORRADOR,
      transaction: tx,
      run: () => reopenTicketProration("tenant-1", "tk1", tx as never),
    });
  });

  it("rechaza reabrir un folio ligado a una factura conciliada", async () => {
    const tx = { id: "reopen-tx" };
    await expectFolioLigadoBloqueado({
      estatus: "conciliada",
      message: MENSAJE_FACTURA_CONCILIADA,
      transaction: tx,
      run: () => reopenTicketProration("tenant-1", "tk1", tx as never),
    });
  });
});

describe("deleteConfirmedTicketProration", () => {
  it("elimina fuel_loads, asignaciones y el ticket de combustible", async () => {
    const tenantId = "tenant-1";
    const ticketId = "tk1";
    const confirmedAt = new Date("2026-06-03T12:00:00.000Z");

    const ticket = {
      id: ticketId,
      tenant_id: tenantId,
      prorrateo_confirmado_at: confirmedAt,
      destroy: mock.fn(async () => {}),
    };

    const fuelLoadDestroy = mock.method(FuelLoad, "destroy", async () => 1);
    const assignmentDestroy = mock.method(FuelProrationAssignment, "destroy", async () => 2);
    const ticketFindOne = mock.method(FuelTicket, "findOne", async () => ticket as never);
    const invoiceLinkFindOne = mock.method(FuelSupplierInvoiceTicket, "findOne", async () => null);
    const transaction = mock.method(sequelize, "transaction", async (fn: (t: unknown) => Promise<void>) => {
      await fn({ tx: true });
    });

    await deleteConfirmedTicketProration(tenantId, ticketId);

    assert.equal(fuelLoadDestroy.mock.callCount(), 1);
    assert.equal(assignmentDestroy.mock.callCount(), 1);
    assert.deepEqual(assignmentDestroy.mock.calls[0]!.arguments[0]!.where, {
      tenant_id: tenantId,
      fuel_ticket_id: ticketId,
    });
    assert.equal(ticket.destroy.mock.callCount(), 1);

    fuelLoadDestroy.mock.restore();
    assignmentDestroy.mock.restore();
    ticketFindOne.mock.restore();
    invoiceLinkFindOne.mock.restore();
    transaction.mock.restore();
  });

  it("rechaza borrar el prorrateo de un folio ligado a una factura en borrador", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "borrador",
      message: MENSAJE_FOLIO_EN_BORRADOR,
      run: () => deleteConfirmedTicketProration("tenant-1", "tk1"),
    });
  });

  it("rechaza borrar el prorrateo de un folio ligado a una factura conciliada", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "conciliada",
      message: MENSAJE_FACTURA_CONCILIADA,
      run: () => deleteConfirmedTicketProration("tenant-1", "tk1"),
    });
  });
});

describe("deleteFuelTicket", () => {
  it("rechaza borrar un folio ligado a una factura en borrador", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "borrador",
      message: MENSAJE_FOLIO_EN_BORRADOR,
      run: () => deleteFuelTicket("tenant-1", "tk1"),
    });
  });

  it("rechaza borrar un folio ligado a una factura conciliada", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "conciliada",
      message: MENSAJE_FACTURA_CONCILIADA,
      run: () => deleteFuelTicket("tenant-1", "tk1"),
    });
  });
});

describe("updateFuelTicket", () => {
  it("rechaza editar un folio ligado a una factura en borrador", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "borrador",
      message: MENSAJE_FOLIO_EN_BORRADOR,
      run: async () => {
        await updateFuelTicket("tenant-1", "tk1", { folio: "999" });
      },
    });
  });

  it("rechaza editar un folio ligado a una factura conciliada", async () => {
    await expectFolioLigadoBloqueado({
      estatus: "conciliada",
      message: MENSAJE_FACTURA_CONCILIADA,
      run: async () => {
        await updateFuelTicket("tenant-1", "tk1", { importe_total: 1200 });
      },
    });
  });
});

describe("partitionPeriodTrips", () => {
  it("separa viajes sin ticket y sin km", () => {
    const periodTrips = [
      mockTrip({ id: "a", truck_id: "t1", fecha_salida: "2026-06-01T00:00:00.000Z", km_inicial: 0, km_final: 10 }),
      mockTrip({ id: "b", truck_id: "t1", fecha_salida: "2026-06-02T00:00:00.000Z", km_inicial: 10, km_final: 50 }),
      mockTrip({ id: "c", truck_id: "t1", fecha_salida: "2026-06-03T00:00:00.000Z", km_inicial: 50 }),
    ];
    const assigned = new Set(["a"]);

    const { sinAsignar, sinKm } = partitionPeriodTrips(periodTrips, assigned);
    assert.deepEqual(sinAsignar.map((t) => t.trip_id), ["b"]);
    assert.deepEqual(sinKm.map((t) => t.trip_id), ["c"]);
  });
});

describe("buildTankBlocks", () => {
  it("reparte patio y foráneo del caso TLO11 entre ida y regreso", () => {
    const tickets = [
      mockTicket({
        id: "foraneo",
        truck_id: "t1",
        fecha: "2026-06-04",
        hora: "12:00:00",
        litros: "150",
        precio_litro: "27.1",
        importe_total: "4065",
        es_foraneo: true,
      }),
      mockTicket({
        id: "patio",
        truck_id: "t1",
        fecha: "2026-06-02",
        hora: "08:00:00",
        litros: "343.59",
        precio_litro: "29.468",
        importe_total: "10125",
        es_foraneo: false,
      }),
    ];
    const trips = [
      mockTrip({
        id: "regreso",
        truck_id: "t1",
        fecha_salida: "2026-06-05T08:00:00.000Z",
        km_inicial: 1273,
        km_final: 2159,
        folio: "TLO11-78",
      }),
      mockTrip({
        id: "ida",
        truck_id: "t1",
        fecha_salida: "2026-06-02T10:00:00.000Z",
        km_inicial: 0,
        km_final: 1273,
        folio: "TLO11-77",
      }),
    ];

    const blocks = buildTankBlocks(tickets, trips);
    const patio = blocks.find((b) => b.ticket_id === "patio")!;
    const foraneo = blocks.find((b) => b.ticket_id === "foraneo")!;
    const litros = (block: ProratedTicketBlock, folio: string) =>
      block.viajes.find((v) => v.folio === folio)!;

    assert.equal(litros(patio, "TLO11-77").litros_asignados, 202.59);
    assert.equal(litros(patio, "TLO11-77").costo_asignado, 5969.95);
    assert.equal(litros(patio, "TLO11-78").litros_asignados, 141);
    assert.equal(litros(patio, "TLO11-78").costo_asignado, 4155.05);
    assert.equal(litros(foraneo, "TLO11-77").litros_asignados, 88.44);
    assert.equal(litros(foraneo, "TLO11-77").costo_asignado, 2396.82);
    assert.equal(litros(foraneo, "TLO11-78").litros_asignados, 61.56);
    assert.equal(litros(foraneo, "TLO11-78").costo_asignado, 1668.18);
    assert.equal(patio.km_total_periodo, 2159);
    assert.equal(foraneo.km_total_periodo, 2159);
  });

  it("el foráneo sin patio anterior se cierra en el primer patio y no se reparte después", () => {
    const tickets = [
      mockTicket({
        id: "camino",
        truck_id: "t1",
        fecha: "2026-06-01",
        hora: "08:00:00",
        litros: "100",
        importe_total: "2000",
        es_foraneo: true,
      }),
      mockTicket({
        id: "patio",
        truck_id: "t1",
        fecha: "2026-06-03",
        hora: "08:00:00",
        litros: "50",
        importe_total: "1000",
        es_foraneo: false,
      }),
    ];
    const trips = [
      mockTrip({
        id: "antes",
        truck_id: "t1",
        fecha_salida: "2026-06-02T08:00:00.000Z",
        km_inicial: 0,
        km_final: 100,
        folio: "A",
      }),
      mockTrip({
        id: "despues",
        truck_id: "t1",
        fecha_salida: "2026-06-04T08:00:00.000Z",
        km_inicial: 100,
        km_final: 200,
        folio: "B",
      }),
    ];

    const blocks = buildTankBlocks(tickets, trips);
    assert.deepEqual(
      blocks.find((b) => b.ticket_id === "camino")!.viajes.map((v) => v.folio),
      ["A"],
    );
    assert.deepEqual(
      blocks.find((b) => b.ticket_id === "patio")!.viajes.map((v) => v.folio),
      ["B"],
    );
  });
});

describe("sumLitersForPeriod", () => {
  it("suma la parte del tanque de los viajes del periodo y no los litros crudos del ticket", () => {
    const periodTripIds = new Set(["ida", "regreso"]);
    const pendingBlocks: ProratedTicketBlock[] = [
      {
        ticket_id: "patio",
        fecha: "2026-05-01",
        litros: 343.59,
        precio_litro: 29.468,
        importe_total: 10125,
        odometro: 0,
        ubicacion: "GDL",
        km_total_periodo: 2159,
        rendimiento_periodo: 6.28,
        sin_asignar: false,
        viajes: [
          { trip_id: "ida", folio: "TLO11-77", origen: "GDL", destino: "MTY", ruta: "", fecha_salida: "2026-06-02", km_recorridos: 1273, litros_asignados: 202.59, costo_asignado: 5969.95 },
          { trip_id: "regreso", folio: "TLO11-78", origen: "MTY", destino: "GDL", ruta: "", fecha_salida: "2026-06-05", km_recorridos: 886, litros_asignados: 141, costo_asignado: 4155.05 },
          { trip_id: "fuera", folio: "X", origen: "A", destino: "B", ruta: "", fecha_salida: "2026-07-01", km_recorridos: 100, litros_asignados: 10, costo_asignado: 200 },
        ],
      },
    ];
    const litros = sumLitersForPeriod({
      periodTripIds,
      confirmed: [{ trip_id: "ida", litros: 88.44 }],
      pendingBlocks,
      orphanLoads: [{ trip_id: "regreso", litros: 5 }],
    });
    assert.equal(litros, 437.03);
  });
});

describe("splitFuelPeriod", () => {
  const periodTripIds = new Set(["ida", "regreso"]);
  const periodKmByTrip = new Map([
    ["ida", 1273],
    ["regreso", 886],
  ]);
  const tlo11Parts: FuelPeriodPart[] = [
    {
      carga_id: "patio",
      origen: "ticket",
      folio: "PATIO",
      fecha: "2026-06-02",
      ubicacion: "GDL",
      es_foraneo: false,
      trip_id: "ida",
      litros: 202.59,
    },
    {
      carga_id: "patio",
      origen: "ticket",
      folio: "PATIO",
      fecha: "2026-06-02",
      ubicacion: "GDL",
      es_foraneo: false,
      trip_id: "regreso",
      litros: 141,
    },
    {
      carga_id: "patio",
      origen: "ticket",
      folio: "PATIO",
      fecha: "2026-06-02",
      ubicacion: "GDL",
      es_foraneo: false,
      trip_id: "fuera",
      litros: 10,
    },
    {
      carga_id: "foraneo",
      origen: "ticket",
      folio: "CAMINO",
      fecha: "2026-06-04",
      ubicacion: "MTY",
      es_foraneo: true,
      trip_id: "ida",
      litros: 88.44,
    },
    {
      carga_id: "foraneo",
      origen: "ticket",
      folio: "CAMINO",
      fecha: "2026-06-04",
      ubicacion: "MTY",
      es_foraneo: true,
      trip_id: "regreso",
      litros: 61.56,
    },
  ];

  it("parte patio y foráneo del caso TLO11 con el mismo km", () => {
    const split = splitFuelPeriod({ periodTripIds, periodKmByTrip, parts: tlo11Parts });
    assert.equal(split.litros_local, 343.59);
    assert.equal(split.litros_foraneo, 150);
    assert.equal(split.litros, 493.59);
    assert.equal(split.cargas.length, 2);
    const local = split.cargas.find((c) => c.carga_id === "patio")!;
    const foraneo = split.cargas.find((c) => c.carga_id === "foraneo")!;
    assert.equal(local.km, 2159);
    assert.equal(foraneo.km, 2159);
    assert.equal(local.rendimiento, 6.28);
    assert.equal(foraneo.rendimiento, 14.39);
    assert.equal(local.tipo, "local");
    assert.equal(foraneo.tipo, "foraneo");
    assert.deepEqual(
      split.cargas.map((c) => c.carga_id),
      ["patio", "foraneo"],
    );
  });

  it("suma una huérfana local al corte local y la lista como carga sin ticket", () => {
    const split = splitFuelPeriod({
      periodTripIds,
      periodKmByTrip,
      parts: [
        ...tlo11Parts,
        {
          carga_id: "huerfana",
          origen: "sin_ticket",
          folio: null,
          fecha: "2026-06-06",
          ubicacion: "GDL",
          es_foraneo: false,
          trip_id: "regreso",
          litros: 5,
        },
      ],
    });
    assert.equal(split.litros_local, 348.59);
    assert.equal(split.litros_foraneo, 150);
    assert.equal(split.litros, 498.59);
    assert.equal(split.cargas.length, 3);
    const orphan = split.cargas.find((c) => c.carga_id === "huerfana")!;
    assert.equal(orphan.origen, "sin_ticket");
    assert.equal(orphan.tipo, "local");
    assert.equal(orphan.litros, 5);
    assert.equal(orphan.km, 886);
  });
});
