import React, { useEffect, useState } from 'react';
import { Search, Layers, CheckCircle2, AlertCircle, Plus, Loader2 } from 'lucide-react';
import { catalogueApi, equipmentApi, formatApiErrorMessage } from '../api/client';
import type { ComponentItem, EquipmentUnit, Lab, LabStock } from '../api/types';
import { useAuth } from '../context/AuthContext';

interface CatalogueViewProps {
  onRequestItem: (component: ComponentItem, labId: number) => void;
  onOpenAuth: () => void;
}

export const CatalogueView: React.FC<CatalogueViewProps> = ({ onRequestItem, onOpenAuth }) => {
  const { isAuthenticated } = useAuth();

  const [labs, setLabs] = useState<Lab[]>([]);
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null);
  const [components, setComponents] = useState<ComponentItem[]>([]);
  const [labStocks, setLabStocks] = useState<LabStock[]>([]);
  const [equipmentUnits, setEquipmentUnits] = useState<EquipmentUnit[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedTrackingMode, setSelectedTrackingMode] = useState<string>('ALL');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch labs when authenticated
  useEffect(() => {
    if (!isAuthenticated) {
      setLabs([]);
      setComponents([]);
      setLabStocks([]);
      setEquipmentUnits([]);
      setSelectedLabId(null);
      setError(null);
      setLoading(false);
      return;
    }

    let isMounted = true;
    const fetchLabs = async () => {
      try {
        const labsRes = await catalogueApi.getLabs();
        const labsList = Array.isArray(labsRes) ? labsRes : labsRes.results;
        if (isMounted) {
          setLabs(labsList);
          if (labsList.length > 0) {
            setSelectedLabId((prev) => (prev !== null && labsList.some((l) => l.id === prev) ? prev : labsList[0].id));
          }
        }
      } catch (err) {
        if (isMounted) {
          setError(formatApiErrorMessage(err));
        }
      }
    };

    fetchLabs();

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated]);

  // Fetch components and lab stock when authenticated and selected lab changes
  useEffect(() => {
    if (!isAuthenticated) return;

    let isMounted = true;
    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [compRes, stockRes, equipRes] = await Promise.all([
          catalogueApi.getComponents(),
          selectedLabId ? catalogueApi.getLabStocks({ lab: selectedLabId }) : Promise.resolve([]),
          selectedLabId ? equipmentApi.list({ lab: selectedLabId }) : Promise.resolve([]),
        ]);

        const compList = Array.isArray(compRes) ? compRes : compRes.results;
        const stockList = Array.isArray(stockRes) ? stockRes : stockRes.results;
        const equipList = Array.isArray(equipRes) ? equipRes : equipRes.results;

        if (isMounted) {
          setComponents(compList);
          setLabStocks(stockList);
          setEquipmentUnits(equipList);
        }
      } catch (err) {
        if (isMounted) {
          setError(formatApiErrorMessage(err));
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchData();

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, selectedLabId]);

  // Derive categories
  const categories = Array.from(new Set(components.map((c) => c.category))).filter(Boolean);

  // Filtered components
  const filteredComponents = components.filter((comp) => {
    if (selectedCategory !== 'ALL' && comp.category !== selectedCategory) return false;
    if (selectedTrackingMode !== 'ALL' && comp.tracking_mode !== selectedTrackingMode) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = comp.name.toLowerCase().includes(q);
      const matchSku = comp.sku.toLowerCase().includes(q);
      const matchDesc = comp.description ? comp.description.toLowerCase().includes(q) : false;
      if (!matchName && !matchSku && !matchDesc) return false;
    }
    return true;
  });

  const getStockForComponent = (componentId: number): LabStock | undefined => {
    return labStocks.find((s) => s.component === componentId);
  };

  return (
    <div>
      {/* Professional Opening: Large text-led serif statement with inward italic sub-statement */}
      <div style={{ marginBottom: '2.5rem' }}>
        <h1 className="statement-lead">
          Laboratory Catalogue &amp; Inventory
        </h1>
        <span className="statement-italic">
          Precision electronic components, development kits, and bench instrumentation
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', marginTop: '1.25rem', alignItems: 'baseline' }}>
          <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', lineHeight: 'var(--dp-typography-body-leading)', maxWidth: '620px' }}>
            Explore real-time electronic components, development boards, and lab test instruments across university faculties.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <span style={{
              fontSize: 'var(--dp-typography-metadata)',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--dp-color-accent-ink)',
              borderLeft: '2px solid var(--dp-color-accent)',
              paddingLeft: '0.65rem',
              fontWeight: 600,
            }}>
              University Academic Custody
            </span>
          </div>
        </div>
        <hr className="gold-rule" />
      </div>

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          {isAuthenticated && (
            <button
              onClick={() => {
                setError(null);
                setLoading(true);
                Promise.all([
                  catalogueApi.getLabs().then((r) => setLabs(Array.isArray(r) ? r : r.results)),
                  catalogueApi.getComponents().then((r) => setComponents(Array.isArray(r) ? r : r.results)),
                  selectedLabId ? catalogueApi.getLabStocks({ lab: selectedLabId }).then((r) => setLabStocks(Array.isArray(r) ? r : r.results)) : Promise.resolve([]),
                  selectedLabId ? equipmentApi.list({ lab: selectedLabId }).then((r) => setEquipmentUnits(Array.isArray(r) ? r : r.results)) : Promise.resolve([]),
                ])
                  .catch((e) => setError(formatApiErrorMessage(e)))
                  .finally(() => setLoading(false));
              }}
              className="btn btn-secondary"
              style={{ fontSize: '0.78rem', padding: '0.3rem 0.6rem' }}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!isAuthenticated ? (
        <div
          className="glass-panel"
          style={{
            padding: '3.5rem 2.5rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '1.25rem',
            borderColor: 'var(--dp-color-line)',
            background: 'var(--dp-color-surface)',
            borderRadius: 'var(--dp-radius-corner)',
            maxWidth: '720px',
            margin: '2rem auto',
          }}
        >
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: 'var(--dp-radius-corner)',
              background: 'rgba(139, 113, 58, 0.08)',
              border: 'var(--dp-border-hairline) solid var(--dp-color-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--dp-color-accent-ink)',
            }}
          >
            <Layers size={28} />
          </div>
          <div>
            <h2 style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '1.85rem', fontWeight: 400, color: 'var(--dp-color-ink)', marginBottom: '0.5rem' }}>
              Authentication Required to Access Laboratory Inventory
            </h2>
            <p style={{ color: 'var(--dp-color-ink-muted)', fontSize: 'var(--dp-typography-supporting)', maxWidth: '580px', lineHeight: 'var(--dp-typography-body-leading)', margin: '0 auto' }}>
              University laboratory equipment, development kits, and component catalogues are protected. Please sign in with your student, faculty, or staff credentials to view real-time availability and submit borrowing requests.
            </p>
          </div>
          <button
            onClick={onOpenAuth}
            className="btn btn-primary"
            style={{ padding: '0.65rem 1.85rem', marginTop: '0.5rem' }}
          >
            Sign In / Register
          </button>
        </div>
      ) : (
        <>
          {/* Control Bar: Lab Selection, Search & Filters */}
          <div className="glass-panel" style={{ padding: '1.25rem', marginBottom: '2rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', alignItems: 'flex-end' }}>
              {/* Lab Selector */}
              <div>
                <label className="form-label">Active Laboratory</label>
            <select
              className="form-control"
              value={selectedLabId || ''}
              onChange={(e) => setSelectedLabId(Number(e.target.value))}
            >
              {labs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.location})
                </option>
              ))}
            </select>
          </div>

          {/* Search Box */}
          <div>
            <label className="form-label">Search Component</label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: '2.4rem' }}
                placeholder="Search name, SKU, specs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <Search size={16} style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
            </div>
          </div>

          {/* Category Filter */}
          <div>
            <label className="form-label">Category</label>
            <select
              className="form-control"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              <option value="ALL">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Tracking Mode Filter */}
          <div>
            <label className="form-label">Tracking Mode</label>
            <select
              className="form-control"
              value={selectedTrackingMode}
              onChange={(e) => setSelectedTrackingMode(e.target.value)}
            >
              <option value="ALL">All Item Types</option>
              <option value="BULK">Bulk Components (ICs, Resistors, Dev Boards)</option>
              <option value="INDIVIDUAL">Serialized Equipment (Oscilloscopes, Meters)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Grid of Components */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '4rem 1rem' }}>
          <Loader2 size={36} className="spin" color="var(--accent-cyan)" />
          <p style={{ marginTop: '1rem', color: 'var(--text-muted)' }}>Loading lab stock and availability...</p>
        </div>
      ) : filteredComponents.length === 0 ? (
        <div className="glass-panel" style={{ textAlign: 'center', padding: '4rem 2rem' }}>
          <Layers size={48} color="var(--text-dim)" style={{ margin: '0 auto 1rem' }} />
          <h3 style={{ fontSize: '1.15rem', color: 'var(--text-main)' }}>No components found</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.5rem' }}>
            Try adjusting your search query, laboratory, or category filters.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
          {filteredComponents.map((comp) => {
            const stock = getStockForComponent(comp.id);
            const isBulk = comp.tracking_mode === 'BULK';
            const availableQty = stock ? stock.available_quantity : 0;
            const totalQty = stock ? stock.total_quantity : 0;

            const labEquipment = equipmentUnits.filter(
              (u) => u.component === comp.id && (selectedLabId ? u.lab === selectedLabId : true)
            );
            const totalUnits = labEquipment.length;
            const availableUnits = labEquipment.filter((u) => u.status === 'AVAILABLE').length;

            return (
              <div
                key={comp.id}
                className="glass-panel"
                style={{
                  padding: '1.4rem',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  position: 'relative',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)' }}>
                      {comp.sku}
                    </span>
                    <span className={`badge ${isBulk ? 'badge-faculty' : 'badge-student'}`}>
                      {comp.tracking_mode_display || comp.tracking_mode}
                    </span>
                  </div>

                  <h3 style={{ fontFamily: 'var(--dp-typography-display)', fontSize: '1.3rem', fontWeight: 500, color: 'var(--dp-color-ink)', marginTop: '0.75rem', lineHeight: 1.25 }}>
                    {comp.name}
                  </h3>
                  <div style={{ fontSize: '11px', color: 'var(--dp-color-accent-ink)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', marginTop: '0.2rem' }}>
                    {comp.category}
                  </div>

                  {comp.description && (
                    <p style={{ fontSize: 'var(--dp-typography-supporting)', color: 'var(--dp-color-ink-muted)', marginTop: '0.65rem', lineHeight: 'var(--dp-typography-body-leading)' }}>
                      {comp.description}
                    </p>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.85rem' }}>
                  {/* Stock Status Indicator */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                    <div style={{ fontSize: '0.825rem', color: 'var(--text-dim)' }}>Availability:</div>
                    <div>
                      {isBulk ? (
                        stock ? (
                          <span className={`badge ${availableQty > 0 ? 'badge-available' : 'badge-danger'}`}>
                            {availableQty > 0 ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                            {availableQty} / {totalQty} Available
                          </span>
                        ) : (
                          <span className="badge badge-neutral">Not stocked in this lab</span>
                        )
                      ) : totalUnits > 0 ? (
                        <span className={`badge ${availableUnits > 0 ? 'badge-available' : 'badge-danger'}`}>
                          {availableUnits > 0 ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                          {availableUnits} / {totalUnits} Available
                        </span>
                      ) : (
                        <span className="badge badge-neutral">Not stocked in this lab</span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (!isAuthenticated) {
                        onOpenAuth();
                      } else if (selectedLabId) {
                        onRequestItem(comp, selectedLabId);
                      }
                    }}
                    className="btn btn-primary"
                    style={{ width: '100%', fontSize: '0.85rem', padding: '0.55rem' }}
                  >
                    <Plus size={16} />
                    {isAuthenticated ? 'Request for Borrow' : 'Sign In to Request'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
