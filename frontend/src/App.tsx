import { useState, useEffect } from 'react';
import './App.css';
import { getVehicles, getTimeline } from './api';
import { format } from 'date-fns';

interface Vehicle {
  id: string;
  vehicleNumber: string;
  vehicleType: string;
}

interface TransactionEvent {
  eventKey: string;
  id: string;
  timestamp: string;
  transactionType: 'INSTALLATION' | 'REMOVAL' | 'ROTATION';
  tyre: { id: string; serialNo: string };
  vehicle: { id: string; vehicleNumber: string };
  fromPosition?: { id: string; positionName: string };
  toPosition?: { id: string; positionName: string };
  odometer?: number | null;
  timeSincePreviousEvent?: string | null;
  kmSincePreviousEvent?: number | null;
  metadata?: any;
}

const displayNames: Record<string, string> = {
  'FL': 'Front Left', 'FR': 'Front Right',
  'RLI': 'Rear Left Inner', 'RLO': 'Rear Left Outer',
  'RRI': 'Rear Right Inner', 'RRO': 'Rear Right Outer',
  'RRLI': 'Rear Rear Left Inner', 'RRLO': 'Rear Rear Left Outer',
  'RRRI': 'Rear Rear Right Inner', 'RRRO': 'Rear Rear Right Outer',
  'stp': 'Stepney'
};
const getDisplayName = (code: string) => displayNames[code] || code;

function App() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  
  const [timeline, setTimeline] = useState<TransactionEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<TransactionEvent | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getVehicles()
      .then(res => {
        setVehicles(res);
        setLoading(false);
      })
      .catch(() => {
        setError('Unable to load vehicles.');
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (selectedVehicle) {
      setLoadingTimeline(true);
      setActiveEvent(null);
      getTimeline(selectedVehicle.id)
        .then(res => {
          // Sort descending for display (newest first)
          const sorted = [...res].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          setTimeline(sorted);
        })
        .catch(() => {
          setError('Unable to load vehicle transaction history.');
        })
        .finally(() => {
          setLoadingTimeline(false);
        });
    } else {
      setTimeline([]);
    }
  }, [selectedVehicle]);

  const handleVehicleSelect = (v: Vehicle) => {
    setSelectedVehicle(v);
  };

  const handleEventSelect = (e: TransactionEvent) => {
    setActiveEvent(e);
  };

  const renderSlot = (positionCode: string) => {
    const isFrom = activeEvent?.fromPosition?.positionName === positionCode;
    const isTo = activeEvent?.toPosition?.positionName === positionCode;
    const isFilled = isFrom || isTo;

    let slotClass = 'tyre-slot';
    if (isFilled) slotClass += ' filled';
    if (isFrom) slotClass += ' highlight-from';
    if (isTo) slotClass += ' highlight-to';

    const displayName = getDisplayName(positionCode);
    let serialNo = '';
    if (isFilled && activeEvent) serialNo = activeEvent.tyre.serialNo;

    return (
      <div className={slotClass} onClick={() => {}}>
        <span className="tyre-position-label">{displayName}</span>
        {isFilled ? (
          <>
            <div className="tyre-graphic">
              <div className="tyre-treads">
                <div className="tyre-tread"></div>
                <div className="tyre-tread"></div>
                <div className="tyre-tread"></div>
              </div>
            </div>
            <span className="tyre-serial">{serialNo}</span>
          </>
        ) : (
          <span style={{ fontSize: '0.625rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>Empty</span>
        )}
      </div>
    );
  };

  return (
    <div className="app-container">
      <header className="page-header">
        <h1 className="page-title">Transaction Intelligence</h1>
        <p className="page-subtitle">Historical Tyre & Vehicle Transaction Explorer</p>
      </header>

      {error && <div style={{ color: 'var(--danger)', marginBottom: '1rem' }}>{error}</div>}

      <div className="main-grid">
        {/* Left Column */}
        <div className="sidebar-section" style={{ height: 'calc(100vh - 120px)' }}>
          <div className="sidebar-header">Active Truck Units</div>
          <div className="vehicle-list">
            {loading ? (
              <div className="empty-state">Loading vehicles...</div>
            ) : vehicles.length === 0 ? (
              <div className="empty-state">No vehicles available.</div>
            ) : (
              vehicles.map(v => (
                <div 
                  key={v.id} 
                  className={`vehicle-item ${selectedVehicle?.id === v.id ? 'active' : ''}`}
                  onClick={() => handleVehicleSelect(v)}
                >
                  <div className="vehicle-number">{v.vehicleNumber}</div>
                  <div className="vehicle-type">{v.vehicleType}</div>
                </div>
              ))
            )}
          </div>

          <div className="sidebar-header" style={{ borderTop: '1px solid var(--border-color)' }}>Transactions</div>
          <div className="transaction-list">
            {!selectedVehicle ? (
              <div className="empty-state">Select a vehicle to view its transactions.</div>
            ) : loadingTimeline ? (
              <div className="empty-state">Loading transaction history...</div>
            ) : timeline.length === 0 ? (
              <div className="empty-state">No transaction history available for this vehicle.</div>
            ) : (
              timeline.map(tx => (
                <div 
                  key={tx.eventKey} 
                  className={`transaction-card ${activeEvent?.eventKey === tx.eventKey ? 'active' : ''}`}
                  onClick={() => handleEventSelect(tx)}
                >
                  <div className="tx-date">{format(new Date(tx.timestamp), 'dd MMM yyyy, HH:mm')}</div>
                  <div className={`tx-type ${tx.transactionType}`}>{tx.transactionType}</div>
                  <div className="tx-tyre">Tyre: {tx.tyre.serialNo}</div>
                  
                  {tx.transactionType === 'ROTATION' && tx.fromPosition && tx.toPosition && (
                    <div className="tx-positions">
                      {getDisplayName(tx.fromPosition.positionName)} &rarr; {getDisplayName(tx.toPosition.positionName)}
                    </div>
                  )}
                  {tx.transactionType === 'INSTALLATION' && tx.toPosition && (
                    <div className="tx-positions">
                      To: {getDisplayName(tx.toPosition.positionName)}
                    </div>
                  )}
                  {tx.transactionType === 'REMOVAL' && tx.fromPosition && (
                    <div className="tx-positions">
                      From: {getDisplayName(tx.fromPosition.positionName)}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column */}
        <div className="content-area">
          <div className="layout-panel">
            <div className="layout-header">
              <h2 className="layout-title">Vehicle Layout</h2>
              <p className="layout-subtitle">Select a transaction to view affected positions</p>
            </div>
            
            <div className="vehicle-diagram">
              <div className="chassis-outline"></div>
              
              {/* Front Axle */}
              <div className="axle-row axle-gap-large">
                {renderSlot('FL')}
                {renderSlot('FR')}
              </div>
              
              {/* Drive Axle 1 */}
              <div className="axle-row axle-gap-small" style={{ marginTop: '2rem' }}>
                <div className="axle-row axle-gap-inner">
                  {renderSlot('RLO')}
                  {renderSlot('RLI')}
                </div>
                <div className="axle-row axle-gap-inner">
                  {renderSlot('RRI')}
                  {renderSlot('RRO')}
                </div>
              </div>
              
              {/* Drive Axle 2 */}
              <div className="axle-row axle-gap-small" style={{ marginTop: '0.5rem' }}>
                <div className="axle-row axle-gap-inner">
                  {renderSlot('RRLO')}
                  {renderSlot('RRLI')}
                </div>
                <div className="axle-row axle-gap-inner">
                  {renderSlot('RRRI')}
                  {renderSlot('RRRO')}
                </div>
              </div>

              {/* Stepney */}
              <div style={{ marginTop: '3rem', border: '1px dashed var(--border-dark)', padding: '0.5rem', borderRadius: '12px', background: 'var(--bg-color)' }}>
                <div style={{ fontSize: '0.625rem', fontWeight: 700, color: 'var(--text-muted)', textAlign: 'center', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Spare/Stepney</div>
                {renderSlot('stp')}
              </div>
            </div>
          </div>

          {activeEvent && (
            <div className="details-panel">
              <div className="details-header">
                <h3 className="details-title">{activeEvent.transactionType} Details</h3>
                <div className="details-subtitle">{format(new Date(activeEvent.timestamp), 'dd MMM yyyy, HH:mm')}</div>
              </div>
              
              <div className="details-grid">
                <div className="detail-group">
                  <span className="detail-label">Tyre Serial No</span>
                  <span className="detail-value-strong">{activeEvent.tyre.serialNo}</span>
                </div>
                
                <div className="detail-group">
                  <span className="detail-label">Vehicle</span>
                  <span className="detail-value">{activeEvent.vehicle.vehicleNumber}</span>
                </div>
                
                {activeEvent.fromPosition && (
                  <div className="detail-group">
                    <span className="detail-label">From Position</span>
                    <span className="detail-value" style={{ color: 'var(--danger)' }}>{getDisplayName(activeEvent.fromPosition.positionName)}</span>
                  </div>
                )}
                
                {activeEvent.toPosition && (
                  <div className="detail-group">
                    <span className="detail-label">To Position</span>
                    <span className="detail-value" style={{ color: 'var(--primary)' }}>{getDisplayName(activeEvent.toPosition.positionName)}</span>
                  </div>
                )}

                <div className="detail-group">
                  <span className="detail-label">Odometer</span>
                  <span className="detail-value">{activeEvent.odometer != null ? `${activeEvent.odometer} KM` : 'Not available'}</span>
                </div>

                <div className="detail-group">
                  <span className="detail-label">Distance since previous event</span>
                  <span className="detail-value">{activeEvent.kmSincePreviousEvent != null ? `+${activeEvent.kmSincePreviousEvent} KM` : 'Not available'}</span>
                </div>

                <div className="detail-group">
                  <span className="detail-label">Time since previous event</span>
                  <span className="detail-value">{activeEvent.timeSincePreviousEvent || 'Not available'}</span>
                </div>
                
                {activeEvent.metadata?.removalReason && (
                  <div className="detail-group">
                    <span className="detail-label">Removal Reason</span>
                    <span className="detail-value">{activeEvent.metadata.removalReason}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
