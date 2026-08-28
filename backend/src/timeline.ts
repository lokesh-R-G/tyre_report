import { prisma } from './db/prisma';
import { NormalizedTransactionEvent } from './types';
import express from 'express';

const router = express.Router();

export async function reconstructTimeline(vehicleId: string): Promise<NormalizedTransactionEvent[]> {
  // We need to fetch: Installations, Removals (via Installations), and RotationItems (TO/FROM)
  
  // 1. Installations on this vehicle
  const installations = await prisma.installation.findMany({
    where: { vehicleId },
    include: {
      tyre: true,
      vehicle: true,
      position: true,
      removals: true
    }
  });

  // 2. Rotations affecting this vehicle
  const rotationItems = await prisma.rotationItem.findMany({
    where: { vehicleId },
    include: {
      rotation: {
        include: {
          items: true // Fetch sibling items
        }
      },
      tyre: true
    }
  });
  
  // Pre-fetch vehicle details for rotation vehicles mapping
  const vehicleIds = new Set<string>();
  rotationItems.forEach(ri => {
    ri.rotation.items.forEach(i => {
      if (i.vehicleId) vehicleIds.add(i.vehicleId);
    });
  });
  const vehiclesMap = new Map<string, any>();
  if (vehicleIds.size > 0) {
    const vehicles = await prisma.vehicle.findMany({
      where: { id: { in: Array.from(vehicleIds) } },
      include: { vehicleType: true }
    });
    vehicles.forEach(v => vehiclesMap.set(v.id, v));
  }
  
  const events: NormalizedTransactionEvent[] = [];

  // Map Installations
  installations.forEach(inst => {
    // 1. INSTALLATION EVENT
    // Note: To perfectly match TyreEvent timestamps, we could query TyreEvent.
    // However, Installation.installedAt is accurate.
    events.push({
      eventKey: `INSTALLATION_${inst.id}`,
      id: inst.id,
      timestamp: inst.installedAt.toISOString(),
      transactionType: 'INSTALLATION',
      vehicle: { id: inst.vehicle.id, vehicleNumber: inst.vehicle.vehicleNumber },
      tyre: { id: inst.tyre.id, serialNo: inst.tyre.serialNo },
      toPosition: { id: inst.positionTemplateId, positionName: inst.position.positionName },
      installationId: inst.id,
      odometer: inst.installedOdometer,
    });

    // 2. REMOVAL EVENT (if it has one)
    inst.removals.forEach(rem => {
      events.push({
        eventKey: `REMOVAL_${rem.id}`,
        id: rem.id,
        timestamp: rem.date.toISOString(),
        transactionType: 'REMOVAL',
        vehicle: { id: inst.vehicle.id, vehicleNumber: inst.vehicle.vehicleNumber },
        tyre: { id: inst.tyre.id, serialNo: inst.tyre.serialNo },
        fromPosition: { id: inst.positionTemplateId, positionName: inst.position.positionName },
        removalId: rem.id,
        installationId: inst.id,
        odometer: rem.odometer,
        metadata: { removalReason: rem.removalReason, notes: rem.notes }
      });
    });
  });

  // Map Rotations
  // Since a rotation creates two items (FROM and TO), we process by rotation ID + tyre ID to avoid duplicates
  const processedRotations = new Set<string>();
  
  // Also we need to resolve position UUIDs for Rotation Items based on vehicle type and position string
  const positionTemplates = await prisma.vehiclePositionTemplate.findMany();
  const getPositionTemplateId = (vTypeId: string, posName: string) => {
    const t = positionTemplates.find(pt => pt.vehicleTypeId === vTypeId && pt.positionName === posName);
    return t ? t.id : 'unknown';
  };

  rotationItems.forEach(ri => {
    const uniqueKey = `${ri.rotationId}_${ri.tyreId}`;
    if (processedRotations.has(uniqueKey)) return;
    processedRotations.add(uniqueKey);

    const relatedItems = ri.rotation.items.filter(i => i.tyreId === ri.tyreId);
    const fromItem = relatedItems.find(i => i.role === 'FROM');
    const toItem = relatedItems.find(i => i.role === 'TO');

    const fromVeh = fromItem?.vehicleId ? vehiclesMap.get(fromItem.vehicleId) : null;
    const toVeh = toItem?.vehicleId ? vehiclesMap.get(toItem.vehicleId) : null;

    // Use current context vehicle as the primary vehicle for the event representation
    const primaryVeh = fromVeh || toVeh;
    
    if (primaryVeh) {
      events.push({
        eventKey: `ROTATION_${ri.rotationId}_${ri.tyre.id}`,
        id: ri.rotationId,
        timestamp: ri.rotation.rotationDate.toISOString(),
        transactionType: 'ROTATION',
        vehicle: { id: primaryVeh.id, vehicleNumber: primaryVeh.vehicleNumber },
        tyre: { id: ri.tyre.id, serialNo: ri.tyre.serialNo },
        fromVehicle: fromVeh ? { id: fromVeh.id, vehicleNumber: fromVeh.vehicleNumber } : undefined,
        toVehicle: toVeh ? { id: toVeh.id, vehicleNumber: toVeh.vehicleNumber } : undefined,
        fromPosition: fromItem ? { id: getPositionTemplateId(fromVeh?.vehicleTypeId, fromItem.position), positionName: fromItem.position } : undefined,
        toPosition: toItem ? { id: getPositionTemplateId(toVeh?.vehicleTypeId, toItem.position), positionName: toItem.position } : undefined,
        rotationId: ri.rotationId,
        odometer: ri.rotation.odometer
      });
    }
  });

  // Sort events chronologically
  events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  // Calculate Deltas for the same tyre
  const tyreLastEventMap = new Map<string, NormalizedTransactionEvent>();

  events.forEach(event => {
    const prevEvent = tyreLastEventMap.get(event.tyre.id);
    
    if (prevEvent) {
      const msDiff = new Date(event.timestamp).getTime() - new Date(prevEvent.timestamp).getTime();
      const daysDiff = Math.floor(msDiff / (1000 * 60 * 60 * 24));
      event.timeSincePreviousEvent = `${daysDiff} days`;

      if (event.odometer != null && prevEvent.odometer != null) {
        event.kmSincePreviousEvent = event.odometer - prevEvent.odometer;
      } else {
        event.kmSincePreviousEvent = null;
      }
    } else {
      event.timeSincePreviousEvent = null;
      event.kmSincePreviousEvent = null;
    }

    tyreLastEventMap.set(event.tyre.id, event);
  });

  return events;
}

router.get('/:vehicleId/timeline', async (req, res) => {
  try {
    const events = await reconstructTimeline(req.params.vehicleId);
    res.json(events);
  } catch (error) {
    console.error('Error fetching timeline:', error);
    res.status(500).json({ error: 'Failed to fetch timeline' });
  }
});

export default router;
