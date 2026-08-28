import express from 'express';
import { prisma } from './db/prisma';
import { reconstructHistoricalState } from './reconstruction';

const router = express.Router();

router.get('/:transactionId', async (req, res) => {
  const { transactionId } = req.params;
  const { type, vehicleId } = req.query;

  try {
    let historicalState = null;
    if (vehicleId && typeof vehicleId === 'string') {
      try {
        historicalState = await reconstructHistoricalState(vehicleId, transactionId);
      } catch (err) {
        console.error('Failed to reconstruct historical state:', err);
      }
    }
    if (type === 'INSTALLATION') {
      const installation = await prisma.installation.findUnique({
        where: { id: transactionId },
        include: {
          tyre: true,
          vehicle: {
            include: { vehicleType: true }
          },
          position: true
        }
      });
      if (!installation) {
        return res.status(404).json({ error: 'Installation not found' });
      }
      return res.json({
        type: 'INSTALLATION',
        data: installation,
        historicalState
      });
    }

    if (type === 'REMOVAL') {
      const removal = await prisma.removal.findUnique({
        where: { id: transactionId },
        include: {
          installation: {
            include: {
              tyre: true,
              vehicle: { include: { vehicleType: true } },
              position: true
            }
          }
        }
      });
      if (!removal) {
        return res.status(404).json({ error: 'Removal not found' });
      }
      return res.json({
        type: 'REMOVAL',
        data: {
          ...removal,
          tyre: removal.installation.tyre
        },
        historicalState
      });
    }

    if (type === 'ROTATION') {
      const rotation = await prisma.rotation.findUnique({
        where: { id: transactionId },
        include: {
          items: {
            include: { tyre: true }
          }
        }
      });
      if (!rotation) {
        return res.status(404).json({ error: 'Rotation not found' });
      }

      // Pre-fetch vehicle details for mapping
      const vehicleIds = new Set<string>();
      rotation.items.forEach(i => {
        if (i.vehicleId) vehicleIds.add(i.vehicleId);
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

      // Enhance items with explicit position UUIDs and vehicles
      const enhancedItems = rotation.items.map(item => {
        const veh = item.vehicleId ? vehiclesMap.get(item.vehicleId) : null;
        return {
          ...item,
          vehicle: veh,
          positionTemplateId: getPositionTemplateId(veh?.vehicleTypeId, item.position)
        };
      });

      return res.json({
        type: 'ROTATION',
        data: {
          ...rotation,
          items: enhancedItems
        },
        historicalState
      });
    }

    res.status(400).json({ error: 'Invalid transaction type' });

  } catch (error) {
    console.error('Error fetching transaction:', error);
    res.status(500).json({ error: 'Failed to fetch transaction details' });
  }
});

export default router;
