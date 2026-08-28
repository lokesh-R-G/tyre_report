import { CreateRotationCommand } from '../commands/rotation.command';
import { tyreRepository } from '../repositories/tyre.repository';
import { vehicleRepository } from '../repositories/vehicle.repository';
import { installationRepository } from '../repositories/installation.repository';
import { vehiclePositionTemplateRepository } from '../repositories/vehiclePositionTemplate.repository';
import { tyreEventRepository } from '../repositories/tyreEvent.repository';
import { vehicleOdometerLogRepository } from '../repositories/vehicleOdometerLog.repository';
import { rotationRepository } from '../repositories/rotation.repository';
import { RotateTyresDto } from '../../../shared/dto/rotation.dto';

export class RotationService {
  private createCmd = new CreateRotationCommand(
    tyreRepository,
    vehicleRepository,
    installationRepository,
    vehiclePositionTemplateRepository,
    tyreEventRepository,
    vehicleOdometerLogRepository,
    rotationRepository
  );

  async createRotation(dto: RotateTyresDto) {
    return this.createCmd.execute(dto);
  }
}

export const rotationService = new RotationService();
