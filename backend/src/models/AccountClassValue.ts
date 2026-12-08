import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type Sequelize,
} from "sequelize";
import type { AccountClassEstatus } from "./AccountClassVariable";

export class AccountClassValue extends Model<
  InferAttributes<AccountClassValue>,
  InferCreationAttributes<AccountClassValue>
> {
  declare id: CreationOptional<string>;
  declare tenant_id: string;
  declare variable_id: string;
  declare nombre: string;
  declare descripcion: CreationOptional<string | null>;
  declare estatus: CreationOptional<AccountClassEstatus>;
  declare readonly createdAt: CreationOptional<Date>;
  declare readonly updatedAt: CreationOptional<Date>;
}

export function initAccountClassValue(sequelize: Sequelize) {
  AccountClassValue.init(
    {
      id: { type: DataTypes.CHAR(36), primaryKey: true },
      tenant_id: { type: DataTypes.CHAR(36), allowNull: false },
      variable_id: { type: DataTypes.CHAR(36), allowNull: false },
      nombre: { type: DataTypes.STRING(120), allowNull: false },
      descripcion: { type: DataTypes.STRING(255), allowNull: true },
      estatus: {
        type: DataTypes.ENUM("activo", "inactivo"),
        allowNull: false,
        defaultValue: "activo",
      },
    } as never,
    { sequelize, tableName: "account_class_values", underscored: true },
  );
}
