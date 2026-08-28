# Tyre Transaction Intelligence - Implementation Plan

This plan addresses the READ-ONLY transaction explorer module for TLCM Pro, based strictly on the database architecture discovered in Phase 1 and 2.

## A. READ-ONLY DATABASE ACCESS
1. **Database Level**: We will connect to the database using a **READ-ONLY DATABASE USER** configured in PostgreSQL to guarantee zero possibility of writes, regardless of application code.
2. **Application Level**: We will instantiate a Prisma Client Extension (`prisma.$extends`) that structurally overrides all write methods (`create`, `update`, `delete`, `executeRaw`, etc.) to throw errors at runtime.
3. The API layer for this module will only expose `GET` endpoints.

## B. VEHICLE LIST
1. **Endpoint**: `GET /api/transaction-intelligence/vehicles`
2. **Implementation**: Query the `Vehicle` table using Prisma.
3. **Fields**: Fetch `id`, `vehicleNumber`, and related `VehicleType.name`.

## C. VEHICLE TRANSACTION TIMELINE
1. **Endpoint**: `GET /api/transaction-intelligence/vehicles/:vehicleId/timeline`
2. **Implementation**: Query the `TyreEvent` table where the linked `Tyre` has historically been associated with this `vehicleId`. Alternatively, derive events by querying `Installation`, `Removal`, and `Rotation` tables for this vehicle. 
3. Given `TyreEvent` lacks a direct `vehicleId`, we will build a composite timeline by querying:
   - `Installation` records for the vehicle.
   - `Removal` records linked to those installations.
   - `RotationItem` records matching the `vehicleId`.
4. We will merge these records and sort chronologically by their respective timestamp fields (`installedAt`, `date`, `rotationDate`).

## D. TRANSACTION NORMALIZATION
We will define an application-level read model (interface) to normalize transactions:
```typescript
interface NormalizedTransactionEvent {
  id: string; // The UUID of the source Installation/Removal/Rotation
  timestamp: string; // ISO date
  transactionType: 'INSTALLATION' | 'REMOVAL' | 'ROTATION';
  vehicle: { id: string; number: string };
  tyre: { id: string; serialNo: string };
  sourceRecord: any; // Raw DB record
  fromPosition?: { id: string; name: string };
  toPosition?: { id: string; name: string };
  odometer?: number;
  metadata?: any;
}
```
This requires no new database tables.

## E. TRANSACTION VISUALIZATION
The frontend will map `transactionType` to visual colors/styles:
- `INSTALLATION` → Green/Blue
- `ROTATION` → Orange
- `REMOVAL` → Red

## F. CLICK TRANSACTION → SHOW DETAILS
1. **Endpoint**: `GET /api/transaction-intelligence/transactions/:transactionId?type=xxx`
2. Based on the selected transaction, fetch full details (e.g., from `Rotation` with all `RotationItem`s).
3. We will resolve positions from `RotationItem.position` to `VehiclePositionTemplate.positionName` using the `VehicleType` of the vehicle.
4. Calculate "time since previous event" and "KM since previous event" by finding the immediately preceding `NormalizedTransactionEvent` for that specific `tyreId` in memory. If not available, we return `"Not available"`.

## G. VEHICLE LAYOUT / POSITION HIGHLIGHTING
1. Provide the exact UUIDs for positions in the API payload (`VehiclePositionTemplate.id`).
2. The frontend will accept these position UUIDs and highlight the corresponding spots on the existing vehicle layout component.
3. For rotations, both the FROM position and TO position UUIDs will be highlighted and linked visually.

## H. TIMELINE + VEHICLE LAYOUT SYNCHRONIZATION
The frontend state management (React/Vue) will hold the `NormalizedTransactionEvent[]`. Clicking an event will set it as the `activeEvent`, passing its position UUIDs and transaction type to the vehicle layout component for conditional rendering.

## I. FUTURE ALERT ENGINE FOUNDATION
By standardizing the `NormalizedTransactionEvent` stream, future pattern analysis services will simply consume this chronological stream per tyre or per vehicle, allowing them to measure time deltas, KM deltas, and frequency of specific event types.

## Verification Plan
### Automated Tests
- Unit tests verifying the merging and sorting logic of `Installation`, `Removal`, and `Rotation` tables into `NormalizedTransactionEvent`.
- Tests to assert NO write methods are exposed in the Prisma wrapper.
- Tests to ensure missing Odometer data correctly falls back to `"Not available"`.

### Manual Verification
- Run the UI, select a vehicle, verify the timeline matches the raw database tables.
- Click a timeline event and verify the vehicle layout highlights the correct position UUIDs.


---

## Final Data-Level Validation

### 1. Prisma Schema Audit
- **TyreEvent**: PK `id`. FK: `tyreId` (Tyre). Fields: `eventType`, `date`, `referenceId` (String), `description`. Nullable: `referenceId`, `description`. No direct references to vehicle or position.
- **Installation**: PK `id`. FKs: `tyreId` (Tyre), `vehicleId` (Vehicle), `positionTemplateId` (VehiclePositionTemplate). Fields: `installedOdometer`, `removedOdometer` (nullable), `distance` (nullable), `installedAt`, `removedAt` (nullable), `isActive` (Boolean).
- **Rotation**: PK `id`. Fields: `rotationDate`, `rotationCost`, `rotationType`, `odometer`, `reason` (nullable).
- **RotationItem**: PK `id`. FK: `rotationId` (Rotation), `tyreId` (Tyre). Fields: `role` (FROM or TO), `position` (String), `vehicleId` (String, nullable).
- **Removal**: PK `id`. FK: `tyreId` (Tyre), `installationId` (Installation). Fields: `removalReason`, `odometer`, `date`, `notes` (nullable).
- **VehiclePositionTemplate**: PK `id`. FK: `vehicleTypeId` (VehicleType). Fields: `positionName` (String), `axleNumber` (nullable), `isStepney`. Unique constraint on `[vehicleTypeId, positionName]`.

### 2. TyreEvent as the Historical Source
- **Installation**: `installation.command.ts` explicitly creates `TyreEvent` with `eventType: 'INSTALLATION'`, `referenceId: installation.id`. The event timestamp relies on the database default (`now()`), but the underlying `Installation` record's timestamp can be accurately referenced.
- **Removal**: `removal.command.ts` creates `TyreEvent` with `eventType: 'REMOVAL'`, `referenceId: removal.id`, and uses the explicit `removedDate` matching the `Removal` record.
- **Rotation**: `rotation.command.ts` creates `TyreEvent` with `eventType: 'ROTATION'`, `referenceId: rotation.id`, and uses explicit `rotationDate`.
- **Verdict**: `TyreEvent` is a reliable master index. The `referenceId` correctly points to the source transaction ID.

### 3. Rotation Lifecycle Details
1. **Old Installation**: Finds active installation for the tyre. Updates `isActive: false`, `removedAt: rotationDate`, `removedOdometer: odometer`.
2. **Rotation & Items**: Creates `Rotation`. Creates `RotationItem` (role: FROM, position: old string, vehicleId: old). Creates `RotationItem` (role: TO, position: new string, vehicleId: new).
3. **New Installation**: Creates entirely new `Installation` record with `tyreId`, new `vehicleId`, new `positionTemplateId`, `installedAt: rotationDate`, and `isActive: true`.
- **Verdict**: The new installation is tied to the rotation via exact timestamps and tyre ID, but the most direct link to reconstruct the timeline is reading the `RotationItem` (TO).

### 4. Inter-Vehicle Rotation
- `RotationItem` stores `vehicleId`. `rotation.command.ts` maps `FROM` to `activeInst.vehicleId` and `TO` to the new `item.vehicleId`.
- **Verdict**: The schema natively supports and perfectly preserves inter-vehicle movement without losing historical ownership, as both vehicles are recorded directly in the rotation items.

### 5. RotationItem Position Field
- `RotationItem.position` is a string (e.g., `"MAIN.R.INNER"`).
- It maps to `VehiclePositionTemplate.positionName`. 
- By querying `VehiclePositionTemplate` matching `vehicleTypeId` (via the vehicle ID on the RotationItem) AND `positionName`, we are guaranteed a unique UUID because the schema defines `@@unique([vehicleTypeId, positionName])`.
- If zero records return (e.g., template was deleted without cascade), the API must safely degrade and report "Position Not Found" rather than arbitrarily guessing.

### 6. Historical Layout Feasibility
- The existing layout component expects active UUIDs. To support historical viewing, the UI must accept an explicit array of `affectedPositions: [{ id: UUID, role: FROM/TO }]` and bypass its active-installation dependency.
- **Verdict**: Feasible with minor frontend prop modifications to accept specific position UUIDs to highlight.

### 7. Concrete Example Timeline Reconstruction
Tyre: T123
1. **01 Aug - INSTALL T123 -> FRONT LEFT (Vehicle A)**
   - Event: `TyreEvent` (type: INSTALLATION, refId: Inst1) -> joins `Installation` (Inst1) -> yields Vehicle A, Position FL, Odometer.
2. **05 Aug - ROTATION FRONT LEFT -> REAR RIGHT (Vehicle A)**
   - Event: `TyreEvent` (type: ROTATION, refId: Rot1) -> joins `Rotation` (Rot1) -> joins `RotationItem` (FROM: FL, Vehicle A; TO: RR, Vehicle A).
3. **10 Aug - REMOVAL T123 <- REAR RIGHT (Vehicle A)**
   - Event: `TyreEvent` (type: REMOVAL, refId: Rem1) -> joins `Removal` (Rem1) -> joins `Installation` (Inst2) -> yields Vehicle A, Position RR.
4. **15 Aug - INSTALL T123 -> FRONT LEFT (Vehicle B)**
   - Event: `TyreEvent` (type: INSTALLATION, refId: Inst3) -> joins `Installation` (Inst3) -> yields Vehicle B, Position FL.
- **Verdict**: 100% reconstructable from the read model.

### 8. Normalized Event Model
The `NormalizedTransactionEvent` covers all necessary metadata (id, eventType, timestamp, tyre ID/serial, from/to vehicle, from/to position, odometer, source reference). It is perfectly structured for pattern analysis without needing database schema changes.

### 9. Read-Only Prisma Validation
- An application-level Prisma wrapper (`prisma.$extends`) provides runtime safety by blocking `create`, `update`, `delete`, and `executeRaw`. However, a developer could manually import the raw `PrismaClient` and bypass it.
- **Stronger Architecture**: We mandate the use of a specifically provisioned **READ-ONLY DATABASE USER** configured in PostgreSQL for this module's database connection. Application-level guards will still be implemented as a secondary defense mechanism.

### PLAN STATUS:
**READY FOR IMPLEMENTATION**
