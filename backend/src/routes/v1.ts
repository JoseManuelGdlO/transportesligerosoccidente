import { Router } from "express";
import { authenticateJwt } from "../middlewares/authenticate";
import { requirePermission, requireAdmin } from "../middlewares/requirePermission";
import { postLogin, postRefresh, getMe } from "../controllers/authController";
import * as tenantC from "../controllers/tenantController";
import * as truckC from "../controllers/truckController";
import * as odometerResetC from "../controllers/odometerResetController";
import * as driverC from "../controllers/driverController";
import * as clientC from "../controllers/clientController";
import * as clientUbicacionC from "../controllers/clientUbicacionController";
import * as routeC from "../controllers/routeController";
import * as tripC from "../controllers/tripController";
import * as dashboardC from "../controllers/dashboardController";
import * as tripStatusC from "../controllers/tripStatusController";
import * as cartaPorteC from "../controllers/cartaPorteController";
import * as fiscalC from "../controllers/fiscalController";
import { uploadCsd } from "../middlewares/uploadCsd";
import * as settlementC from "../controllers/settlementController";
import * as driverFinanceC from "../controllers/driverFinanceController";
import * as maintenanceC from "../controllers/maintenanceController";
import * as maintenanceCategoryC from "../controllers/maintenanceCategoryController";
import { uploadFuelReceipt } from "../middlewares/uploadFuelReceipt";
import { uploadMaintenanceInvoice } from "../middlewares/uploadMaintenanceInvoice";
import * as userC from "../controllers/userController";
import * as roleC from "../controllers/roleController";
import * as reportsC from "../controllers/reportsController";
import * as fuelTicketC from "../controllers/fuelTicketController";
import * as fuelConfigC from "../controllers/fuelConfigController";
import * as reportsFuelC from "../controllers/reportsFuelController";
import * as reportsMaintenanceC from "../controllers/reportsMaintenanceController";
import * as fuelProrationC from "../controllers/fuelProrationController";
import * as fuelInvoiceC from "../controllers/fuelInvoiceController";
import { uploadFuelImport } from "../middlewares/uploadFuelImport";
import * as docTypeC from "../controllers/documentTypeController";
import * as docC from "../controllers/documentController";
import * as notifC from "../controllers/notificationController";
import * as pushC from "../controllers/pushController";
import * as satCatalogC from "../controllers/satCatalogController";
import * as supplierC from "../controllers/supplierController";
import * as accountDocC from "../controllers/accountDocumentController";
import * as exportC from "../controllers/exportController";
import * as accountClassC from "../controllers/accountClassificationController";
import * as paymentComplementC from "../controllers/paymentComplementController";
import { uploadDriverDocument, uploadTruckDocument } from "../middlewares/uploadDocument";
import { loadDocumentForPatch, uploadDocumentPatch } from "../middlewares/documentPatchUpload";
import { uploadPdfLogo } from "../middlewares/uploadPdfLogo";

const r = Router();

r.post("/auth/login", postLogin);
r.post("/auth/refresh", postRefresh);

r.get("/auth/me", authenticateJwt, getMe);

r.get("/tenant", authenticateJwt, tenantC.getTenant);
r.patch("/tenant", authenticateJwt, requirePermission("empresa.gestionar"), tenantC.patchTenant);
r.patch("/tenant/theme", authenticateJwt, requirePermission("marca.gestionar"), tenantC.patchTenantTheme);

r.get("/tenant/pdf-config", authenticateJwt, requirePermission("marca.gestionar"), tenantC.getPdfConfig);
r.patch("/tenant/pdf-config", authenticateJwt, requirePermission("marca.gestionar"), tenantC.patchPdfConfig);
r.post(
  "/tenant/pdf-logo/:template",
  authenticateJwt,
  requirePermission("marca.gestionar"),
  uploadPdfLogo.single("file"),
  tenantC.uploadPdfLogoHandler,
);
r.delete(
  "/tenant/pdf-logo/:template",
  authenticateJwt,
  requirePermission("marca.gestionar"),
  tenantC.deletePdfLogo,
);
r.get("/tenant/pdf-logo/:template", authenticateJwt, tenantC.streamPdfLogo);

r.get("/tenant/fiscal", authenticateJwt, requirePermission("fiscal.configurar", "cartaporte.ver"), fiscalC.getFiscalConfig);
r.patch("/tenant/fiscal", authenticateJwt, requirePermission("fiscal.configurar"), fiscalC.patchFiscalConfig);
r.post(
  "/tenant/fiscal/csd",
  authenticateJwt,
  requirePermission("fiscal.configurar"),
  uploadCsd,
  fiscalC.uploadCsd,
);

r.get("/trucks", authenticateJwt, requirePermission("catalogos.ver"), truckC.listTrucks);
r.get("/trucks/:id/last-km", authenticateJwt, requirePermission("viajes.ver"), truckC.getTruckLastKm);
r.get(
  "/trucks/:id/odometer-resets/preview",
  authenticateJwt,
  requireAdmin,
  odometerResetC.preview,
);
r.get(
  "/trucks/:id/odometer-resets",
  authenticateJwt,
  requireAdmin,
  odometerResetC.list,
);
r.post(
  "/trucks/:id/odometer-resets",
  authenticateJwt,
  requireAdmin,
  odometerResetC.create,
);
r.delete(
  "/trucks/:id/odometer-resets/:resetId",
  authenticateJwt,
  requireAdmin,
  odometerResetC.remove,
);
r.get("/trucks/:id", authenticateJwt, requirePermission("catalogos.ver"), truckC.getTruck);
r.post("/trucks", authenticateJwt, requirePermission("catalogos.editar"), truckC.createTruck);
r.patch("/trucks/:id", authenticateJwt, requirePermission("catalogos.editar"), truckC.updateTruck);
r.delete("/trucks/:id", authenticateJwt, requirePermission("catalogos.editar"), truckC.deleteTruck);

r.get("/drivers", authenticateJwt, requirePermission("catalogos.ver"), driverC.listDrivers);
r.get("/drivers/:id", authenticateJwt, requirePermission("catalogos.ver"), driverC.getDriver);
r.post("/drivers", authenticateJwt, requirePermission("catalogos.editar"), driverC.createDriver);
r.patch("/drivers/:id", authenticateJwt, requirePermission("catalogos.editar"), driverC.updateDriver);
r.delete("/drivers/:id", authenticateJwt, requirePermission("catalogos.editar"), driverC.deleteDriver);

r.get("/clients", authenticateJwt, requirePermission("catalogos.ver"), clientC.listClients);
r.get("/clients/:id", authenticateJwt, requirePermission("catalogos.ver"), clientC.getClient);
r.post("/clients", authenticateJwt, requirePermission("catalogos.editar"), clientC.createClient);
r.patch("/clients/:id", authenticateJwt, requirePermission("catalogos.editar"), clientC.updateClient);
r.delete("/clients/:id", authenticateJwt, requirePermission("catalogos.editar"), clientC.deleteClient);

r.get(
  "/suppliers",
  authenticateJwt,
  requirePermission(
    "proveedores.ver",
    "cuentas.ver",
    "viajes.crear",
    "catalogos.ver",
    "catalogos.editar",
    "combustibles.ver",
  ),
  supplierC.listSuppliers,
);
r.get(
  "/suppliers/auto-review",
  authenticateJwt,
  requirePermission("proveedores.gestionar"),
  supplierC.listAutoSupplierReview,
);
r.post(
  "/suppliers/:id/detach-fuel",
  authenticateJwt,
  requirePermission("proveedores.gestionar"),
  supplierC.postDetachFuel,
);
r.post(
  "/suppliers/:id/merge",
  authenticateJwt,
  requirePermission("proveedores.gestionar"),
  supplierC.postMergeSupplier,
);
r.get("/suppliers/:id", authenticateJwt, requirePermission("proveedores.ver", "cuentas.ver"), supplierC.getSupplier);
r.post("/suppliers", authenticateJwt, requirePermission("proveedores.gestionar"), supplierC.createSupplier);
r.patch("/suppliers/:id", authenticateJwt, requirePermission("proveedores.gestionar"), supplierC.updateSupplier);
r.delete("/suppliers/:id", authenticateJwt, requirePermission("proveedores.gestionar"), supplierC.deleteSupplier);

r.get("/account-classifications", authenticateJwt, requirePermission("cuentas.ver"), accountClassC.listClassifications);
r.post("/account-classifications/variables", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.postVariable);
r.patch("/account-classifications/variables/:id", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.patchVariable);
r.delete("/account-classifications/variables/:id", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.deleteVariable);
r.post("/account-classifications/variables/:id/values", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.postValue);
r.patch("/account-classifications/values/:id", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.patchValue);
r.delete("/account-classifications/values/:id", authenticateJwt, requirePermission("cuentas.gestionar"), accountClassC.deleteValue);

r.post(
  "/exports/xlsx",
  authenticateJwt,
  requirePermission("cuentas.ver", "reportes.ver"),
  exportC.postWorkbookExport,
);
r.get("/account-documents/aging", authenticateJwt, requirePermission("cuentas.ver"), accountDocC.getAging);
r.get(
  "/account-documents/cobranza-report",
  authenticateJwt,
  requirePermission("cuentas.ver"),
  accountDocC.getCobranzaReport,
);
  r.post("/account-documents/backfill", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.postBackfill);
  r.post("/account-documents/cobranza", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.postCobranzaMasiva);
r.get("/account-documents", authenticateJwt, requirePermission("cuentas.ver"), accountDocC.listAccountDocuments);
r.post("/account-documents/payment-complements", authenticateJwt, requirePermission("cuentas.gestionar"), paymentComplementC.postPaymentComplement);
r.post("/account-documents/payment-complements/each", authenticateJwt, requirePermission("cuentas.gestionar"), paymentComplementC.postPaymentComplementsPerDocument);
r.post("/account-documents/payment-complements/from-payments", authenticateJwt, requirePermission("cuentas.gestionar"), paymentComplementC.postPaymentComplementFromPayments);
r.get("/account-documents/:id", authenticateJwt, requirePermission("cuentas.ver"), accountDocC.getAccountDocument);
r.post("/account-documents", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.createAccountDocument);
r.patch("/account-documents/:id", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.patchAccountDocument);
r.post("/account-documents/:id/payments", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.postPayment);
r.post("/account-documents/:id/cancel", authenticateJwt, requirePermission("cuentas.gestionar"), accountDocC.postCancel);

r.post("/payment-complements/:id/retry", authenticateJwt, requirePermission("cuentas.gestionar"), paymentComplementC.postRetryPaymentComplement);
r.post("/payment-complements/:id/discard", authenticateJwt, requirePermission("cuentas.gestionar"), paymentComplementC.postDiscardPaymentComplement);
r.post(
  "/payment-complements/:id/cancel",
  authenticateJwt,
  requirePermission("cuentas.gestionar"),
  paymentComplementC.postCancelPaymentComplement,
);
r.get("/payment-complements/:id/xml", authenticateJwt, requirePermission("cuentas.ver"), paymentComplementC.getPaymentComplementXml);
r.get("/payment-complements/:id/pdf", authenticateJwt, requirePermission("cuentas.ver"), paymentComplementC.getPaymentComplementPdf);

r.get(
  "/ubicaciones",
  authenticateJwt,
  requirePermission("catalogos.ver"),
  clientUbicacionC.listTenantUbicaciones,
);

r.get(
  "/clients/:clientId/ubicaciones",
  authenticateJwt,
  requirePermission("catalogos.ver"),
  clientUbicacionC.listClientUbicaciones,
);
r.post(
  "/clients/:clientId/ubicaciones",
  authenticateJwt,
  requirePermission("catalogos.editar"),
  clientUbicacionC.createClientUbicacion,
);
r.patch(
  "/clients/:clientId/ubicaciones/:id",
  authenticateJwt,
  requirePermission("catalogos.editar"),
  clientUbicacionC.updateClientUbicacion,
);
r.delete(
  "/clients/:clientId/ubicaciones/:id",
  authenticateJwt,
  requirePermission("catalogos.editar"),
  clientUbicacionC.deleteClientUbicacion,
);

r.get("/routes", authenticateJwt, requirePermission("catalogos.ver"), routeC.listRoutes);
r.get("/routes/:id", authenticateJwt, requirePermission("catalogos.ver"), routeC.getRoute);
r.post("/routes", authenticateJwt, requirePermission("catalogos.editar"), routeC.createRoute);
r.patch("/routes/:id", authenticateJwt, requirePermission("catalogos.editar"), routeC.updateRoute);
r.delete("/routes/:id", authenticateJwt, requirePermission("catalogos.editar"), routeC.deleteRoute);

r.get("/trip-statuses", authenticateJwt, requirePermission("viajes.ver"), tripStatusC.listTripStatuses);
r.post("/trip-statuses", authenticateJwt, requirePermission("catalogos.editar"), tripStatusC.createTripStatus);
r.patch("/trip-statuses/:id", authenticateJwt, requirePermission("catalogos.editar"), tripStatusC.updateTripStatus);
r.delete("/trip-statuses/:id", authenticateJwt, requirePermission("catalogos.editar"), tripStatusC.deleteTripStatus);

r.get("/dashboard/semana", authenticateJwt, requirePermission("viajes.ver"), dashboardC.getWeekDashboard);
r.get("/trips", authenticateJwt, requirePermission("viajes.ver", "liquidaciones.ver"), tripC.listTrips);
r.get("/trips/:id", authenticateJwt, requirePermission("viajes.ver"), tripC.getTrip);
r.post("/trips", authenticateJwt, requirePermission("viajes.crear"), tripC.createTrip);
r.patch("/trips/:id", authenticateJwt, requirePermission("viajes.crear"), tripC.patchTrip);
r.put(
  "/trips/:id/cfdi-conceptos",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  tripC.putCfdiConceptos,
);
r.put(
  "/trips/:id/cartas-porte/:cartaId/conceptos",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.putConceptosCarta,
);
r.put(
  "/trips/:id/cartas-porte/:cartaId/ubicaciones",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.putUbicaciones,
);
r.post(
  "/trips/:id/cartas-porte/:cartaId/mercancias",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.postMercancia,
);
r.delete(
  "/trips/:id/cartas-porte/:cartaId/mercancias/:mercanciaId",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.deleteMercancia,
);
r.put("/trips/:id/statuses", authenticateJwt, requirePermission("viajes.crear"), tripStatusC.putTripStatuses);
r.post("/trips/:id/close", authenticateJwt, requirePermission("viajes.cerrar"), tripC.postCloseTrip);
r.delete("/trips/:id", authenticateJwt, requirePermission("viajes.eliminar"), tripC.deleteTrip);

r.post("/trips/:id/fuel", authenticateJwt, requirePermission("viajes.crear"), tripC.postFuel);
r.post(
  "/trips/:id/fuel-receipt",
  authenticateJwt,
  requirePermission("viajes.crear"),
  uploadFuelReceipt.single("file"),
  tripC.postFuelReceipt,
);
r.delete("/trips/:id/fuel/:fuelId", authenticateJwt, requirePermission("viajes.crear"), tripC.deleteFuel);
r.post("/trips/:id/expenses", authenticateJwt, requirePermission("viajes.crear"), tripC.postExpense);
r.delete("/trips/:id/expenses/:expenseId", authenticateJwt, requirePermission("viajes.crear"), tripC.deleteExpense);

r.get(
  "/trips/:id/cartas-porte/:cartaId/xml",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  cartaPorteC.getCartaPorteXml,
);
r.get(
  "/trips/:id/cartas-porte/:cartaId/pdf",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  cartaPorteC.getCartaPortePdf,
);
r.post(
  "/trips/:id/cartas-porte/:cartaId/preview",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.postPreview,
);
r.post(
  "/trips/:id/cartas-porte/:cartaId/timbrar",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.postTimbrar,
);
r.patch(
  "/trips/:id/cartas-porte/:cartaId/folio",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.patchFolio,
);
r.patch(
  "/trips/:id/cartas-porte/:cartaId/comentarios",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.patchComentarios,
);
r.patch(
  "/trips/:id/cartas-porte/:cartaId/cliente",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.patchCliente,
);
r.post(
  "/trips/:id/cartas-porte/:cartaId/cancelar",
  authenticateJwt,
  requirePermission("cartaporte.cancelar"),
  cartaPorteC.postCancelar,
);
r.get("/trips/:id/cartas-porte", authenticateJwt, requirePermission("cartaporte.ver"), cartaPorteC.listCartas);
r.post(
  "/trips/:id/cartas-porte",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.postCrear,
);

r.get("/trips/:id/carta-porte", authenticateJwt, requirePermission("cartaporte.ver"), cartaPorteC.getCartaPorte);
r.get("/trips/:id/carta-porte/xml", authenticateJwt, requirePermission("cartaporte.ver"), cartaPorteC.getCartaPorteXml);
r.get("/trips/:id/carta-porte/pdf", authenticateJwt, requirePermission("cartaporte.ver"), cartaPorteC.getCartaPortePdf);
r.post("/trips/:id/carta-porte/preview", authenticateJwt, requirePermission("cartaporte.timbrar"), cartaPorteC.postPreview);
r.post("/trips/:id/carta-porte/timbrar", authenticateJwt, requirePermission("cartaporte.timbrar"), cartaPorteC.postTimbrar);
r.patch(
  "/trips/:id/carta-porte/comentarios",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.patchComentarios,
);
r.patch(
  "/trips/:id/carta-porte/folio",
  authenticateJwt,
  requirePermission("cartaporte.timbrar"),
  cartaPorteC.patchFolio,
);
r.post("/trips/:id/carta-porte/cancelar", authenticateJwt, requirePermission("cartaporte.cancelar"), cartaPorteC.postCancelar);
r.put(
  "/trips/:id/carta-porte/ubicacion-origen",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.putUbicacionOrigen,
);
r.put(
  "/trips/:id/carta-porte/ubicacion-destino",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.putUbicacionDestino,
);
r.put(
  "/trips/:id/carta-porte/ubicaciones",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.putUbicaciones,
);
r.get("/trips/:id/mercancias", authenticateJwt, requirePermission("cartaporte.ver"), cartaPorteC.listMercancias);
r.post(
  "/trips/:id/mercancias",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.postMercancia,
);
r.delete(
  "/trips/:id/mercancias/:mercanciaId",
  authenticateJwt,
  requirePermission("viajes.crear", "cartaporte.timbrar"),
  cartaPorteC.deleteMercancia,
);

r.get(
  "/sat/claves-productos",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.searchClavesProductos,
);
r.get(
  "/sat/claves-productos/:clave",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.getClaveProducto,
);
r.get(
  "/sat/municipios",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.searchMunicipios,
);
r.get(
  "/sat/municipios/:estado/:clave",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.getMunicipio,
);
r.get(
  "/sat/localidades",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.searchLocalidades,
);
r.get(
  "/sat/localidades/:estado/:clave",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.getLocalidad,
);
r.get(
  "/sat/codigos-postales/:cp",
  authenticateJwt,
  requirePermission("catalogos.ver", "cartaporte.ver", "viajes.crear", "cartaporte.timbrar"),
  satCatalogC.getDomicilioPorCp,
);
r.get(
  "/sat/colonias",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.searchColonias,
);
r.get(
  "/sat/colonias/:cp/:clave",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.getColonia,
);
r.get(
  "/sat/estados",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.searchEstados,
);
r.get(
  "/sat/estados/:clave",
  authenticateJwt,
  requirePermission("cartaporte.ver"),
  satCatalogC.getEstado,
);

r.get("/settlements", authenticateJwt, requirePermission("liquidaciones.ver"), settlementC.listSettlements);
r.get("/settlements/summary", authenticateJwt, requirePermission("liquidaciones.ver"), settlementC.getSummary);
r.get(
  "/settlements/week-summary",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  settlementC.getWeekSummary,
);
r.post(
  "/settlements/week-summary/export",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  settlementC.postWeekSummaryExport,
);
r.post("/settlements/draft", authenticateJwt, requirePermission("liquidaciones.cerrar"), settlementC.postDraft);
r.patch(
  "/settlements/:id/draft",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  settlementC.patchDraft,
);
r.delete(
  "/settlements/:id",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  settlementC.deleteDraft,
);
r.post("/settlements/close", authenticateJwt, requirePermission("liquidaciones.cerrar"), settlementC.postClose);
r.post(
  "/settlements/:id/close",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  settlementC.postCloseById,
);
r.post(
  "/settlements/:id/cancel",
  authenticateJwt,
  requireAdmin,
  settlementC.postCancel,
);

r.get(
  "/drivers/:id/advances",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.listAdvances,
);
r.post(
  "/drivers/:id/advances",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createAdvance,
);
r.delete(
  "/drivers/:id/advances/:advanceId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.deleteAdvance,
);
r.get(
  "/drivers/:id/discounts",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.listDiscounts,
);
r.post(
  "/drivers/:id/discounts",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createDiscount,
);
r.delete(
  "/drivers/:id/discounts/:discountId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.deleteDiscount,
);

r.get(
  "/drivers/:id/compensations",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.listCompensations,
);
r.post(
  "/drivers/:id/compensations",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createCompensation,
);
r.delete(
  "/drivers/:id/compensations/:compensationId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.deleteCompensation,
);

r.get(
  "/drivers/:id/extra-viaticos",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.listExtraViaticos,
);
r.post(
  "/drivers/:id/extra-viaticos",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createExtraViatico,
);
r.patch(
  "/drivers/:id/extra-viaticos/:extraId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.patchExtraViatico,
);
r.delete(
  "/drivers/:id/extra-viaticos/:extraId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.deleteExtraViatico,
);

r.get(
  "/drivers/:id/account",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.getAccount,
);
r.post(
  "/drivers/:id/account/items",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createAccountDebt,
);
r.get(
  "/drivers/:id/account/items/:itemId",
  authenticateJwt,
  requirePermission("liquidaciones.ver"),
  driverFinanceC.getAccountDebt,
);
r.patch(
  "/drivers/:id/account/items/:itemId",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.patchAccountDebt,
);
r.post(
  "/drivers/:id/account/items/:itemId/payments",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.createAccountPayment,
);
r.post(
  "/drivers/:id/account/items/:itemId/cancel",
  authenticateJwt,
  requirePermission("liquidaciones.cerrar"),
  driverFinanceC.cancelAccountDebt,
);

r.get("/maintenance/overview", authenticateJwt, requirePermission("catalogos.ver"), maintenanceC.getOverview);
r.get("/maintenance/categories", authenticateJwt, requirePermission("catalogos.ver"), maintenanceCategoryC.listCategories);
r.post("/maintenance/categories", authenticateJwt, requirePermission("catalogos.editar"), maintenanceCategoryC.createCategory);
r.patch("/maintenance/categories/:id", authenticateJwt, requirePermission("catalogos.editar"), maintenanceCategoryC.updateCategory);
r.delete("/maintenance/categories/:id", authenticateJwt, requirePermission("catalogos.editar"), maintenanceCategoryC.deleteCategory);
r.get("/maintenance/schedules", authenticateJwt, requirePermission("catalogos.ver"), maintenanceC.listSchedules);
r.put("/maintenance/schedules", authenticateJwt, requirePermission("catalogos.editar"), maintenanceC.upsertSchedule);
r.delete("/maintenance/schedules", authenticateJwt, requirePermission("catalogos.editar"), maintenanceC.deleteSchedule);
r.get("/maintenance/records", authenticateJwt, requirePermission("catalogos.ver"), maintenanceC.listRecords);
r.post("/maintenance/records", authenticateJwt, requirePermission("catalogos.editar"), maintenanceC.createRecord);
r.patch("/maintenance/records/:id", authenticateJwt, requirePermission("catalogos.editar"), maintenanceC.updateRecord);
r.post(
  "/maintenance/records/:id/factura",
  authenticateJwt,
  requirePermission("catalogos.editar"),
  uploadMaintenanceInvoice.single("file"),
  maintenanceC.uploadFactura,
);
r.get(
  "/maintenance/records/:id/factura",
  authenticateJwt,
  requirePermission("catalogos.ver"),
  maintenanceC.streamFactura,
);
r.delete(
  "/maintenance/records/:id/factura",
  authenticateJwt,
  requirePermission("catalogos.editar"),
  maintenanceC.deleteFactura,
);

r.get("/users", authenticateJwt, requirePermission("usuarios.gestionar"), userC.listUsers);
r.post("/users", authenticateJwt, requirePermission("usuarios.gestionar"), userC.createUser);
r.patch("/users/:id", authenticateJwt, requirePermission("usuarios.gestionar"), userC.patchUser);
r.patch("/users/:id/status", authenticateJwt, requirePermission("usuarios.gestionar"), userC.patchUserStatus);

r.get("/roles", authenticateJwt, requirePermission("usuarios.gestionar"), roleC.listRoles);
r.put("/roles/:slug/permissions", authenticateJwt, requirePermission("usuarios.gestionar"), roleC.putRolePermissions);

r.get("/reports/aggregates", authenticateJwt, requirePermission("reportes.ver"), reportsC.getAggregates);
r.get("/reports/overview", authenticateJwt, requirePermission("reportes.ver"), reportsC.getOverview);
r.get(
  "/reports/fuel/proration",
  authenticateJwt,
  requirePermission("combustibles.ver", "reportes.ver"),
  reportsFuelC.getFuelProration,
);
r.get(
  "/reports/fuel/summary",
  authenticateJwt,
  requirePermission("combustibles.ver", "reportes.ver"),
  reportsFuelC.getFuelSummary,
);
r.get(
  "/reports/maintenance",
  authenticateJwt,
  requirePermission("reportes.ver"),
  reportsMaintenanceC.getMaintenanceReports,
);

r.put(
  "/fuel-proration-assignments",
  authenticateJwt,
  requirePermission("combustibles.crear"),
  fuelProrationC.putFuelProrationAssignments,
);
r.post(
  "/fuel-proration/auto",
  authenticateJwt,
  requirePermission("combustibles.crear"),
  fuelProrationC.postAutoProrate,
);
r.put(
  "/fuel-tickets/:id/proration-assignments",
  authenticateJwt,
  requirePermission("combustibles.crear"),
  fuelProrationC.putTicketProrationAssignments,
);
r.post(
  "/fuel-tickets/:id/confirm-proration",
  authenticateJwt,
  requirePermission("combustibles.crear"),
  fuelProrationC.postConfirmTicketProration,
);
r.post(
  "/fuel-tickets/:id/reopen-proration",
  authenticateJwt,
  requirePermission("combustibles.eliminar"),
  fuelProrationC.postReopenTicketProration,
);
r.delete(
  "/fuel-tickets/:id/confirmed-proration",
  authenticateJwt,
  requirePermission("usuarios.gestionar"),
  fuelProrationC.deleteConfirmedTicketProrationHandler,
);
r.get("/fuel-tickets", authenticateJwt, requirePermission("combustibles.ver"), fuelTicketC.listFuelTickets);
r.post("/fuel-tickets", authenticateJwt, requirePermission("combustibles.crear"), fuelTicketC.createFuelTicket);
r.patch("/fuel-tickets/:id", authenticateJwt, requirePermission("combustibles.crear"), fuelTicketC.patchFuelTicket);
r.delete(
  "/fuel-tickets/:id",
  authenticateJwt,
  requirePermission("combustibles.eliminar"),
  fuelTicketC.deleteFuelTicket,
);
r.post(
  "/fuel-tickets/import/preview",
  authenticateJwt,
  requirePermission("combustibles.importar"),
  uploadFuelImport.single("file"),
  fuelTicketC.previewFuelImport,
);
r.post(
  "/fuel-tickets/import",
  authenticateJwt,
  requirePermission("combustibles.importar"),
  uploadFuelImport.single("file"),
  fuelTicketC.importFuelTickets,
);
r.post(
  "/fuel-tickets/sync",
  authenticateJwt,
  requirePermission("combustibles.importar"),
  fuelConfigC.postFuelSyncNow,
);
r.get("/fuel-supplier-invoices", authenticateJwt, requirePermission("combustibles.ver"), fuelInvoiceC.list);
r.post("/fuel-supplier-invoices", authenticateJwt, requirePermission("combustibles.crear"), fuelInvoiceC.create);
r.get("/fuel-supplier-invoices/:id", authenticateJwt, requirePermission("combustibles.ver"), fuelInvoiceC.get);
r.patch("/fuel-supplier-invoices/:id", authenticateJwt, requirePermission("combustibles.crear"), fuelInvoiceC.patch);
r.get("/fuel-supplier-invoices/:id/eligible-tickets", authenticateJwt, requirePermission("combustibles.ver"), fuelInvoiceC.eligible);
r.put("/fuel-supplier-invoices/:id/tickets", authenticateJwt, requirePermission("combustibles.crear"), fuelInvoiceC.setTickets);
r.post("/fuel-supplier-invoices/:id/conciliar", authenticateJwt, requirePermission("combustibles.crear"), fuelInvoiceC.conciliar);
r.get("/fuel-supplier-invoices/:id/gastos.pdf", authenticateJwt, requirePermission("combustibles.ver"), fuelInvoiceC.pdf);
r.get(
  "/tenant/fuel",
  authenticateJwt,
  requirePermission("combustibles.importar"),
  fuelConfigC.getFuelConfig,
);
r.patch(
  "/tenant/fuel",
  authenticateJwt,
  requirePermission("combustibles.importar"),
  fuelConfigC.patchFuelConfig,
);

r.get(
  "/document-types",
  authenticateJwt,
  requirePermission("catalogos.ver", "tipos_documento.gestionar"),
  docTypeC.listDocumentTypes,
);
r.post("/document-types", authenticateJwt, requirePermission("tipos_documento.gestionar"), docTypeC.createDocumentType);
r.patch("/document-types/:id", authenticateJwt, requirePermission("tipos_documento.gestionar"), docTypeC.updateDocumentType);
r.delete("/document-types/:id", authenticateJwt, requirePermission("tipos_documento.gestionar"), docTypeC.deleteDocumentType);

r.get("/drivers/:id/documents", authenticateJwt, requirePermission("documentos.ver"), docC.listDriverDocuments);
r.post(
  "/drivers/:id/documents",
  authenticateJwt,
  requirePermission("documentos.editar"),
  uploadDriverDocument.single("file"),
  docC.createDriverDocument,
);
r.get("/trucks/:id/documents", authenticateJwt, requirePermission("documentos.ver"), docC.listTruckDocuments);
r.post(
  "/trucks/:id/documents",
  authenticateJwt,
  requirePermission("documentos.editar"),
  uploadTruckDocument.single("file"),
  docC.createTruckDocument,
);

r.get("/documents/dashboard", authenticateJwt, requirePermission("documentos.ver"), docC.getDashboardDocumentSummary);
r.get("/documents/:id/file", authenticateJwt, requirePermission("documentos.ver"), docC.streamDocumentFile);
r.patch(
  "/documents/:id",
  authenticateJwt,
  requirePermission("documentos.editar"),
  loadDocumentForPatch,
  uploadDocumentPatch.single("file"),
  docC.patchDocument,
);
r.delete("/documents/:id", authenticateJwt, requirePermission("documentos.editar"), docC.deleteDocument);

r.get("/notifications/summary", authenticateJwt, requirePermission("notificaciones.ver"), notifC.notificationSummary);
r.get("/notifications", authenticateJwt, requirePermission("notificaciones.ver"), notifC.listNotifications);
r.patch("/notifications/:id/read", authenticateJwt, requirePermission("notificaciones.ver"), notifC.markNotificationRead);
r.post("/notifications/mark-all-read", authenticateJwt, requirePermission("notificaciones.ver"), notifC.markAllNotificationsRead);

r.get("/push/public-key", authenticateJwt, pushC.getPushPublicKey);
r.post("/push/subscribe", authenticateJwt, pushC.postSubscribe);
r.post("/push/unsubscribe", authenticateJwt, pushC.postUnsubscribe);

export default r;
