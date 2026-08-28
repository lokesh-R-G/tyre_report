import { NormalizedTransactionEvent } from './types';
import { prisma } from './db/prisma';
import { reconstructTimeline } from './timeline';

export interface HistoricalPositionState {
  positionTemplateId: string;
  positionName: string;
  tyreId: string | null;
  serialNo: string | null;
  status: 'OCCUPIED' | 'EMPTY' | 'UNKNOWN';
}

export interface HistoricalVehicleState {
  vehicleId: string;
  vehicleNumber: string;
  vehicleTypeId: string;
  timestamp: string;
  positions: HistoricalPositionState[];
}

export async function reconstructHistoricalState(
  vehicleId: string, 
  targetTransactionId: string
): Promise<HistoricalVehicleState> {
  // 1. Fetch full timeline for the vehicle
  const events = await reconstructTimeline(vehicleId);
  
  // 2. Fetch vehicle details and position templates
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    include: { vehicleType: true }
  });
  if (!vehicle) throw new Error('Vehicle not found');

  const templates = await prisma.vehiclePositionTemplate.findMany({
    where: { vehicleTypeId: vehicle.vehicleTypeId }
  });

  // 3. Initialize empty state
  const state = new Map<string, HistoricalPositionState>();
  templates.forEach(t => {
    state.set(t.id, {
      positionTemplateId: t.id,
      positionName: t.positionName,
      tyreId: null,
      serialNo: null,
      status: 'EMPTY'
    });
  });

  // 4. Group multi-tyre events by transaction ID to process atomically
  const transactionsMap = new Map<string, NormalizedTransactionEvent[]>();
  const transactionOrder: string[] = []; // maintain chronological order of IDs
  
  for (const ev of events) {
    if (!transactionsMap.has(ev.id)) {
      transactionsMap.set(ev.id, []);
      transactionOrder.push(ev.id);
    }
    transactionsMap.get(ev.id)!.push(ev);
  }

  // 5. Process chronologically until targetTransactionId is completed
  for (const txId of transactionOrder) {
    const txEvents = transactionsMap.get(txId)!;
    
    // ATOMIC PROCESSING FOR THIS TRANSACTION
    
    // Step A: Process all REMOVALS (including the FROM part of rotations)
    for (const ev of txEvents) {
      if (ev.transactionType === 'REMOVAL' && ev.fromPosition) {
        // Must check if this vehicle is the one getting removed from (important for inter-vehicle)
        if (ev.vehicle.id === vehicleId) {
          const pos = state.get(ev.fromPosition.id);
          if (pos) {
            pos.tyreId = null;
            pos.serialNo = null;
            pos.status = 'EMPTY';
          }
        }
      }
      
      if (ev.transactionType === 'ROTATION' && ev.fromPosition && ev.fromVehicle?.id === vehicleId) {
        const pos = state.get(ev.fromPosition.id);
        if (pos) {
          pos.tyreId = null;
          pos.serialNo = null;
          pos.status = 'EMPTY';
        }
      }
    }
    
    // Step B: Process all ADDITIONS (including the TO part of rotations)
    for (const ev of txEvents) {
      if (ev.transactionType === 'INSTALLATION' && ev.toPosition) {
        if (ev.vehicle.id === vehicleId) {
          const pos = state.get(ev.toPosition.id);
          if (pos) {
            pos.tyreId = ev.tyre.id;
            pos.serialNo = ev.tyre.serialNo;
            pos.status = 'OCCUPIED';
          }
        }
      }
      
      if (ev.transactionType === 'ROTATION' && ev.toPosition && ev.toVehicle?.id === vehicleId) {
        const pos = state.get(ev.toPosition.id);
        if (pos) {
          pos.tyreId = ev.tyre.id;
          pos.serialNo = ev.tyre.serialNo;
          pos.status = 'OCCUPIED';
        }
      }
    }

    // Stop processing if this was the target transaction
    if (txId === targetTransactionId) {
      break;
    }
  }

  // Create final snapshot
  const targetEventList = transactionsMap.get(targetTransactionId);
  let timestamp = new Date().toISOString();
  if (targetEventList && targetEventList.length > 0) {
    timestamp = targetEventList[0].timestamp;
  }

  return {
    vehicleId: vehicle.id,
    vehicleNumber: vehicle.vehicleNumber,
    vehicleTypeId: vehicle.vehicleTypeId,
    timestamp: timestamp,
    positions: Array.from(state.values())
  };
}
