import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
  type NonAttribute,
} from "sequelize";
import type { FuelSupplierInvoice } from "./FuelSupplierInvoice";
import type { FuelTicket } from "./FuelTicket";

export class FuelSupplierInvoiceTicket extends Model<
  InferAttributes<FuelSupplierInvoiceTicket>,
  InferCreationAttributes<FuelSupplierInvoiceTicket>
> {
  declare id: CreationOptional<string>;
  declare tenant_id: string;
  declare invoice_id: string;
  declare fuel_ticket_id: string;
  declare readonly createdAt: CreationOptional<Date>;
  declare readonly updatedAt: CreationOptional<Date>;

  declare FuelSupplierInvoice?: NonAttribute<FuelSupplierInvoice>;
  declare FuelTicket?: NonAttribute<FuelTicket>;
}

export function initFuelSupplierInvoiceTicket(sequelize: Sequelize) {
  FuelSupplierInvoiceTicket.init(
    {
      id: { type: DataTypes.CHAR(36), primaryKey: true },
      tenant_id: { type: DataTypes.CHAR(36), allowNull: false },
      invoice_id: { type: DataTypes.CHAR(36), allowNull: false },
      fuel_ticket_id: { type: DataTypes.CHAR(36), allowNull: false },
    } as never,
    {
      sequelize,
      tableName: "fuel_supplier_invoice_tickets",
      underscored: true,
      indexes: [
        {
          name: "fuel_supplier_invoice_tickets_tenant_ticket_uidx",
          unique: true,
          fields: ["tenant_id", "fuel_ticket_id"],
        },
      ],
    },
  );
}
