import { randomUUID } from "node:crypto";
import { Op, type Transaction } from "sequelize";
import {
  AccountClassValue,
  AccountClassVariable,
  AccountDocumentClassification,
} from "../models";
import type { AccountClassEstatus } from "../models/AccountClassVariable";

export interface ClassValueDto {
  id: string;
  nombre: string;
  descripcion: string | null;
  estatus: AccountClassEstatus;
}

export interface ClassVariableDto {
  id: string;
  nombre: string;
  estatus: AccountClassEstatus;
  valores: ClassValueDto[];
}

export interface ClassificationAssignment {
  variable_id: string;
  valor_id: string | null;
}

export interface DocumentClassificationDto {
  variable_id: string;
  valor_id: string;
  variable_nombre: string;
  valor_nombre: string;
  variable_estatus: AccountClassEstatus;
  valor_estatus: AccountClassEstatus;
}

function httpError(message: string, status: number) {
  const err = new Error(message) as Error & { status?: number };
  err.status = status;
  return err;
}

function nombreLimpio(nombre: string): string {
  const trimmed = nombre.trim();
  if (!trimmed) throw httpError("El nombre es requerido", 400);
  if (trimmed.length > 120) throw httpError("El nombre admite hasta 120 caracteres", 400);
  return trimmed;
}

function descripcionLimpia(descripcion: string | null | undefined): string | null {
  if (descripcion == null) return null;
  const trimmed = descripcion.trim();
  if (!trimmed) return null;
  if (trimmed.length > 255) throw httpError("La descripción admite hasta 255 caracteres", 400);
  return trimmed;
}

function usoEliminar(n: number, que: "valor" | "variable"): string {
  const cuentas = n === 1 ? "1 cuenta usa" : `${n} cuentas usan`;
  if (que === "valor") {
    return `No se puede eliminar: ${cuentas} este valor. Desactívalo para que no se asigne en cuentas nuevas.`;
  }
  return `No se puede eliminar: ${cuentas} esta variable. Desactívala para quitarla del formulario y del estado de saldos.`;
}

function toValueDto(row: AccountClassValue): ClassValueDto {
  return {
    id: row.id,
    nombre: row.nombre,
    descripcion: row.descripcion ?? null,
    estatus: row.estatus ?? "activo",
  };
}

function toVariableDto(row: AccountClassVariable, valores: ClassValueDto[]): ClassVariableDto {
  return {
    id: row.id,
    nombre: row.nombre,
    estatus: row.estatus ?? "activo",
    valores,
  };
}

export async function listCatalog(tenantId: string): Promise<ClassVariableDto[]> {
  const variables = await AccountClassVariable.findAll({
    where: { tenant_id: tenantId },
  });
  variables.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  if (!variables.length) return [];
  const values = await AccountClassValue.findAll({
    where: { tenant_id: tenantId, variable_id: { [Op.in]: variables.map((row) => row.id) } },
  });
  values.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  const byVariable = new Map<string, ClassValueDto[]>();
  for (const value of values) {
    const list = byVariable.get(value.variable_id) ?? [];
    list.push(toValueDto(value));
    byVariable.set(value.variable_id, list);
  }
  return variables.map((row) => toVariableDto(row, byVariable.get(row.id) ?? []));
}

export async function createVariable(tenantId: string, nombre: string): Promise<ClassVariableDto> {
  const limpio = nombreLimpio(nombre);
  const clash = await AccountClassVariable.findOne({
    where: { tenant_id: tenantId, nombre: limpio },
  });
  if (clash) throw httpError("Ya existe una variable con ese nombre", 409);
  const row = await AccountClassVariable.create({
    id: randomUUID(),
    tenant_id: tenantId,
    nombre: limpio,
    estatus: "activo",
  } as never);
  return toVariableDto(row, []);
}

export async function updateVariable(
  tenantId: string,
  id: string,
  patch: { nombre?: string; estatus?: AccountClassEstatus },
): Promise<ClassVariableDto> {
  const row = await AccountClassVariable.findOne({ where: { id, tenant_id: tenantId } });
  if (!row) throw httpError("Variable no encontrada", 404);
  const data: { nombre?: string; estatus?: AccountClassEstatus } = {};
  if (patch.nombre !== undefined) {
    const limpio = nombreLimpio(patch.nombre);
    const clash = await AccountClassVariable.findOne({
      where: { tenant_id: tenantId, nombre: limpio },
    });
    if (clash && clash.id !== row.id) throw httpError("Ya existe una variable con ese nombre", 409);
    data.nombre = limpio;
  }
  if (patch.estatus !== undefined) data.estatus = patch.estatus;
  if (Object.keys(data).length) await row.update(data as never);
  const valores = await AccountClassValue.findAll({
    where: { tenant_id: tenantId, variable_id: row.id },
  });
  valores.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
  return toVariableDto(row, valores.map(toValueDto));
}

export async function deleteVariable(tenantId: string, id: string): Promise<void> {
  const row = await AccountClassVariable.findOne({ where: { id, tenant_id: tenantId } });
  if (!row) throw httpError("Variable no encontrada", 404);
  const inUse = await AccountDocumentClassification.count({
    where: { tenant_id: tenantId, variable_id: row.id },
  });
  if (inUse > 0) throw httpError(usoEliminar(inUse, "variable"), 409);
  await AccountClassValue.destroy({ where: { tenant_id: tenantId, variable_id: row.id } });
  await row.destroy();
}

export async function createValue(
  tenantId: string,
  variableId: string,
  input: { nombre: string; descripcion?: string | null },
): Promise<ClassValueDto> {
  const variable = await AccountClassVariable.findOne({
    where: { id: variableId, tenant_id: tenantId },
  });
  if (!variable) throw httpError("Variable no encontrada", 404);
  const limpio = nombreLimpio(input.nombre);
  const clash = await AccountClassValue.findOne({
    where: { tenant_id: tenantId, variable_id: variable.id, nombre: limpio },
  });
  if (clash) throw httpError("Ya existe un valor con ese nombre", 409);
  const row = await AccountClassValue.create({
    id: randomUUID(),
    tenant_id: tenantId,
    variable_id: variable.id,
    nombre: limpio,
    descripcion: descripcionLimpia(input.descripcion),
    estatus: "activo",
  } as never);
  return toValueDto(row);
}

export async function updateValue(
  tenantId: string,
  id: string,
  patch: { nombre?: string; descripcion?: string | null; estatus?: AccountClassEstatus },
): Promise<ClassValueDto> {
  const row = await AccountClassValue.findOne({ where: { id, tenant_id: tenantId } });
  if (!row) throw httpError("Valor no encontrado", 404);
  const data: { nombre?: string; descripcion?: string | null; estatus?: AccountClassEstatus } = {};
  if (patch.nombre !== undefined) {
    const limpio = nombreLimpio(patch.nombre);
    const clash = await AccountClassValue.findOne({
      where: { tenant_id: tenantId, variable_id: row.variable_id, nombre: limpio },
    });
    if (clash && clash.id !== row.id) throw httpError("Ya existe un valor con ese nombre", 409);
    data.nombre = limpio;
  }
  if (patch.descripcion !== undefined) data.descripcion = descripcionLimpia(patch.descripcion);
  if (patch.estatus !== undefined) data.estatus = patch.estatus;
  if (Object.keys(data).length) await row.update(data as never);
  return toValueDto(row);
}

export async function deleteValue(tenantId: string, id: string): Promise<void> {
  const row = await AccountClassValue.findOne({ where: { id, tenant_id: tenantId } });
  if (!row) throw httpError("Valor no encontrado", 404);
  const inUse = await AccountDocumentClassification.count({
    where: { tenant_id: tenantId, value_id: row.id },
  });
  if (inUse > 0) throw httpError(usoEliminar(inUse, "valor"), 409);
  await row.destroy();
}

export async function applyClassifications(
  tenantId: string,
  documentId: string,
  items: ClassificationAssignment[],
  t?: Transaction,
): Promise<void> {
  const seen = new Set<string>();
  const pending: Array<{
    variableId: string;
    valueId: string | null;
    existing: AccountDocumentClassification | null;
  }> = [];

  for (const item of items) {
    if (seen.has(item.variable_id)) throw httpError("La variable va una sola vez", 400);
    seen.add(item.variable_id);
    const variable = await AccountClassVariable.findOne({
      where: { id: item.variable_id, tenant_id: tenantId },
      transaction: t,
    });
    if (!variable) throw httpError("Variable no encontrada", 400);
    const existing = await AccountDocumentClassification.findOne({
      where: {
        tenant_id: tenantId,
        account_document_id: documentId,
        variable_id: variable.id,
      },
      transaction: t,
    });
    if (item.valor_id == null) {
      pending.push({ variableId: variable.id, valueId: null, existing });
      continue;
    }
    if (variable.estatus === "inactivo") {
      throw httpError("No se puede asignar una variable inactiva", 400);
    }
    const value = await AccountClassValue.findOne({
      where: { id: item.valor_id, variable_id: variable.id, tenant_id: tenantId },
      transaction: t,
    });
    if (!value) throw httpError("El valor no pertenece a la variable", 400);
    if (value.estatus === "inactivo" && existing?.value_id !== value.id) {
      throw httpError("No se puede asignar un valor inactivo", 400);
    }
    pending.push({ variableId: variable.id, valueId: value.id, existing });
  }

  for (const row of pending) {
    if (row.valueId == null) {
      if (row.existing) await row.existing.destroy({ transaction: t });
      continue;
    }
    if (row.existing) {
      await row.existing.update({ value_id: row.valueId } as never, { transaction: t });
      continue;
    }
    await AccountDocumentClassification.create(
      {
        id: randomUUID(),
        tenant_id: tenantId,
        account_document_id: documentId,
        variable_id: row.variableId,
        value_id: row.valueId,
      } as never,
      { transaction: t },
    );
  }
}

export async function loadClassificationsMap(
  tenantId: string,
  documentIds: string[],
  t?: Transaction,
): Promise<Map<string, DocumentClassificationDto[]>> {
  const map = new Map<string, DocumentClassificationDto[]>();
  if (!documentIds.length) return map;
  const rows = await AccountDocumentClassification.findAll({
    where: { tenant_id: tenantId, account_document_id: { [Op.in]: documentIds } },
    include: [
      { model: AccountClassVariable, as: "variable", attributes: ["id", "nombre", "estatus"] },
      { model: AccountClassValue, as: "valor", attributes: ["id", "nombre", "estatus"] },
    ],
    transaction: t,
  });
  for (const row of rows) {
    const variable = row.variable;
    const valor = row.valor;
    if (!variable || !valor) continue;
    const list = map.get(row.account_document_id) ?? [];
    list.push({
      variable_id: row.variable_id,
      valor_id: row.value_id,
      variable_nombre: variable.nombre,
      valor_nombre: valor.nombre,
      variable_estatus: variable.estatus ?? "activo",
      valor_estatus: valor.estatus ?? "activo",
    });
    map.set(row.account_document_id, list);
  }
  return map;
}
