import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type CreationOptional,
  type NonAttribute,
  type Sequelize,
} from "sequelize";
import type { AccountClassValue } from "./AccountClassValue";

export type AccountClassEstatus = "activo" | "inactivo";

export class AccountClassVariable extends Model<
  InferAttributes<AccountClassVariable>,
  InferCreationAttributes<AccountClassVariable>
> {
  declare id: CreationOptional<string>;
  declare tenant_id: string;
  declare nombre: string;
  declare estatus: CreationOptional<AccountClassEstatus>;
  declare readonly createdAt: CreationOptional<Date>;
  declare readonly updatedAt: CreationOptional<Date>;

  declare valores?: NonAttribute<AccountClassValue[]>;
}

export function initAccountClassVariable(sequelize: Sequelize) {
  AccountClassVariable.init(
    {
      id: { type: DataTypes.CHAR(36), primaryKey: true },
      tenant_id: { type: DataTypes.CHAR(36), allowNull: false },
      nombre: { type: DataTypes.STRING(120), allowNull: false },
      estatus: {
        type: DataTypes.ENUM("activo", "inactivo"),
        allowNull: false,
        defaultValue: "activo",
      },
    } as never,
    { sequelize, tableName: "account_class_variables", underscored: true },
  );
}
