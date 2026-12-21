"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const monto = { type: Sequelize.DECIMAL(18, 6), allowNull: false };
    await queryInterface.changeColumn("fuel_supplier_invoices", "subtotal", monto);
    await queryInterface.changeColumn("fuel_supplier_invoices", "iva", monto);
    await queryInterface.changeColumn("fuel_supplier_invoices", "total", monto);
  },

  async down(queryInterface, Sequelize) {
    const monto = { type: Sequelize.DECIMAL(14, 2), allowNull: false };
    await queryInterface.changeColumn("fuel_supplier_invoices", "subtotal", monto);
    await queryInterface.changeColumn("fuel_supplier_invoices", "iva", monto);
    await queryInterface.changeColumn("fuel_supplier_invoices", "total", monto);
  },
};
