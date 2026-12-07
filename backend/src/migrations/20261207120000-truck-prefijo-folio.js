"use strict";

/** Misma regla que inferFolioPrefix en src/services/folioSeries.ts. */
function inferFolioPrefix(numeroEconomico, foliosOnTruck) {
  const eco = String(numeroEconomico ?? "").trim();
  const counts = new Map();
  for (const folio of foliosOnTruck) {
    const match = String(folio ?? "").trim().match(/^(.+)-(\d+)$/);
    if (!match || !match[1]) continue;
    counts.set(match[1], (counts.get(match[1]) || 0) + 1);
  }
  if (counts.size === 0) return eco;
  let best = eco;
  let bestCount = counts.get(eco) || 0;
  for (const [prefix, count] of counts) {
    if (count > bestCount) {
      best = prefix;
      bestCount = count;
    }
  }
  return best;
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable("trucks");
    if (!table.prefijo_folio) {
      await queryInterface.addColumn("trucks", "prefijo_folio", {
        type: Sequelize.STRING(64),
        allowNull: true,
      });
    }

    const [trucks] = await queryInterface.sequelize.query(
      "SELECT `id`, `numero_economico` FROM `trucks`",
    );
    const [trips] = await queryInterface.sequelize.query(
      "SELECT `truck_id`, `folio` FROM `trips`",
    );
    const byTruck = new Map();
    for (const trip of trips) {
      const list = byTruck.get(trip.truck_id) ?? [];
      list.push(trip.folio);
      byTruck.set(trip.truck_id, list);
    }
    for (const truck of trucks) {
      const prefix = inferFolioPrefix(truck.numero_economico, byTruck.get(truck.id) ?? []);
      await queryInterface.sequelize.query(
        "UPDATE `trucks` SET `prefijo_folio` = ? WHERE `id` = ?",
        { replacements: [prefix || String(truck.numero_economico ?? "").trim(), truck.id] },
      );
    }

    await queryInterface.changeColumn("trucks", "prefijo_folio", {
      type: Sequelize.STRING(64),
      allowNull: false,
    });
  },

  async down(queryInterface) {
    const table = await queryInterface.describeTable("trucks");
    if (table.prefijo_folio) {
      await queryInterface.removeColumn("trucks", "prefijo_folio");
    }
  },
};
