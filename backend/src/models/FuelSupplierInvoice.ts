import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
  type NonAttribute,
} from "sequelize";
import type { Supplier } from "./Supplier";
import type { AccountDocument } from "./AccountDocument";
import type { FuelSupplierInvoiceTicket } from "./FuelSupplierInvoiceTicket";

export type FuelSupplierInvoiceEstatus = "borrador" | "conciliada";

export class FuelSupplierInvoice extends Model<
  InferAttributes<FuelSupplierInvoice>,
  InferCreationAttributes<FuelSupplierInvoice>
> {
  declare id: CreationOptional<string>;
  declare tenant_id: string;
  declare supplier_id: string;
  declare folio_proveedor: string;
  declare folio_gastos: CreationOptional<string | null>;
  declare descripcion: CreationOptional<string>;
  declare fecha_emision: string;
  declare fecha_vencimiento: CreationOptional<string | null>;
  declare subtotal: string;
  declare iva: string;
  declare total: string;
  declare proveedor_domicilio: CreationOptional<string | null>;
  declare estatus: CreationOptional<FuelSupplierInvoiceEstatus>;
  declare account_document_id: CreationOptional<string | null>;
  declare conciliada_at: CreationOptional<Date | null>;
  declare readonly createdAt: CreationOptional<Date>;
  declare readonly updatedAt: CreationOptional<Date>;

  declare Supplier?: NonAttribute<Supplier>;
  declare tickets?: NonAttribute<FuelSupplierInvoiceTicket[]>;
  declare accountDocument?: NonAttribute<AccountDocument>;
}

export function initFuelSupplierInvoice(sequelize: Sequelize) {
  FuelSupplierInvoice.init(
    {
      id: { type: DataTypes.CHAR(36), primaryKey: true },
      tenant_id: { type: DataTypes.CHAR(36), allowNull: false },
      supplier_id: { type: DataTypes.CHAR(36), allowNull: false },
      folio_proveedor: { type: DataTypes.STRING(64), allowNull: false },
      folio_gastos: { type: DataTypes.STRING(32), allowNull: true },
      descripcion: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: "DIESEL",
      },
      fecha_emision: { type: DataTypes.DATEONLY, allowNull: false },
      fecha_vencimiento: { type: DataTypes.DATEONLY, allowNull: true },
      subtotal: { type: DataTypes.DECIMAL(18, 6), allowNull: false },
      iva: { type: DataTypes.DECIMAL(18, 6), allowNull: false },
      total: { type: DataTypes.DECIMAL(18, 6), allowNull: false },
      proveedor_domicilio: { type: DataTypes.STRING(512), allowNull: true },
      estatus: {
        type: DataTypes.ENUM("borrador", "conciliada"),
        allowNull: false,
        defaultValue: "borrador",
      },
      account_document_id: { type: DataTypes.CHAR(36), allowNull: true },
      conciliada_at: { type: DataTypes.DATE, allowNull: true },
    } as never,
    {
      sequelize,
      tableName: "fuel_supplier_invoices",
      underscored: true,
      indexes: [
        {
          name: "fuel_supplier_invoices_tenant_folio_proveedor_uidx",
          unique: true,
          fields: ["tenant_id", "folio_proveedor"],
        },
        {
          name: "fuel_supplier_invoices_tenant_folio_gastos_uidx",
          unique: true,
          fields: ["tenant_id", "folio_gastos"],
        },
      ],
    },
  );
}
