import { BaseCommand } from '../shared/base.command';
import { TyreRepository } from '../repositories/tyre.repository';
import { VehicleRepository } from '../repositories/vehicle.repository';
import { InstallationRepository } from '../repositories/installation.repository';
import { VehiclePositionTemplateRepository } from '../repositories/vehiclePositionTemplate.repository';
import { TyreEventRepository } from '../repositories/tyreEvent.repository';
import { VehicleOdometerLogRepository } from '../repositories/vehicleOdometerLog.repository';
import { InstallTyreDto, InstallationResponseDto } from '../../../shared/dto/installation.dto';
import { InstallationMapper } from '../shared/installation.mapper';
import { ValidationError } from '../errors';
import { CreateAuditLogParams } from '../audit';
import { Prisma } from '@prisma/client';

export class CreateInstallationCommand extends BaseCommand<InstallTyreDto, InstallationResponseDto> {
  constructor(
    private tyreRepo: TyreRepository,
    private vehicleRepo: VehicleRepository,
    private installationRepo: InstallationRepository,
    private positionRepo: VehiclePositionTemplateRepository,
    private tyreEventRepo: TyreEventRepository,
    private odometerLogRepo: VehicleOdometerLogRepository
  ) {
    super();
  }

  protected async executeBusinessLogic(
    dto: InstallTyreDto,
    tx: Prisma.TransactionClient
  ): Promise<{ response: InstallationResponseDto; audit?: CreateAuditLogParams }> {
    // 1. Validate Tyre
    const tyre = await this.tyreRepo.getTyreById(dto.tyreId, tx);
    if (!tyre) {
      throw new ValidationError(`Tyre not found with id: ${dto.tyreId}`);
    }
    if (dto.context === 'PUNCTURE_REFIT') {
      if (tyre.operationalStatus !== 'WAREHOUSE' || tyre.lifecycleState !== 'INACTIVE') {
        throw new ValidationError(`Puncture refit requires tyre to be in WAREHOUSE and INACTIVE. Current state: ${tyre.operationalStatus} / ${tyre.lifecycleState}`);
      }
    } else {
      if (tyre.operationalStatus !== 'WAREHOUSE' || tyre.lifecycleState !== 'ACTIVE') {
        throw new ValidationError(`Tyre must be in WAREHOUSE and ACTIVE. Current state: ${tyre.operationalStatus} / ${tyre.lifecycleState}`);
      }
    }

    // 2. Validate Vehicle
    const vehicle = await this.vehicleRepo.findById(dto.vehicleId, tx);
    if (!vehicle) {
      throw new ValidationError(`Vehicle not found with id: ${dto.vehicleId}`);
    }

    // 3. Validate Position Template
    const position = await this.positionRepo.findById(dto.positionTemplateId, tx);
    if (!position) {
      throw new ValidationError(`Position template not found with id: ${dto.positionTemplateId}`);
    }

    // 4. Check if position is occupied
    const existingInstallation = await this.installationRepo.findActiveByVehicleAndPosition(dto.vehicleId, dto.positionTemplateId, tx);
    if (existingInstallation) {
      throw new ValidationError(`Position is already occupied by installation id: ${existingInstallation.id}`);
    }

    // 5. Update Tyre Status
    await this.tyreRepo.update(dto.tyreId, {
      operationalStatus: 'INSTALLED',
      lifecycleState: 'ACTIVE',
    }, tx);

    // 6. Create Installation
    const tyreFittingCost = dto.tyreFittingCost || 0;
    const wheelFittingCost = dto.wheelFittingCost || 0;
    const jackCost = dto.jackCost || 0;
    const otherCost = dto.otherCost || 0;
    const discountAmount = dto.discountAmount || 0;
    const calculatedTotal = Math.max(0, (tyreFittingCost + wheelFittingCost + jackCost + otherCost) - discountAmount);

    const installation = await this.installationRepo.create({
      installedOdometer: dto.installedOdometer,
      tyreFittingCost,
      wheelFittingCost,
      jackCost,
      otherCost,
      discountAmount,
      installationCost: calculatedTotal,
      tyre: { connect: { id: dto.tyreId } },
      vehicle: { connect: { id: dto.vehicleId } },
      position: { connect: { id: dto.positionTemplateId } },
      isActive: true
    }, tx);

    // 7. Record Installed Odometer
    await this.odometerLogRepo.create({
      odometer: dto.installedOdometer,
      source: 'INSTALLATION',
      vehicle: { connect: { id: dto.vehicleId } }
    }, tx);

    // 8. Create Tyre Event
    await this.tyreEventRepo.create({
      eventType: 'INSTALLATION',
      referenceId: installation.id,
      description: `Installed on vehicle ${vehicle.vehicleNumber} at position ${position.positionName}`,
      tyre: { connect: { id: dto.tyreId } }
    }, tx);

    return { 
      response: InstallationMapper.toResponseDto(installation),
      audit: {
        module: 'LIFECYCLE',
        entityName: 'Installation',
        entityId: installation.id,
        action: 'CREATE',
        newData: installation,
        performedBy: 'SYSTEM'
      }
    };
  }
}
