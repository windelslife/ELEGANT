import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

type MapRegion = {
  id: string;
  label: string;
  badge: string;
  headline: string;
  note: string;
  left: string;
  top: string;
  align: 'center' | 'left' | 'right';
};

// The only location shown is EVFC's publicly listed Abuja base. Other countries
// are not marked until verified programme locations are approved for publication.
const MAP_REGIONS: MapRegion[] = [{
  id: 'nigeria',
  label: 'EVFC base — Abuja, Nigeria',
  badge: 'EVFC BASE',
  headline: 'Abuja, Nigeria',
  note: 'Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, FCT',
  left: '52.1%',
  top: '45%',
  align: 'center',
}];

// Cartographic labels orient visitors; they do not indicate EVFC operations.
const MAP_LABELS = [
  { name: 'CANADA', code: 'CA', continent: 'NORTH AMERICA', left: '13%', top: '12%' },
  { name: 'UNITED STATES', code: 'US', continent: 'NORTH AMERICA', left: '13%', top: '30%' },
  { name: 'MEXICO', code: 'MX', continent: 'NORTH AMERICA', left: '18%', top: '43%' },
  { name: 'BRAZIL', code: 'BR', continent: 'SOUTH AMERICA', left: '32%', top: '65%' },
  { name: 'UNITED KINGDOM', code: 'UK', continent: 'EUROPE', left: '48%', top: '21%' },
  { name: 'FRANCE', code: 'FR', continent: 'EUROPE', left: '49%', top: '29%' },
  { name: 'SPAIN', code: 'ES', continent: 'EUROPE', left: '46%', top: '33%' },
  { name: 'MOROCCO', code: 'MA', continent: 'AFRICA', left: '46%', top: '39%' },
  { name: 'NIGERIA', code: 'NG', continent: 'AFRICA', left: '47.2%', top: '49%' },
  { name: 'EGYPT', code: 'EG', continent: 'AFRICA', left: '56%', top: '42%' },
  { name: 'SAUDI ARABIA', code: 'SA', continent: 'ASIA', left: '60%', top: '47%' },
  { name: 'INDIA', code: 'IN', continent: 'ASIA', left: '69%', top: '44%' },
  { name: 'CHINA', code: 'CN', continent: 'ASIA', left: '77%', top: '34%' },
  { name: 'JAPAN', code: 'JP', continent: 'ASIA', left: '85%', top: '39%' },
  { name: 'INDONESIA', code: 'ID', continent: 'ASIA', left: '79%', top: '62%' },
  { name: 'SOUTH AFRICA', code: 'ZA', continent: 'AFRICA', left: '54%', top: '81%' },
  { name: 'AUSTRALIA', code: 'AU', continent: 'OCEANIA', left: '87%', top: '80%' },
];

type HoverLocation = Pick<MapRegion, 'badge' | 'headline' | 'note' | 'left' | 'top' | 'align'> & { code?: string };
type MapLabel = (typeof MAP_LABELS)[number];

export function WorldMapSection() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredLocation, setHoveredLocation] = useState<HoverLocation | null>(null);
  const [mapPan, setMapPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const showRegion = (region: MapRegion) => { setActiveId(region.id); setHoveredLocation(region); };
  const showLabel = (label: MapLabel) => {
    const longitude = Number.parseFloat(label.left);
    setActiveId(null);
    setHoveredLocation({ badge: 'MAP LOCATION', headline: label.name, note: 'Geographic label only · no EVFC project is shown here', left: label.left, top: label.top, align: longitude < 18 ? 'left' : longitude > 82 ? 'right' : 'center', code: label.code });
  };
  const clearHover = () => { setActiveId(null); setHoveredLocation(null); };
  const panMapBy = (dx: number, dy: number, width: number, height: number) => {
    const maxX = width * 0.2;
    const maxY = height * 0.2;
    setMapPan((current) => ({ x: Math.max(-maxX, Math.min(maxX, current.x + dx)), y: Math.max(-maxY, Math.min(maxY, current.y + dy)) }));
  };
  const onMapPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest('button')) return;
    dragStart.current = { x: event.clientX, y: event.clientY, panX: mapPan.x, panY: mapPan.y };
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMapPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStart.current;
    if (!start) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const maxX = rect.width * 0.2;
    const maxY = rect.height * 0.2;
    setMapPan({
      x: Math.max(-maxX, Math.min(maxX, start.panX + event.clientX - start.x)),
      y: Math.max(-maxY, Math.min(maxY, start.panY + event.clientY - start.y)),
    });
  };
  const onMapPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStart.current) onMapPointerMove(event);
    dragStart.current = null;
    setIsDragging(false);
  };
  const onMapPointerCancel = () => { dragStart.current = null; setIsDragging(false); };
  const onMapKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const stepX = rect.width * 0.08;
    const stepY = rect.height * 0.08;
    if (event.key === 'ArrowLeft') { event.preventDefault(); panMapBy(-stepX, 0, rect.width, rect.height); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); panMapBy(stepX, 0, rect.width, rect.height); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); panMapBy(0, -stepY, rect.width, rect.height); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); panMapBy(0, stepY, rect.width, rect.height); }
  };

  return (
    <section className="world-map-banner" id="home-map" aria-labelledby="world-map-title">
      <div className="world-map-inner page-container">
        <div className="world-map-copy">
          <span className="world-map-badge">EVFC · NIGERIA BASED</span>
          <h2 id="world-map-title">EVFC AROUND THE WORLD</h2>
          <p className="world-map-lead">
            We welcome global solidarity while keeping our public map grounded in verified information. Abuja is shown as EVFC’s listed base; programme locations will be added only when confirmed.
          </p>
          <a className="world-map-cta" href="/projects">EXPLORE OUR WORK</a>
        </div>

        <div className="world-map-stage">
          <div className="world-map-map-heading"><span>WORLD VIEW</span></div>
          <div className={`world-map-canvas${isDragging ? ' is-dragging' : ''}`} role="region" aria-label="Interactive world map. Drag or swipe in any direction to pan the map; use arrow keys when focused." tabIndex={0} onPointerDown={onMapPointerDown} onPointerMove={onMapPointerMove} onPointerUp={onMapPointerUp} onPointerCancel={onMapPointerCancel} onKeyDown={onMapKeyDown}>
            <div className="world-map-pan-layer" style={{ transform: `translate(${mapPan.x}px, ${mapPan.y}px)` }}>
            <img
              src="/media/world-map-political.svg"
              alt="World map with country boundaries. A single marker identifies EVFC’s listed base in Abuja, Nigeria. Other countries are not shown as EVFC operational locations."
              className="world-map-image"
              loading="lazy"
              decoding="async"
            />
            {MAP_LABELS.map((label) => <button type="button" className="world-map-country-label" key={label.name} style={{ left: label.left, top: label.top }} aria-label={`${label.name} map location; not an EVFC project location`} onMouseEnter={() => showLabel(label)} onMouseLeave={clearHover} onFocus={() => showLabel(label)} onBlur={clearHover} onClick={() => showLabel(label)}>{label.name}</button>)}
            {MAP_REGIONS.map((region) => {
              const isActive = region.id === activeId;
              return <button
                key={region.id}
                type="button"
                className={`world-map-pin${isActive ? ' is-active' : ''} is-primary`}
                style={{ left: region.left, top: region.top }}
                aria-label={region.label}
                aria-pressed={isActive}
                onMouseEnter={() => showRegion(region)}
                onMouseLeave={clearHover}
                onFocus={() => showRegion(region)}
                onBlur={clearHover}
                onClick={() => showRegion(region)}
              >
                <span className="world-map-pin-halo" aria-hidden="true" />
                <span className="world-map-pin-core" aria-hidden="true">HQ</span>
              </button>;
            })}
            {hoveredLocation?.code && <span className="world-map-hover-bubble" style={{ left: hoveredLocation.left, top: hoveredLocation.top }} aria-hidden="true">{hoveredLocation.code}</span>}
            {hoveredLocation && <div className={`world-map-tooltip world-map-tooltip-desktop is-${hoveredLocation.align}`} style={{ left: hoveredLocation.left, top: hoveredLocation.top }} role="status" aria-live="polite">
              <span className="world-map-tooltip-kicker">{hoveredLocation.badge}</span>
              <strong className="world-map-tooltip-title">{hoveredLocation.headline}</strong>
              <span className="world-map-tooltip-note">{hoveredLocation.note}</span>
            </div>}
            </div>
          </div>
          {hoveredLocation && <div className="world-map-tooltip-mobile" aria-live="polite">
            <span className="world-map-tooltip-kicker">{hoveredLocation.badge}</span>
            <strong className="world-map-tooltip-title">{hoveredLocation.headline}</strong>
            <span className="world-map-tooltip-note">{hoveredLocation.note}</span>
          </div>}
          <p className="world-map-disclaimer">Drag or swipe in any direction to pan the map. Country labels are geographic references only, not EVFC programme locations.</p>
        </div>
      </div>
    </section>
  );
}
