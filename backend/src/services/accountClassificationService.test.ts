import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { Op } from "sequelize";
import { AccountClassValue, AccountClassVariable, AccountDocumentClassification } from "../models";
import {
  applyClassifications,
  createValue,
  createVariable,
  deleteValue,
  deleteVariable,
  loadClassificationsMap,
  updateValue,
  updateVariable,
} from "./accountClassificationService";

afterEach(() => {
  mock.restoreAll();
});

function rechazo(status: number, fragmento: RegExp) {
  return (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.equal((err as { status?: number }).status, status);
    assert.match(err.message, fragmento);
    return true;
  };
}

describe("catálogo de clasificación", () => {
  it("crea la variable en el tenant y rechaza el nombre duplicado", async () => {
    let where: { tenant_id?: string; nombre?: string } | undefined;
    mock.method(AccountClassVariable, "findOne", async (opts: { where: { tenant_id: string; nombre: string } }) => {
      where = opts.where;
      return null;
    });
    mock.method(AccountClassVariable, "create", async (values: { nombre: string; tenant_id: string }) => values);

    const creada = await createVariable("tenant-a", " Cuenta bancaria ");
    assert.equal(creada.nombre, "Cuenta bancaria");
    assert.equal(where?.tenant_id, "tenant-a");
    assert.deepEqual(creada.valores, []);

    mock.method(AccountClassVariable, "findOne", async () => ({ id: "var-1" }));
    await assert.rejects(() => createVariable("tenant-a", "Cuenta bancaria"), rechazo(409, /variable con ese nombre/));
  });

  it("crea el valor dentro de su variable", async () => {
    mock.method(AccountClassVariable, "findOne", async (opts: { where: { tenant_id: string } }) => {
      assert.equal(opts.where.tenant_id, "t1");
      return { id: "var-1" };
    });
    mock.method(AccountClassValue, "findOne", async () => null);
    mock.method(AccountClassValue, "create", async (values: { nombre: string; descripcion: string | null }) => ({
      ...values,
      id: "val-1",
      estatus: "activo",
    }));

    const valor = await createValue("t1", "var-1", { nombre: " BBVA ", descripcion: " Cuenta operativa " });
    assert.equal(valor.nombre, "BBVA");
    assert.equal(valor.descripcion, "Cuenta operativa");
  });

  it("renombrar un valor no reescribe asignaciones y la lectura usa el nombre vigente", async () => {
    const row = {
      id: "val-1",
      tenant_id: "t1",
      variable_id: "var-1",
      nombre: "BBVA",
      descripcion: "Cuenta",
      estatus: "activo" as const,
      update: async (data: { nombre?: string }) => {
        if (data.nombre) row.nombre = data.nombre;
      },
    };
    mock.method(AccountClassValue, "findOne", async (opts: { where: { id?: string } }) => {
      if (opts.where.id) return row;
      return null;
    });
    const tocadas = mock.method(AccountDocumentClassification, "update", async () => {
      throw new Error("no debe reescribir asignaciones");
    });

    const actualizado = await updateValue("t1", "val-1", { nombre: "BBVA México" });
    assert.equal(actualizado.nombre, "BBVA México");
    assert.equal(tocadas.mock.calls.length, 0);

    let consultas = 0;
    mock.method(AccountDocumentClassification, "findAll", async (opts: { where: { account_document_id: { [Op.in]?: string[] } } }) => {
      consultas += 1;
      assert.deepEqual(opts.where.account_document_id[Op.in], ["doc-1"]);
      return [
        {
          account_document_id: "doc-1",
          variable_id: "var-1",
          value_id: "val-1",
          variable: { nombre: "Cuenta bancaria", estatus: "activo" },
          valor: { nombre: row.nombre, estatus: "activo" },
        },
      ] as never;
    });
    const map = await loadClassificationsMap("t1", ["doc-1"]);
    assert.equal(consultas, 1);
    assert.equal(map.get("doc-1")?.[0]?.valor_nombre, "BBVA México");
  });

  it("no borra un valor en uso y sí borra uno libre", async () => {
    let destroyed = false;
    mock.method(AccountClassValue, "findOne", async () => ({
      id: "val-1",
      destroy: async () => {
        destroyed = true;
      },
    }));
    mock.method(AccountDocumentClassification, "count", async () => 2);
    await assert.rejects(() => deleteValue("t1", "val-1"), rechazo(409, /2 cuentas usan este valor/));
    assert.equal(destroyed, false);

    mock.method(AccountDocumentClassification, "count", async () => 0);
    await deleteValue("t1", "val-1");
    assert.equal(destroyed, true);
  });

  it("no borra una variable en uso y borra sus valores si nadie la usa", async () => {
    let variableBorrada = false;
    mock.method(AccountClassVariable, "findOne", async () => ({
      id: "var-1",
      destroy: async () => {
        variableBorrada = true;
      },
    }));
    mock.method(AccountDocumentClassification, "count", async () => 1);
    const valuesDestroyed = mock.method(AccountClassValue, "destroy", async () => 0);
    await assert.rejects(() => deleteVariable("t1", "var-1"), rechazo(409, /esta variable/));
    assert.equal(valuesDestroyed.mock.calls.length, 0);
    assert.equal(variableBorrada, false);

    mock.method(AccountDocumentClassification, "count", async () => 0);
    await deleteVariable("t1", "var-1");
    assert.equal(valuesDestroyed.mock.calls.length, 1);
    assert.equal(variableBorrada, true);
  });

  it("desactivar conserva la fila de la variable", async () => {
    const row = {
      id: "var-1",
      nombre: "Desvío",
      estatus: "activo" as "activo" | "inactivo",
      update: async (data: { estatus?: "activo" | "inactivo" }) => {
        if (data.estatus) row.estatus = data.estatus;
      },
    };
    mock.method(AccountClassVariable, "findOne", async () => row);
    mock.method(AccountClassValue, "findAll", async () => [] as never);
    const contadas = mock.method(AccountDocumentClassification, "count", async () => {
      throw new Error("desactivar no consulta el uso");
    });

    const actualizada = await updateVariable("t1", "var-1", { estatus: "inactivo" });
    assert.equal(actualizada.estatus, "inactivo");
    assert.equal(row.estatus, "inactivo");
    assert.equal(contadas.mock.calls.length, 0);
  });

  it("rechaza un valor de otra variable o de otro tenant", async () => {
    mock.method(AccountClassVariable, "findOne", async (opts: { where: { tenant_id: string } }) => {
      assert.equal(opts.where.tenant_id, "t1");
      return { id: "var-1", estatus: "activo" };
    });
    mock.method(AccountClassValue, "findOne", async () => null);
    mock.method(AccountDocumentClassification, "findOne", async () => null);
    await assert.rejects(
      () => applyClassifications("t1", "doc-1", [{ variable_id: "var-1", valor_id: "val-ajeno" }]),
      rechazo(400, /no pertenece/),
    );
  });

  it("no asigna una variable inactiva y sí quita el valor con null", async () => {
    mock.method(AccountClassVariable, "findOne", async () => ({ id: "var-1", estatus: "inactivo" }));
    mock.method(AccountDocumentClassification, "findOne", async () => null);
    await assert.rejects(
      () => applyClassifications("t1", "doc-1", [{ variable_id: "var-1", valor_id: "val-1" }]),
      rechazo(400, /variable inactiva/),
    );

    let destroyed = false;
    mock.method(AccountClassVariable, "findOne", async () => ({ id: "var-1", estatus: "activo" }));
    mock.method(AccountDocumentClassification, "findOne", async () => ({
      destroy: async () => {
        destroyed = true;
      },
    }));
    await applyClassifications("t1", "doc-1", [{ variable_id: "var-1", valor_id: null }]);
    assert.equal(destroyed, true);
  });
});
