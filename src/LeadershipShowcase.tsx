import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Linkedin, Mail } from 'lucide-react';
import { applyPageSeo } from './seo';

export type PublicTeamSocialLink = { label: string; url: string };
export type PublicTeamMember = { slug: string; fullName: string; title: string; category: string; categoryName: string; categoryOrder: number; department: string | null; summary: string; biography: string; portraitUrl: string; qualifications: string | null; experience: string | null; responsibilities: string | null; expertise: string | null; achievements: string | null; linkedinUrl: string | null; publicEmail: string | null; socialLinks: PublicTeamSocialLink[]; featuredOnHomepage: boolean };
export type PublicLeadershipCategory = { slug: string; name: string; description: string | null; sortOrder: number };
export type PublicLeadershipShowcase = { eyebrow: string; headline: string; description: string; direction: 'LEFT' | 'RIGHT'; speedSeconds: number };
export type PublicLeadershipData = { showcase: PublicLeadershipShowcase | null; categories: PublicLeadershipCategory[]; members: PublicTeamMember[] };

const defaultLeadershipCategories: PublicLeadershipCategory[] = [
  { slug: 'founders-executive', name: 'Founder & Executive Leadership', description: 'Founders and appointed executive leaders.', sortOrder: 0 },
  { slug: 'board-trustees', name: 'Board of Trustees / Directors', description: 'Governance and board appointments.', sortOrder: 10 },
  { slug: 'advisory-board', name: 'Advisory Board', description: 'Approved advisors and subject-matter leaders.', sortOrder: 20 },
  { slug: 'executive-management', name: 'Executive Management', description: 'Appointed executive and senior management.', sortOrder: 30 },
  { slug: 'department-heads', name: 'Department Heads', description: 'Leaders of approved departments.', sortOrder: 40 },
  { slug: 'regional-leadership', name: 'Regional Leadership', description: 'Appointed regional leaders.', sortOrder: 50 },
  { slug: 'programme-leadership', name: 'Programme Leadership', description: 'Appointed programme leaders.', sortOrder: 60 },
  { slug: 'volunteers', name: 'Volunteers', description: 'Verified volunteer roles and profiles.', sortOrder: 70 },
  { slug: 'team-members', name: 'Our Dedicated Team', description: 'Staff and other team members.', sortOrder: 80 },
  { slug: 'other', name: 'Other Approved Team Members', description: 'Other formally appointed or approved team profiles.', sortOrder: 90 },
];

export function LeadershipShowcaseSection({ data }: { data: PublicLeadershipData | null }) {
  const showcase = data?.showcase;
  const viewportRef = useRef<HTMLDivElement>(null);
  const [copyRepeats, setCopyRepeats] = useState(1);
  const featured = useMemo(() => (data?.members || []).filter((member) => member.featuredOnHomepage && member.portraitUrl), [data?.members]);
  // Seamless loop: repeat the featured set enough times that one half of
  // the track always fills the viewport, then loop by exactly half the
  // track width (-50%) so the first member follows the last with no stop.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !showcase || featured.length === 0) {
      setCopyRepeats(1);
      return;
    }
    const group = viewport.querySelector<HTMLElement>('.leadership-carousel-group:not([aria-hidden="true"])');
    if (!group) return;
    const measure = () => {
      const groupWidth = group.getBoundingClientRect().width;
      if (groupWidth > 0) setCopyRepeats(Math.max(1, Math.min(8, Math.ceil(viewport.clientWidth / groupWidth))));
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(viewport);
    observer?.observe(group);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [featured, showcase]);
  if (!showcase) return null;
  const duration = Number.isFinite(showcase.speedSeconds) ? Math.min(80, Math.max(12, showcase.speedSeconds)) : 32;
  const scroll = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
    viewport.scrollBy({ left: direction * Math.max(250, Math.round(viewport.clientWidth * .72)), behavior: reducedMotion ? 'auto' : 'smooth' });
  };
  return <section className="leadership-showcase" id="home-leadership" aria-labelledby="leadership-showcase-title">
    <div className="leadership-showcase-pattern" aria-hidden="true" />
    <div className="leadership-showcase-heading page-container"><p className="leadership-eyebrow"><span />{showcase.eyebrow}</p><h2 id="leadership-showcase-title">{showcase.headline}</h2><p>{showcase.description}</p>
      <div className="leadership-showcase-actions"><a className="leadership-directory-link" href="/leadership">Meet our leadership and team <ArrowUpRight size={15} /></a>{featured.length > 0 && <div className="leadership-carousel-controls" role="group" aria-label="Browse featured team members"><button type="button" onClick={() => scroll(-1)} aria-label="Previous team members"><ArrowLeft size={17} /></button><button type="button" onClick={() => scroll(1)} aria-label="Next team members"><ArrowRight size={17} /></button></div>}</div>
    </div>
    {featured.length ? <div className="leadership-carousel-viewport" ref={viewportRef} role="region" aria-label="Featured EVFC leadership and team members" tabIndex={0}>
      <div className={`leadership-carousel-track leadership-carousel-${showcase.direction.toLowerCase()}`} style={{ '--leadership-loop-duration': `${duration * copyRepeats}s` } as CSSProperties}>
        {[0, 1].map((half) => (
          <div className="leadership-carousel-group" key={half} aria-hidden={half === 1 ? true : undefined}>
            {Array.from({ length: copyRepeats }, (_, copy) => featured.map((member) => <LeadershipCard key={`${half}-${copy}-${member.slug}`} member={member} duplicate={half === 1 || copy > 0} />))}
          </div>
        ))}
      </div>
    </div> : <p className="leadership-showcase-empty" role="status">Only appointed people with approved profiles will appear here after EVFC confirms and publishes them.</p>}
  </section>;
}

function LeadershipCard({ member, duplicate = false }: { member: PublicTeamMember; duplicate?: boolean }) {
  const tabIndex = duplicate ? -1 : undefined;
  const profilePath = `/leadership/${encodeURIComponent(member.slug)}`;
  return <article className={`leadership-card${member.category === 'founders-executive' ? ' leadership-card-executive' : ''}`}>
    <a className="leadership-card-portrait" href={profilePath} tabIndex={tabIndex} aria-label={`View ${member.fullName}'s profile`}>
      <img src={member.portraitUrl} alt={`Portrait of ${member.fullName}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      <span className="leadership-portrait-shade" aria-hidden="true" />
      <span className="leadership-portrait-category">{member.categoryName}</span>
    </a>
    <div className="leadership-card-body"><p className="leadership-card-title">{member.title}</p><h3><a href={profilePath} tabIndex={tabIndex}>{member.fullName}</a></h3>{member.department && <span className="leadership-card-department">{member.department}</span>}<p className="leadership-card-summary">{member.summary}</p>
      <div className="leadership-card-links">{member.linkedinUrl && <a href={member.linkedinUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" tabIndex={tabIndex} aria-label={`${member.fullName} on LinkedIn`}><Linkedin size={14} /> LinkedIn</a>}{member.publicEmail && <a href={`mailto:${member.publicEmail}`} tabIndex={tabIndex} aria-label={`Email ${member.fullName}`}><Mail size={14} /> Email</a>}</div>
      <a className="leadership-profile-link" href={profilePath} tabIndex={tabIndex}>View full profile <ArrowUpRight size={14} /></a>
    </div>
  </article>;
}

export function LeadershipDirectoryPage({ data }: { data: PublicLeadershipData | null }) {
  const members = data?.members || [];
  const categories = data?.categories ?? defaultLeadershipCategories;
  const [activeCategory, setActiveCategory] = useState('all');
  useEffect(() => {
    applyPageSeo({ title: 'Leadership & Our Team — EVFC', description: 'Meet the appointed leaders and team members of Elegant Vision Foundation & Charity. Only approved, published profiles appear here.', pathname: window.location.pathname });
  }, []);
  const categoriesWithMembers = useMemo(() => [...categories]
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
    .map((category) => ({ ...category, count: members.filter((member) => member.category === category.slug).length }))
    .filter((category) => category.count > 0), [categories, members]);
  const effectiveCategory = activeCategory === 'all' || categoriesWithMembers.some((category) => category.slug === activeCategory) ? activeCategory : 'all';
  const visibleMembers = effectiveCategory === 'all' ? members : members.filter((member) => member.category === effectiveCategory);
  const activeCategoryName = categoriesWithMembers.find((category) => category.slug === effectiveCategory)?.name;
  return <main id="main-content" className="leadership-directory-page">
    <section className="leadership-directory-hero"><div className="page-container"><p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> LEADERSHIP &amp; OUR TEAM</p><h1>Meet the people behind the vision.</h1><p>Leadership, governance and service shaped by purpose. We publish profiles only after appointments and profile details are confirmed and approved by EVFC.</p><a className="button button-gold" href="/#home-leadership">Featured team members <ArrowRight size={15} /></a></div><span className="leadership-directory-ornament" aria-hidden="true">EVFC</span></section>
    <div className="leadership-directory-content page-container">
      <div className="leadership-directory-intro"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> PEOPLE, PURPOSE &amp; ACCOUNTABILITY</p><h2>A team built around <em>care and responsibility.</em></h2><p>Our structure can include founders, trustees, advisors, executives, department heads, programme leaders, staff and volunteers. A title or category does not appear until someone has actually been appointed and their profile is approved for publication.</p></div>
      {!members.length && <div className="leadership-directory-empty" role="status"><span>EVFC · PEOPLE FIRST</span><h2>Our leadership profiles are being prepared with care.</h2><p>No appointments or profile details have been approved for public display yet. This directory will grow as EVFC verifies its leadership and team information.</p></div>}
      {members.length > 0 && <>
        <div className="leadership-filter-bar" role="group" aria-label="Filter team members by category">
          <button type="button" className={`leadership-filter-chip${effectiveCategory === 'all' ? ' is-active' : ''}`} aria-pressed={effectiveCategory === 'all'} onClick={() => setActiveCategory('all')}>All team members ({members.length})</button>
          {categoriesWithMembers.map((category) => (
            <button type="button" key={category.slug} className={`leadership-filter-chip${effectiveCategory === category.slug ? ' is-active' : ''}`} aria-pressed={effectiveCategory === category.slug} onClick={() => setActiveCategory(category.slug)}>{category.name} ({category.count})</button>
          ))}
        </div>
        <p className="leadership-filter-count" role="status">Showing {visibleMembers.length} of {members.length} team members{activeCategoryName ? ` in ${activeCategoryName}` : ''}</p>
        <div className="leadership-profile-grid">{visibleMembers.map((member) => <LeadershipCard key={member.slug} member={member} />)}</div>
      </>}
    </div>
  </main>;
}

export function LeadershipProfilePage({ member }: { member: PublicTeamMember }) {
  useEffect(() => {
    applyPageSeo({ title: `${member.fullName} · ${member.title} — EVFC`, description: member.summary, pathname: window.location.pathname });
  }, [member]);
  const socialLinks = [...(member.linkedinUrl ? [{ label: 'LinkedIn', url: member.linkedinUrl }] : []), ...member.socialLinks];
  return <main id="main-content" className="leadership-profile-page"><div className="page-container">
    <nav className="leadership-breadcrumb" aria-label="Breadcrumb"><a href="/leadership"><ArrowLeft size={14} /> Leadership &amp; team</a><span>/</span><span>{member.fullName}</span></nav>
    <article className="leadership-profile-hero"><div className="leadership-profile-portrait"><img src={member.portraitUrl} alt={`Portrait of ${member.fullName}`} fetchPriority="high" referrerPolicy="no-referrer" /></div><div className="leadership-profile-intro"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> {member.categoryName}</p><h1>{member.fullName}</h1><p className="leadership-profile-title">{member.title}</p>{member.department && <p className="leadership-profile-department">{member.department}</p>}<p className="leadership-profile-summary">{member.summary}</p><div className="leadership-profile-socials">{member.linkedinUrl && <a href={member.linkedinUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><Linkedin size={15} /> LinkedIn</a>}{member.publicEmail && <a href={`mailto:${member.publicEmail}`}><Mail size={15} /> Email</a>}{socialLinks.filter((link) => link.label.toLowerCase() !== 'linkedin').map((link) => <a key={`${link.label}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{link.label} <ArrowUpRight size={13} /></a>)}</div></div></article>
    <div className="leadership-profile-content"><section className="leadership-biography"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> PROFESSIONAL PROFILE</p><h2>A commitment to <em>meaningful service.</em></h2><p>{member.biography}</p></section><div className="leadership-profile-details"><ProfileDetail label="Qualifications" value={member.qualifications} /><ProfileDetail label="Relevant experience" value={member.experience} /><ProfileDetail label="Responsibilities at EVFC" value={member.responsibilities} /><ProfileDetail label="Areas of expertise" value={member.expertise} /><ProfileDetail label="Verified achievements" value={member.achievements} /></div></div>
    <a className="leadership-back-link" href="/leadership"><ArrowLeft size={15} /> Back to leadership &amp; team</a>
  </div></main>;
}

function ProfileDetail({ label, value }: { label: string; value: string | null }) {
  if (!value?.trim()) return null;
  return <section className="leadership-profile-detail"><span>{label}</span><p>{value}</p></section>;
}

export function LeadershipProfileLoading() {
  return <main id="main-content" className="leadership-profile-state"><div className="page-container" role="status"><span className="leadership-profile-state-mark">EVFC</span><h1>Loading approved profile…</h1><p>We’re retrieving the published team profile.</p></div></main>;
}

export function LeadershipNotFound() {
  return <main id="main-content" className="leadership-profile-state"><div className="page-container"><span className="leadership-profile-state-mark">EVFC</span><h1>Profile not available</h1><p>This profile is not published or the address may have changed.</p><a className="button button-dark" href="/leadership">Return to the leadership directory <ArrowLeft size={15} /></a></div></main>;
}
