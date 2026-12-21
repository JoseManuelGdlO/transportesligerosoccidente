"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("fuel_supplier_invoices", {
      id: { type: Sequelize.CHAR(36), primaryKey: true },
      tenant_id: { type: Sequelize.CHAR(36), allowNull: false },
      supplier_id: { type: Sequelize.CHAR(36), allowNull: false },
      folio_proveedor: { type: Sequelize.STRING(64), allowNull: false },
      folio_gastos: { type: Sequelize.STRING(32), allowNull: true },
      descripcion: { type: Sequelize.STRING(64), allowNull: false, defaultValue: "DIESEL" },
      fecha_emision: { type: Sequelize.DATEONLY, allowNull: false },
      fecha_vencimiento: { type: Sequelize.DATEONLY, allowNull: true },
      subtotal: { type: Sequelize.DECIMAL(18, 6), allowNull: false },
      iva: { type: Sequelize.DECIMAL(18, 6), allowNull: false },
      total: { type: Sequelize.DECIMAL(18, 6), allowNull: false },
      proveedor_domicilio: { type: Sequelize.STRING(512), allowNull: true },
      estatus: { type: Sequelize.ENUM("borrador", "conciliada"), allowNull: false, defaultValue: "borrador" },
      account_document_id: { type: Sequelize.CHAR(36), allowNull: true },
      conciliada_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("fuel_supplier_invoices", ["tenant_id", "folio_proveedor"], {
      unique: true,
      name: "fuel_supplier_invoices_tenant_folio_proveedor_uidx",
    });
    await queryInterface.addIndex("fuel_supplier_invoices", ["tenant_id", "folio_gastos"], {
      unique: true,
      name: "fuel_supplier_invoices_tenant_folio_gastos_uidx",
    });

    await queryInterface.createTable("fuel_supplier_invoice_tickets", {
      id: { type: Sequelize.CHAR(36), primaryKey: true },
      tenant_id: { type: Sequelize.CHAR(36), allowNull: false },
      invoice_id: { type: Sequelize.CHAR(36), allowNull: false },
      fuel_ticket_id: { type: Sequelize.CHAR(36), allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("fuel_supplier_invoice_tickets", ["tenant_id", "fuel_ticket_id"], {
      unique: true,
      name: "fuel_supplier_invoice_tickets_tenant_ticket_uidx",
    });

    await queryInterface.addColumn("account_documents", "fuel_supplier_invoice_id", {
      type: Sequelize.CHAR(36),
      allowNull: true,
    });
    await queryInterface.addIndex("account_documents", ["fuel_supplier_invoice_id"], {
      unique: true,
      name: "account_documents_fuel_supplier_invoice_uidx",
    });

    await queryInterface.sequelize.query(`
      UPDATE account_documents d
      SET estatus = 'cancelada'
      WHERE d.tipo = 'cxp'
        AND d.origen = 'combustible'
        AND d.fuel_ticket_id IS NOT NULL
        AND d.estatus = 'abierta'
        AND NOT EXISTS (
          SELECT 1 FROM account_document_payments p WHERE p.document_id = d.id
        )
    `);
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("account_documents", "account_documents_fuel_supplier_invoice_uidx");
    await queryInterface.removeColumn("account_documents", "fuel_supplier_invoice_id");
    await queryInterface.dropTable("fuel_supplier_invoice_tickets");
    await queryInterface.dropTable("fuel_supplier_invoices");
  },
};
