import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, FolderCheck, HandHeart, Heart, Wallet } from 'lucide-react';

export type ImpactCurrencyMeta = { code: string; name: string; symbol: string; country: string; region: string; minorDigits: number };

export type ImpactSectionData = {
  stats: {
    donors: number;
    donationsCount: number;
    projectsCompleted: number;
    fundsRaised: {
      totalMinor: string;
      currency: string;
      asOf: string;
      native: { currency: string; netMinor: string }[];
      unconverted: string[];
      rateSource: string;
    };
    converted: Record<string, string> | null;
  };
  settings: {
    showDonors: boolean;
    showFunds: boolean;
    showCount: boolean;
    showProjects: boolean;
    kicker: string;
    headline: string;
    description: string;
  };
  currencyMeta: ImpactCurrencyMeta[];
};

const metaByCode = (data: ImpactSectionData) => Object.fromEntries(data.currencyMeta.map((meta) => [meta.code, meta]));

function formatFunds(minor: string, code: string, meta: Record<string, ImpactCurrencyMeta>) {
  const digits = meta[code]?.minorDigits ?? 2;
  const major = Number(minor) / 10 ** digits;
  if (!Number.isFinite(major)) return `${code} —`;
  try {
    const locale = meta[code] ? `en-${meta[code].country}` : 'en';
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code, maximumFractionDigits: digits, minimumFractionDigits: digits === 0 ? 0 : 2 }).format(major);
  } catch {
    return `${code} ${major.toFixed(digits)}`;
  }
}

/** Animates only the displayed value; the underlying figure is never altered. */
function useCountUp(target: number, start: boolean) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return;
    const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || target === 0) { setValue(target); return; }
    let frame = 0;
    const began = performance.now();
    const duration = 1400;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - began) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, start]);
  return value;
}

function ImpactCard({ icon: Icon, value, label, note, start, delay }: { icon: typeof Heart; value: string; label: string; note?: string; start: boolean; delay: number }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!start) return;
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [start, delay]);
  return (
    <article className={`ci-card${visible ? ' is-visible' : ''}`}>
      <span className="ci-card-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.6} /></span>
      <strong className="ci-card-value" aria-label={`${value} ${label}`}>{value}</strong>
      <span className="ci-card-label">{label}</span>
      {note ? <span className="ci-card-note">{note}</span> : null}
    </article>
  );
}

/**
 * The homepage "Our Giving Impact" section. With no `data` prop it fetches the
 * public statistics itself; the dashboard preview passes data through instead.
 */
export function ImpactSection({ data }: { data?: ImpactSectionData | null }) {
  const [fetched, setFetched] = useState<ImpactSectionData | null | undefined>(data !== undefined ? data : undefined);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [viewCurrency, setViewCurrency] = useState<string>('');

  useEffect(() => {
    if (data !== undefined) return;
    let active = true;
    fetch('/api/content/impact-stats', { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('impact stats unavailable'))))
      .then((body: ImpactSectionData) => { if (active) setFetched(body); })
      .catch(() => { if (active) setFetched(null); });
    return () => { active = false; };
  }, [data]);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setInView(true); observer.disconnect(); }
    }, { threshold: 0.25 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const payload = data !== undefined ? data : fetched;
  const ready = Boolean(payload);
  const stats = payload?.stats;
  const settings = payload?.settings;
  const meta = payload ? metaByCode(payload) : {};
  const reporting = stats?.fundsRaised.currency ?? 'USD';

  const donors = useCountUp(stats?.donors ?? 0, ready && inView);
  const donationsCount = useCountUp(stats?.donationsCount ?? 0, ready && inView);
  const projectsCompleted = useCountUp(stats?.projectsCompleted ?? 0, ready && inView);

  const converted = stats?.converted ?? null;
  const selectedCode = viewCurrency && converted?.[viewCurrency] ? viewCurrency : '';
  const fundsMinor = selectedCode ? converted![selectedCode] : stats?.fundsRaised.totalMinor ?? '0';
  const fundsCode = selectedCode || reporting;
  const fundsApproximate = Boolean(selectedCode);
  const fundsMinorAnimated = useCountUp(ready ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(Number(fundsMinor) || 0)) : 0, ready && inView);
  const fundsDisplay = ready
    ? `${fundsApproximate ? '≈ ' : ''}${formatFunds(String(Math.round(fundsMinorAnimated)), fundsCode, meta)}`
    : '—';

  const showAny = settings ? settings.showDonors || settings.showFunds || settings.showCount || settings.showProjects : true;
  const asOf = stats ? new Date(stats.fundsRaised.asOf) : null;
  const asOfLabel = asOf && !Number.isNaN(asOf.getTime()) ? asOf.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : null;

  return (
    <section className="collective-impact-section" ref={sectionRef} aria-labelledby="ci-heading">
      <div className="ci-ornament ci-ornament-one" aria-hidden="true" />
      <div className="ci-ornament ci-ornament-two" aria-hidden="true" />
      <div className="page-container ci-inner">
        <div className="ci-heading">
          <p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> {settings?.kicker ?? 'OUR COLLECTIVE IMPACT'}</p>
          <h2 id="ci-heading">{settings?.headline ?? 'Together, We Are Making a Difference.'}</h2>
          <p>{settings?.description ?? 'Every act of generosity brings us closer to a world filled with hope, compassion, and opportunity. See the difference our community of supporters is making.'}</p>
        </div>

        {showAny && (
          <div className="ci-grid">
            {settings?.showDonors && <ImpactCard icon={Heart} value={ready ? donors.toLocaleString() : '—'} label="Generous Donors" note="Unique verified givers" start={inView} delay={0} />}
            {settings?.showFunds && <ImpactCard icon={Wallet} value={fundsDisplay} label="Funds Raised" note={fundsApproximate ? 'Approximate conversion' : `Net of refunds · ${reporting}`} start={inView} delay={120} />}
            {settings?.showCount && <ImpactCard icon={HandHeart} value={ready ? donationsCount.toLocaleString() : '—'} label="Donations Received" note="Confirmed successful gifts" start={inView} delay={240} />}
            {settings?.showProjects && <ImpactCard icon={FolderCheck} value={ready ? projectsCompleted.toLocaleString() : '—'} label="Projects Completed" note="Marked complete by staff" start={inView} delay={360} />}
          </div>
        )}

        <div className="ci-footer">
          {converted && Object.keys(converted).length > 1 && (
            <label className="ci-selector">
              <span>View funds in</span>
              <select value={selectedCode} onChange={(event) => setViewCurrency(event.target.value)} aria-label="View funds raised in another currency">
                <option value="">{`${reporting} — exact`}</option>
                {Object.keys(converted).filter((code) => code !== reporting).sort().map((code) => (
                  <option key={code} value={code}>{`${meta[code]?.symbol ? `${meta[code].symbol} ` : ''}${code} — approximate`}</option>
                ))}
              </select>
            </label>
          )}
          <p className="ci-footnote" role="status">
            {ready
              ? <>Figures are calculated from EVFC’s verified payment ledger{asOfLabel ? ` · updated ${asOfLabel}` : ''}{stats?.fundsRaised.unconverted.length ? ` · excludes ${stats.fundsRaised.unconverted.join(', ')} until an exchange rate is available` : ` · funds converted to ${reporting} using recorded exchange rates`}</>
              : 'Loading verified figures from the EVFC ledger…'}
          </p>
          <a className="ci-cta" href="/donate">Join our community of supporters <ArrowUpRight size={15} /></a>
        </div>
      </div>
    </section>
  );
}

export default ImpactSection;
