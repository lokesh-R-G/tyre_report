import { BaseCommand } from '../shared/base.command';
import { TyreRepository } from '../repositories/tyre.repository';
import { VehicleRepository } from '../repositories/vehicle.repository';
import { InstallationRepository } from '../repositories/installation.repository';
import { VehiclePositionTemplateRepository } from '../repositories/vehiclePositionTemplate.repository';
import { TyreEventRepository } from '../repositories/tyreEvent.repository';
import { VehicleOdometerLogRepository } from '../repositories/vehicleOdometerLog.repository';
import { RotationRepository } from '../repositories/rotation.repository';
import { RotateTyresDto, RotationResponseDto } from '../../../shared/dto/rotation.dto';
import { BusinessRuleError, ValidationError } from '../errors';
import { CreateAuditLogParams } from '../audit';
import { Prisma } from '@prisma/client';

export class CreateRotationCommand extends BaseCommand<RotateTyresDto, RotationResponseDto> {
  constructor(
    private tyreRepo: TyreRepository,
    private vehicleRepo: VehicleRepository,
    private installationRepo: InstallationRepository,
    private positionRepo: VehiclePositionTemplateRepository,
    private tyreEventRepo: TyreEventRepository,
    private odometerLogRepo: VehicleOdometerLogRepository,
    private rotationRepo: RotationRepository
  ) {
    super();
  }

  protected async executeBusinessLogic(
    dto: RotateTyresDto,
    tx: Prisma.TransactionClient
  ): Promise<{ response: RotationResponseDto; audit?: CreateAuditLogParams }> {
    // 2. Validate duplicate tyres
    const tyreIds = dto.items.map(i => i.tyreId);
    if (new Set(tyreIds).size !== tyreIds.length) {
      throw new BusinessRuleError("Duplicate tyre in rotation.");
    }

    // 3. Validate duplicate destination positions
    const destinationKeys = dto.items.map(i => `${i.vehicleId}_${i.positionTemplateId}`);
    if (new Set(destinationKeys).size !== destinationKeys.length) {
      throw new BusinessRuleError("Duplicate destination position in rotation.");
    }

    // 4. Load active installations
    const activeInstallations = [];
    for (const item of dto.items) {
      const activeInst = await this.installationRepo.findActiveByTyre(item.tyreId, tx);
      if (!activeInst) {
        throw new BusinessRuleError(`Tyre ${item.tyreId} is not currently installed.`);
      }
      if (activeInst.installedOdometer > dto.odometer) {
        throw new BusinessRuleError(`Rotation odometer (${dto.odometer}) cannot be less than installation odometer (${activeInst.installedOdometer}) for tyre ${item.tyreId}.`);
      }
      activeInstallations.push({ item, activeInst });
    }

    // 5. Validate destinations
    const newInstallationsMap = new Map<string, any>();
    for (const { item, activeInst } of activeInstallations) {
      if (!item.vehicleId) {
         throw new ValidationError(`Missing target vehicleId for tyre ${item.tyreId}`);
      }
      const vehicle = await this.vehicleRepo.findById(item.vehicleId, tx);
      if (!vehicle) {
        throw new BusinessRuleError(`Vehicle not found: ${item.vehicleId}`);
      }

      const template = await this.positionRepo.findById(item.positionTemplateId, tx);
      if (!template) {
        throw new BusinessRuleError(`Position template not found with id: ${item.positionTemplateId}`);
      }
      if (template.vehicleTypeId !== vehicle.vehicleTypeId) {
        throw new BusinessRuleError(`Position template ${template.positionName} does not belong to vehicle type of vehicle ${vehicle.vehicleNumber}`);
      }

      // Check occupancy
      const occupied = await this.installationRepo.findActiveByVehicleAndPosition(vehicle.id, template.id, tx);
      if (occupied) {
        // Is it occupied by one of the tyres participating in this rotation?
        const isParticipating = dto.items.some(i => i.tyreId === occupied.tyreId);
        if (!isParticipating) {
           throw new BusinessRuleError(`Destination position ${template.positionName} on vehicle ${vehicle.vehicleNumber} is already occupied by a tyre not involved in this rotation.`);
        }
      }

      newInstallationsMap.set(item.tyreId, { vehicle, template });
    }

    // 6. Close ALL installations
    for (const { activeInst } of activeInstallations) {
      const distance = dto.odometer - activeInst.installedOdometer;
      await this.installationRepo.update(activeInst.id, {
        isActive: false,
        removedAt: new Date(dto.rotationDate),
        removedOdometer: dto.odometer,
        distance
      }, tx);
    }

    // 7. Create Rotation
    const rotation = await this.rotationRepo.createRotation({
      rotationDate: new Date(dto.rotationDate),
      rotationCost: dto.rotationCost,
      rotationType: dto.rotationType,
      odometer: dto.odometer,
      reason: dto.reason
    }, tx);

    // 8. Create RotationItems
    const rotationItemsData: Prisma.RotationItemCreateManyInput[] = [];
    for (const { item, activeInst } of activeInstallations) {
      // FROM item
      rotationItemsData.push({
        rotationId: rotation.id,
        tyreId: item.tyreId,
        role: 'FROM',
        position: (activeInst as any).position?.positionName || activeInst.positionTemplateId,
        vehicleId: activeInst.vehicleId
      });
      // TO item
      const dest = newInstallationsMap.get(item.tyreId);
      rotationItemsData.push({
        rotationId: rotation.id,
        tyreId: item.tyreId,
        role: 'TO',
        position: dest.template.positionName,
        vehicleId: item.vehicleId
      });
    }
    await this.rotationRepo.createRotationItems(rotationItemsData, tx);

    // 9. Create ALL new Installations
    for (const { item } of activeInstallations) {
      const dest = newInstallationsMap.get(item.tyreId);
      await this.installationRepo.create({
        tyreId: item.tyreId,
        vehicleId: item.vehicleId!,
        positionTemplateId: dest.template.id,
        installedOdometer: dto.odometer,
        isActive: true,
        installedAt: new Date(dto.rotationDate)
      }, tx);
    }

    // 10. Update Tyres
    for (const tyreId of tyreIds) {
      await this.tyreRepo.update(tyreId, {
        operationalStatus: 'INSTALLED',
        updatedAt: new Date()
      }, tx);
    }

    // 11. Create TyreEvents
    for (const tyreId of tyreIds) {
      await this.tyreEventRepo.create({
        tyreId,
        eventType: 'ROTATION',
        date: new Date(dto.rotationDate),
        referenceId: rotation.id,
        description: `Tyre rotated. Reason: ${dto.reason || 'N/A'}`
      }, tx);
    }

    // 12. Create VehicleOdometerLogs
    const uniqueVehicles = new Set(dto.items.map(i => i.vehicleId!));
    for (const vId of uniqueVehicles) {
      await this.odometerLogRepo.create({
        vehicleId: vId,
        odometer: dto.odometer,
        date: new Date(dto.rotationDate),
        source: 'ROTATION'
      }, tx);
    }

    // 13. Return DTO
    const response: RotationResponseDto = {
      rotationId: rotation.id,
      date: rotation.rotationDate.toISOString(),
      type: rotation.rotationType,
      cost: rotation.rotationCost,
      itemsCount: rotationItemsData.length
    };

    return {
      response,
      audit: {
        module: 'ROTATION',
        entityName: 'Rotation',
        entityId: rotation.id,
        action: 'CREATE',
        newData: JSON.stringify({ rotationDate: dto.rotationDate, type: dto.rotationType, tyres: tyreIds }) as any
      }
    };
  }
}
