"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("account_class_variables", {
      id: { type: Sequelize.CHAR(36), primaryKey: true },
      tenant_id: { type: Sequelize.CHAR(36), allowNull: false },
      nombre: { type: Sequelize.STRING(120), allowNull: false },
      estatus: {
        type: Sequelize.ENUM("activo", "inactivo"),
        allowNull: false,
        defaultValue: "activo",
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("account_class_variables", ["tenant_id", "nombre"], {
      unique: true,
      name: "account_class_variables_tenant_nombre_uq",
    });
    await queryInterface.addConstraint("account_class_variables", {
      fields: ["tenant_id"],
      type: "foreign key",
      name: "account_class_variables_tenant_fk",
      references: { table: "tenants", field: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    });

    await queryInterface.createTable("account_class_values", {
      id: { type: Sequelize.CHAR(36), primaryKey: true },
      tenant_id: { type: Sequelize.CHAR(36), allowNull: false },
      variable_id: { type: Sequelize.CHAR(36), allowNull: false },
      nombre: { type: Sequelize.STRING(120), allowNull: false },
      descripcion: { type: Sequelize.STRING(255), allowNull: true },
      estatus: {
        type: Sequelize.ENUM("activo", "inactivo"),
        allowNull: false,
        defaultValue: "activo",
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("account_class_values", ["variable_id", "nombre"], {
      unique: true,
      name: "account_class_values_variable_nombre_uq",
    });
    await queryInterface.addConstraint("account_class_values", {
      fields: ["tenant_id"],
      type: "foreign key",
      name: "account_class_values_tenant_fk",
      references: { table: "tenants", field: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    });
    await queryInterface.addConstraint("account_class_values", {
      fields: ["variable_id"],
      type: "foreign key",
      name: "account_class_values_variable_fk",
      references: { table: "account_class_variables", field: "id" },
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });

    await queryInterface.createTable("account_document_classifications", {
      id: { type: Sequelize.CHAR(36), primaryKey: true },
      tenant_id: { type: Sequelize.CHAR(36), allowNull: false },
      account_document_id: { type: Sequelize.CHAR(36), allowNull: false },
      variable_id: { type: Sequelize.CHAR(36), allowNull: false },
      value_id: { type: Sequelize.CHAR(36), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex(
      "account_document_classifications",
      ["account_document_id", "variable_id"],
      {
        unique: true,
        name: "account_document_classifications_doc_variable_uq",
      },
    );
    await queryInterface.addConstraint("account_document_classifications", {
      fields: ["tenant_id"],
      type: "foreign key",
      name: "account_document_classifications_tenant_fk",
      references: { table: "tenants", field: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    });
    await queryInterface.addConstraint("account_document_classifications", {
      fields: ["account_document_id"],
      type: "foreign key",
      name: "account_document_classifications_document_fk",
      references: { table: "account_documents", field: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    });
    await queryInterface.addConstraint("account_document_classifications", {
      fields: ["variable_id"],
      type: "foreign key",
      name: "account_document_classifications_variable_fk",
      references: { table: "account_class_variables", field: "id" },
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
    await queryInterface.addConstraint("account_document_classifications", {
      fields: ["value_id"],
      type: "foreign key",
      name: "account_document_classifications_value_fk",
      references: { table: "account_class_values", field: "id" },
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("account_document_classifications");
    await queryInterface.dropTable("account_class_values");
    await queryInterface.dropTable("account_class_variables");
  },
};
