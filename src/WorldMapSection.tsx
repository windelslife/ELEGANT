import { useState } from 'react';
import { MapPin } from 'lucide-react';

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

const MAP_REGIONS: MapRegion[] = [
  {
    id: 'nigeria',
    label: 'Nigeria — primary focus (Gwarinpa Estate, Abuja)',
    badge: 'PRIMARY FOCUS',
    headline: 'Nigeria',
    note: 'Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, FCT · 0904 883 9038',
    left: '50.7%',
    top: '50.7%',
    align: 'center',
  },
  {
    id: 'north-america',
    label: 'North America — diaspora & support',
    badge: 'DIASPORA & SUPPORT',
    headline: 'North America',
    note: 'Responsible giving & awareness network across the US and Canada',
    left: '26.8%',
    top: '26.7%',
    align: 'left',
  },
  {
    id: 'south-america',
    label: 'South America — global solidarity',
    badge: 'GLOBAL SOLIDARITY',
    headline: 'South America',
    note: 'Shared advocacy & community resilience solidarity',
    left: '34.4%',
    top: '69.5%',
    align: 'left',
  },
  {
    id: 'europe',
    label: 'United Kingdom & Europe — partnership network',
    badge: 'PARTNERSHIP NETWORK',
    headline: 'UK & Europe',
    note: 'Stewardship, donor relations & institutional outreach',
    left: '48.5%',
    top: '18.6%',
    align: 'center',
  },
  {
    id: 'east-africa',
    label: 'East Africa — regional interest',
    badge: 'REGIONAL INTEREST',
    headline: 'East Africa',
    note: 'Cross-regional learning & future programme exploration',
    left: '59.4%',
    top: '58.6%',
    align: 'center',
  },
  {
    id: 'southern-africa',
    label: 'Southern Africa — regional interest',
    badge: 'REGIONAL INTEREST',
    headline: 'Southern Africa',
    note: 'Regional partnership dialogue & shared best practices',
    left: '56.8%',
    top: '77.4%',
    align: 'center',
  },
  {
    id: 'middle-east',
    label: 'Middle East — outreach & dialogue',
    badge: 'OUTREACH & DIALOGUE',
    headline: 'Middle East',
    note: 'Humanitarian dialogue & philanthropic connection',
    left: '64.8%',
    top: '38.5%',
    align: 'right',
  },
  {
    id: 'south-asia',
    label: 'South Asia — shared learning',
    badge: 'SHARED LEARNING',
    headline: 'South Asia',
    note: 'Community resilience & educational exchange interest',
    left: '73.3%',
    top: '36.1%',
    align: 'right',
  },
  {
    id: 'oceania',
    label: 'Oceania — supporter network',
    badge: 'SUPPORTER NETWORK',
    headline: 'Oceania',
    note: 'Community solidarity & future partnership interest',
    left: '87.9%',
    top: '76.7%',
    align: 'right',
  },
];

export function WorldMapSection() {
  const [activeId, setActiveId] = useState<string>('nigeria');
  const activeRegion = MAP_REGIONS.find((region) => region.id === activeId) ?? MAP_REGIONS[0];

  return (
    <section className="world-map-banner" id="home-map" aria-labelledby="world-map-title">
      <div className="world-map-inner page-container">
        <div className="world-map-copy">
          <span className="world-map-badge">STRATEGIC FOCUS</span>
          <h2 id="world-map-title">SUPPORTING COMMUNITIES WHERE IT MATTERS MOST</h2>
          <p className="world-map-lead">
            Dignity, wellbeing, and practical opportunity — guided by Nigeria’s priorities and open to responsible partnership.
          </p>
          <a className="world-map-cta" href="/campaigns">
            OUR CAMPAIGNS
          </a>
        </div>

        <div className="world-map-stage">
          <div className="world-map-canvas">
            <img
              src="/media/world-map-dots.svg"
              alt="Dotted world map highlighting EVFC focus and solidarity regions"
              className="world-map-image"
              loading="lazy"
            />

            {MAP_REGIONS.map((region) => {
              const isActive = region.id === activeRegion.id;
              const isPrimary = region.id === 'nigeria';
              return (
                <button
                  key={region.id}
                  type="button"
                  className={`world-map-pin${isActive ? ' is-active' : ''}${isPrimary ? ' is-primary' : ''}`}
                  style={{ left: region.left, top: region.top }}
                  aria-label={region.label}
                  aria-pressed={isActive}
                  onMouseEnter={() => setActiveId(region.id)}
                  onFocus={() => setActiveId(region.id)}
                  onClick={() => setActiveId(region.id)}
                >
                  <span className="world-map-pin-halo" aria-hidden="true" />
                  <span className="world-map-pin-core" aria-hidden="true">
                    <MapPin size={isPrimary ? 15 : 13} strokeWidth={2.5} />
                  </span>
                </button>
              );
            })}

            <div
              className={`world-map-tooltip world-map-tooltip-desktop is-${activeRegion.align}`}
              style={{ left: activeRegion.left, top: activeRegion.top }}
              role="status"
              aria-live="polite"
            >
              <span className="world-map-tooltip-kicker">{activeRegion.badge}</span>
              <strong className="world-map-tooltip-title">{activeRegion.headline}</strong>
              <span className="world-map-tooltip-note">{activeRegion.note}</span>
            </div>
          </div>

          <div className="world-map-tooltip-mobile" aria-live="polite">
            <span className="world-map-tooltip-kicker">{activeRegion.badge}</span>
            <strong className="world-map-tooltip-title">{activeRegion.headline}</strong>
            <span className="world-map-tooltip-note">{activeRegion.note}</span>
          </div>

          <p className="world-map-disclaimer">
            Illustrative regional map. Confirmed programme counts, budgets, and locations will be published once verified.
          </p>
        </div>
      </div>
    </section>
  );
}
