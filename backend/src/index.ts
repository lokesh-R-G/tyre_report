import express from 'express';
import cors from 'cors';
import { prisma } from './db/prisma';
import timelineRouter from './timeline';
import transactionRouter from './transaction';
import tyreRouter from './tyre';

const app = express();
app.use(cors());
app.use(express.json());

// PHASE 2: VEHICLE LIST API
app.get('/api/transaction-intelligence/vehicles', async (req, res) => {
  try {
    const vehicles = await prisma.vehicle.findMany({
      select: {
        id: true,
        vehicleNumber: true,
        vehicleType: {
          select: {
            name: true,
          }
        }
      }
    });

    const response = vehicles.map(v => ({
      id: v.id,
      vehicleNumber: v.vehicleNumber,
      vehicleType: v.vehicleType.name
    }));

    res.json(response);
  } catch (error) {
    console.error('Error fetching vehicles:', error);
    res.status(500).json({ error: 'Failed to fetch vehicles' });
  }
});

app.use('/api/transaction-intelligence/vehicles', timelineRouter);
app.use('/api/transaction-intelligence/transactions', transactionRouter);

// Mount tyre router
app.use('/api/transaction-intelligence/tyres', tyreRouter);

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Read-Only Transaction Explorer API running on port ${PORT}`);
});
