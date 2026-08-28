# Database Audit Report - TLCM Pro

## 1. Database Architecture Overview
The TLCM Pro application uses a PostgreSQL database structured via Prisma. The database model tracks tyre lifecycle events, inventory management, vehicle assignments, and maintenance logs. The architecture relies on UUIDs for almost all primary and foreign keys.

The transaction/history model is not stored in a single unified log for some actions, but is rather a combination of specific transaction tables (`Installation`, `Removal`, `Rotation`, `Scrap`, `RetreadJob`) and a generic event log (`TyreEvent`).

## 2. Relevant Tables/Models
- **Vehicle**: Represents the physical vehicle (`id`, `vehicleNumber`, `vehicleTypeId`).
- **VehicleType**: Categories of vehicles (`id`, `name`).
- **VehiclePositionTemplate**: Predefined tyre positions on a vehicle type (`id`, `positionName`, `axleNumber`, `isStepney`).
- **Tyre**: The physical tyre inventory record (`id`, `serialNo`, `brandId`, `type`, `operationalStatus`, `lifecycleState`).
- **Installation**: A record linking a `Tyre` to a `Vehicle` and `VehiclePositionTemplate`.
- **Removal**: Records when a tyre is removed from an installation.
- **Rotation**: A grouped transaction for moving tyres between positions/vehicles.
- **RotationItem**: Individual tyre movements within a `Rotation`.
- **TyreEvent**: A chronological audit log of all tyre-related actions.
- **VehicleOdometerLog**: Tracks vehicle odometer readings.

## 3. Relationships & Foreign Keys
All major relationships use standard UUID strings.

### Vehicle → Position → Installation → Tyre
- `Vehicle` maps to `VehicleType` via `vehicleTypeId`.
- `VehicleType` maps to multiple `VehiclePositionTemplate`s.
- `Installation` connects four keys: `id` (itself), `tyreId` (Tyre), `vehicleId` (Vehicle), and `positionTemplateId` (VehiclePositionTemplate).

### Installation vs. History
- `Installation` holds both active and inactive states. 
- The field `isActive` (Boolean) determines if the tyre is currently installed.
- Historical installations are kept in the `Installation` table with `isActive = false` and `removedAt` populated.
- There are partial unique indexes on `[vehicleId, positionTemplateId]` and `[tyreId]` where `isActive = true`.

## 4. Transaction Structure
### Installation
- Stored as a new row in the `Installation` table.
- Timestamps: `installedAt`.
- Odometer: `installedOdometer`.

### Removal
- Stored as a new row in the `Removal` table, referencing `installationId`.
- Updates the original `Installation`: `isActive = false`, sets `removedAt` and `removedOdometer`.
- Timestamps: `date` (in `Removal`), `removedAt` (in `Installation`).
- Odometer: `odometer` (in `Removal`), `removedOdometer` (in `Installation`).

### Rotation
- Stored as a record in `Rotation` and multiple `RotationItem`s.
- `RotationItem` stores `role` (`FROM` or `TO`) and `position` (String, not a UUID relation to template).
- Inter-vehicle rotation is supported because `RotationItem` contains a nullable `vehicleId` field.
- Timestamps: `rotationDate`.
- Odometer: `odometer` (in `Rotation`).

### Event Audit Log
- The `TyreEvent` table tracks generic events like `PURCHASE`, `INSTALLATION`, `ROTATION`, `REMOVAL`.
- Fields: `eventType`, `date`, `referenceId` (links back to specific transaction IDs), `description`.
- The `AuditLog` table tracks system-level edits (module, action, oldData, newData).

## 5. Potential Data Integrity Issues & Missing Information
- **RotationItem Position Reference**: The `position` field in `RotationItem` is a `String`, not a foreign key to `VehiclePositionTemplate`. This means resolving the exact UUID of the historical position might require matching the string name or relying on the associated `Installation` records.
- **Odometer Sync**: Odometers are recorded across `Installation`, `Removal`, and `Rotation`. It must be verified whether these stay in sync with `VehicleOdometerLog`.
- **Complex Transaction Reconstruction**: To build a precise timeline, we must query `TyreEvent` and join across `Installation`, `Removal`, and `Rotation` using the `referenceId`.
- **Missing Direct "From/To" in Single Record**: A rotation from position A to position B requires joining two `RotationItem` records (one `FROM`, one `TO`) under the same `rotationId` and `tyreId`.

## 6. Existing Components for Reuse
- **APIs**: Existing controllers/services in `src/controllers` and `src/services` (e.g., `vehicle.service.ts`, `tyre.service.ts`, `installation.query.service.ts`) can be referenced to see how the frontend currently fetches vehicle data.
- **Frontend Vehicle Layout**: The project contains frontend assets (potentially in `C:\TLCM\tyre\frontend` or an equivalent frontend folder) that render vehicle layouts using `VehiclePositionTemplate`.

## 7. Assumptions
- We assume `TyreEvent.referenceId` accurately points to the primary key of the corresponding transaction (e.g., `Installation.id` or `Rotation.id`).
- We assume the `String` position in `RotationItem` corresponds to `VehiclePositionTemplate.positionName`.
- The current user has read-only access to the database or we can enforce read-only access at the Prisma/API level in our new module.
