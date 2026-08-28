import { reconstructHistoricalState } from '../src/reconstruction';
import * as timeline from '../src/timeline';
import { prisma } from '../src/db/prisma';

// Mock dependencies
jest.mock('../src/timeline');
jest.mock('../src/db/prisma', () => ({
  prisma: {
    vehicle: { findUnique: jest.fn() },
    vehiclePositionTemplate: { findMany: jest.fn() }
  }
}));

describe('Historical State Reconstruction Engine', () => {
  
  beforeEach(() => {
    jest.clearAllMocks();

    (prisma.vehicle.findUnique as jest.Mock).mockResolvedValue({
      id: 'v1',
      vehicleNumber: 'TEST-1',
      vehicleTypeId: 'type1'
    });

    (prisma.vehiclePositionTemplate.findMany as jest.Mock).mockResolvedValue([
      { id: 'pos_FL', positionName: 'FL', vehicleTypeId: 'type1' },
      { id: 'pos_FR', positionName: 'FR', vehicleTypeId: 'type1' },
      { id: 'pos_RL', positionName: 'RL', vehicleTypeId: 'type1' },
      { id: 'pos_RR', positionName: 'RR', vehicleTypeId: 'type1' }
    ]);
  });

  it('Test 1: Installation', async () => {
    // empty -> install A at FL
    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_A',
        id: 'tx_install_1',
        timestamp: '2026-01-01T00:00:00.000Z',
        transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA', serialNo: 'A' },
        vehicle: { id: 'v1' },
        toPosition: { id: 'pos_FL', positionName: 'FL' }
      }
    ]);

    const state = await reconstructHistoricalState('v1', 'tx_install_1');
    const fl = state.positions.find(p => p.positionName === 'FL');
    
    expect(fl?.status).toBe('OCCUPIED');
    expect(fl?.tyreId).toBe('tyreA');
    expect(fl?.serialNo).toBe('A');
  });

  it('Test 2: Removal', async () => {
    // FL = A -> removal
    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_A',
        id: 'tx_install_1',
        transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA', serialNo: 'A' },
        vehicle: { id: 'v1' },
        toPosition: { id: 'pos_FL', positionName: 'FL' }
      },
      {
        eventKey: 'REMOVAL_A',
        id: 'tx_remove_1',
        transactionType: 'REMOVAL',
        tyre: { id: 'tyreA', serialNo: 'A' },
        vehicle: { id: 'v1' },
        fromPosition: { id: 'pos_FL', positionName: 'FL' }
      }
    ]);

    const state = await reconstructHistoricalState('v1', 'tx_remove_1');
    const fl = state.positions.find(p => p.positionName === 'FL');
    
    expect(fl?.status).toBe('EMPTY');
    expect(fl?.tyreId).toBeNull();
  });

  it('Test 3: Simple Rotation', async () => {
    // FL = A, FR = B -> A FL to FR (which implicitly means FR is now A, and FL is empty assuming B was not swapped)
    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_A', id: 'install_a', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA', serialNo: 'A' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FL', positionName: 'FL' }
      },
      {
        eventKey: 'INSTALL_B', id: 'install_b', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreB', serialNo: 'B' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FR', positionName: 'FR' }
      },
      {
        eventKey: 'ROT_A', id: 'rot_1', transactionType: 'ROTATION',
        tyre: { id: 'tyreA', serialNo: 'A' }, vehicle: { id: 'v1' },
        fromVehicle: { id: 'v1' }, toVehicle: { id: 'v1' },
        fromPosition: { id: 'pos_FL', positionName: 'FL' },
        toPosition: { id: 'pos_FR', positionName: 'FR' }
      }
    ]);

    const state = await reconstructHistoricalState('v1', 'rot_1');
    
    expect(state.positions.find(p => p.positionName === 'FR')?.tyreId).toBe('tyreA');
    expect(state.positions.find(p => p.positionName === 'FL')?.tyreId).toBeNull();
  });

  it('Test 4: Multi-tyre atomic rotation', async () => {
    // FL = A, FR = B -> Swap them
    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_A', id: 'install_a', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA', serialNo: 'A' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FL' }
      },
      {
        eventKey: 'INSTALL_B', id: 'install_b', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreB', serialNo: 'B' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FR' }
      },
      {
        eventKey: 'ROT_A', id: 'rot_1', transactionType: 'ROTATION',
        tyre: { id: 'tyreA', serialNo: 'A' }, vehicle: { id: 'v1' },
        fromVehicle: { id: 'v1' }, toVehicle: { id: 'v1' },
        fromPosition: { id: 'pos_FL' }, toPosition: { id: 'pos_FR' }
      },
      {
        eventKey: 'ROT_B', id: 'rot_1', transactionType: 'ROTATION', // same transaction ID
        tyre: { id: 'tyreB', serialNo: 'B' }, vehicle: { id: 'v1' },
        fromVehicle: { id: 'v1' }, toVehicle: { id: 'v1' },
        fromPosition: { id: 'pos_FR' }, toPosition: { id: 'pos_FL' }
      }
    ]);

    const state = await reconstructHistoricalState('v1', 'rot_1');
    
    expect(state.positions.find(p => p.positionName === 'FL')?.tyreId).toBe('tyreB');
    expect(state.positions.find(p => p.positionName === 'FR')?.tyreId).toBe('tyreA');
  });

  it('Test 5: Unrelated tyres', async () => {
    // RL = C, RR = D. Rotate A. C and D remain unchanged.
    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_C', id: 'i3', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreC' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_RL', positionName: 'RL' }
      },
      {
        eventKey: 'INSTALL_D', id: 'i4', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreD' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_RR', positionName: 'RR' }
      },
      {
        eventKey: 'INSTALL_A', id: 'install_a', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FL' }
      },
      {
        eventKey: 'ROT_A', id: 'rot_1', transactionType: 'ROTATION',
        tyre: { id: 'tyreA' }, vehicle: { id: 'v1' },
        fromVehicle: { id: 'v1' }, toVehicle: { id: 'v1' },
        fromPosition: { id: 'pos_FL' }, toPosition: { id: 'pos_FR' }
      }
    ]);

    const state = await reconstructHistoricalState('v1', 'rot_1');
    
    expect(state.positions.find(p => p.positionName === 'RL')?.tyreId).toBe('tyreC');
    expect(state.positions.find(p => p.positionName === 'RR')?.tyreId).toBe('tyreD');
  });

  it('Test 6: Inter-vehicle rotation', async () => {
    // v1/FL = A -> v2/FR
    // Snapshot of v1 should show FL as EMPTY
    // Snapshot of v2 should show FR as Tyre A
    
    (prisma.vehicle.findUnique as jest.Mock).mockImplementation(async (args) => {
      if (args.where.id === 'v1') return { id: 'v1', vehicleTypeId: 'type1' };
      if (args.where.id === 'v2') return { id: 'v2', vehicleTypeId: 'type1' };
    });

    (timeline.reconstructTimeline as jest.Mock).mockResolvedValue([
      {
        eventKey: 'INSTALL_A', id: 'install_a', transactionType: 'INSTALLATION',
        tyre: { id: 'tyreA' }, vehicle: { id: 'v1' }, toPosition: { id: 'pos_FL' }
      },
      {
        eventKey: 'ROT_A', id: 'rot_inter', transactionType: 'ROTATION',
        tyre: { id: 'tyreA', serialNo: 'A' }, 
        vehicle: { id: 'v1' }, // primary event context can be either
        fromVehicle: { id: 'v1' }, toVehicle: { id: 'v2' },
        fromPosition: { id: 'pos_FL' }, toPosition: { id: 'pos_FR' }
      }
    ]);

    const stateV1 = await reconstructHistoricalState('v1', 'rot_inter');
    expect(stateV1.positions.find(p => p.positionName === 'FL')?.tyreId).toBeNull();
    
    const stateV2 = await reconstructHistoricalState('v2', 'rot_inter');
    expect(stateV2.positions.find(p => p.positionName === 'FR')?.tyreId).toBe('tyreA');
  });
});
