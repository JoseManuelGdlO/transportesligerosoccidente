import { sequelize } from "../config/database";
import { Permission, initPermission } from "./Permission";
import { Role, initRole } from "./Role";
import { RolePermission, initRolePermission } from "./RolePermission";
import { Tenant, initTenant } from "./Tenant";
import { User, initUser } from "./User";
import { Truck, initTruck } from "./Truck";
import { Driver, initDriver } from "./Driver";
import { Client, initClient } from "./Client";
import { Trip, initTrip } from "./Trip";
import { FuelLoad, initFuelLoad } from "./FuelLoad";
import { FuelTicket, initFuelTicket } from "./FuelTicket";
import { FuelSupplierInvoice, initFuelSupplierInvoice } from "./FuelSupplierInvoice";
import { FuelSupplierInvoiceTicket, initFuelSupplierInvoiceTicket } from "./FuelSupplierInvoiceTicket";
import { Expense, initExpense } from "./Expense";
import { Settlement, initSettlement } from "./Settlement";
import { DocumentType, initDocumentType } from "./DocumentType";
import { Document, initDocument } from "./Document";
import { PushSubscription, initPushSubscription } from "./PushSubscription";
import { Notification, initNotification } from "./Notification";
import { TripUbicacion, initTripUbicacion } from "./TripUbicacion";
import { TripMercancia, initTripMercancia } from "./TripMercancia";
import { CartaPorte, initCartaPorte } from "./CartaPorte";
import { DriverAdvance, initDriverAdvance } from "./DriverAdvance";
import { DriverDiscount, initDriverDiscount } from "./DriverDiscount";
import { DriverCompensation, initDriverCompensation } from "./DriverCompensation";
import { DriverExtraViatico, initDriverExtraViatico } from "./DriverExtraViatico";
import { DriverAccount, initDriverAccount } from "./DriverAccount";
import { DriverAccountItem, initDriverAccountItem } from "./DriverAccountItem";
import { DriverAccountMovement, initDriverAccountMovement } from "./DriverAccountMovement";
import { MaintenanceSchedule, initMaintenanceSchedule } from "./MaintenanceSchedule";
import { MaintenanceRecord, initMaintenanceRecord } from "./MaintenanceRecord";
import { TruckOdometerReset, initTruckOdometerReset } from "./TruckOdometerReset";
import { MaintenanceCategory, initMaintenanceCategory } from "./MaintenanceCategory";
import { ClientUbicacion, initClientUbicacion } from "./ClientUbicacion";
import { Route, initRoute } from "./Route";
import { RouteStop, initRouteStop } from "./RouteStop";
import { TripStop, initTripStop } from "./TripStop";
import { TripStatus, initTripStatus } from "./TripStatus";
import { TripStatusAssignment, initTripStatusAssignment } from "./TripStatusAssignment";
import { FuelProrationAssignment, initFuelProrationAssignment } from "./FuelProrationAssignment";
import { SatClaveProducto, initSatClaveProducto } from "./SatClaveProducto";
import { SatMunicipio, initSatMunicipio } from "./SatMunicipio";
import { SatLocalidad, initSatLocalidad } from "./SatLocalidad";
import { SatColonia, initSatColonia } from "./SatColonia";
import { Supplier, initSupplier } from "./Supplier";
import { AccountDocument, initAccountDocument } from "./AccountDocument";
import { AccountDocumentPayment, initAccountDocumentPayment } from "./AccountDocumentPayment";
import { AccountClassVariable, initAccountClassVariable } from "./AccountClassVariable";
import { AccountClassValue, initAccountClassValue } from "./AccountClassValue";
import {
  AccountDocumentClassification,
  initAccountDocumentClassification,
} from "./AccountDocumentClassification";
import { CfdiPago, initCfdiPago } from "./CfdiPago";
import { CfdiPagoDocumento, initCfdiPagoDocumento } from "./CfdiPagoDocumento";

export function initModels() {
  initTenant(sequelize);
  initPermission(sequelize);
  initRole(sequelize);
  initRolePermission(sequelize);
  initUser(sequelize);
  initTruck(sequelize);
  initDriver(sequelize);
  initClient(sequelize);
  initClientUbicacion(sequelize);
  initSupplier(sequelize);
  initRoute(sequelize);
  initRouteStop(sequelize);
  initTripStop(sequelize);
  initTripStatus(sequelize);
  initTripStatusAssignment(sequelize);
  initFuelProrationAssignment(sequelize);
  initTrip(sequelize);
  initFuelLoad(sequelize);
  initFuelTicket(sequelize);
  initFuelSupplierInvoice(sequelize);
  initFuelSupplierInvoiceTicket(sequelize);
  initExpense(sequelize);
  initSettlement(sequelize);
  initDocumentType(sequelize);
  initDocument(sequelize);
  initPushSubscription(sequelize);
  initNotification(sequelize);
  initTripUbicacion(sequelize);
  initTripMercancia(sequelize);
  initCartaPorte(sequelize);
  initDriverAdvance(sequelize);
  initDriverDiscount(sequelize);
  initDriverCompensation(sequelize);
  initDriverExtraViatico(sequelize);
  initDriverAccount(sequelize);
  initDriverAccountItem(sequelize);
  initDriverAccountMovement(sequelize);
  initMaintenanceSchedule(sequelize);
  initMaintenanceCategory(sequelize);
  initMaintenanceRecord(sequelize);
  initTruckOdometerReset(sequelize);
  initAccountDocument(sequelize);
  initAccountDocumentPayment(sequelize);
  initAccountClassVariable(sequelize);
  initAccountClassValue(sequelize);
  initAccountDocumentClassification(sequelize);
  initCfdiPago(sequelize);
  initCfdiPagoDocumento(sequelize);
  initSatClaveProducto(sequelize);
  initSatMunicipio(sequelize);
  initSatLocalidad(sequelize);
  initSatColonia(sequelize);

  Role.belongsToMany(Permission, {
    through: RolePermission,
    foreignKey: "role_id",
    otherKey: "permission_id",
  });
  Permission.belongsToMany(Role, {
    through: RolePermission,
    foreignKey: "permission_id",
    otherKey: "role_id",
  });

  RolePermission.belongsTo(Role, { foreignKey: "role_id" });
  RolePermission.belongsTo(Permission, { foreignKey: "permission_id" });

  Tenant.hasMany(User, { foreignKey: "tenant_id" });
  User.belongsTo(Tenant, { foreignKey: "tenant_id" });
  User.belongsTo(Role, { foreignKey: "role_id" });
  Role.hasMany(User, { foreignKey: "role_id" });

  Tenant.hasMany(Truck, { foreignKey: "tenant_id" });
  Truck.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(Driver, { foreignKey: "tenant_id" });
  Driver.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(Client, { foreignKey: "tenant_id" });
  Client.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(Trip, { foreignKey: "tenant_id" });
  Trip.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(Settlement, { foreignKey: "tenant_id" });
  Settlement.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(FuelLoad, { foreignKey: "tenant_id" });
  FuelLoad.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(FuelTicket, { foreignKey: "tenant_id" });
  FuelTicket.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(Expense, { foreignKey: "tenant_id" });
  Expense.belongsTo(Tenant, { foreignKey: "tenant_id" });

  Trip.belongsTo(Truck, { foreignKey: "truck_id" });
  Trip.belongsTo(Driver, { foreignKey: "driver_id" });
  Trip.belongsTo(Client, { foreignKey: "client_id" });
  Truck.hasMany(Trip, { foreignKey: "truck_id" });
  Truck.hasMany(FuelTicket, { foreignKey: "truck_id", as: "fuelTickets" });
  FuelTicket.belongsTo(Truck, { foreignKey: "truck_id" });
  Driver.hasMany(Trip, { foreignKey: "driver_id" });
  Client.hasMany(Trip, { foreignKey: "client_id" });
  Client.hasMany(ClientUbicacion, { foreignKey: "client_id", as: "ubicaciones" });
  ClientUbicacion.belongsTo(Client, { foreignKey: "client_id" });
  Tenant.hasMany(ClientUbicacion, { foreignKey: "tenant_id" });
  ClientUbicacion.belongsTo(Tenant, { foreignKey: "tenant_id" });

  Driver.belongsTo(Truck, { foreignKey: "truck_id", as: "assignedTruck" });
  Truck.hasMany(Driver, { foreignKey: "truck_id", as: "assignedDrivers" });

  FuelLoad.belongsTo(Trip, { foreignKey: "trip_id" });
  Trip.hasMany(FuelLoad, { foreignKey: "trip_id", as: "fuel" });

  Expense.belongsTo(Trip, { foreignKey: "trip_id" });
  Trip.hasMany(Expense, { foreignKey: "trip_id", as: "expenses" });

  Route.hasMany(RouteStop, { foreignKey: "route_id", as: "stops" });
  RouteStop.belongsTo(Route, { foreignKey: "route_id" });
  Route.belongsTo(Client, { foreignKey: "client_id" });
  Client.hasMany(Route, { foreignKey: "client_id", as: "routes" });
  Tenant.hasMany(Route, { foreignKey: "tenant_id" });
  Route.belongsTo(Tenant, { foreignKey: "tenant_id" });

  Trip.belongsTo(Route, { foreignKey: "route_id" });
  Trip.hasMany(TripStop, { foreignKey: "trip_id", as: "paradas" });
  TripStop.belongsTo(Trip, { foreignKey: "trip_id" });

  Trip.hasMany(TripUbicacion, { foreignKey: "trip_id", as: "ubicaciones" });
  TripUbicacion.belongsTo(Trip, { foreignKey: "trip_id" });
  Trip.hasMany(TripMercancia, { foreignKey: "trip_id", as: "mercancias" });
  TripMercancia.belongsTo(Trip, { foreignKey: "trip_id" });
  CartaPorte.hasMany(TripUbicacion, { foreignKey: "carta_porte_id", as: "ubicaciones" });
  TripUbicacion.belongsTo(CartaPorte, { foreignKey: "carta_porte_id" });
  CartaPorte.hasMany(TripMercancia, { foreignKey: "carta_porte_id", as: "mercancias" });
  TripMercancia.belongsTo(CartaPorte, { foreignKey: "carta_porte_id" });
  Trip.hasMany(CartaPorte, { foreignKey: "trip_id", as: "cartasPorte" });
  CartaPorte.belongsTo(Trip, { foreignKey: "trip_id" });
  CartaPorte.belongsTo(Client, { foreignKey: "client_id", as: "Receptor" });
  AccountDocument.belongsTo(CartaPorte, { foreignKey: "carta_porte_id" });

  Tenant.hasMany(TripStatus, { foreignKey: "tenant_id" });
  TripStatus.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Trip.belongsToMany(TripStatus, {
    through: TripStatusAssignment,
    foreignKey: "trip_id",
    otherKey: "trip_status_id",
    as: "statuses",
  });
  TripStatus.belongsToMany(Trip, {
    through: TripStatusAssignment,
    foreignKey: "trip_status_id",
    otherKey: "trip_id",
    as: "trips",
  });
  TripStatusAssignment.belongsTo(Trip, { foreignKey: "trip_id" });
  TripStatusAssignment.belongsTo(TripStatus, { foreignKey: "trip_status_id" });

  Tenant.hasMany(FuelProrationAssignment, { foreignKey: "tenant_id" });
  FuelProrationAssignment.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Trip.hasMany(FuelProrationAssignment, { foreignKey: "trip_id", as: "fuelProrationAssignments" });
  FuelProrationAssignment.belongsTo(Trip, { foreignKey: "trip_id" });
  FuelTicket.hasMany(FuelProrationAssignment, { foreignKey: "fuel_ticket_id", as: "prorationAssignments" });
  FuelProrationAssignment.belongsTo(FuelTicket, { foreignKey: "fuel_ticket_id" });
  FuelTicket.belongsTo(Trip, { foreignKey: "source_trip_id", as: "sourceTrip" });
  FuelLoad.belongsTo(FuelTicket, { foreignKey: "fuel_ticket_id", as: "FuelTicket" });
  FuelTicket.hasMany(FuelLoad, { foreignKey: "fuel_ticket_id", as: "fuelLoads" });

  Settlement.belongsTo(Driver, { foreignKey: "driver_id" });
  Driver.hasMany(Settlement, { foreignKey: "driver_id" });

  Driver.hasMany(DriverAdvance, { foreignKey: "driver_id", as: "advances" });
  DriverAdvance.belongsTo(Driver, { foreignKey: "driver_id" });
  Driver.hasMany(DriverDiscount, { foreignKey: "driver_id", as: "discounts" });
  DriverDiscount.belongsTo(Driver, { foreignKey: "driver_id" });
  Driver.hasMany(DriverCompensation, { foreignKey: "driver_id", as: "compensations" });
  DriverCompensation.belongsTo(Driver, { foreignKey: "driver_id" });
  Driver.hasMany(DriverExtraViatico, { foreignKey: "driver_id", as: "extraViaticos" });
  DriverExtraViatico.belongsTo(Driver, { foreignKey: "driver_id" });
  Settlement.hasMany(DriverAdvance, { foreignKey: "settlement_id" });
  Settlement.hasMany(DriverDiscount, { foreignKey: "settlement_id" });
  Settlement.hasMany(DriverCompensation, { foreignKey: "settlement_id" });
  Settlement.hasMany(DriverExtraViatico, { foreignKey: "settlement_id" });

  Driver.hasOne(DriverAccount, { foreignKey: "driver_id", as: "account" });
  DriverAccount.belongsTo(Driver, { foreignKey: "driver_id" });
  Tenant.hasMany(DriverAccount, { foreignKey: "tenant_id" });
  DriverAccount.belongsTo(Tenant, { foreignKey: "tenant_id" });

  DriverAccount.hasMany(DriverAccountItem, { foreignKey: "account_id", as: "items" });
  DriverAccountItem.belongsTo(DriverAccount, { foreignKey: "account_id" });
  Driver.hasMany(DriverAccountItem, { foreignKey: "driver_id", as: "accountItems" });
  DriverAccountItem.belongsTo(Driver, { foreignKey: "driver_id" });

  DriverAccountItem.hasMany(DriverAccountMovement, { foreignKey: "item_id", as: "movements" });
  DriverAccountMovement.belongsTo(DriverAccountItem, { foreignKey: "item_id" });
  DriverAccount.hasMany(DriverAccountMovement, { foreignKey: "account_id", as: "movements" });
  DriverAccountMovement.belongsTo(DriverAccount, { foreignKey: "account_id" });
  Driver.hasMany(DriverAccountMovement, { foreignKey: "driver_id", as: "accountMovements" });
  DriverAccountMovement.belongsTo(Driver, { foreignKey: "driver_id" });
  Settlement.hasMany(DriverAccountMovement, { foreignKey: "settlement_id" });
  DriverAccountMovement.belongsTo(Settlement, { foreignKey: "settlement_id" });

  Truck.hasMany(MaintenanceSchedule, { foreignKey: "truck_id", as: "maintenanceSchedules" });
  MaintenanceSchedule.belongsTo(Truck, { foreignKey: "truck_id" });
  Truck.hasMany(MaintenanceRecord, { foreignKey: "truck_id", as: "maintenanceRecords" });
  MaintenanceRecord.belongsTo(Truck, { foreignKey: "truck_id" });

  Tenant.hasMany(TruckOdometerReset, { foreignKey: "tenant_id" });
  TruckOdometerReset.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Truck.hasMany(TruckOdometerReset, { foreignKey: "truck_id", as: "odometerResets" });
  TruckOdometerReset.belongsTo(Truck, { foreignKey: "truck_id" });
  User.hasMany(TruckOdometerReset, { foreignKey: "created_by_user_id", as: "odometerResetsCreated" });
  TruckOdometerReset.belongsTo(User, { foreignKey: "created_by_user_id", as: "createdBy" });

  Tenant.hasMany(MaintenanceCategory, { foreignKey: "tenant_id" });
  MaintenanceCategory.belongsTo(Tenant, { foreignKey: "tenant_id" });
  MaintenanceCategory.hasMany(MaintenanceRecord, { foreignKey: "category_id" });
  MaintenanceRecord.belongsTo(MaintenanceCategory, { foreignKey: "category_id" });

  Tenant.hasMany(DocumentType, { foreignKey: "tenant_id" });
  DocumentType.belongsTo(Tenant, { foreignKey: "tenant_id" });

  Tenant.hasMany(Document, { foreignKey: "tenant_id" });
  Document.belongsTo(Tenant, { foreignKey: "tenant_id" });
  DocumentType.hasMany(Document, { foreignKey: "document_type_id" });
  Document.belongsTo(DocumentType, { foreignKey: "document_type_id" });

  Tenant.hasMany(PushSubscription, { foreignKey: "tenant_id" });
  PushSubscription.belongsTo(Tenant, { foreignKey: "tenant_id" });
  User.hasMany(PushSubscription, { foreignKey: "user_id" });
  PushSubscription.belongsTo(User, { foreignKey: "user_id" });

  Tenant.hasMany(Notification, { foreignKey: "tenant_id" });
  Notification.belongsTo(Tenant, { foreignKey: "tenant_id" });
  User.hasMany(Notification, { foreignKey: "user_id" });
  Notification.belongsTo(User, { foreignKey: "user_id" });
  Document.hasMany(Notification, { foreignKey: "document_id" });
  Notification.belongsTo(Document, { foreignKey: "document_id" });

  Tenant.hasMany(Supplier, { foreignKey: "tenant_id" });
  Supplier.belongsTo(Tenant, { foreignKey: "tenant_id" });

  Tenant.hasMany(AccountDocument, { foreignKey: "tenant_id" });
  AccountDocument.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Client.hasMany(AccountDocument, { foreignKey: "client_id" });
  AccountDocument.belongsTo(Client, { foreignKey: "client_id" });
  Supplier.hasMany(AccountDocument, { foreignKey: "supplier_id" });
  AccountDocument.belongsTo(Supplier, { foreignKey: "supplier_id" });
  Trip.hasOne(AccountDocument, { foreignKey: "trip_id", as: "accountDocument" });
  AccountDocument.belongsTo(Trip, { foreignKey: "trip_id" });
  FuelTicket.hasOne(AccountDocument, { foreignKey: "fuel_ticket_id", as: "accountDocument" });
  AccountDocument.belongsTo(FuelTicket, { foreignKey: "fuel_ticket_id" });
  FuelSupplierInvoice.belongsTo(Supplier, { foreignKey: "supplier_id" });
  FuelSupplierInvoice.hasMany(FuelSupplierInvoiceTicket, { foreignKey: "invoice_id", as: "tickets" });
  FuelSupplierInvoiceTicket.belongsTo(FuelSupplierInvoice, { foreignKey: "invoice_id" });
  FuelSupplierInvoiceTicket.belongsTo(FuelTicket, { foreignKey: "fuel_ticket_id" });
  FuelTicket.hasOne(FuelSupplierInvoiceTicket, { foreignKey: "fuel_ticket_id", as: "invoiceLink" });
  FuelSupplierInvoice.hasOne(AccountDocument, { foreignKey: "fuel_supplier_invoice_id", as: "accountDocument" });
  AccountDocument.belongsTo(FuelSupplierInvoice, { foreignKey: "fuel_supplier_invoice_id" });
  FuelLoad.hasOne(AccountDocument, { foreignKey: "fuel_load_id", as: "accountDocument" });
  AccountDocument.belongsTo(FuelLoad, { foreignKey: "fuel_load_id" });
  MaintenanceRecord.hasOne(AccountDocument, {
    foreignKey: "maintenance_record_id",
    as: "accountDocument",
  });
  AccountDocument.belongsTo(MaintenanceRecord, { foreignKey: "maintenance_record_id" });
  Expense.hasOne(AccountDocument, { foreignKey: "expense_id", as: "accountDocument" });
  AccountDocument.belongsTo(Expense, { foreignKey: "expense_id" });

  FuelTicket.belongsTo(Supplier, { foreignKey: "supplier_id" });
  MaintenanceRecord.belongsTo(Supplier, { foreignKey: "supplier_id" });
  Expense.belongsTo(Supplier, { foreignKey: "supplier_id" });

  AccountDocument.hasMany(AccountDocumentPayment, { foreignKey: "document_id", as: "payments" });
  AccountDocumentPayment.belongsTo(AccountDocument, { foreignKey: "document_id" });

  Tenant.hasMany(AccountClassVariable, { foreignKey: "tenant_id" });
  AccountClassVariable.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(AccountClassValue, { foreignKey: "tenant_id" });
  AccountClassValue.belongsTo(Tenant, { foreignKey: "tenant_id" });
  AccountClassVariable.hasMany(AccountClassValue, { foreignKey: "variable_id", as: "valores" });
  AccountClassValue.belongsTo(AccountClassVariable, { foreignKey: "variable_id" });
  AccountDocument.hasMany(AccountDocumentClassification, {
    foreignKey: "account_document_id",
    as: "clasificaciones",
  });
  AccountDocumentClassification.belongsTo(AccountDocument, { foreignKey: "account_document_id" });
  AccountDocumentClassification.belongsTo(AccountClassVariable, {
    foreignKey: "variable_id",
    as: "variable",
  });
  AccountDocumentClassification.belongsTo(AccountClassValue, {
    foreignKey: "value_id",
    as: "valor",
  });
  Tenant.hasMany(AccountDocumentClassification, { foreignKey: "tenant_id" });
  AccountDocumentClassification.belongsTo(Tenant, { foreignKey: "tenant_id" });
  Tenant.hasMany(AccountDocumentPayment, { foreignKey: "tenant_id" });
  AccountDocumentPayment.belongsTo(Tenant, { foreignKey: "tenant_id" });

  CfdiPago.hasMany(CfdiPagoDocumento, { foreignKey: "cfdi_pago_id", as: "lineas" });
  CfdiPagoDocumento.belongsTo(CfdiPago, { foreignKey: "cfdi_pago_id" });
  CfdiPagoDocumento.belongsTo(AccountDocument, { foreignKey: "account_document_id" });
  AccountDocumentPayment.belongsTo(CfdiPago, { foreignKey: "cfdi_pago_id" });
}

export {
  sequelize,
  Tenant,
  Permission,
  Role,
  RolePermission,
  User,
  Truck,
  Driver,
  Client,
  ClientUbicacion,
  Route,
  RouteStop,
  TripStop,
  Trip,
  FuelLoad,
  FuelTicket,
  FuelSupplierInvoice,
  FuelSupplierInvoiceTicket,
  Expense,
  Settlement,
  DocumentType,
  Document,
  PushSubscription,
  Notification,
  TripUbicacion,
  TripMercancia,
  CartaPorte,
  DriverAdvance,
  DriverDiscount,
  DriverCompensation,
  DriverExtraViatico,
  DriverAccount,
  DriverAccountItem,
  DriverAccountMovement,
  MaintenanceSchedule,
  MaintenanceRecord,
  TruckOdometerReset,
  MaintenanceCategory,
  TripStatus,
  TripStatusAssignment,
  FuelProrationAssignment,
  SatClaveProducto,
  SatMunicipio,
  SatLocalidad,
  SatColonia,
  Supplier,
  AccountDocument,
  AccountDocumentPayment,
  AccountClassVariable,
  AccountClassValue,
  AccountDocumentClassification,
  CfdiPago,
  CfdiPagoDocumento,
};

initModels();
