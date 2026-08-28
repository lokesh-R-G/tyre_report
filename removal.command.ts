import { Prisma } from '@prisma/client';
import { BaseCommand } from '../shared/base.command';
import { RemoveTyreDto, RemovalResponseDto } from '../../../shared/dto/removal.dto';
import { RemovalRepository } from '../repositories/removal.repository';
import { TyreRepository } from '../repositories/tyre.repository';
import { InstallationRepository } from '../repositories/installation.repository';
import { TyreEventRepository } from '../repositories/tyreEvent.repository';
import { VehicleOdometerLogRepository } from '../repositories/vehicleOdometerLog.repository';
import { RemovalMapper } from '../shared/removal.mapper';
import { ValidationError } from '../errors';

export class CreateRemovalCommand extends BaseCommand<RemoveTyreDto, RemovalResponseDto> {
  constructor(
    private removalRepo: RemovalRepository,
    private tyreRepo: TyreRepository,
    private installationRepo: InstallationRepository,
    private tyreEventRepo: TyreEventRepository,
    private odometerLogRepo: VehicleOdometerLogRepository
  ) {
    super();
  }

  protected async executeBusinessLogic(dto: RemoveTyreDto, tx: Prisma.TransactionClient): Promise<{ response: RemovalResponseDto, audit?: any }> {
    // 1. Validate the active installation
    const install = await this.installationRepo.findById(dto.installationId, tx);

    if (!install) {
      throw new ValidationError('Installation not found');
    }

    if (!install.isActive) {
      throw new ValidationError('Installation is already inactive. Duplicate removals are impossible.');
    }

    if (install.tyreId !== dto.tyreId) {
      throw new ValidationError('Tyre ID does not match the installation');
    }

    if (dto.odometer < install.installedOdometer) {
      throw new ValidationError(`Removal odometer ${dto.odometer} is less than installed odometer ${install.installedOdometer}`);
    }

    // 2. Calculate distance
    const distanceCovered = dto.odometer - install.installedOdometer;

    // 3. Update Installation
    const removedDate = new Date(dto.removalDate);
    await this.installationRepo.update(install.id, {
      isActive: false,
      removedAt: removedDate,
      removedOdometer: dto.odometer,
      distance: distanceCovered
    }, tx);

    // 4. Update Tyre Status
    await this.tyreRepo.update(install.tyreId, {
      operationalStatus: 'WAREHOUSE',
      lifecycleState: 'INACTIVE',
      totalDistance: (install.tyre.totalDistance || 0) + distanceCovered
    }, tx);

    // 5. Create Removal record
    const removal = await this.removalRepo.createRemoval({
      removalReason: dto.removalReason,
      odometer: dto.odometer,
      cost: dto.cost,
      condition: dto.condition as any,
      date: removedDate,
      notes: dto.notes,
      installation: {
        connect: { id: install.id }
      },
      tyreId: install.tyreId
    }, tx);

    // 6. Create TyreEvent
    await this.tyreEventRepo.create({
      tyreId: install.tyreId,
      eventType: 'REMOVAL',
      date: removedDate,
      referenceId: removal.id,
      description: dto.notes || `Removed at ${dto.odometer} km. Reason: ${dto.removalReason}`
    }, tx);

    // 7. Create VehicleOdometerLog
    await this.odometerLogRepo.create({
      vehicleId: install.vehicleId,
      odometer: dto.odometer,
      source: 'REMOVAL',
      date: removedDate
    }, tx);

    return { 
      response: RemovalMapper.toResponseDto(removal),
      audit: {
        module: 'REMOVAL',
        entityName: 'Removal',
        entityId: removal.id,
        action: 'CREATE',
        newData: { tyreId: install.tyreId, installationId: install.id, reason: dto.removalReason, condition: dto.condition } as any
      }
    };
  }
}
