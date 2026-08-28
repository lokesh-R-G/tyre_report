import { useState, useEffect, useRef } from 'react';
import './App.css';
import { getVehicles, getTimeline, getTransaction, searchTyres, getTyreTimeline } from './api';
import { format } from 'date-fns';
import { generateTransactionReport } from './report/transactionReport';

interface Vehicle {
  id: string;
  vehicleNumber: string;
  vehicleType: string;
}

interface Tyre {
  id: string;
  serialNo: string;
}

interface TransactionEvent {
  eventKey: string;
  id: string;
  timestamp: string;
  transactionType: 'INSTALLATION' | 'REMOVAL' | 'ROTATION';
  tyre: { id: string; serialNo: string };
  vehicle: { id: string; vehicleNumber: string };
  fromVehicle?: { id: string; vehicleNumber: string };
  toVehicle?: { id: string; vehicleNumber: string };
  fromPosition?: { id: string; positionName: string };
  toPosition?: { id: string; positionName: string };
  odometer?: number | null;
  timeSincePreviousEvent?: string | null;
  kmSincePreviousEvent?: number | null;
  metadata?: any;
}

interface HistoricalPositionState {
  positionTemplateId: string;
  positionName: string;
  tyreId: string | null;
  serialNo: string | null;
  status: 'OCCUPIED' | 'EMPTY' | 'UNKNOWN';
}

interface HistoricalVehicleState {
  vehicleId: string;
  vehicleNumber: string;
  vehicleTypeId: string;
  timestamp: string;
  positions: HistoricalPositionState[];
}

const displayNames: Record<string, string> = {
  'FL': 'Front Left', 'FR': 'Front Right',
  'RLI': 'Rear Left Inner', 'RLO': 'Rear Left Outer',
  'RRI': 'Rear Right Inner', 'RRO': 'Rear Right Outer',
  'RRLI': 'Rear Rear Left Inner', 'RRLO': 'Rear Rear Left Outer',
  'RRRI': 'Rear Rear Right Inner', 'RRRO': 'Rear Rear Right Outer',
  'stp': 'Stepney', 'STEPNEY': 'Stepney'
};
const getDisplayName = (code: string) => displayNames[code] || code;

function App() {
  const [mode, setMode] = useState<'VEHICLE' | 'TYRE'>('VEHICLE');
  
  // VEHICLE MODE STATE
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  
  // TYRE MODE STATE
  const [tyreQuery, setTyreQuery] = useState('');
  const [tyreSearchResults, setTyreSearchResults] = useState<Tyre[]>([]);
  const [selectedTyre, setSelectedTyre] = useState<Tyre | null>(null);

  // SHARED STATE
  const [timeline, setTimeline] = useState<TransactionEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<TransactionEvent | null>(null);
  
  const [transactionDetails, setTransactionDetails] = useState<any | null>(null);
  const [historicalState, setHistoricalState] = useState<HistoricalVehicleState | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // PDF Generation State
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPagesData, setPdfPagesData] = useState<{ event: TransactionEvent, state: HistoricalVehicleState, details: any }[]>([]);
  const pdfContainerRef = useRef<HTMLDivElement>(null);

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

  const handleTyreSearch = async () => {
    if (!tyreQuery.trim()) return;
    try {
      const res = await searchTyres(tyreQuery);
      setTyreSearchResults(res);
    } catch (err) {
      setError('Unable to search tyres.');
    }
  };

  useEffect(() => {
    if (mode === 'VEHICLE' && selectedVehicle) {
      setLoadingTimeline(true);
      setActiveEvent(null);
      setHistoricalState(null);
      setTransactionDetails(null);
      getTimeline(selectedVehicle.id)
        .then(res => {
          const sorted = [...res].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          setTimeline(sorted);
        })
        .catch(() => setError('Unable to load vehicle transaction history.'))
        .finally(() => setLoadingTimeline(false));
    } else if (mode === 'TYRE' && selectedTyre) {
      setLoadingTimeline(true);
      setActiveEvent(null);
      setHistoricalState(null);
      setTransactionDetails(null);
      getTyreTimeline(selectedTyre.id)
        .then(res => {
          const sorted = [...res].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          setTimeline(sorted);
        })
        .catch(() => setError('Unable to load tyre transaction history.'))
        .finally(() => setLoadingTimeline(false));
    } else {
      setTimeline([]);
    }
  }, [mode, selectedVehicle, selectedTyre]);

  const handleEventSelect = async (e: TransactionEvent) => {
    setActiveEvent(e);
    setLoadingDetails(true);
    setHistoricalState(null);
    setTransactionDetails(null);

    // Identify which vehicle's state to reconstruct
    const contextVehicleId = e.vehicle.id;

    try {
      const res = await getTransaction(e.id, e.transactionType, contextVehicleId);
      setTransactionDetails(res.data);
      if (res.historicalState) {
        setHistoricalState(res.historicalState);
      }
    } catch (err) {
      setError('Failed to fetch transaction details.');
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleGeneratePdf = async () => {
    if (timeline.length === 0) return;
    setGeneratingPdf(true);
    setError(null);
    try {
      // Preload ALL historical states and details for all timeline events
      // To avoid massive parallel requests, we fetch sequentially or chunked.
      // But they are usually <50 events. Let's do it sequentially to protect DB.
      const pagesData = [];
      const chronological = [...timeline].reverse(); // oldest first for PDF
      
      for (const ev of chronological) {
        const res = await getTransaction(ev.id, ev.transactionType, ev.vehicle.id);
        if (res.historicalState) {
          pagesData.push({
            event: ev,
            state: res.historicalState,
            details: res.data
          });
        }
      }
      
      setPdfPagesData(pagesData);
    } catch (err) {
      setError('Failed to preload data for PDF generation.');
      setGeneratingPdf(false);
    }
  };

  // Triggers when pdf pages data is fully populated
  useEffect(() => {
    if (generatingPdf && pdfPagesData.length > 0 && pdfContainerRef.current) {
      // Allow React to paint the hidden PDF elements
      setTimeout(async () => {
        try {
          const title = mode === 'TYRE' 
            ? `Tyre_${selectedTyre?.serialNo}_History.pdf` 
            : `Vehicle_${selectedVehicle?.vehicleNumber}_History.pdf`;
            
          await generateTransactionReport(pdfContainerRef.current!, title);
        } catch (err) {
          console.error(err);
          setError('PDF generation failed.');
        } finally {
          setGeneratingPdf(false);
          setPdfPagesData([]);
        }
      }, 500); // Wait for images/fonts to render
    }
  }, [pdfPagesData, generatingPdf]);

  const renderSlot = (positionName: string, state?: HistoricalVehicleState, event?: TransactionEvent) => {
    const currentState = state || historicalState;
    const currentEvent = event || activeEvent;

    // Find the position entry by name (display only) to get tyre data and template id
    const pos = currentState?.positions.find(p => p.positionName === positionName);
    const isFilled = !!(pos && pos.tyreId && pos.serialNo);
    const serialNo = pos?.serialNo || '';
    const positionTemplateId = pos?.positionTemplateId;

    // Determine highlight using the authoritative UUIDs
    let isFrom = false;
    let isTo = false;
    if (currentEvent) {
      if (currentEvent.fromPosition?.id && positionTemplateId && currentEvent.fromPosition.id === positionTemplateId) {
        isFrom = true;
      }
      if (currentEvent.toPosition?.id && positionTemplateId && currentEvent.toPosition.id === positionTemplateId) {
        isTo = true;
      }
    }

    let slotClass = 'tyre-slot';
    if (isFilled) slotClass += ' filled';
    if (isFrom) slotClass += ' highlight-from';
    if (isTo) slotClass += ' highlight-to';

    const displayName = getDisplayName(positionName);

    return (
      <div className={slotClass}>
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

  const renderTruckDiagram = (state?: HistoricalVehicleState, event?: TransactionEvent) => (
    <div className="vehicle-diagram">
      <div className="chassis-outline"></div>
      {/* Front Axle (STEER) */}
      <div className="axle-row axle-gap-large">
        {renderSlot('FL', state, event)}
        {renderSlot('FR', state, event)}
      </div>
      {/* Drive Axle 1 (DUMMY AXLE) */}
      <div className="axle-row axle-gap-small" style={{ marginTop: '2rem' }}>
        <div className="axle-row axle-gap-inner">
          {renderSlot('RLO', state, event)}
          {renderSlot('RLI', state, event)}
        </div>
        <div className="axle-row axle-gap-inner">
          {renderSlot('RRI', state, event)}
          {renderSlot('RRO', state, event)}
        </div>
      </div>
      {/* Drive Axle 2 (DRIVE AXLE) */}
      <div className="axle-row axle-gap-small" style={{ marginTop: '0.5rem' }}>
        <div className="axle-row axle-gap-inner">
          {renderSlot('RRLO', state, event)}
          {renderSlot('RRLI', state, event)}
        </div>
        <div className="axle-row axle-gap-inner">
          {renderSlot('RRRI', state, event)}
          {renderSlot('RRRO', state, event)}
        </div>
      </div>
      {/* Stepney */}
      <div style={{ marginTop: '3rem', border: '1px dashed var(--border-dark)', padding: '0.5rem', borderRadius: '12px', background: 'var(--bg-color)' }}>
        <div style={{ fontSize: '0.625rem', fontWeight: 700, color: 'var(--text-muted)', textAlign: 'center', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Spare/Stepney</div>
        {renderSlot('STEPNEY', state, event)}
        {renderSlot('stp', state, event)}
      </div>
    </div>
  );

  return (
    <div className="app-container">
      <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Transaction Intelligence</h1>
          <p className="page-subtitle">Historical Tyre & Vehicle Transaction Explorer</p>
        </div>
        <div className="mode-toggle">
          <button 
            className={`btn-toggle ${mode === 'VEHICLE' ? 'active' : ''}`}
            onClick={() => setMode('VEHICLE')}
          >
            Vehicle Mode
          </button>
          <button 
            className={`btn-toggle ${mode === 'TYRE' ? 'active' : ''}`}
            onClick={() => setMode('TYRE')}
          >
            Tyre Mode
          </button>
        </div>
      </header>

      {error && <div style={{ color: 'var(--danger)', marginBottom: '1rem', padding: '1rem', background: '#ffecec', borderRadius: '8px' }}>{error}</div>}
      
      {generatingPdf && (
        <div style={{ marginBottom: '1rem', padding: '1rem', background: 'var(--primary)', color: 'white', borderRadius: '8px' }}>
          Preparing PDF Data... Please wait.
        </div>
      )}

      <div className="main-grid">
        {/* Left Column */}
        <div className="sidebar-section" style={{ height: 'calc(100vh - 120px)' }}>
          
          {mode === 'VEHICLE' ? (
            <>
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
                      onClick={() => setSelectedVehicle(v)}
                    >
                      <div className="vehicle-number">{v.vehicleNumber}</div>
                      <div className="vehicle-type">{v.vehicleType}</div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              <div className="sidebar-header">Tyre Search</div>
              <div style={{ padding: '1rem' }}>
                <input 
                  type="text" 
                  className="search-input" 
                  placeholder="Enter Serial No..."
                  value={tyreQuery}
                  onChange={(e) => setTyreQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTyreSearch()}
                />
                <button className="btn-search" onClick={handleTyreSearch} style={{ marginTop: '0.5rem', width: '100%' }}>Search</button>
              </div>
              <div className="vehicle-list" style={{ flex: '1 1 auto' }}>
                {tyreSearchResults.length === 0 ? (
                  <div className="empty-state">Search for a tyre to view history.</div>
                ) : (
                  tyreSearchResults.map(t => (
                    <div 
                      key={t.id} 
                      className={`vehicle-item ${selectedTyre?.id === t.id ? 'active' : ''}`}
                      onClick={() => setSelectedTyre(t)}
                    >
                      <div className="vehicle-number">{t.serialNo}</div>
                      <div className="vehicle-type">Tyre</div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          <div className="sidebar-header" style={{ borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Transactions</span>
            <button 
              className="btn-pdf" 
              onClick={handleGeneratePdf} 
              disabled={timeline.length === 0 || generatingPdf}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}
            >
              Export PDF
            </button>
          </div>
          
          <div className="transaction-list">
            {(mode === 'VEHICLE' && !selectedVehicle) || (mode === 'TYRE' && !selectedTyre) ? (
              <div className="empty-state">Select an item to view its transactions.</div>
            ) : loadingTimeline ? (
              <div className="empty-state">Loading transaction history...</div>
            ) : timeline.length === 0 ? (
              <div className="empty-state">No transaction history available.</div>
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
                  <div className="tx-tyre">Veh: {tx.vehicle.vehicleNumber}</div>
                  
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
              <h2 className="layout-title">Historical Vehicle Layout</h2>
              <p className="layout-subtitle">
                {historicalState ? `Snapshot: ${format(new Date(historicalState.timestamp), 'dd MMM yyyy, HH:mm:ss')}` : 'Select a transaction to view affected positions'}
              </p>
            </div>
            
            {loadingDetails ? (
              <div className="empty-state" style={{ minHeight: '400px' }}>Reconstructing historical state...</div>
            ) : historicalState ? (
              renderTruckDiagram(historicalState, activeEvent ?? undefined)
            ) : (
              <div className="empty-state" style={{ minHeight: '400px' }}>No historical state selected.</div>
            )}
          </div>

          {activeEvent && transactionDetails && (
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
                  <span className="detail-label">Primary Vehicle</span>
                  <span className="detail-value">{activeEvent.vehicle.vehicleNumber}</span>
                </div>

                {activeEvent.fromVehicle && activeEvent.toVehicle && activeEvent.fromVehicle.id !== activeEvent.toVehicle.id && (
                  <>
                    <div className="detail-group">
                      <span className="detail-label">From Vehicle</span>
                      <span className="detail-value">{activeEvent.fromVehicle.vehicleNumber}</span>
                    </div>
                    <div className="detail-group">
                      <span className="detail-label">To Vehicle</span>
                      <span className="detail-value">{activeEvent.toVehicle.vehicleNumber}</span>
                    </div>
                  </>
                )}
                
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

      {/* Hidden PDF Container */}
      <div 
        ref={pdfContainerRef} 
        style={{ 
          position: 'absolute', top: '-9999px', left: '-9999px', 
          width: '800px', backgroundColor: '#fff', color: '#000' 
        }}
      >
        {pdfPagesData.map((page, idx) => (
          <div key={idx} className="pdf-page-container" style={{ padding: '40px', backgroundColor: '#ffffff', minHeight: '1120px' }}>
            <h1 style={{ fontSize: '24px', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '20px' }}>
              Transaction Intelligence Report
            </h1>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
              <div>
                <strong>Date:</strong> {format(new Date(page.event.timestamp), 'dd MMM yyyy, HH:mm')}
              </div>
              <div>
                <strong>Type:</strong> <span style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{page.event.transactionType}</span>
              </div>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
              <div><strong>Tyre:</strong> {page.event.tyre.serialNo}</div>
              <div><strong>Vehicle:</strong> {page.event.vehicle.vehicleNumber}</div>
            </div>

            <div style={{ margin: '40px 0' }}>
              <h3 style={{ marginBottom: '10px' }}>Historical Snapshot Layout</h3>
              {renderTruckDiagram(page.state, page.event)}
            </div>

            <div style={{ marginTop: '20px', borderTop: '1px solid #ccc', paddingTop: '20px' }}>
              <h3>Transaction Details</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
                <div><strong>Odometer:</strong> {page.event.odometer != null ? `${page.event.odometer} KM` : 'N/A'}</div>
                <div><strong>From Pos:</strong> {page.event.fromPosition ? getDisplayName(page.event.fromPosition.positionName) : 'N/A'}</div>
                <div><strong>To Pos:</strong> {page.event.toPosition ? getDisplayName(page.event.toPosition.positionName) : 'N/A'}</div>
                <div><strong>Removal Reason:</strong> {page.event.metadata?.removalReason || 'N/A'}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
