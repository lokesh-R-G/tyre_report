export interface NormalizedTransactionEvent {
  eventKey: string;
  id: string; // The UUID of the source Installation/Removal/Rotation
  timestamp: string; // ISO date
  transactionType: 'INSTALLATION' | 'REMOVAL' | 'ROTATION';
  vehicle: { id: string; vehicleNumber: string };
  tyre: { id: string; serialNo: string };
  fromVehicle?: { id: string; vehicleNumber: string };
  toVehicle?: { id: string; vehicleNumber: string };
  fromPosition?: { id: string; positionName: string };
  toPosition?: { id: string; positionName: string };
  installationId?: string;
  removalId?: string;
  rotationId?: string;
  odometer: number | null;
  metadata?: Record<string, any>;
  timeSincePreviousEvent?: string | null;
  kmSincePreviousEvent?: number | null;
}
