import express from 'express';
import { prisma } from './db/prisma';
import { NormalizedTransactionEvent } from './types';

const router = express.Router();

router.get('/search', async (req, res) => {
  const query = req.query.q as string;
  if (!query) {
    return res.json([]);
  }
  
  try {
    const tyres = await prisma.tyre.findMany({
      where: {
        serialNo: { contains: query, mode: 'insensitive' }
      },
      take: 20
    });
    res.json(tyres);
  } catch (err) {
    console.error('Tyre search error', err);
    res.status(500).json({ error: 'Failed to search tyres' });
  }
});

router.get('/:tyreId/timeline', async (req, res) => {
  const tyreId = req.params.tyreId;
  
  try {
    const installations = await prisma.installation.findMany({
      where: { tyreId },
      include: {
        tyre: true,
        vehicle: true,
        position: true,
        removals: true
      }
    });

    const rotationItems = await prisma.rotationItem.findMany({
      where: { tyreId },
      include: {
        rotation: {
          include: { items: true }
        },
        tyre: true
      }
    });

    // Extract relevant vehicle IDs
    const vehicleIds = new Set<string>();
    installations.forEach(i => vehicleIds.add(i.vehicleId));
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

    const positionTemplates = await prisma.vehiclePositionTemplate.findMany();
    const getPositionTemplateId = (vTypeId: string, posName: string) => {
      const t = positionTemplates.find(pt => pt.vehicleTypeId === vTypeId && pt.positionName === posName);
      return t ? t.id : 'unknown';
    };

    const events: NormalizedTransactionEvent[] = [];

    installations.forEach(inst => {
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

    const processedRotations = new Set<string>();
    
    rotationItems.forEach(ri => {
      // Uniqueness is by rotation + tyre
      const uniqueKey = `${ri.rotationId}_${ri.tyreId}`;
      if (processedRotations.has(uniqueKey)) return;
      processedRotations.add(uniqueKey);

      const relatedItems = ri.rotation.items.filter(i => i.tyreId === ri.tyreId);
      const fromItem = relatedItems.find(i => i.role === 'FROM');
      const toItem = relatedItems.find(i => i.role === 'TO');

      const fromVeh = fromItem?.vehicleId ? vehiclesMap.get(fromItem.vehicleId) : null;
      const toVeh = toItem?.vehicleId ? vehiclesMap.get(toItem.vehicleId) : null;

      // Primary vehicle context can be from or to vehicle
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

    events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let prevEvent: NormalizedTransactionEvent | null = null;
    events.forEach(event => {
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
      prevEvent = event;
    });

    res.json(events);
  } catch (error) {
    console.error('Error fetching tyre timeline:', error);
    res.status(500).json({ error: 'Failed to fetch tyre timeline' });
  }
});

export default router;
