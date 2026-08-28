import { useEffect, useState } from 'react';
import { getVehicles, getTimeline, getTransaction } from './api';
import { format } from 'date-fns';
import { Activity, ArrowRight, Settings, AlertTriangle } from 'lucide-react';
import './App.css';

function App() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [selectedVehicle, setSelectedVehicle] = useState('');
  const [timeline, setTimeline] = useState<any[]>([]);
  const [activeEvent, setActiveEvent] = useState<any>(null);
  const [activeDetails, setActiveDetails] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getVehicles().then(setVehicles).catch(console.error);
  }, []);

  useEffect(() => {
    if (!selectedVehicle) return;
    setLoading(true);
    getTimeline(selectedVehicle)
      .then(data => {
        setTimeline(data);
        setActiveEvent(null);
        setActiveDetails(null);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [selectedVehicle]);

  const handleEventClick = async (event: any) => {
    setActiveEvent(event);
    try {
      const details = await getTransaction(event.id, event.transactionType);
      setActiveDetails(details.data);
    } catch (e) {
      console.error(e);
      setActiveDetails({ error: true });
    }
  };

  const getEventIcon = (type: string) => {
    switch (type) {
      case 'INSTALLATION': return <Settings size={20} />;
      case 'ROTATION': return <Activity size={20} />;
      case 'REMOVAL': return <AlertTriangle size={20} />;
      default: return <Activity size={20} />;
    }
  };

  return (
    <div className="container">
      <header className="header">
        <h1 className="title text-gradient">Transaction Intelligence</h1>
        <p style={{ color: 'var(--text-secondary)' }}>Read-only historical tyre event explorer</p>
      </header>

      <div className="content">
        <aside className="sidebar fade-in">
          <select 
            className="select-vehicle" 
            value={selectedVehicle}
            onChange={(e) => setSelectedVehicle(e.target.value)}
          >
            <option value="">Select a Vehicle...</option>
            {vehicles.map(v => (
              <option key={v.id} value={v.id}>{v.vehicleNumber} ({v.vehicleType})</option>
            ))}
          </select>

          {loading && <p>Loading timeline...</p>}

          <div className="timeline">
            {timeline.map(event => (
              <div 
                key={`${event.id}-${event.transactionType}`} 
                className={`timeline-event type-${event.transactionType} ${activeEvent?.id === event.id ? 'active' : ''}`}
                onClick={() => handleEventClick(event)}
              >
                <div className="timeline-marker">
                  {getEventIcon(event.transactionType)}
                </div>
                <div className="timeline-card glass-panel">
                  <div className="event-header">
                    <span className="event-type">{event.transactionType}</span>
                    <span className="event-date">{format(new Date(event.timestamp), 'dd MMM yyyy')}</span>
                  </div>
                  <div className="event-details">
                    <p>Tyre: <strong>{event.tyre.serialNo}</strong></p>
                    
                    {event.transactionType === 'ROTATION' ? (
                      <p className="flex items-center gap-2">
                        {event.fromPosition?.positionName || 'Unknown'} 
                        <ArrowRight size={14} className="inline mx-1"/> 
                        {event.toPosition?.positionName || 'Unknown'}
                      </p>
                    ) : (
                      <p>Pos: {event.toPosition?.positionName || event.fromPosition?.positionName}</p>
                    )}
                  </div>
                  
                  {(event.timeSincePreviousEvent || event.kmSincePreviousEvent != null) && (
                    <div className="delta-info">
                      {event.timeSincePreviousEvent && <span className="delta-badge">⏳ {event.timeSincePreviousEvent}</span>}
                      {event.kmSincePreviousEvent != null && <span className="delta-badge">🛣️ +{event.kmSincePreviousEvent} KM</span>}
                    </div>
                  )}
                </div>
              </div>
            ))}
            
            {timeline.length === 0 && selectedVehicle && !loading && (
              <p>No historical transactions found for this vehicle.</p>
            )}
          </div>
        </aside>

        <main className="main-content">
          <div className="glass-panel p-6 slide-up" style={{ padding: '1.5rem', minHeight: '400px' }}>
            <h2 style={{ marginBottom: '1rem' }}>Historical Vehicle Layout</h2>
            
            <div className="layout-container">
              {/* Abstract layout visualization highlighting affected positions */}
              <div className="dummy-vehicle-grid">
                {[...Array(6)].map((_, i) => {
                  const posNames = ['FRONT LEFT', 'FRONT RIGHT', 'REAR LEFT OUTER', 'REAR RIGHT OUTER', 'REAR LEFT INNER', 'REAR RIGHT INNER'];
                  const posName = posNames[i];
                  
                  let highlightClass = '';
                  if (activeEvent) {
                    if (activeEvent.transactionType === 'INSTALLATION' && activeEvent.toPosition?.positionName === posName) {
                      highlightClass = 'highlight-to';
                    }
                    if (activeEvent.transactionType === 'REMOVAL' && activeEvent.fromPosition?.positionName === posName) {
                      highlightClass = 'highlight-from';
                    }
                    if (activeEvent.transactionType === 'ROTATION') {
                      if (activeEvent.fromPosition?.positionName === posName) highlightClass = 'highlight-from';
                      if (activeEvent.toPosition?.positionName === posName) highlightClass = 'highlight-to';
                    }
                  }

                  return (
                    <div key={i} className={`dummy-tyre ${highlightClass}`}>
                      {posName.replace(' ', '\n')}
                    </div>
                  );
                })}
              </div>
            </div>
            
            {activeEvent && activeDetails && (
              <div className="detail-view" style={{ borderTop: '1px solid var(--border-color)', marginTop: '2rem' }}>
                <h3 style={{ marginBottom: '1rem', color: 'var(--primary)' }}>Transaction Context</h3>
                <div className="detail-grid">
                  <div className="detail-item">
                    <span className="detail-label">Odometer</span>
                    <span className="detail-value">{activeEvent.odometer || 'Not Available'}</span>
                  </div>
                  {activeEvent.fromVehicle && activeEvent.toVehicle && activeEvent.fromVehicle.id !== activeEvent.toVehicle.id && (
                    <div className="detail-item" style={{ gridColumn: 'span 2' }}>
                      <span className="detail-label">Inter-Vehicle Movement</span>
                      <span className="detail-value text-gradient">
                        {activeEvent.fromVehicle.vehicleNumber} → {activeEvent.toVehicle.vehicleNumber}
                      </span>
                    </div>
                  )}
                  {activeDetails.error && (
                    <p style={{ color: 'var(--color-removal)' }}>Warning: Additional transaction details could not be retrieved.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
