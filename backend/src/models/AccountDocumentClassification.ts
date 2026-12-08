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
import type { AccountClassVariable } from "./AccountClassVariable";

export class AccountDocumentClassification extends Model<
  InferAttributes<AccountDocumentClassification>,
  InferCreationAttributes<AccountDocumentClassification>
> {
  declare id: CreationOptional<string>;
  declare tenant_id: string;
  declare account_document_id: string;
  declare variable_id: string;
  declare value_id: string;
  declare readonly createdAt: CreationOptional<Date>;
  declare readonly updatedAt: CreationOptional<Date>;

  declare variable?: NonAttribute<AccountClassVariable>;
  declare valor?: NonAttribute<AccountClassValue>;
}

export function initAccountDocumentClassification(sequelize: Sequelize) {
  AccountDocumentClassification.init(
    {
      id: { type: DataTypes.CHAR(36), primaryKey: true },
      tenant_id: { type: DataTypes.CHAR(36), allowNull: false },
      account_document_id: { type: DataTypes.CHAR(36), allowNull: false },
      variable_id: { type: DataTypes.CHAR(36), allowNull: false },
      value_id: { type: DataTypes.CHAR(36), allowNull: false },
    } as never,
    { sequelize, tableName: "account_document_classifications", underscored: true },
  );
}
