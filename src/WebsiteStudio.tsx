import { type ChangeEvent, type CSSProperties, type FormEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Building2, Check, Copy, Eye, FileText, ImagePlus, Layers3, Link2, Plus, RotateCcw, Save, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import {
  type AnnouncementBarConfig,
  announcementBarColors,
  announcementColorHex,
  announcementColorLabels,
  defaultAnnouncementBar,
  getAnnouncementBarStatus,
  getAnnouncementBarTheme,
  validateAnnouncementBar,
} from './announcement-bar';
import { getEventDisplayStatus, getVisitorTimeZone, isValidTimeZone, wallTimeToDate, wallTimeValueInTimeZone } from './eventCountdown';
import { EventStatusBadge } from './EventCountdown';

type CmsArea = 'PAGES' | 'MEDIA' | 'POSTS' | 'BRAND' | 'NAVIGATION' | 'SETTINGS' | 'CAMPAIGNS' | 'PARTNERS' | 'LEADERSHIP' | 'IMPACT' | 'EVENTS' | 'GALLERY';
type StudioGrant = { area: CmsArea; canEdit: boolean; canPublish: boolean };
type StudioUser = { id: string; fullName: string; email: string; role: string; cmsPermissions?: StudioGrant[] };
type Section = { type?: 'text' | 'image' | 'video' | 'cta' | 'columns'; heading?: string; body?: string; imageUrl?: string | null; imageAlt?: string | null; videoUrl?: string | null; linkLabel?: string | null; href?: string | null; items?: { heading: string; body: string }[] };
type Page = { id: string; slug: string; title: string; content: { introduction?: string; sections?: Section[] }; status: string; metaTitle: string | null; metaDescription: string | null; scheduledAt: string | null; publishedAt: string | null; updatedAt: string; hasUnpublishedChanges?: boolean };
type Category = { id: string; name: string; slug: string; _count?: { posts: number } };
type Post = { id: string; slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; videoUrl: string | null; sortOrder: number; showOnHomepage: boolean; categoryId: string | null; category?: Category | null; status: string; metaTitle: string | null; metaDescription: string | null; scheduledAt: string | null; publishedAt: string | null; updatedAt: string; hasUnpublishedChanges?: boolean };
type Story = { id: string; slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; status: string; factsVerifiedAt: string | null; consentVerifiedAt: string | null; publishedAt: string | null };
type MediaAsset = { id: string; originalName: string; mimeType: string; sizeBytes: number; altText: string | null; isPublic: boolean; createdAt: string; url: string };
type Partner = { id: string; name: string; description: string | null; websiteUrl: string | null; logoUrl: string | null; sortOrder: number; isEnabled: boolean; showOnHomepage: boolean; status: string; publishedAt: string | null; updatedAt: string; hasUnpublishedChanges?: boolean };
type PartnerShowcase = { id: string; eyebrow: string; headline: string; description: string; direction: 'LEFT' | 'RIGHT'; speedSeconds: number; layout: 'CAROUSEL' | 'GRID'; status: string; publishedAt: string | null; hasUnpublishedChanges?: boolean };
type EventRecord = { id: string; slug: string; title: string; summary: string | null; description: string | null; location: string | null; address: string | null; startsAt: string; endsAt: string | null; timezone: string; meetingUrl: string | null; registrationUrl: string | null; imageUrl: string | null; featuredOnHomepage: boolean; status: string; scheduledAt: string | null; publishedAt: string | null; updatedAt: string };
type GalleryImageRecord = { id: string; imageUrl: string; altText: string; caption: string | null; sortOrder: number; consentVerifiedAt: string | null; status: string; publishedAt: string | null; updatedAt: string };
type ImpactMetric = { id: string; key: string; label: string; value: string; unit: string | null; periodStart: string | null; periodEnd: string | null; sourceReference: string; verifiedAt: string | null; status: string; updatedAt: string };
type ImpactReport = { id: string; title: string; reportingYear: number; fileUrl: string; status: string; reviewedAt: string | null; publishedAt: string | null; updatedAt: string };
type TeamSocialLink = { label: string; url: string };
type TeamCategory = { id: string; slug: string; name: string; description: string | null; sortOrder: number; _count?: { teamMembers: number } };
type TeamMember = { id: string; slug: string; fullName: string; title: string; category: string; categoryName: string; categoryOrder: number; department: string | null; summary: string; biography: string; portraitUrl: string | null; qualifications: string | null; experience: string | null; responsibilities: string | null; expertise: string | null; achievements: string | null; linkedinUrl: string | null; publicEmail: string | null; socialLinks: TeamSocialLink[]; sortOrder: number; isEnabled: boolean; featuredOnHomepage: boolean; status: string; publishedAt: string | null; updatedAt: string; hasUnpublishedChanges?: boolean };
type LeadershipShowcase = { id: string; eyebrow: string; headline: string; description: string; direction: 'LEFT' | 'RIGHT'; speedSeconds: number; status: string; publishedAt: string | null; hasUnpublishedChanges?: boolean };
type Revision = { id: string; version: number; snapshot: Record<string, unknown>; createdAt: string; createdBy: { fullName: string; email: string } | null };
type NavigationLink = { label: string; href: string };
type NavigationGroup = { title: string; links: NavigationLink[] };
type Navigation = { main: NavigationGroup[]; footer: NavigationGroup[] };
type Brand = { palette: 'forest' | 'ocean' | 'copper' | 'sand'; tagline: string };
type WebsiteSettings = { announcement: string; contactEmail: string; newsletterKicker?: string; newsletterTitle?: string; newsletterDescription?: string; newsletterConsent?: string };
type Props = {
  user: StudioUser;
  data: Record<string, unknown>;
  mutate: (path: string, body: unknown, method?: string) => Promise<boolean>;
  refresh: () => void;
  setFlash: (message: string) => void;
};

type StudioTab = 'pages' | 'media' | 'posts' | 'partners' | 'leadership' | 'impact' | 'events' | 'gallery' | 'brand' | 'navigation' | 'settings';
const areaTabs: { id: StudioTab; label: string; area: CmsArea }[] = [
  { id: 'pages', label: 'Pages & Sections', area: 'PAGES' },
  { id: 'media', label: 'Media Library', area: 'MEDIA' },
  { id: 'posts', label: 'Topics & News', area: 'POSTS' },
  { id: 'partners', label: 'Partners & Sponsors', area: 'PARTNERS' },
  { id: 'leadership', label: 'Leadership & Team', area: 'LEADERSHIP' },
  { id: 'impact', label: 'Impact & Reports', area: 'IMPACT' },
  { id: 'events', label: 'Events', area: 'EVENTS' },
  { id: 'gallery', label: 'Gallery', area: 'GALLERY' },
  { id: 'brand', label: 'Brand & Design', area: 'BRAND' },
  { id: 'navigation', label: 'Navigation', area: 'NAVIGATION' },
  { id: 'settings', label: 'Website Settings', area: 'SETTINGS' },
];
const allCmsAreas: { id: CmsArea; label: string }[] = [
  { id: 'PAGES', label: 'Pages & Sections' }, { id: 'MEDIA', label: 'Media Library' }, { id: 'POSTS', label: 'Posts & News' },
  { id: 'PARTNERS', label: 'Partners & Sponsors' }, { id: 'LEADERSHIP', label: 'Leadership & Team' }, { id: 'IMPACT', label: 'Impact & Reports' }, { id: 'EVENTS', label: 'Events' }, { id: 'GALLERY', label: 'Gallery' }, { id: 'BRAND', label: 'Brand & Design' }, { id: 'NAVIGATION', label: 'Navigation' }, { id: 'SETTINGS', label: 'Website Settings' }, { id: 'CAMPAIGNS', label: 'Campaigns & Programmes' },
];
const paletteOptions: { id: Brand['palette']; label: string; color: string; description: string }[] = [
  { id: 'forest', label: 'Forest', color: '#274d3e', description: 'EVFC evergreen with warm gold' },
  { id: 'ocean', label: 'Ocean', color: '#24546b', description: 'Deep blue with calm jade' },
  { id: 'copper', label: 'Copper', color: '#70452f', description: 'Earthy copper and soft cream' },
  { id: 'sand', label: 'Sand', color: '#74633f', description: 'Warm neutral and olive' },
];

function hasArea(user: StudioUser, area: CmsArea) {
  return user.role === 'SUPER_ADMIN' || Boolean(user.cmsPermissions?.some((grant) => grant.area === area && (grant.canEdit || grant.canPublish)));
}
function canPublish(user: StudioUser, area: CmsArea) {
  return user.role === 'SUPER_ADMIN' || Boolean(user.cmsPermissions?.some((grant) => grant.area === area && grant.canPublish));
}
function dateLabel(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function shortError(error: unknown) { return error instanceof Error ? error.message : 'The request could not be completed.'; }
function jsonBody(value: unknown) { return JSON.stringify(value); }

async function studioRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof File) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
  if (response.status === 204) return undefined as T;
  let payload: T & { error?: string; message?: string };
  try { payload = await response.json() as T & { error?: string; message?: string }; }
  catch { throw new Error('The server returned an unreadable response.'); }
  if (!response.ok) throw new Error(payload.message || payload.error || `Request failed (${response.status})`);
  return payload;
}

export function WebsiteStudioPanel({ user, data, mutate, refresh, setFlash }: Props) {
  const availableTabs = useMemo(() => areaTabs.filter((tab) => hasArea(user, tab.area)), [user]);
  const [tab, setTab] = useState<StudioTab>(availableTabs[0]?.id || 'pages');
  useEffect(() => { if (!availableTabs.some((item) => item.id === tab)) setTab(availableTabs[0]?.id || 'pages'); }, [availableTabs, tab]);
  const pages = (data.pages as Page[] | undefined) || [];
  const posts = (data.posts as Post[] | undefined) || [];
  const categories = (data.categories as Category[] | undefined) || [];
  const stories = (data.stories as Story[] | undefined) || [];
  const media = (data.media as MediaAsset[] | undefined) || [];
  const partners = (data.partners as Partner[] | undefined) || [];
  const partnerShowcase = (data.partnerShowcase as PartnerShowcase | undefined) || { id: 'homepage', eyebrow: 'PARTNERS IN PURPOSE', headline: 'Together, We Create a Greater Impact.', description: 'EVFC works alongside organizations, institutions, businesses, and individuals who share our commitment to transforming lives, empowering communities, and building a brighter future.', direction: 'LEFT', speedSeconds: 32, layout: 'CAROUSEL', status: 'DRAFT', publishedAt: null };
  const teamMembers = (data.teamMembers as TeamMember[] | undefined) || [];
  const teamCategories = (data.teamCategories as TeamCategory[] | undefined) || [];
  const leadershipShowcase = (data.leadershipShowcase as LeadershipShowcase | undefined) || { id: 'homepage', eyebrow: 'MEET THE PEOPLE BEHIND THE VISION', headline: 'Leadership Driven by Purpose. People United by Impact.', description: 'Behind every meaningful change is a team of passionate individuals committed to making a difference. Meet the leadership and dedicated people driving the mission of Elegant Vision Foundation & Charity.', direction: 'LEFT', speedSeconds: 32, status: 'DRAFT', publishedAt: null };
  const impactMetrics = (data.impactMetrics as ImpactMetric[] | undefined) || [];
  const impactReports = (data.impactReports as ImpactReport[] | undefined) || [];
  const events = (data.events as EventRecord[] | undefined) || [];
  const galleryImages = (data.galleryImages as GalleryImageRecord[] | undefined) || [];
  const settings = (data.studioSettings as WebsiteSettings | undefined) || { announcement: '', contactEmail: '', newsletterKicker: '', newsletterTitle: '', newsletterDescription: '', newsletterConsent: '' };
  const announcementBar = (data.announcementBar as AnnouncementBarConfig | undefined) || null;
  const brand = (data.brand as Brand | undefined) || { palette: 'forest', tagline: '' };
  const navigation = (data.navigation as Navigation | undefined) || { main: [], footer: [] };
  const permissionUsers = (data.cmsUsers as StudioUser[] | undefined) || [];
  return <div className="studio-shell">
    <section className="dashboard-panel studio-panel">
      <div className="studio-heading"><div><p className="dashboard-section-kicker">EVFC · WEBSITE STUDIO</p><h2>Shape your public website</h2><p>Write and review content, use approved layouts, and publish safely without changing application code.</p></div><span className="studio-security-mark"><ShieldCheck size={17} /> Area-based permissions</span></div>
      <div className="studio-tabs" role="tablist" aria-label="Website Studio areas">
        {availableTabs.map((item) => <button key={item.id} className={`studio-tab${tab === item.id ? ' active' : ''}`} role="tab" aria-selected={tab === item.id} type="button" onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>
      {tab === 'pages' && hasArea(user, 'PAGES') && <PagesTab pages={pages} media={media} user={user} mutate={mutate} />}
      {tab === 'media' && hasArea(user, 'MEDIA') && <MediaTab media={media} refresh={refresh} setFlash={setFlash} />}
      {tab === 'posts' && hasArea(user, 'POSTS') && <PostsTab posts={posts} categories={categories} stories={stories} media={media} user={user} mutate={mutate} />}
      {tab === 'partners' && hasArea(user, 'PARTNERS') && <PartnersTab partners={partners} showcase={partnerShowcase} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {tab === 'leadership' && hasArea(user, 'LEADERSHIP') && <LeadershipTab members={teamMembers} categories={teamCategories} showcase={leadershipShowcase} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {tab === 'impact' && hasArea(user, 'IMPACT') && <ImpactTab metrics={impactMetrics} reports={impactReports} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {tab === 'events' && hasArea(user, 'EVENTS') && <EventsTab events={events} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {tab === 'gallery' && hasArea(user, 'GALLERY') && <GalleryTab images={galleryImages} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {tab === 'brand' && hasArea(user, 'BRAND') && <BrandTab brand={brand} mutate={mutate} />}
      {tab === 'navigation' && hasArea(user, 'NAVIGATION') && <NavigationTab navigation={navigation} mutate={mutate} />}
      {tab === 'settings' && hasArea(user, 'SETTINGS') && <SettingsTab settings={settings} announcementBar={announcementBar} permissionUsers={permissionUsers} user={user} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
    </section>
    <div className="studio-footnote"><ShieldCheck size={15} /><span>Published donation totals remain calculated only from verified payment records. Website copy cannot edit financial ledger data.</span></div>
  </div>;
}

function PagesTab({ pages, media, user, mutate }: { pages: Page[]; media: MediaAsset[]; user: StudioUser; mutate: Props['mutate'] }) {
  const [editorPage, setEditorPage] = useState<Page | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const publishAccess = canPublish(user, 'PAGES');
  const create = () => { setEditorPage(null); setEditorOpen(true); };
  const edit = (page: Page) => { setEditorPage(page); setEditorOpen(true); };
  const remove = async (page: Page) => {
    if (!window.confirm(`Delete “${page.title}”? This removes it from the public website and cannot be undone. Revisions remain in the audit trail.`)) return;
    await mutate(`/api/admin/content/studio/pages/${page.id}`, {}, 'DELETE');
  };
  return <div className="studio-area-content">
    <div className="studio-area-intro"><div><h3>Pages &amp; Sections</h3><p>Create a new page, or update existing content with safe, reusable layouts. The homepage uses the reserved <code>home</code> address.</p></div><button className="dashboard-button dashboard-button-primary" type="button" onClick={create}><Plus size={15} /> New page</button></div>
    <div className="studio-list">
      {pages.length ? pages.map((page) => <article className="studio-item" key={page.id}>
        <div className="studio-item-main"><div className="studio-item-title"><strong>{page.title}</strong><StudioStatus status={page.status} /></div><span>/{page.slug} · edited {dateLabel(page.updatedAt)}{page.scheduledAt ? ` · scheduled ${dateLabel(page.scheduledAt)}` : ''}</span>{page.hasUnpublishedChanges && <small className="studio-draft-note">Live version remains public · unpublished edits saved</small>}</div>
        <div className="studio-item-actions"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => edit(page)}>Edit &amp; preview</button><button type="button" className="dashboard-button dashboard-button-secondary" aria-label={`Duplicate ${page.title}`} title="Duplicate page" onClick={() => void mutate(`/api/admin/content/studio/pages/${page.id}/duplicate`, {}, 'POST')}><Copy size={14} /> Duplicate</button>
          {publishAccess && <>{(page.status !== 'PUBLISHED' || page.hasUnpublishedChanges) && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/pages/${page.id}`, { status: 'PUBLISHED' }, 'PATCH')}>{page.status === 'PUBLISHED' ? 'Publish edits' : 'Publish'}</button>}{page.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/pages/${page.id}`, { status: 'DRAFT' }, 'PATCH')}>Unpublish</button>}</>}
          <button type="button" className="studio-icon-button studio-danger" title="Delete page" aria-label={`Delete ${page.title}`} onClick={() => void remove(page)}><Trash2 size={15} /></button></div>
      </article>) : <div className="studio-empty"><Layers3 size={22} /><strong>Your page library is ready.</strong><span>Create your first page draft or build a homepage override.</span></div>}
    </div>
    {editorOpen && <PageEditor key={editorPage?.id || 'new'} page={editorPage} media={media} publishAccess={publishAccess} onCancel={() => setEditorOpen(false)} mutate={mutate} />}
    <div className="dashboard-info-note"><ShieldCheck size={16} /><span>Text is rendered as text. Video embeds accept only YouTube or Vimeo links; arbitrary HTML and scripts are not allowed.</span></div>
  </div>;
}

function PageEditor({ page, media, publishAccess, onCancel, mutate }: { page: Page | null; media: MediaAsset[]; publishAccess: boolean; onCancel: () => void; mutate: Props['mutate'] }) {
  const [slug, setSlug] = useState(page?.slug || '');
  const [title, setTitle] = useState(page?.title || '');
  const [introduction, setIntroduction] = useState(page?.content.introduction || '');
  const [sections, setSections] = useState<Section[]>(page?.content.sections?.map((item) => ({ type: 'text', ...item })) || []);
  const [metaTitle, setMetaTitle] = useState(page?.metaTitle || '');
  const [metaDescription, setMetaDescription] = useState(page?.metaDescription || '');
  const [schedule, setSchedule] = useState('');
  const [preview, setPreview] = useState(false);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [showRevisions, setShowRevisions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isHome = slug === 'home';
  const updateSection = (index: number, patch: Partial<Section>) => setSections((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  const moveSection = (index: number, offset: number) => setSections((items) => { const next = [...items]; const to = index + offset; if (to < 0 || to >= next.length) return next; [next[index], next[to]] = [next[to], next[index]]; return next; });
  const payload = () => ({ slug: slug.trim(), title: title.trim(), content: { introduction: introduction.trim(), sections }, metaTitle: metaTitle.trim() || null, metaDescription: metaDescription.trim() || null });
  const save = async (event: FormEvent<HTMLFormElement>, mode: 'draft' | 'publish' | 'schedule' = 'draft') => {
    event.preventDefault(); setBusy(true); setError('');
    const data = payload();
    const path = page ? `/api/admin/content/studio/pages/${page.id}` : '/api/admin/content/studio/pages';
    const method = page ? 'PATCH' : 'POST';
    const next = { ...data, ...(mode === 'publish' && publishAccess ? { status: 'PUBLISHED' } : {}), ...(mode === 'schedule' && page && schedule ? { status: 'SCHEDULED', scheduledAt: new Date(schedule).toISOString() } : {}) };
    const ok = await mutate(path, next, method);
    setBusy(false);
    if (ok) onCancel(); else setError('Could not save this page. Check the address, title, section text, and your assigned permission.');
  };
  const openRevisions = async () => {
    if (!page) return;
    setError('');
    try { const result = await studioRequest<{ revisions: Revision[] }>(`/api/admin/content/studio/pages/${page.id}/revisions`); setRevisions(result.revisions); setShowRevisions((value) => !value); }
    catch (reason) { setError(shortError(reason)); }
  };
  const restore = async (revision: Revision) => {
    if (!page || !window.confirm(`Restore revision ${revision.version}? This will replace the current page content.`)) return;
    const ok = await mutate(`/api/admin/content/studio/pages/${page.id}/restore/${revision.id}`, {}, 'POST');
    if (ok) onCancel();
  };
  return <form className="studio-editor" onSubmit={(event) => void save(event)}>
    <div className="studio-editor-head"><div><span className="dashboard-section-kicker">{page ? 'PAGE WORKSPACE' : 'NEW PAGE DRAFT'}</span><h4>{page ? `Edit ${page.title}` : 'Build a page'}</h4><p>Arrange approved sections, then preview the page before saving or publishing.</p></div><button type="button" className="studio-icon-button" aria-label="Close editor" onClick={onCancel}><X size={17} /></button></div>
    <div className="studio-form-grid"><label>Page title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} minLength={3} required /></label><label>URL slug<input value={slug} onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'))} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={180} placeholder="our-approach" required /><small>{isHome ? 'Homepage override' : `Public URL: /${slug || 'your-page'}`}</small></label><label className="studio-wide">Introduction / hero summary<textarea value={introduction} onChange={(event) => setIntroduction(event.target.value)} rows={3} maxLength={4000} placeholder="A concise, approved description." /></label></div>
    <div className="studio-section-builder"><div className="studio-section-builder-head"><div><h5>Page sections</h5><p>Use move buttons to set visual order. All content stays inside approved components.</p></div><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setSections((items) => [...items, { type: 'text', heading: '', body: '' }])}><Plus size={14} /> Add section</button></div>
      {sections.map((section, index) => <article className="studio-block-editor" key={`${index}-${section.type}`}><div className="studio-block-title"><strong>Section {String(index + 1).padStart(2, '0')}</strong><div><button type="button" className="studio-icon-button" disabled={index === 0} title="Move up" aria-label={`Move section ${index + 1} up`} onClick={() => moveSection(index, -1)}><ArrowUp size={14} /></button><button type="button" className="studio-icon-button" disabled={index === sections.length - 1} title="Move down" aria-label={`Move section ${index + 1} down`} onClick={() => moveSection(index, 1)}><ArrowDown size={14} /></button><button type="button" className="studio-icon-button studio-danger" title="Remove section" aria-label={`Remove section ${index + 1}`} onClick={() => setSections((items) => items.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></button></div></div>
        <div className="studio-form-grid"><label>Approved layout<select value={section.type || 'text'} onChange={(event) => updateSection(index, { type: event.target.value as Section['type'] })}><option value="text">Text section</option><option value="image">Image feature</option><option value="video">Approved video embed</option><option value="cta">Call to action</option></select></label><label>Section heading<input value={section.heading || ''} onChange={(event) => updateSection(index, { heading: event.target.value })} maxLength={180} /></label>
          {(section.type || 'text') !== 'image' && (section.type || 'text') !== 'video' && <label className="studio-wide">Section copy<textarea value={section.body || ''} onChange={(event) => updateSection(index, { body: event.target.value })} rows={4} maxLength={8000} /></label>}
          {section.type === 'image' && <><label className="studio-wide">Image URL<input value={section.imageUrl || ''} onChange={(event) => updateSection(index, { imageUrl: event.target.value })} placeholder="Choose from the Media Library or paste a trusted HTTPS image URL" /></label><label className="studio-wide">Use an uploaded image<select value={section.imageUrl || ''} onChange={(event) => updateSection(index, { imageUrl: event.target.value || null })}><option value="">Choose media…</option>{media.map((asset) => <option key={asset.id} value={asset.url}>{asset.originalName}{asset.isPublic ? '' : ' · draft media'}</option>)}</select></label><label className="studio-wide">Accessible image description<input value={section.imageAlt || ''} onChange={(event) => updateSection(index, { imageAlt: event.target.value })} maxLength={300} /></label></>}
          {section.type === 'video' && <><label className="studio-wide">YouTube or Vimeo URL<input value={section.videoUrl || ''} onChange={(event) => updateSection(index, { videoUrl: event.target.value })} placeholder="https://youtu.be/… or https://vimeo.com/…" /></label><label className="studio-wide">Video context<textarea value={section.body || ''} onChange={(event) => updateSection(index, { body: event.target.value })} rows={2} maxLength={8000} /></label></>}
          {section.type === 'cta' && <><label>Button label<input value={section.linkLabel || ''} onChange={(event) => updateSection(index, { linkLabel: event.target.value })} maxLength={100} /></label><label>Destination<input value={section.href || ''} onChange={(event) => updateSection(index, { href: event.target.value })} placeholder="/donate" maxLength={1000} /></label></>}
        </div>
      </article>)}
      {!sections.length && <p className="studio-small-note">No sections yet. Add one to start building the page.</p>}
    </div>
    <div className="studio-form-grid studio-seo-fields"><label>Search title<input value={metaTitle} onChange={(event) => setMetaTitle(event.target.value)} maxLength={180} placeholder={`${title || 'Page title'} — EVFC`} /></label><label>Search description<textarea value={metaDescription} onChange={(event) => setMetaDescription(event.target.value)} rows={2} maxLength={320} /></label></div>
    <div className="studio-editor-actions"><button type="button" className={`dashboard-button ${preview ? 'dashboard-button-primary' : 'dashboard-button-secondary'}`} onClick={() => setPreview((value) => !value)}><Eye size={15} /> {preview ? 'Hide preview' : 'Preview'}</button>{page && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void openRevisions()}><RotateCcw size={14} /> Version history</button>}{publishAccess && page && <label className="studio-schedule-input">Schedule publication<input type="datetime-local" value={schedule} onChange={(event) => setSchedule(event.target.value)} /></label>}{error && <p className="dashboard-form-error studio-error" role="alert">{error}</p>}<div className="studio-editor-submit"><button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft'} <Save size={14} /></button>{publishAccess && <>{page && schedule && <button type="button" className="dashboard-button dashboard-button-secondary" disabled={busy} onClick={() => void (async () => { setBusy(true); const ok = await mutate(`/api/admin/content/studio/pages/${page.id}`, { ...payload(), status: 'SCHEDULED', scheduledAt: new Date(schedule).toISOString() }, 'PATCH'); setBusy(false); if (ok) onCancel(); })()}>Schedule</button>}<button type="button" className="dashboard-button dashboard-button-primary" disabled={busy || !page && !introduction.trim() && sections.every((item) => !item.body?.trim())} onClick={(event) => { event.preventDefault(); void (async () => { setBusy(true); const data = payload(); const ok = await mutate(page ? `/api/admin/content/studio/pages/${page.id}` : '/api/admin/content/studio/pages', { ...data, ...(page ? { status: 'PUBLISHED' } : {}) }, page ? 'PATCH' : 'POST'); setBusy(false); if (ok) onCancel(); })(); }}>{page ? 'Save & publish' : 'Create draft'} <Check size={14} /></button></>}</div></div>
    {!page && publishAccess && <p className="studio-small-note">Save this new page first; you can publish or schedule it from its page row.</p>}
    {preview && <StudioPreview title={title || 'Page title'} introduction={introduction} sections={sections} />}
    {showRevisions && <section className="studio-revisions"><div className="studio-revisions-heading"><h5>Version history</h5><span>Newest version first · restore requires publish permission</span></div>{revisions.map((revision) => <article key={revision.id}><div><strong>Version {revision.version}</strong><span>{dateLabel(revision.createdAt)} · {revision.createdBy?.fullName || 'System'}</span></div><button type="button" className="dashboard-button dashboard-button-secondary" disabled={!publishAccess} onClick={() => void restore(revision)}>Restore</button></article>)}{!revisions.length && <p className="studio-small-note">No saved revisions yet.</p>}</section>}
  </form>;
}

function StudioPreview({ title, introduction, sections }: { title: string; introduction: string; sections: Section[] }) {
  return <section className="studio-preview"><div className="studio-preview-bar"><Eye size={14} /> PREVIEW · NOT PUBLIC</div><div className="studio-preview-body"><header><p>EVFC · FROM OUR FOUNDATION</p><h3>{title}</h3>{introduction && <p>{introduction}</p>}</header>{sections.map((section, index) => <PreviewSection key={index} section={section} />)}</div></section>;
}

function PreviewSection({ section }: { section: Section }) {
  const type = section.type || 'text';
  return <article className={`studio-preview-section studio-preview-${type}`}>{section.heading && <h4>{section.heading}</h4>}{section.body && <p>{section.body}</p>}{type === 'image' && section.imageUrl && <img src={section.imageUrl} alt={section.imageAlt || ''} />}{type === 'video' && section.videoUrl && <ApprovedVideo url={section.videoUrl} title={section.heading || 'EVFC video'} />}{type === 'cta' && section.href && <span className="studio-preview-cta">{section.linkLabel || 'Learn more'} <Link2 size={13} /></span>}</article>;
}

function ApprovedVideo({ url, title }: { url: string; title: string }) {
  const embed = safeEmbedUrl(url);
  if (!embed) return <p className="studio-small-note">Add an approved YouTube or Vimeo URL to preview the video.</p>;
  return <iframe className="studio-video-preview" src={embed} title={title} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />;
}
function safeEmbedUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (url.protocol !== 'https:') return '';
    if (host === 'youtu.be') { const id = url.pathname.slice(1).split('/')[0]; return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'youtube.com' || host === 'm.youtube.com') { const id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})$/)?.[1] || ''; return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'youtube-nocookie.com') { const id = url.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1] || ''; return id ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') { const id = url.pathname.match(/(?:^|\/)(\d{6,12})\/?$/)?.[1]; return id ? `https://player.vimeo.com/video/${id}` : ''; }
    return '';
  } catch { return ''; }
}

function MediaTab({ media, refresh, setFlash }: { media: MediaAsset[]; refresh: () => void; setFlash: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) return;
    setBusy(true);
    try {
      const result = await studioRequest<{ media: MediaAsset }>('/api/admin/content/studio/media', { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      setFlash('Image uploaded securely. It stays private until published content uses it.');
      formElement.reset();
      void result;
      refresh();
    } catch (reason) { setError(shortError(reason)); }
    finally { setBusy(false); }
  };
  const saveAlt = async (asset: MediaAsset) => {
    const altText = altDrafts[asset.id] ?? asset.altText ?? '';
    try { await studioRequest(`/api/admin/content/studio/media/${asset.id}`, { method: 'PATCH', body: jsonBody({ altText: altText.trim() || null }) }); setFlash('Media description saved.'); refresh(); }
    catch (reason) { setError(shortError(reason)); }
  };
  const remove = async (asset: MediaAsset) => {
    if (!window.confirm(`Delete ${asset.originalName}? Items in use cannot be deleted.`)) return;
    try { await studioRequest(`/api/admin/content/studio/media/${asset.id}`, { method: 'DELETE' }); setFlash('Unused media removed.'); refresh(); }
    catch (reason) { setError(shortError(reason)); }
  };
  const copyUrl = async (asset: MediaAsset) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${asset.url}`); setFlash('Media URL copied.'); }
    catch { setError('Clipboard access was blocked by the browser.'); }
  };
  return <div className="studio-area-content"><div className="studio-area-intro"><div><h3>Media Library</h3><p>Private-by-default image uploads. SVG, scripts, and unverified video files are not accepted.</p></div><span className="studio-media-count">{media.length} assets</span></div>
    <form className="studio-upload-card" onSubmit={upload}><span className="studio-upload-icon"><Upload size={18} /></span><div><strong>Upload an image</strong><small>JPG, PNG or WebP · up to 5 MB · no SVG</small></div><input name="file" type="file" accept="image/jpeg,image/png,image/webp" required /><button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload'} <ImagePlus size={15} /></button></form>
    {error && <p className="dashboard-form-error" role="alert">{error}</p>}
    <div className="studio-media-grid">{media.map((asset) => <article key={asset.id} className="studio-media-card"><div className="studio-media-image"><img src={`/api/admin/content/studio/media/${asset.id}/preview`} alt={asset.altText || asset.originalName} loading="lazy" /><span>{asset.isPublic ? 'PUBLIC' : 'PRIVATE DRAFT'}</span></div><div className="studio-media-meta"><strong title={asset.originalName}>{asset.originalName}</strong><small>{asset.mimeType} · {Math.max(1, Math.round(asset.sizeBytes / 1024))} KB</small><label>Accessible description<input value={altDrafts[asset.id] ?? asset.altText ?? ''} onChange={(event) => setAltDrafts((state) => ({ ...state, [asset.id]: event.target.value }))} maxLength={300} placeholder="Describe this image" /></label><div><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void saveAlt(asset)}>Save alt text</button><button type="button" className="studio-icon-button" title="Copy image URL" aria-label="Copy image URL" onClick={() => void copyUrl(asset)}><Copy size={14} /></button><button type="button" className="studio-icon-button studio-danger" title="Delete unused image" aria-label="Delete unused image" onClick={() => void remove(asset)}><Trash2 size={14} /></button></div></div></article>)}{!media.length && <div className="studio-empty"><ImagePlus size={22} /><strong>No images uploaded yet.</strong><span>Use the uploader to add an image to the library.</span></div>}</div>
  </div>;
}

function PostsTab({ posts, categories, stories, media, user, mutate }: { posts: Post[]; categories: Category[]; stories: Story[]; media: MediaAsset[]; user: StudioUser; mutate: Props['mutate'] }) {
  const [tab, setTab] = useState<'news' | 'stories' | 'topics'>('topics');
  const [editorPost, setEditorPost] = useState<Post | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const publishAccess = canPublish(user, 'POSTS');
  const displayedPosts = tab === 'topics' ? posts.filter((post) => post.category?.name === 'Our Voices for Humanity') : posts.filter((post) => post.category?.name !== 'Our Voices for Humanity');
  return <div className="studio-area-content"><div className="studio-area-intro"><div><h3>Humanitarian Topics &amp; Editorial</h3><p>Manage EVFC news, consent-reviewed stories and “Our Voices for Humanity” topics. Choose the Our Voices for Humanity category to publish and manage a dedicated editorial topic.</p></div><div className="studio-compact-tabs"><button type="button" className={tab === 'news' ? 'active' : ''} onClick={() => setTab('news')}>News &amp; articles</button><button type="button" className={tab === 'stories' ? 'active' : ''} onClick={() => setTab('stories')}>Community stories</button><button type="button" className={tab === 'topics' ? 'active' : ''} onClick={() => setTab('topics')}>Humanity topics</button></div></div>
    {tab !== 'stories' ? <><div className="studio-post-toolbar"><button type="button" className="dashboard-button dashboard-button-primary" onClick={() => { setEditorPost(null); setEditorOpen(true); }}><Plus size={15} /> {tab === 'topics' ? 'New humanitarian topic' : 'New article'}</button><CategoriesManager categories={categories} mutate={mutate} /></div><div className="studio-list">{(tab === 'topics' ? displayedPosts : tab === 'news' ? posts.filter((post) => post.category?.name !== 'Our Voices for Humanity') : []).map((post) => <article className="studio-item" key={post.id}><div className="studio-item-main"><div className="studio-item-title"><strong>{post.title}</strong><StudioStatus status={post.status} /></div><span>/{post.slug} · {post.category?.name || 'Uncategorised'} · edited {dateLabel(post.updatedAt)}{post.scheduledAt ? ` · scheduled ${dateLabel(post.scheduledAt)}` : ''}</span>{post.hasUnpublishedChanges && <small className="studio-draft-note">Published version remains public · draft edits saved</small>}</div><div className="studio-item-actions"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setEditorPost(post); setEditorOpen(true); }}>Edit &amp; preview</button><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/posts/${post.id}/duplicate`, {}, 'POST')}><Copy size={14} /> Duplicate</button>{publishAccess && <>{(post.status !== 'PUBLISHED' || post.hasUnpublishedChanges) && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/posts/${post.id}`, { status: 'PUBLISHED' }, 'PATCH')}>{post.status === 'PUBLISHED' ? 'Publish edits' : 'Publish'}</button>}{post.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/posts/${post.id}`, { status: 'DRAFT' }, 'PATCH')}>Unpublish</button>}</>}{publishAccess && <button className="studio-icon-button studio-danger" type="button" aria-label={`Delete ${post.title}`} onClick={() => { if (window.confirm(`Delete “${post.title}”?`)) void mutate(`/api/admin/content/studio/posts/${post.id}`, {}, 'DELETE'); }}><Trash2 size={14} /></button>}</div></article>)}{!posts.length && <div className="studio-empty"><FileText size={22} /><strong>{tab === 'topics' ? 'No humanitarian topics yet.' : 'No articles published yet.'}</strong><span>{tab === 'topics' ? 'Create a topic and assign it to the Our Voices for Humanity category.' : 'Draft your first news article and prepare it for review.'}</span></div>}</div>{editorOpen && <PostEditor key={editorPost?.id || 'new'} post={editorPost} categories={categories} media={media} publishAccess={publishAccess} onCancel={() => setEditorOpen(false)} mutate={mutate} />}</> : <StoriesManager stories={stories} user={user} mutate={mutate} open={storyOpen} setOpen={setStoryOpen} />}
  </div>;
}

function CategoriesManager({ categories, mutate }: { categories: Category[]; mutate: Props['mutate'] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); const formElement = event.currentTarget; const form = new FormData(formElement); const name = String(form.get('name') || '').trim(); const slug = String(form.get('slug') || '').trim();
    const path = editing ? `/api/admin/content/studio/categories/${editing.id}` : '/api/admin/content/studio/categories';
    const ok = await mutate(path, { name, slug }, editing ? 'PATCH' : 'POST');
    if (ok) { formElement.reset(); setEditing(null); setError(''); } else setError('Category name and address must be unique.');
  };
  const remove = async (category: Category) => {
    const count = category._count?.posts || 0;
    if (!window.confirm(`Delete “${category.name}”?${count ? ` Its ${count} article${count === 1 ? '' : 's'} will remain but become uncategorised.` : ''}`)) return;
    const ok = await mutate(`/api/admin/content/studio/categories/${category.id}`, {}, 'DELETE');
    if (ok && editing?.id === category.id) setEditing(null);
  };
  return <div className="studio-categories"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setOpen((value) => !value)}>Categories ({categories.length})</button>{open && <div className="studio-category-form"><form key={editing?.id || 'new'} onSubmit={submit}><label>{editing ? 'Edit category' : 'New category'}<input name="name" defaultValue={editing?.name || ''} minLength={2} maxLength={120} required placeholder="Community update" /></label><label>Category slug<input name="slug" defaultValue={editing?.slug || ''} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} required placeholder="community-update" /></label><div className="studio-category-actions"><button type="submit" className="dashboard-button dashboard-button-primary">{editing ? 'Save category' : 'Add category'}</button>{editing && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setEditing(null)}>Cancel edit</button>}</div></form>{error && <small className="dashboard-form-error">{error}</small>}<div className="studio-category-list">{categories.map((category) => <div className="studio-category-row" key={category.id}><span>{category.name} · {category._count?.posts || 0}</span><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setEditing(category); setError(''); }}>Edit</button><button type="button" className="studio-icon-button studio-danger" aria-label={`Delete ${category.name}`} title="Delete category" onClick={() => void remove(category)}><Trash2 size={13} /></button></div>)}</div></div>}</div>;
}

function PostEditor({ post, categories, media, publishAccess, onCancel, mutate }: { post: Post | null; categories: Category[]; media: MediaAsset[]; publishAccess: boolean; onCancel: () => void; mutate: Props['mutate'] }) {
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [schedule, setSchedule] = useState('');
  const saveForm = async (formElement: HTMLFormElement, mode: 'draft' | 'publish' | 'schedule') => {
    setError('');
    if (mode === 'schedule' && !schedule) { setError('Choose a future date and time first.'); return; }
    const form = new FormData(formElement);
    const imageUrl = String(form.get('imageUrl') || '').trim();
    const fields = {
      slug: String(form.get('slug') || '').trim(),
      title: String(form.get('title') || '').trim(),
      excerpt: String(form.get('excerpt') || '').trim(),
      body: String(form.get('body') || '').trim(),
      imageUrl: imageUrl || null,
      imageAlt: String(form.get('imageAlt') || '').trim() || null,
      videoUrl: String(form.get('videoUrl') || '').trim() || null,
      sortOrder: Math.max(0, Math.min(10000, Number(form.get('sortOrder') || 0))),
      showOnHomepage: form.get('showOnHomepage') === 'on',
      categoryId: String(form.get('categoryId') || '') || null,
      metaTitle: String(form.get('metaTitle') || '').trim() || null,
      metaDescription: String(form.get('metaDescription') || '').trim() || null,
      ...(mode === 'publish' && publishAccess ? { status: 'PUBLISHED' } : {}),
      ...(mode === 'schedule' && schedule ? { status: 'SCHEDULED', scheduledAt: new Date(schedule).toISOString() } : {}),
    };
    const ok = await mutate(post ? `/api/admin/content/studio/posts/${post.id}` : '/api/admin/content/studio/posts', fields, post ? 'PATCH' : 'POST');
    if (ok) onCancel(); else setError('Could not save the article. Check the address, required fields, category and your assigned permission.');
  };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void saveForm(event.currentTarget, 'draft'); };
  return <form className="studio-editor" onSubmit={submit}><div className="studio-editor-head"><div><span className="dashboard-section-kicker">{post ? 'NEWS ARTICLE' : 'NEW NEWS ARTICLE'}</span><h4>{post?.title || 'Write a news article'}</h4><p>Posts are saved as drafts. Add metadata and use safe image references.</p></div><button type="button" className="studio-icon-button" onClick={onCancel} aria-label="Close article editor"><X size={17} /></button></div><div className="studio-form-grid"><label>Article title<input name="title" defaultValue={post?.title || ''} minLength={3} maxLength={180} required /></label><label>URL slug<input name="slug" defaultValue={post?.slug || ''} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={180} required /></label><label className="studio-wide">Summary<input name="excerpt" defaultValue={post?.excerpt || ''} maxLength={400} required /></label><label>Category<select name="categoryId" defaultValue={post?.categoryId || ''}><option value="">Uncategorised</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label><label>Image URL<input name="imageUrl" defaultValue={post?.imageUrl || ''} placeholder="Optional HTTPS image" /></label><label className="studio-wide">Choose uploaded image<select value={post?.imageUrl || ''} onChange={(event) => { const input = event.currentTarget.form?.elements.namedItem('imageUrl') as HTMLInputElement | null; if (input) input.value = event.target.value; }}><option value="">Choose media…</option>{media.map((asset) => <option key={asset.id} value={asset.url}>{asset.originalName}</option>)}</select></label><label className="studio-wide">Image description<input name="imageAlt" defaultValue={post?.imageAlt || ''} maxLength={300} /></label><label className="studio-wide">Video URL (optional)<input name="videoUrl" defaultValue={post?.videoUrl || ''} placeholder="HTTPS MP4 / WebM URL" /></label><label>Editorial order<input name="sortOrder" type="number" min={0} max={10000} step={1} defaultValue={post?.sortOrder ?? 0} /></label><label className="studio-checkbox-label"><input name="showOnHomepage" type="checkbox" defaultChecked={post?.showOnHomepage ?? false} /> Feature on homepage</label><label className="studio-wide">Article body<textarea name="body" defaultValue={post?.body || ''} rows={8} maxLength={30000} required /></label><label>Search title<input name="metaTitle" defaultValue={post?.metaTitle || ''} maxLength={180} /></label><label>Search description<textarea name="metaDescription" defaultValue={post?.metaDescription || ''} rows={2} maxLength={320} /></label>{post && publishAccess && <label>Schedule publication<input type="datetime-local" value={schedule} onChange={(event) => setSchedule(event.target.value)} /></label>}</div>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="studio-editor-actions"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setPreview((value) => !value)}><Eye size={14} /> {preview ? 'Hide preview' : 'Preview'}</button><div className="studio-editor-submit"><button className="dashboard-button dashboard-button-secondary" type="submit">Save draft <Save size={14} /></button>{publishAccess && post && <>{schedule && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={(event) => { const form = event.currentTarget.form; if (form) void saveForm(form, 'schedule'); }}>Schedule</button>}<button type="button" className="dashboard-button dashboard-button-primary" onClick={(event) => { const form = event.currentTarget.form; if (form) void saveForm(form, 'publish'); }}>Save &amp; publish <Check size={14} /></button></>}</div></div>{preview && <article className="studio-preview"><div className="studio-preview-bar"><Eye size={14} /> PREVIEW · NOT PUBLIC</div><div className="studio-preview-body"><h3>{post?.title || 'Your article title'}</h3><p>{post?.excerpt || 'Article summary will appear here.'}</p><p>{post?.body || 'The saved article body will be rendered as ordinary text.'}</p></div></article>}</form>;
}

function StoriesManager({ stories, user, mutate, open, setOpen }: { stories: Story[]; user: StudioUser; mutate: Props['mutate']; open: boolean; setOpen: (value: boolean) => void }) {
  const [selected, setSelected] = useState<Story | null>(null);
  const [error, setError] = useState('');
  const [historyStory, setHistoryStory] = useState<Story | null>(null);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const isSuper = user.role === 'SUPER_ADMIN';
  const publishAccess = canPublish(user, 'POSTS');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const imageUrl = String(form.get('imageUrl') || '').trim();
    const payload = { ...(!selected ? { slug: String(form.get('slug') || '').trim() } : {}), title: String(form.get('title') || '').trim(), excerpt: String(form.get('excerpt') || '').trim(), body: String(form.get('body') || '').trim(), imageUrl: imageUrl || null, imageAlt: String(form.get('imageAlt') || '').trim() || null, ...(isSuper ? { verifyFacts: form.get('verifyFacts') === 'on', verifyConsent: form.get('verifyConsent') === 'on' } : {}) };
    const ok = await mutate(selected ? `/api/admin/content/stories/${selected.id}` : '/api/admin/content/stories', payload, selected ? 'PATCH' : 'POST');
    if (ok) { setOpen(false); setSelected(null); setError(''); } else setError('Could not save. Story verification is restricted to Super Admins.');
  };
  const publish = (story: Story) => void mutate(`/api/admin/content/stories/${story.id}`, { status: 'PUBLISHED' }, 'PATCH');
  const showHistory = async (story: Story) => {
    setHistoryError(''); setHistoryStory(story); setHistoryOpen(false); setOpen(false);
    try {
      const result = await studioRequest<{ revisions: Revision[] }>(`/api/admin/content/stories/${story.id}/revisions`);
      setRevisions(result.revisions); setHistoryOpen(true);
    } catch (reason) { setHistoryError(shortError(reason)); }
  };
  const restore = async (revision: Revision) => {
    if (!historyStory || !window.confirm(`Restore story revision ${revision.version}? This replaces the current story and its review state.`)) return;
    const ok = await mutate(`/api/admin/content/stories/${historyStory.id}/restore/${revision.id}`, {}, 'POST');
    if (ok) { setHistoryOpen(false); setHistoryStory(null); }
  };
  return <><div className="studio-area-intro"><div><h4>Consent-reviewed community stories</h4><p>Publication remains blocked until facts and informed consent are reviewed. Use only documented permission.</p></div><button className="dashboard-button dashboard-button-primary" type="button" onClick={() => { setSelected(null); setOpen(!open); setHistoryOpen(false); }}><Plus size={14} /> New story</button></div><div className="studio-list">{stories.map((story) => <article className="studio-item" key={story.id}><div className="studio-item-main"><div className="studio-item-title"><strong>{story.title}</strong><StudioStatus status={story.status} /></div><span>/{story.slug} · facts {story.factsVerifiedAt ? 'checked' : 'pending'} · consent {story.consentVerifiedAt ? 'checked' : 'pending'}</span></div><div className="studio-item-actions">{(story.status !== 'PUBLISHED' || publishAccess) && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setSelected(story); setOpen(true); setHistoryOpen(false); setError(''); }}>Edit</button>}<button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void showHistory(story)}><RotateCcw size={13} /> History</button>{publishAccess && story.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/stories/${story.id}`, { status: 'DRAFT' }, 'PATCH')}>Unpublish</button>}{publishAccess && story.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => publish(story)}>Publish</button>}</div></article>)}{!stories.length && <div className="studio-empty"><ShieldCheck size={22} /><strong>No stories are in the library yet.</strong><span>Publication requires actual facts and consent checks.</span></div>}</div>{historyError && <p className="dashboard-form-error" role="alert">{historyError}</p>}{historyOpen && historyStory && <section className="studio-revisions"><div className="studio-revisions-heading"><h5>Story history · {historyStory.title}</h5><span>Newest version first · restore requires publish permission</span></div>{revisions.map((revision) => <article key={revision.id}><div><strong>Version {revision.version}</strong><span>{dateLabel(revision.createdAt)} · {revision.createdBy?.fullName || 'System'}{typeof revision.snapshot.status === 'string' ? ` · ${revision.snapshot.status.toLowerCase().replaceAll('_', ' ')}` : ''}</span></div><button type="button" className="dashboard-button dashboard-button-secondary" disabled={!publishAccess} onClick={() => void restore(revision)}>Restore</button></article>)}{!revisions.length && <p className="studio-small-note">No saved revisions yet.</p>}</section>}{open && <form className="studio-editor" onSubmit={(event) => void submit(event)}><div className="studio-editor-head"><div><span className="dashboard-section-kicker">{selected ? 'EDIT COMMUNITY STORY' : 'NEW COMMUNITY STORY'}</span><h4>{selected?.title || 'Add a story'}</h4></div><button type="button" className="studio-icon-button" onClick={() => { setOpen(false); setSelected(null); }} aria-label="Close story editor"><X size={16} /></button></div><div className="studio-form-grid">{!selected && <label>URL slug<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" required /></label>}<label>Title<input name="title" defaultValue={selected?.title || ''} maxLength={180} required /></label><label className="studio-wide">Excerpt<input name="excerpt" defaultValue={selected?.excerpt || ''} maxLength={400} required /></label><label className="studio-wide">Story body<textarea name="body" defaultValue={selected?.body || ''} rows={7} required /></label><label>Image URL<input name="imageUrl" defaultValue={selected?.imageUrl || ''} /></label><label>Image description<input name="imageAlt" defaultValue={selected?.imageAlt || ''} maxLength={300} /></label></div>{isSuper && <div className="dashboard-verification-box"><p><strong>Super Admin review required.</strong> Only check these after reviewing evidence.</p><label><input type="checkbox" name="verifyFacts" defaultChecked={Boolean(selected?.factsVerifiedAt)} /> I checked facts and sources</label><label><input type="checkbox" name="verifyConsent" defaultChecked={Boolean(selected?.consentVerifiedAt)} /> I checked informed, documented consent</label></div>}{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="studio-editor-submit"><button className="dashboard-button dashboard-button-primary" type="submit">Save story</button><button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => { setOpen(false); setSelected(null); }}>Cancel</button></div></form>}</>;
}

function PartnersTab({ partners, showcase, user, mutate, refresh, setFlash }: { partners: Partner[]; showcase: PartnerShowcase; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [editorPartner, setEditorPartner] = useState<Partner | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [orderedIds, setOrderedIds] = useState<string[]>(partners.map((partner) => partner.id));
  const [eyebrow, setEyebrow] = useState(showcase.eyebrow);
  const [headline, setHeadline] = useState(showcase.headline);
  const [description, setDescription] = useState(showcase.description);
  const [direction, setDirection] = useState<PartnerShowcase['direction']>(showcase.direction);
  const [speedSeconds, setSpeedSeconds] = useState(showcase.speedSeconds);
  const [layout, setLayout] = useState<PartnerShowcase['layout']>(showcase.layout);
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const publishAccess = canPublish(user, 'PARTNERS');
  const serverOrder = partners.map((partner) => partner.id);
  const orderDirty = JSON.stringify(orderedIds) !== JSON.stringify(serverOrder);
  const orderedPartners = [...orderedIds.map((id) => partners.find((partner) => partner.id === id)).filter((partner): partner is Partner => Boolean(partner)), ...partners.filter((partner) => !orderedIds.includes(partner.id))];
  const previewPartners = orderedPartners.filter((partner) => partner.isEnabled && partner.showOnHomepage && partner.logoUrl);
  useEffect(() => setOrderedIds(partners.map((partner) => partner.id)), [partners]);
  useEffect(() => {
    setEyebrow(showcase.eyebrow); setHeadline(showcase.headline); setDescription(showcase.description);
    setDirection(showcase.direction); setSpeedSeconds(showcase.speedSeconds); setLayout(showcase.layout);
  }, [showcase]);
  const move = (index: number, offset: number) => setOrderedIds((items) => { const target = index + offset; if (target < 0 || target >= items.length) return items; const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; return next; });
  const saveOrder = async () => {
    const ok = await mutate('/api/admin/content/studio/partners/order', { ids: orderedIds }, 'PATCH');
    if (ok) setFlash('Partner order saved as a draft. Publish existing partner updates to make the new order public.');
  };
  const publishPending = async () => {
    const ok = await mutate('/api/admin/content/studio/partners/publish-pending', {}, 'POST');
    if (ok) setFlash('Published updates for partners that were already live. New partners still need individual approval.');
  };
  const saveShowcase = async (publish: boolean) => {
    setNotice(''); setError('');
    const ok = await mutate('/api/admin/content/studio/partners/showcase', { eyebrow, headline, description, direction, speedSeconds, layout, ...(publish ? { status: 'PUBLISHED' } : {}) }, 'PATCH');
    if (ok) setNotice(publish ? 'Showcase settings published.' : 'Showcase settings saved as a draft.');
    else setError('The showcase settings could not be saved. Check the fields and your permissions.');
  };
  const unpublishShowcase = async () => {
    if (!window.confirm('Unpublish the homepage partner showcase? Approved partners will no longer appear on the homepage.')) return;
    const ok = await mutate('/api/admin/content/studio/partners/showcase', { status: 'DRAFT' }, 'PATCH');
    if (ok) setNotice('The homepage showcase is unpublished.');
  };
  const create = () => { setEditorPartner(null); setEditorOpen(true); };
  const remove = async (partner: Partner) => {
    if (!window.confirm(`Delete “${partner.name}”? This removes it from the partner showcase.`)) return;
    await mutate(`/api/admin/content/studio/partners/${partner.id}`, {}, 'DELETE');
  };
  return <div className="studio-area-content studio-partners-area">
    <div className="studio-area-intro"><div><h3>Partners &amp; Sponsors Management</h3><p>Publish only organizations EVFC has genuinely partnered with, sponsored, supported, or formally collaborated with. Draft entries stay private until approved.</p></div><button className="dashboard-button dashboard-button-primary" type="button" onClick={create}><Plus size={15} /> Add partner</button></div>
    <section className="studio-form-card studio-partner-showcase-settings"><div className="studio-area-intro"><div><h4>Homepage showcase</h4><p>Edit the section copy and presentation. Saving a draft does not change the public website.</p>{showcase.hasUnpublishedChanges && <small className="studio-draft-note">The last published showcase remains public until these changes are published.</small>}</div><StudioStatus status={showcase.status} /></div>
      <form className="studio-form-grid" onSubmit={(event) => { event.preventDefault(); void saveShowcase(false); }}><label>Small uppercase heading<input value={eyebrow} onChange={(event) => setEyebrow(event.target.value.toUpperCase())} maxLength={80} required /></label><label>Main headline<input value={headline} onChange={(event) => setHeadline(event.target.value)} maxLength={180} required /></label><label className="studio-wide">Supporting paragraph<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={1200} required /></label><label>Carousel direction<select value={direction} onChange={(event) => setDirection(event.target.value as PartnerShowcase['direction'])}><option value="LEFT">Move left</option><option value="RIGHT">Move right</option></select></label><label>Display layout<select value={layout} onChange={(event) => setLayout(event.target.value as PartnerShowcase['layout'])}><option value="CAROUSEL">Continuous carousel</option><option value="GRID">Static logo grid</option></select></label><label className="studio-wide studio-partner-speed">Animation speed <strong>{speedSeconds} seconds per loop</strong><input type="range" min={12} max={80} value={speedSeconds} onChange={(event) => setSpeedSeconds(Number(event.target.value))} aria-label="Carousel loop duration in seconds" /><small>Lower values move faster. Reduced-motion preferences and touch scrolling are respected.</small></label><div className="studio-wide studio-editor-actions"><div className="studio-editor-submit"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setPreview((value) => !value)}><Eye size={14} /> {preview ? 'Hide preview' : 'Preview changes'}</button><button type="submit" className="dashboard-button dashboard-button-secondary"><Save size={14} /> Save draft</button>{publishAccess && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveShowcase(true)}><Check size={14} /> Publish showcase</button>}</div>{publishAccess && showcase.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void unpublishShowcase()}>Unpublish showcase</button>}</div>{notice && <p className="studio-success-note studio-wide" role="status">{notice}</p>}{error && <p className="dashboard-form-error studio-wide" role="alert">{error}</p>}</form>
      {preview && <PartnerShowcasePreview showcase={{ eyebrow, headline, description, direction, speedSeconds, layout }} partners={previewPartners} />}
    </section>
    <div className="studio-partner-toolbar"><div><strong>Partner records</strong><span>{partners.length} total · only published, enabled entries selected for the homepage are public</span></div><div className="studio-editor-submit">{orderDirty && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void saveOrder()}><Save size={13} /> Save order</button>}{publishAccess && partners.some((partner) => partner.status === 'PUBLISHED' && partner.hasUnpublishedChanges) && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void publishPending()}><Check size={13} /> Publish existing updates</button>}</div></div>
    <div className="studio-list">{orderedPartners.map((partner, index) => <article className="studio-item studio-partner-item" key={partner.id}><div className="studio-partner-thumb">{partner.logoUrl ? <img src={partnerLogoPreviewUrl(partner.logoUrl)} alt="" loading="lazy" /> : <Building2 size={21} />}</div><div className="studio-item-main"><div className="studio-item-title"><strong>{partner.name}</strong><StudioStatus status={partner.status} /></div><span>{partner.isEnabled ? 'Enabled' : 'Disabled'} · {partner.showOnHomepage ? 'Homepage selected' : 'Not on homepage'}{partner.websiteUrl ? ` · ${partner.websiteUrl}` : ''}</span>{partner.hasUnpublishedChanges && <small className="studio-draft-note">Public partner card remains unchanged until you publish updates.</small>}</div><div className="studio-item-actions"><button type="button" className="studio-icon-button" title="Move up" aria-label={`Move ${partner.name} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button><button type="button" className="studio-icon-button" title="Move down" aria-label={`Move ${partner.name} down`} disabled={index === orderedPartners.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setEditorPartner(partner); setEditorOpen(true); }}>Edit</button>{publishAccess && partner.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/partners/${partner.id}`, { status: 'PUBLISHED' }, 'PATCH')}>Publish</button>}{publishAccess && partner.status === 'PUBLISHED' && partner.hasUnpublishedChanges && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/partners/${partner.id}`, { status: 'PUBLISHED' }, 'PATCH')}>Publish updates</button>}{publishAccess && partner.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/partners/${partner.id}`, { status: 'DRAFT' }, 'PATCH')}>Unpublish</button>}<button type="button" className="studio-icon-button studio-danger" title="Delete partner" aria-label={`Delete ${partner.name}`} onClick={() => void remove(partner)}><Trash2 size={14} /></button></div></article>)}{!partners.length && <div className="studio-empty"><Building2 size={22} /><strong>No partner records yet.</strong><span>Do not add organizations until EVFC has confirmed and approved the relationship.</span></div>}</div>
    {editorOpen && <PartnerEditor key={editorPartner?.id || 'new'} partner={editorPartner} sortOrder={partners.length} mutate={mutate} refresh={refresh} setFlash={setFlash} onCancel={() => setEditorOpen(false)} />}
  </div>;
}

function partnerLogoPreviewUrl(value: string) {
  const id = value.match(/^\/api\/content\/media\/([a-z0-9]{20,32})$/i)?.[1];
  return id ? `/api/admin/content/studio/media/${id}/preview` : value;
}

function PartnerEditor({ partner, sortOrder, mutate, refresh, setFlash, onCancel }: { partner: Partner | null; sortOrder: number; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(partner?.name || '');
  const [description, setDescription] = useState(partner?.description || '');
  const [websiteUrl, setWebsiteUrl] = useState(partner?.websiteUrl || '');
  const [logoUrl, setLogoUrl] = useState(partner?.logoUrl || '');
  const [isEnabled, setIsEnabled] = useState(partner?.isEnabled ?? true);
  const [showOnHomepage, setShowOnHomepage] = useState(partner?.showOnHomepage ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uploadLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    if (file.size > 5 * 1024 * 1024) { setError('Choose an image under 5 MB.'); input.value = ''; return; }
    try {
      const result = await studioRequest<{ media: MediaAsset }>('/api/admin/content/studio/media', { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      setLogoUrl(result.media.url); setFlash('Partner logo uploaded privately. Publish the partner to make it public.'); refresh();
    } catch (reason) { setError(shortError(reason)); }
    finally { input.value = ''; }
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setBusy(true);
    const payload = { name: name.trim(), description: description.trim() || null, websiteUrl: websiteUrl.trim() || null, logoUrl: logoUrl.trim() || null, sortOrder: partner?.sortOrder ?? sortOrder, isEnabled, showOnHomepage };
    const ok = await mutate(partner ? `/api/admin/content/studio/partners/${partner.id}` : '/api/admin/content/studio/partners', payload, partner ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) onCancel(); else setError('Partner details could not be saved. Use HTTPS for official links, and confirm you have authority to publish any logo.');
  };
  return <form className="studio-editor studio-partner-editor" onSubmit={(event) => void save(event)}><div className="studio-editor-head"><div><span className="dashboard-section-kicker">{partner ? 'PARTNER RECORD' : 'NEW PARTNER DRAFT'}</span><h4>{partner ? `Edit ${partner.name}` : 'Add a verified partner'}</h4><p>Never publish a partner relationship or logo without formal confirmation and authorization.</p></div><button type="button" className="studio-icon-button" aria-label="Close partner editor" onClick={onCancel}><X size={17} /></button></div><div className="studio-form-grid"><label>Organization name<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={160} required /></label><label>Official website URL<input value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} maxLength={1000} type="url" placeholder="https://organization.example" /></label><label className="studio-wide">Partner description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={1000} placeholder="Optional: describe the verified partnership or contribution." /></label><label className="studio-wide">Logo URL<input value={logoUrl} onChange={(event) => setLogoUrl(event.target.value)} maxLength={1000} placeholder="Upload a logo or enter a trusted HTTPS image URL" /></label><label className="studio-wide studio-partner-upload">Upload or replace partner logo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadLogo(event)} /><small>JPG, PNG or WebP · up to 5 MB · uploaded logos remain private until published.</small></label><div className="studio-wide studio-partner-preview">{logoUrl && <img src={partnerLogoPreviewUrl(logoUrl)} alt={`${name || 'Partner'} logo preview`} loading="lazy" />}<span>{name || 'Partner name preview'}</span></div><label className="studio-toggle-label"><input type="checkbox" checked={isEnabled} onChange={(event) => setIsEnabled(event.target.checked)} /> Partner is enabled</label><label className="studio-toggle-label"><input type="checkbox" checked={showOnHomepage} onChange={(event) => setShowOnHomepage(event.target.checked)} /> Show on homepage</label></div>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="studio-editor-submit"><button type="submit" className="dashboard-button dashboard-button-primary" disabled={busy}>{busy ? 'Saving…' : partner ? 'Save partner draft' : 'Create partner draft'} <Save size={14} /></button><button type="button" className="dashboard-button dashboard-button-secondary" onClick={onCancel}>Cancel</button></div></form>;
}

function PartnerShowcasePreview({ showcase, partners }: { showcase: Pick<PartnerShowcase, 'eyebrow' | 'headline' | 'description' | 'direction' | 'speedSeconds' | 'layout'>; partners: Partner[] }) {
  const cards = partners.map((partner) => <article className="partner-logo-card" key={partner.id}><span className="partner-logo-frame">{partner.logoUrl && <img src={partnerLogoPreviewUrl(partner.logoUrl)} alt="" loading="lazy" />}</span><span className="partner-logo-copy"><strong>{partner.name}</strong>{partner.description && <span className="partner-logo-description">{partner.description}</span>}{partner.websiteUrl && <span className="partner-logo-website">Official website</span>}</span></article>);
  return <section className={`partner-showcase-preview partner-showcase-preview-${showcase.layout.toLowerCase()}`} aria-label="Homepage partner showcase preview"><p className="partner-showcase-eyebrow"><span />{showcase.eyebrow}</p><h3>{showcase.headline}</h3><p className="partner-showcase-copy">{showcase.description}</p><span className="partner-preview-layout-note">{showcase.layout === 'CAROUSEL' ? `Carousel · moving ${showcase.direction.toLowerCase()} · ${showcase.speedSeconds}s loop` : 'Static logo grid'}</span>{partners.length ? showcase.layout === 'GRID' ? <div className="partner-logo-grid">{cards}</div> : <div className="partner-preview-carousel" role="region" aria-label="Preview partner carousel cards" tabIndex={0}><div className="partner-preview-carousel-list">{cards}</div></div> : <p className="partner-preview-empty">No homepage-selected logos to preview. Add only confirmed organizations with an authorized logo.</p>}</section>;
}

function LeadershipTab({ members, categories, showcase, user, mutate, refresh, setFlash }: { members: TeamMember[]; categories: TeamCategory[]; showcase: LeadershipShowcase; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [editorMember, setEditorMember] = useState<TeamMember | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [orderedIds, setOrderedIds] = useState<string[]>(members.map((member) => member.id));
  const [eyebrow, setEyebrow] = useState(showcase.eyebrow);
  const [headline, setHeadline] = useState(showcase.headline);
  const [description, setDescription] = useState(showcase.description);
  const [direction, setDirection] = useState<LeadershipShowcase['direction']>(showcase.direction);
  const [speedSeconds, setSpeedSeconds] = useState(showcase.speedSeconds);
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const publishAccess = canPublish(user, 'LEADERSHIP');
  const serverOrder = members.map((member) => member.id);
  const orderDirty = JSON.stringify(orderedIds) !== JSON.stringify(serverOrder);
  const orderedMembers = [...orderedIds.map((id) => members.find((member) => member.id === id)).filter((member): member is TeamMember => Boolean(member)), ...members.filter((member) => !orderedIds.includes(member.id))];
  const homepageMembers = orderedMembers.filter((member) => member.isEnabled && member.featuredOnHomepage && member.portraitUrl);
  useEffect(() => setOrderedIds(members.map((member) => member.id)), [members]);
  useEffect(() => {
    setEyebrow(showcase.eyebrow); setHeadline(showcase.headline); setDescription(showcase.description);
    setDirection(showcase.direction); setSpeedSeconds(showcase.speedSeconds);
  }, [showcase]);
  const canMove = (index: number, offset: number) => {
    const target = index + offset;
    return target >= 0 && target < orderedMembers.length && orderedMembers[target]?.category === orderedMembers[index]?.category;
  };
  const move = (index: number, offset: number) => setOrderedIds((items) => {
    const target = index + offset;
    if (target < 0 || target >= items.length || orderedMembers[target]?.category !== orderedMembers[index]?.category) return items;
    const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; return next;
  });
  const saveOrder = async () => {
    const ok = await mutate('/api/admin/content/studio/leadership/order', { ids: orderedIds }, 'PATCH');
    if (ok) setFlash('Team order saved as a draft. Publish existing profile updates to make the new order public.');
  };
  const publishPending = async () => {
    const ok = await mutate('/api/admin/content/studio/leadership/publish-pending', {}, 'POST');
    if (ok) setFlash('Published changes to profiles that were already live. New profiles still need individual approval.');
  };
  const saveShowcase = async (publish: boolean) => {
    setNotice(''); setError('');
    const ok = await mutate('/api/admin/content/studio/leadership/showcase', { eyebrow, headline, description, direction, speedSeconds, ...(publish ? { status: 'PUBLISHED' } : {}) }, 'PATCH');
    if (ok) setNotice(publish ? 'Homepage leadership showcase published.' : 'Homepage leadership showcase saved as a draft.');
    else setError('The showcase settings could not be saved. Check the fields and your assigned permission.');
  };
  const unpublishShowcase = async () => {
    if (!window.confirm('Unpublish the homepage leadership section? The /leadership directory remains available.')) return;
    const ok = await mutate('/api/admin/content/studio/leadership/showcase', { status: 'DRAFT' }, 'PATCH');
    if (ok) setNotice('The homepage leadership showcase is unpublished.');
  };
  const archive = async (member: TeamMember) => {
    if (!window.confirm(`Archive ${member.fullName}’s profile? It will no longer appear publicly.`)) return;
    await mutate(`/api/admin/content/studio/leadership/members/${member.id}`, { status: 'ARCHIVED' }, 'PATCH');
  };
  return <div className="studio-area-content studio-partners-area studio-leadership-area">
    <div className="studio-area-intro"><div><h3>Leadership &amp; Team Management</h3><p>Create profiles only for people EVFC has appointed and verified. No roster, executive title or achievement is required; every profile and public link needs approval before publication.</p></div><button className="dashboard-button dashboard-button-primary" type="button" onClick={() => { setEditorMember(null); setEditorOpen(true); }}><Plus size={15} /> Add profile</button></div>
    <section className="studio-form-card studio-partner-showcase-settings"><div className="studio-area-intro"><div><h4>Homepage leadership showcase</h4><p>Copy and carousel settings are managed here. Draft edits stay private until published.</p>{showcase.hasUnpublishedChanges && <small className="studio-draft-note">The published version remains public until you publish these changes.</small>}</div><StudioStatus status={showcase.status} /></div>
      <form className="studio-form-grid" onSubmit={(event) => { event.preventDefault(); void saveShowcase(false); }}><label>Eyebrow<input value={eyebrow} onChange={(event) => setEyebrow(event.target.value.toUpperCase())} maxLength={80} required /></label><label>Headline<input value={headline} onChange={(event) => setHeadline(event.target.value)} maxLength={180} required /></label><label className="studio-wide">Supporting paragraph<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={1200} required /></label><label>Carousel direction<select value={direction} onChange={(event) => setDirection(event.target.value as LeadershipShowcase['direction'])}><option value="LEFT">Move left</option><option value="RIGHT">Move right</option></select></label><label className="studio-wide studio-partner-speed">Animation speed <strong>{speedSeconds} seconds per loop</strong><input type="range" min={12} max={80} value={speedSeconds} onChange={(event) => setSpeedSeconds(Number(event.target.value))} aria-label="Leadership carousel loop duration in seconds" /><small>Lower values move faster. Reduced-motion preferences, touch scrolling and hover pause are respected.</small></label><div className="studio-wide studio-editor-actions"><div className="studio-editor-submit"><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setPreview((value) => !value)}><Eye size={14} /> {preview ? 'Hide preview' : 'Preview changes'}</button><button type="submit" className="dashboard-button dashboard-button-secondary"><Save size={14} /> Save draft</button>{publishAccess && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveShowcase(true)}><Check size={14} /> Publish showcase</button>}</div>{publishAccess && showcase.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void unpublishShowcase()}>Unpublish showcase</button>}</div>{notice && <p className="studio-success-note studio-wide" role="status">{notice}</p>}{error && <p className="dashboard-form-error studio-wide" role="alert">{error}</p>}</form>
      {preview && <LeadershipShowcasePreview showcase={{ eyebrow, headline, description, direction, speedSeconds }} members={homepageMembers} />}
    </section>
    <LeadershipCategoriesManager categories={categories} mutate={mutate} />
    <div className="studio-partner-toolbar"><div><strong>Leadership &amp; team profiles</strong><span>{members.length} records · only individually approved, published profiles are public</span></div><div className="studio-editor-submit">{orderDirty && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void saveOrder()}><Save size={13} /> Save order</button>}{publishAccess && members.some((member) => member.status === 'PUBLISHED' && member.hasUnpublishedChanges) && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void publishPending()}><Check size={13} /> Publish existing updates</button>}</div></div>
    <div className="studio-list">{orderedMembers.map((member, index) => <article className="studio-item studio-partner-item" key={member.id}><div className="studio-partner-thumb">{member.portraitUrl ? <img src={teamPortraitPreviewUrl(member.portraitUrl)} alt="" loading="lazy" /> : <span className="studio-member-placeholder">EVFC</span>}</div><div className="studio-item-main"><div className="studio-item-title"><strong>{member.fullName}</strong><StudioStatus status={member.status} /></div><span>{member.title} · {member.categoryName}{member.department ? ` · ${member.department}` : ''} · /leadership/{member.slug}</span>{member.featuredOnHomepage && <small className="studio-draft-note">Selected for the homepage showcase{member.isEnabled ? '' : ' · currently disabled'}</small>}{member.hasUnpublishedChanges && <small className="studio-draft-note">The public profile remains unchanged until you publish updates.</small>}</div><div className="studio-item-actions"><button type="button" className="studio-icon-button" title="Move up" aria-label={`Move ${member.fullName} up`} disabled={!canMove(index, -1)} onClick={() => move(index, -1)}><ArrowUp size={14} /></button><button type="button" className="studio-icon-button" title="Move down" aria-label={`Move ${member.fullName} down`} disabled={!canMove(index, 1)} onClick={() => move(index, 1)}><ArrowDown size={14} /></button><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setEditorMember(member); setEditorOpen(true); }}>Edit profile</button>{publishAccess && member.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/leadership/members/${member.id}`, { status: 'PUBLISHED' }, 'PATCH')}>Publish</button>}{publishAccess && member.status === 'PUBLISHED' && member.hasUnpublishedChanges && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void mutate(`/api/admin/content/studio/leadership/members/${member.id}`, { status: 'PUBLISHED' }, 'PATCH')}>Publish updates</button>}{publishAccess && member.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/leadership/members/${member.id}`, { status: 'DRAFT' }, 'PATCH')}>Unpublish</button>}{publishAccess && member.status !== 'ARCHIVED' && <button type="button" className="studio-icon-button studio-danger" title="Archive profile" aria-label={`Archive ${member.fullName}`} onClick={() => void archive(member)}><Trash2 size={14} /></button>}{publishAccess && member.status === 'ARCHIVED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void mutate(`/api/admin/content/studio/leadership/members/${member.id}`, { status: 'DRAFT' }, 'PATCH')}>Restore draft</button>}</div></article>)}{!members.length && <div className="studio-empty"><Building2 size={22} /><strong>No leadership profiles have been added.</strong><span>Add a profile only after EVFC has verified the person’s appointment, portrait permission and public details.</span></div>}</div>
    {editorOpen && <TeamMemberEditor key={editorMember?.id || 'new'} member={editorMember} categories={categories} sortOrder={members.length} publishAccess={publishAccess} mutate={mutate} refresh={refresh} setFlash={setFlash} onCancel={() => setEditorOpen(false)} />}
  </div>;
}

function LeadershipCategoriesManager({ categories, mutate }: { categories: TeamCategory[]; mutate: Props['mutate'] }) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<TeamCategory | null>(null);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState(0);
  const [error, setError] = useState('');
  const beginEdit = (category: TeamCategory) => {
    setEditing(category); setSlug(category.slug); setName(category.name); setDescription(category.description || ''); setSortOrder(category.sortOrder); setError('');
  };
  const reset = () => { setEditing(null); setSlug(''); setName(''); setDescription(''); setSortOrder(categories.length * 10); setError(''); };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError('');
    const path = editing ? `/api/admin/content/studio/leadership/categories/${encodeURIComponent(editing.slug)}` : '/api/admin/content/studio/leadership/categories';
    const ok = await mutate(path, { slug: slug.trim().toLowerCase(), name: name.trim(), description: description.trim() || null, sortOrder }, editing ? 'PATCH' : 'POST');
    if (ok) reset(); else setError('The category could not be saved. Use a unique lowercase slug and a clear display name.');
  };
  const remove = async (category: TeamCategory) => {
    const count = category._count?.teamMembers || 0;
    if (count) { setError('Reassign all profiles before removing this category.'); return; }
    if (!window.confirm(`Remove the “${category.name}” category?`)) return;
    const ok = await mutate(`/api/admin/content/studio/leadership/categories/${encodeURIComponent(category.slug)}`, {}, 'DELETE');
    if (ok && editing?.slug === category.slug) reset();
  };
  return <section className="studio-leadership-categories"><div className="studio-leadership-categories-head"><div><h4>Configurable profile categories</h4><p>Set the directory sections used for board, advisory, executive, department, regional, programme, volunteer and other team profiles. Role titles remain individually configurable.</p><small>Category name and order changes update published directory labels immediately; profile details still follow their own publish workflow.</small></div><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setExpanded((value) => !value); if (!expanded) reset(); }}>{expanded ? 'Close categories' : `Manage categories · ${categories.length}`}</button></div>
    {expanded && <div className="studio-category-form studio-leadership-category-form"><form onSubmit={(event) => void save(event)}><div className="studio-form-grid"><label>Category name<input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required placeholder="Regional leadership" /></label><label>URL key<input value={slug} onChange={(event) => setSlug(event.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={2} maxLength={80} required placeholder="regional-leadership" /></label><label className="studio-wide">Directory description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} maxLength={500} placeholder="Optional explanatory line for this section" /></label><label>Display order<input type="number" value={sortOrder} onChange={(event) => setSortOrder(Number(event.target.value))} min={0} max={10000} step={1} required /></label></div><div className="studio-editor-submit"><button type="submit" className="dashboard-button dashboard-button-primary"><Save size={13} /> {editing ? 'Save category' : 'Add category'}</button>{editing && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={reset}>Cancel edit</button>}</div></form>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="studio-category-list">{categories.map((category) => <div className="studio-category-row studio-leadership-category-row" key={category.id}><span><strong>{category.name}</strong><small>/{category.slug} · order {category.sortOrder} · {category._count?.teamMembers || 0} profiles</small></span><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => beginEdit(category)}>Edit</button><button type="button" className="studio-icon-button studio-danger" title="Remove empty category" aria-label={`Remove ${category.name}`} disabled={Boolean(category._count?.teamMembers)} onClick={() => void remove(category)}><Trash2 size={13} /></button></div>)}</div></div>}
  </section>;
}

function studioLeadershipCategory(value: string, categories: TeamCategory[]) {
  return categories.find((category) => category.slug === value)?.name || value.replaceAll('-', ' ');
}

function teamPortraitPreviewUrl(value: string) {
  const id = value.match(/^\/api\/content\/media\/([a-z0-9]{20,32})$/i)?.[1];
  return id ? `/api/admin/content/studio/media/${id}/preview` : value;
}

function TeamMemberEditor({ member, categories, sortOrder, publishAccess, mutate, refresh, setFlash, onCancel }: { member: TeamMember | null; categories: TeamCategory[]; sortOrder: number; publishAccess: boolean; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void; onCancel: () => void }) {
  const [slug, setSlug] = useState(member?.slug || '');
  const [fullName, setFullName] = useState(member?.fullName || '');
  const [title, setTitle] = useState(member?.title || '');
  const [category, setCategory] = useState<string>(member?.category || categories[0]?.slug || 'team-members');
  const [department, setDepartment] = useState(member?.department || '');
  const [summary, setSummary] = useState(member?.summary || '');
  const [biography, setBiography] = useState(member?.biography || '');
  const [portraitUrl, setPortraitUrl] = useState(member?.portraitUrl || '');
  const [qualifications, setQualifications] = useState(member?.qualifications || '');
  const [experience, setExperience] = useState(member?.experience || '');
  const [responsibilities, setResponsibilities] = useState(member?.responsibilities || '');
  const [expertise, setExpertise] = useState(member?.expertise || '');
  const [achievements, setAchievements] = useState(member?.achievements || '');
  const [linkedinUrl, setLinkedinUrl] = useState(member?.linkedinUrl || '');
  const [publicEmail, setPublicEmail] = useState(member?.publicEmail || '');
  const [socialLinks, setSocialLinks] = useState<TeamSocialLink[]>(member?.socialLinks || []);
  const [isEnabled, setIsEnabled] = useState(member?.isEnabled ?? true);
  const [featuredOnHomepage, setFeaturedOnHomepage] = useState(member?.featuredOnHomepage ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uploadPortrait = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    if (!file.type.match(/^image\/(jpeg|png|webp)$/) || file.size > 5 * 1024 * 1024) { setError('Choose a JPG, PNG or WebP portrait under 5 MB.'); input.value = ''; return; }
    try {
      const result = await studioRequest<{ media: MediaAsset }>('/api/admin/content/studio/media', { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      setPortraitUrl(result.media.url); setFlash('Portrait uploaded privately. It becomes public only when the profile is approved and published.'); refresh();
    } catch (reason) { setError(shortError(reason)); }
    finally { input.value = ''; }
  };
  const save = async (publish = false) => {
    setError(''); setBusy(true);
    const payload = { slug: slug.trim(), fullName: fullName.trim(), title: title.trim(), category, department: department.trim() || null, summary: summary.trim(), biography: biography.trim(), portraitUrl: portraitUrl.trim() || null, qualifications: qualifications.trim() || null, experience: experience.trim() || null, responsibilities: responsibilities.trim() || null, expertise: expertise.trim() || null, achievements: achievements.trim() || null, linkedinUrl: linkedinUrl.trim() || null, publicEmail: publicEmail.trim() || null, socialLinks: socialLinks.filter((link) => link.label.trim() && link.url.trim()).map((link) => ({ label: link.label.trim(), url: link.url.trim() })), sortOrder: member?.sortOrder ?? sortOrder, isEnabled, featuredOnHomepage };
    const ok = await mutate(member ? `/api/admin/content/studio/leadership/members/${member.id}` : '/api/admin/content/studio/leadership/members', { ...payload, ...(publish && member ? { status: 'PUBLISHED' } : {}) }, member ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) onCancel(); else setError('Profile could not be saved. Check required fields, unique slug, safe HTTPS links and your assigned permission.');
  };
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void save(false); };
  const publish = (event: MouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    if (!form?.reportValidity() || !publishAccess) return;
    void save(true);
  };
  return <form className="studio-editor studio-team-editor" onSubmit={submit}><div className="studio-editor-head"><div><span className="dashboard-section-kicker">{member ? 'LEADERSHIP PROFILE' : 'NEW PROFILE DRAFT'}</span><h4>{member ? `Edit ${member.fullName}` : 'Add a verified appointee'}</h4><p>Enter only facts supported by EVFC records. Profiles require a portrait, confirmed appointment and approval before publication.</p></div><button type="button" className="studio-icon-button" aria-label="Close profile editor" onClick={onCancel}><X size={17} /></button></div>
    <div className="studio-team-profile-preview">{portraitUrl ? <img src={teamPortraitPreviewUrl(portraitUrl)} alt="Profile portrait preview" loading="lazy" /> : <span>Portrait preview</span>}<div><strong>{fullName || 'Full name'}</strong><span>{title || 'Official title'}{department ? ` · ${department}` : ''}</span><small>{studioLeadershipCategory(category, categories)}</small></div></div>
    <div className="studio-form-grid"><label>Full name<input value={fullName} onChange={(event) => { setFullName(event.target.value); if (!member && !slug) setSlug(event.target.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')); }} minLength={2} maxLength={160} required /></label><label>Profile URL slug<input value={slug} onChange={(event) => setSlug(event.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={180} required placeholder="name-family" /></label><label>Official title<input value={title} onChange={(event) => setTitle(event.target.value)} minLength={2} maxLength={180} required placeholder="Use only an appointed title" /></label><label>Category<select value={category} onChange={(event) => setCategory(event.target.value)} required>{categories.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}</select></label><label>Department<input value={department} onChange={(event) => setDepartment(event.target.value)} maxLength={120} placeholder="Optional, only if confirmed" /></label><label className="studio-wide">Short biography / card summary<input value={summary} onChange={(event) => setSummary(event.target.value)} minLength={10} maxLength={500} required placeholder="Verified public-facing summary" /></label><label className="studio-wide">Biography<textarea value={biography} onChange={(event) => setBiography(event.target.value)} rows={5} minLength={20} maxLength={8000} required placeholder="Use only verified, approved information." /></label><label className="studio-wide">Portrait URL<input value={portraitUrl} onChange={(event) => setPortraitUrl(event.target.value)} maxLength={1000} placeholder="Upload an authorized portrait or enter an HTTPS image URL" /></label><label className="studio-wide studio-partner-upload">Upload or replace portrait<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void uploadPortrait(event)} /><small>JPG, PNG or WebP · up to 5 MB · uploaded portraits remain private until profile publication.</small></label><label>Qualifications<input value={qualifications} onChange={(event) => setQualifications(event.target.value)} maxLength={5000} placeholder="Optional; verify before entry" /></label><label>Relevant experience<input value={experience} onChange={(event) => setExperience(event.target.value)} maxLength={5000} placeholder="Optional; verify before entry" /></label><label className="studio-wide">Responsibilities<textarea value={responsibilities} onChange={(event) => setResponsibilities(event.target.value)} rows={3} maxLength={5000} /></label><label>Areas of expertise<textarea value={expertise} onChange={(event) => setExpertise(event.target.value)} rows={3} maxLength={5000} /></label><label>Verified achievements<textarea value={achievements} onChange={(event) => setAchievements(event.target.value)} rows={3} maxLength={5000} /></label><label>Approved LinkedIn URL<input type="url" value={linkedinUrl} onChange={(event) => setLinkedinUrl(event.target.value)} maxLength={1000} placeholder="https://www.linkedin.com/in/…" /></label><label>Approved public email<input type="email" value={publicEmail} onChange={(event) => setPublicEmail(event.target.value)} maxLength={254} placeholder="Optional, publicly approved address" /></label></div>
    <section className="studio-team-socials"><div className="studio-team-socials-head"><div><strong>Approved public social links</strong><small>Add only EVFC-approved public profiles. Links remain optional.</small></div><button type="button" className="dashboard-button dashboard-button-secondary" disabled={socialLinks.length >= 8} onClick={() => setSocialLinks((items) => [...items, { label: '', url: '' }])}><Plus size={13} /> Add link</button></div>{socialLinks.map((link, index) => <div className="studio-nav-link-row" key={`social-${index}`}><input aria-label="Social link label" placeholder="e.g. Instagram" value={link.label} maxLength={40} onChange={(event) => setSocialLinks((items) => items.map((item, at) => at === index ? { ...item, label: event.target.value } : item))} /><input aria-label="Social link HTTPS URL" placeholder="https://…" type="url" value={link.url} maxLength={1000} onChange={(event) => setSocialLinks((items) => items.map((item, at) => at === index ? { ...item, url: event.target.value } : item))} /><button type="button" className="studio-icon-button studio-danger" aria-label="Remove social link" onClick={() => setSocialLinks((items) => items.filter((_, at) => at !== index))}><X size={13} /></button></div>)}</section>
    <div className="studio-form-grid"><label className="studio-toggle-label"><input type="checkbox" checked={isEnabled} onChange={(event) => setIsEnabled(event.target.checked)} /> Profile is enabled</label><label className="studio-toggle-label"><input type="checkbox" checked={featuredOnHomepage} onChange={(event) => setFeaturedOnHomepage(event.target.checked)} /> Feature on homepage carousel</label></div>
    <div className="dashboard-verification-box"><p><strong>Publication review.</strong> Confirm this person is currently appointed, each profile fact is verified, the portrait is authorized, and optional email/social links are approved.</p><span>Saving keeps a draft private. Publishing requires LEADERSHIP publish permission and a portrait.</span></div>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="studio-editor-submit"><button type="submit" className="dashboard-button dashboard-button-secondary" disabled={busy}>{busy ? 'Saving…' : member ? 'Save profile draft' : 'Create profile draft'} <Save size={14} /></button>{member && publishAccess && <button type="button" className="dashboard-button dashboard-button-primary" disabled={busy} onClick={publish}><Check size={14} /> Save &amp; publish</button>}<button type="button" className="dashboard-button dashboard-button-secondary" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function LeadershipShowcasePreview({ showcase, members }: { showcase: Pick<LeadershipShowcase, 'eyebrow' | 'headline' | 'description' | 'direction' | 'speedSeconds'>; members: TeamMember[] }) {
  return <section className="leadership-showcase-preview"><p>{showcase.eyebrow}</p><h3>{showcase.headline}</h3><span>{showcase.description}</span><small>{members.length} approved-feature selection{members.length === 1 ? '' : 's'} · moving {showcase.direction.toLowerCase()} · {showcase.speedSeconds}s loop</small>{members.length ? <div className="leadership-preview-cards">{members.map((member) => <article key={member.id}>{member.portraitUrl && <img src={teamPortraitPreviewUrl(member.portraitUrl)} alt="" loading="lazy" />}<strong>{member.fullName}</strong><span>{member.title}</span></article>)}</div> : <p className="studio-small-note">No enabled homepage-selected portraits to preview. Publish only approved appointees.</p>}</section>;
}

function BrandTab({ brand, mutate }: { brand: Brand; mutate: Props['mutate'] }) {
  const [palette, setPalette] = useState<Brand['palette']>(brand.palette || 'forest');
  const [tagline, setTagline] = useState(brand.tagline || '');
  const [notice, setNotice] = useState('');
  useEffect(() => { setPalette(brand.palette || 'forest'); setTagline(brand.tagline || ''); }, [brand]);
  const save = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setNotice(''); const ok = await mutate('/api/admin/content/studio/brand', { palette, tagline }); setNotice(ok ? 'Brand settings saved and audited.' : 'Brand settings could not be saved.'); };
  return <div className="studio-area-content"><div className="studio-area-intro"><div><h3>Brand &amp; Design</h3><p>Choose from approved EVFC themes. Brand controls cannot inject CSS, scripts, or arbitrary fonts.</p></div></div><form className="studio-form-card" onSubmit={save}><fieldset className="studio-palette-grid"><legend>Approved colour palette</legend>{paletteOptions.map((item) => <label className={`studio-palette-option${palette === item.id ? ' selected' : ''}`} key={item.id}><input type="radio" name="palette" value={item.id} checked={palette === item.id} onChange={() => setPalette(item.id)} /><span className={`studio-palette-swatch studio-swatch-${item.id}`} /><strong>{item.label}</strong><small>{item.description}</small></label>)}</fieldset><label className="studio-field-label">Public brand tagline<input value={tagline} onChange={(event) => setTagline(event.target.value)} maxLength={180} placeholder="Hope. Dignity. A better tomorrow." /></label><div className="studio-theme-sample" data-theme={palette}><span>THE EVFC THEME PREVIEW</span><strong>{tagline || 'A considered public message.'}</strong><button type="button">Approved action style</button></div>{notice && <p className="studio-success-note" role="status">{notice}</p>}<button className="dashboard-button dashboard-button-primary" type="submit"><Save size={14} /> Save brand settings</button></form></div>;
}

function NavigationTab({ navigation, mutate }: { navigation: Navigation; mutate: Props['mutate'] }) {
  const [main, setMain] = useState<NavigationGroup[]>(navigation.main || []);
  const [footer, setFooter] = useState<NavigationGroup[]>(navigation.footer || []);
  const [error, setError] = useState('');
  useEffect(() => { setMain(navigation.main || []); setFooter(navigation.footer || []); }, [navigation]);
  const updateGroup = (which: 'main' | 'footer', index: number, next: NavigationGroup) => (which === 'main' ? setMain : setFooter)((items) => items.map((item, itemIndex) => itemIndex === index ? next : item));
  const moveGroup = (which: 'main' | 'footer', index: number, offset: number) => (which === 'main' ? setMain : setFooter)((items) => { const to = index + offset; if (to < 0 || to >= items.length) return items; const next = [...items]; [next[index], next[to]] = [next[to], next[index]]; return next; });
  const addGroup = (which: 'main' | 'footer') => (which === 'main' ? setMain : setFooter)((items) => [...items, { title: 'New group', links: [{ label: 'New link', href: '/' }] }]);
  const save = async () => {
    setError('');
    const cleanGroups = (groups: NavigationGroup[]) => groups.filter((group) => group.title.trim() && group.links.length).map((group) => ({ title: group.title.trim(), links: group.links.filter((link) => link.label.trim() && link.href.trim()) }));
    const ok = await mutate('/api/admin/content/studio/navigation', { main: cleanGroups(main), footer: cleanGroups(footer) });
    if (!ok) setError('Could not save navigation. Each remaining group needs a title and at least one link; destinations must be safe internal paths or HTTPS links.');
  };
  return <div className="studio-area-content"><div className="studio-area-intro"><div><h3>Navigation</h3><p>Arrange grouped header and footer links. Destinations are limited to safe site paths or HTTPS links.</p></div><button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void save()}><Save size={14} /> Save navigation</button></div><NavigationGroups title="Main navigation groups" groups={main} which="main" updateGroup={updateGroup} moveGroup={moveGroup} addGroup={addGroup} /><NavigationGroups title="Footer navigation groups" groups={footer} which="footer" updateGroup={updateGroup} moveGroup={moveGroup} addGroup={addGroup} />{error && <p className="dashboard-form-error" role="alert">{error}</p>}</div>;
}

function NavigationGroups({ title, groups, which, updateGroup, moveGroup, addGroup }: { title: string; groups: NavigationGroup[]; which: 'main' | 'footer'; updateGroup: (which: 'main' | 'footer', index: number, next: NavigationGroup) => void; moveGroup: (which: 'main' | 'footer', index: number, offset: number) => void; addGroup: (which: 'main' | 'footer') => void }) {
  return <section className="studio-nav-groups"><div className="studio-section-builder-head"><div><h4>{title}</h4><p>Use the arrows to reorder groups and links.</p></div><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => addGroup(which)}><Plus size={13} /> Add group</button></div>{groups.map((group, index) => <article className="studio-nav-group" key={`${which}-${index}`}><div className="studio-nav-group-head"><input aria-label="Navigation group title" value={group.title} onChange={(event) => updateGroup(which, index, { ...group, title: event.target.value })} maxLength={60} /><button type="button" className="studio-icon-button" disabled={index === 0} title="Move group up" onClick={() => moveGroup(which, index, -1)}><ArrowUp size={14} /></button><button type="button" className="studio-icon-button" disabled={index === groups.length - 1} title="Move group down" onClick={() => moveGroup(which, index, 1)}><ArrowDown size={14} /></button><button type="button" className="studio-icon-button studio-danger" title="Remove group" onClick={() => updateGroup(which, index, { ...group, links: [] })}><Trash2 size={14} /></button></div>{group.links.map((link, linkIndex) => <div className="studio-nav-link-row" key={`${linkIndex}-${link.label}`}><input aria-label="Link label" placeholder="Link label" value={link.label} onChange={(event) => updateGroup(which, index, { ...group, links: group.links.map((item, at) => at === linkIndex ? { ...item, label: event.target.value } : item) })} maxLength={80} /><input aria-label="Link destination" placeholder="/about" value={link.href} onChange={(event) => updateGroup(which, index, { ...group, links: group.links.map((item, at) => at === linkIndex ? { ...item, href: event.target.value } : item) })} maxLength={240} /><button type="button" className="studio-icon-button" disabled={linkIndex === 0} title="Move link up" onClick={() => updateGroup(which, index, { ...group, links: moveArray(group.links, linkIndex, -1) })}><ArrowUp size={13} /></button><button type="button" className="studio-icon-button" disabled={linkIndex === group.links.length - 1} title="Move link down" onClick={() => updateGroup(which, index, { ...group, links: moveArray(group.links, linkIndex, 1) })}><ArrowDown size={13} /></button><button type="button" className="studio-icon-button studio-danger" title="Remove link" onClick={() => updateGroup(which, index, { ...group, links: group.links.filter((_, at) => at !== linkIndex) })}><X size={13} /></button></div>)}<button type="button" className="studio-add-link" onClick={() => updateGroup(which, index, { ...group, links: [...group.links, { label: 'New link', href: '/' }] })}><Plus size={13} /> Add link</button></article>)}</section>;
}
function moveArray<T>(items: T[], index: number, offset: number) { const target = index + offset; if (target < 0 || target >= items.length) return items; const next = [...items]; [next[index], next[target]] = [next[target], next[index]]; return next; }

function AnnouncementBarPreview({ config }: { config: AnnouncementBarConfig }) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const cleanItems = config.messages.map((message) => message.trim()).filter(Boolean);
  const items = cleanItems.length ? cleanItems : defaultAnnouncementBar.messages;
  const themeVars = getAnnouncementBarTheme(config) as CSSProperties;
  const status = getAnnouncementBarStatus(config);
  const renderGroup = (suffix: string) => (
    <div className="announcement-group" key={suffix}>
      {items.map((item, index) => (
        <span className="announcement-item" key={`${suffix}-${index}-${item}`}>
          <span className="announcement-message">{item}</span>
          <span className="announcement-star" aria-hidden="true">✦</span>
        </span>
      ))}
    </div>
  );
  const statusLabel = status === 'live' ? 'Live' : status === 'scheduled' ? 'Scheduled' : status === 'ended' ? 'Schedule ended' : 'Disabled';
  const statusNote = status === 'disabled'
    ? 'The animated bar is currently disabled — visitors will not see it above the main menu.'
    : status === 'scheduled'
      ? 'This configuration is scheduled — it activates automatically when the start date arrives.'
      : status === 'ended'
        ? 'The scheduled end date has passed, so this animated bar is currently hidden from visitors.'
        : 'Live preview (hover to pause). Visitors see this above the main menu on every public page.';
  return (
    <div className="announcement-preview-frame">
      <div className="announcement-preview-toolbar">
        <span className={`announcement-status-pill is-${status}`}>{statusLabel}</span>
        <div className="announcement-viewport-toggle" role="group" aria-label="Preview viewport width">
          <button type="button" className={viewport === 'desktop' ? 'active' : ''} onClick={() => setViewport('desktop')}>Desktop</button>
          <button type="button" className={viewport === 'mobile' ? 'active' : ''} onClick={() => setViewport('mobile')}>Mobile</button>
        </div>
      </div>
      <div className={`announcement-preview-stage is-${viewport}`}>
        <div
          className={`announcement-bar announcement-bar-animated${viewport === 'mobile' ? ' is-preview-mobile' : ''}`}
          style={themeVars}
          aria-hidden="true"
        >
          <span className="announcement-label">
            <span className="announcement-label-dot" aria-hidden="true" />
            {config.label}
          </span>
          <div className="announcement-viewport">
            <div className="announcement-track" style={{ animationDirection: config.direction === 'right' ? 'reverse' : 'normal' }}>
              {renderGroup('primary')}
              {renderGroup('clone')}
            </div>
          </div>
          {config.ctaEnabled && config.ctaText.trim() && config.ctaLink ? (
            <span className="announcement-cta">
              <span>{config.ctaText.trim()}</span>
              <ArrowRight size={12} strokeWidth={2.2} />
            </span>
          ) : null}
        </div>
      </div>
      <p className="studio-small-note">{statusNote}</p>
    </div>
  );
}

type AnnouncementMessageRow = { id: string; text: string };

function AnnouncementBarEditor({ config, mutate, refresh, setFlash }: { config: AnnouncementBarConfig | null; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const rowCounter = useRef(0);
  const toRows = (messages: string[]): AnnouncementMessageRow[] =>
    messages.map((text) => ({ id: `ab-msg-${++rowCounter.current}`, text }));
  const baseConfig = config || defaultAnnouncementBar;
  const [draft, setDraft] = useState<AnnouncementBarConfig>(baseConfig);
  const [rows, setRows] = useState<AnnouncementMessageRow[]>(() => toRows(baseConfig.messages));
  const [durationInput, setDurationInput] = useState(String(baseConfig.durationSeconds));
  const [heightInput, setHeightInput] = useState(String(baseConfig.heightPx));
  const [saving, setSaving] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [error, setError] = useState('');

  const syncFromConfig = (source: AnnouncementBarConfig) => {
    setDraft(source);
    setRows(toRows(source.messages));
    setDurationInput(String(source.durationSeconds));
    setHeightInput(String(source.heightPx));
    setError('');
  };

  useEffect(() => {
    syncFromConfig(config || defaultAnnouncementBar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const patch = (partial: Partial<AnnouncementBarConfig>) => setDraft((current) => ({ ...current, ...partial }));
  const updateRows = (nextRows: AnnouncementMessageRow[]) => {
    setRows(nextRows);
    patch({ messages: nextRows.map((row) => row.text) });
  };
  const moveMessage = (index: number, offset: number) => {
    const nextRows = [...rows];
    const target = index + offset;
    if (target < 0 || target >= nextRows.length) return;
    [nextRows[index], nextRows[target]] = [nextRows[target], nextRows[index]];
    updateRows(nextRows);
  };
  const removeMessage = (index: number) => {
    if (rows.length <= 1) return;
    updateRows(rows.filter((_, position) => position !== index));
  };
  const addMessage = () => {
    const text = newMessage.trim();
    if (!text || rows.length >= 40) return;
    updateRows([...rows, { id: `ab-msg-${++rowCounter.current}`, text }]);
    setNewMessage('');
  };
  const toLocalInput = (iso: string | null) => {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

  const commitDuration = () => {
    const parsed = Number.parseInt(durationInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(12, Math.min(180, parsed)) : 42;
    setDurationInput(String(clamped));
    patch({ durationSeconds: clamped });
  };
  const commitHeight = () => {
    const parsed = Number.parseInt(heightInput, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(32, Math.min(56, parsed)) : 36;
    setHeightInput(String(clamped));
    patch({ heightPx: clamped });
  };

  const save = async () => {
    const parsedDuration = Number.parseInt(durationInput, 10);
    const parsedHeight = Number.parseInt(heightInput, 10);
    const payload: AnnouncementBarConfig = {
      ...draft,
      label: draft.label.trim(),
      messages: rows.map((row) => row.text.trim()),
      durationSeconds: Number.isFinite(parsedDuration) ? parsedDuration : draft.durationSeconds,
      heightPx: Number.isFinite(parsedHeight) ? parsedHeight : draft.heightPx,
      ctaText: draft.ctaText.trim(),
      ctaLink: draft.ctaLink.trim(),
    };
    const validationError = validateAnnouncementBar(payload);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError('');
    const ok = await mutate('/api/admin/content/studio/announcement-bar', payload, 'PATCH');
    setSaving(false);
    if (ok) {
      setFlash('Announcement bar saved and added to the audit history.');
      refresh();
    } else {
      setError('The announcement bar could not be saved. Check the colors, schedule dates, CTA link and your permissions.');
    }
  };

  const previewConfig: AnnouncementBarConfig = {
    ...draft,
    durationSeconds: Number.isFinite(Number.parseInt(durationInput, 10)) ? Number.parseInt(durationInput, 10) : draft.durationSeconds,
    heightPx: Number.isFinite(Number.parseInt(heightInput, 10)) ? Number.parseInt(heightInput, 10) : draft.heightPx,
  };

  return (
    <section className="studio-form-card announcement-bar-editor">
      <div className="studio-area-intro"><div><h3>Animated announcement bar</h3><p>The moving humanity, compassion and hope messages above the main menu. Changes apply across every public page after saving.</p></div></div>
      <AnnouncementBarPreview config={previewConfig} />
      <div className="announcement-editor-grid">
        <label className="studio-field-label announcement-enabled-field">Bar status<span className="announcement-enabled-row"><input type="checkbox" checked={draft.enabled} onChange={(event) => patch({ enabled: event.target.checked })} /> Enabled</span></label>
        <label className="studio-field-label">Intro label<input value={draft.label} maxLength={60} onChange={(event) => patch({ label: event.target.value })} /></label>
        <label className="studio-field-label">
          Text color
          <span className="announcement-color-select">
            <span className="announcement-swatch" style={{ background: announcementColorHex[draft.textColor as keyof typeof announcementColorHex] || '#F8F5EE' }} aria-hidden="true" />
            <select value={draft.textColor} onChange={(event) => patch({ textColor: event.target.value })}>
              {announcementBarColors.map((option) => <option key={option} value={option}>{announcementColorLabels[option]} ({announcementColorHex[option]})</option>)}
            </select>
          </span>
        </label>
        <label className="studio-field-label">
          Background color
          <span className="announcement-color-select">
            <span className="announcement-swatch" style={{ background: announcementColorHex[draft.backgroundColor as keyof typeof announcementColorHex] || '#123C2E' }} aria-hidden="true" />
            <select value={draft.backgroundColor} onChange={(event) => patch({ backgroundColor: event.target.value })}>
              {announcementBarColors.map((option) => <option key={option} value={option}>{announcementColorLabels[option]} ({announcementColorHex[option]})</option>)}
            </select>
          </span>
        </label>
        <label className="studio-field-label">Direction<select value={draft.direction} onChange={(event) => patch({ direction: event.target.value as 'left' | 'right' })}><option value="left">Move left</option><option value="right">Move right</option></select></label>
        <label className="studio-field-label">Loop speed (12–180s)<input type="number" min={12} max={180} value={durationInput} onChange={(event) => setDurationInput(event.target.value)} onBlur={commitDuration} /></label>
        <label className="studio-field-label">Bar height (32–56px)<input type="number" min={32} max={56} value={heightInput} onChange={(event) => setHeightInput(event.target.value)} onBlur={commitHeight} /></label>
        <label className="studio-field-label announcement-enabled-field">Donation CTA<span className="announcement-enabled-row"><input type="checkbox" checked={draft.ctaEnabled} onChange={(event) => patch({ ctaEnabled: event.target.checked })} /> Show link</span></label>
        <label className="studio-field-label">CTA text<input value={draft.ctaText} maxLength={40} disabled={!draft.ctaEnabled} onChange={(event) => patch({ ctaText: event.target.value })} /></label>
        <label className="studio-field-label">CTA link<input value={draft.ctaLink} maxLength={300} disabled={!draft.ctaEnabled} placeholder="/donate" onChange={(event) => patch({ ctaLink: event.target.value })} /></label>
        <label className="studio-field-label">Starts at (optional)<input type="datetime-local" value={toLocalInput(draft.startsAt)} onChange={(event) => patch({ startsAt: fromLocalInput(event.target.value) })} /></label>
        <label className="studio-field-label">Ends at (optional)<input type="datetime-local" value={toLocalInput(draft.endsAt)} onChange={(event) => patch({ endsAt: fromLocalInput(event.target.value) })} /></label>
      </div>
      <div className="announcement-messages">
        <span className="studio-field-label">Messages ({rows.length}/40)</span>
        <ol className="announcement-message-list">
          {rows.map((row, index) => (
            <li key={row.id}>
              <input
                value={row.text}
                maxLength={160}
                aria-label={`Announcement message ${index + 1}`}
                onChange={(event) => {
                  const nextRows = rows.map((item, position) => (position === index ? { ...item, text: event.target.value } : item));
                  updateRows(nextRows);
                }}
              />
              <button type="button" className="announcement-message-control" aria-label={`Move message ${index + 1} up`} disabled={index === 0} onClick={() => moveMessage(index, -1)}><ArrowUp size={14} /></button>
              <button type="button" className="announcement-message-control" aria-label={`Move message ${index + 1} down`} disabled={index === rows.length - 1} onClick={() => moveMessage(index, 1)}><ArrowDown size={14} /></button>
              <button type="button" className="announcement-message-control announcement-message-delete" aria-label={`Delete message ${index + 1}`} disabled={rows.length <= 1} onClick={() => removeMessage(index)}><Trash2 size={14} /></button>
            </li>
          ))}
        </ol>
        <div className="announcement-add-row">
          <input value={newMessage} maxLength={160} placeholder="Add a new announcement message…" aria-label="New announcement message" onChange={(event) => setNewMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addMessage(); } }} />
          <button type="button" className="dashboard-button dashboard-button-secondary" disabled={!newMessage.trim() || rows.length >= 40} onClick={addMessage}><Plus size={14} /> Add message</button>
        </div>
      </div>
      {error && <p className="dashboard-form-error" role="alert">{error}</p>}
      <div className="announcement-editor-actions">
        <button type="button" className="dashboard-button dashboard-button-primary" disabled={saving} onClick={() => void save()}><Save size={14} /> {saving ? 'Saving…' : 'Save announcement bar'}</button>
        <button type="button" className="dashboard-button dashboard-button-secondary" disabled={saving} onClick={() => syncFromConfig(config || defaultAnnouncementBar)}><RotateCcw size={14} /> Reset changes</button>
        <button type="button" className="dashboard-button dashboard-button-secondary" disabled={saving} onClick={() => syncFromConfig(defaultAnnouncementBar)}>Restore defaults</button>
      </div>
    </section>
  );
}

function SettingsTab({ settings, announcementBar, permissionUsers, user, mutate, refresh, setFlash }: { settings: WebsiteSettings; announcementBar: AnnouncementBarConfig | null; permissionUsers: StudioUser[]; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [announcement, setAnnouncement] = useState(settings.announcement || '');
  const [contactEmail, setContactEmail] = useState(settings.contactEmail || '');
  const [newsletterKicker, setNewsletterKicker] = useState(settings.newsletterKicker || '');
  const [newsletterTitle, setNewsletterTitle] = useState(settings.newsletterTitle || '');
  const [newsletterDescription, setNewsletterDescription] = useState(settings.newsletterDescription || '');
  const [newsletterConsent, setNewsletterConsent] = useState(settings.newsletterConsent || '');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setAnnouncement(settings.announcement || '');
    setContactEmail(settings.contactEmail || '');
    setNewsletterKicker(settings.newsletterKicker || '');
    setNewsletterTitle(settings.newsletterTitle || '');
    setNewsletterDescription(settings.newsletterDescription || '');
    setNewsletterConsent(settings.newsletterConsent || '');
  }, [settings]);
  const save = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setNotice(''); const ok = await mutate('/api/admin/content/studio/settings', { announcement, contactEmail, newsletterKicker, newsletterTitle, newsletterDescription, newsletterConsent }, 'PATCH'); setNotice(ok ? 'Website settings saved and added to the audit history.' : 'Settings could not be saved. Check the email address.'); };
  return <div className="studio-area-content"><div className="studio-area-intro"><div><h3>Website Settings</h3><p>Manage public contact details, the announcement bar and the newsletter section shown immediately before the footer.</p></div></div><form className="studio-form-card studio-settings-form" onSubmit={save}><label className="studio-field-label">Announcement text<input value={announcement} onChange={(event) => setAnnouncement(event.target.value)} maxLength={180} placeholder="A vision of hope. A mission of change." /></label><label className="studio-field-label">Public contact email<input type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} maxLength={254} placeholder="contact@example.org" /></label><div className="studio-settings-divider">Newsletter section (before footer)</div><label className="studio-field-label">Kicker<input value={newsletterKicker} onChange={(event) => setNewsletterKicker(event.target.value)} maxLength={80} placeholder="STAY CONNECTED WITH EVFC" /></label><label className="studio-field-label">Headline<input value={newsletterTitle} onChange={(event) => setNewsletterTitle(event.target.value)} maxLength={120} placeholder="Updates with Purpose." /></label><label className="studio-field-label">Description<textarea value={newsletterDescription} onChange={(event) => setNewsletterDescription(event.target.value)} maxLength={400} rows={3} placeholder="Receive our latest news, programme updates, inspiring stories…" /></label><label className="studio-field-label">Consent text<textarea value={newsletterConsent} onChange={(event) => setNewsletterConsent(event.target.value)} maxLength={400} rows={2} placeholder="I agree to receive email updates from EVFC. I understand that I can unsubscribe at any time." /></label>{notice && <p className="studio-success-note" role="status">{notice}</p>}<button type="submit" className="dashboard-button dashboard-button-primary"><Save size={14} /> Save website settings</button></form>
      <AnnouncementBarEditor config={announcementBar} mutate={mutate} refresh={refresh} setFlash={setFlash} />
    {user.role === 'SUPER_ADMIN' && <section className="studio-permissions"><div className="studio-area-intro"><div><h3>Website Studio permissions</h3><p>Grant per-person edit and publish access. Server-side checks enforce these assignments for every request.</p></div><span className="studio-security-mark"><ShieldCheck size={16} /> Super Admin only</span></div>{permissionUsers.filter((member) => member.role !== 'SUPER_ADMIN').map((member) => <PermissionEditor key={member.id} member={member} mutate={mutate} />)}{!permissionUsers.filter((member) => member.role !== 'SUPER_ADMIN').length && <p className="studio-small-note">There are no non-Super Admin staff accounts to assign yet.</p>}</section>}
  </div>;
}

function PermissionEditor({ member, mutate }: { member: StudioUser; mutate: Props['mutate'] }) {
  const [grants, setGrants] = useState<StudioGrant[]>(member.cmsPermissions || []);
  const [notice, setNotice] = useState('');
  useEffect(() => setGrants(member.cmsPermissions || []), [member.cmsPermissions]);
  const value = (area: CmsArea) => grants.find((grant) => grant.area === area) || { area, canEdit: false, canPublish: false };
  const setGrant = (area: CmsArea, patch: Partial<StudioGrant>) => setGrants((items) => { const current = value(area); const next = { ...current, ...patch }; const rest = items.filter((item) => item.area !== area); return next.canEdit || next.canPublish ? [...rest, next] : rest; });
  const save = async () => { setNotice(''); const ok = await mutate(`/api/admin/content/studio/permissions/${member.id}`, { grants }); setNotice(ok ? 'Access updated.' : 'Permission update failed.'); };
  return <article className="studio-permission-card"><div className="studio-permission-head"><div><strong>{member.fullName}</strong><span>{member.email} · {member.role.replaceAll('_', ' ')}</span></div><button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void save()}><Save size={13} /> Save access</button></div><div className="studio-permission-grid"><span>Website area</span><span>Edit</span><span>Publish</span>{allCmsAreas.map((area) => { const grant = value(area.id); return <div className="studio-permission-row" key={area.id}><strong>{area.label}</strong><label><input type="checkbox" checked={grant.canEdit} onChange={(event) => setGrant(area.id, { canEdit: event.target.checked, canPublish: event.target.checked ? grant.canPublish : false })} /> Edit</label><label><input type="checkbox" checked={grant.canPublish} onChange={(event) => setGrant(area.id, { canEdit: event.target.checked || grant.canEdit, canPublish: event.target.checked })} /> Publish</label></div>; })}</div>{notice && <small className={notice === 'Access updated.' ? 'studio-success-note' : 'dashboard-form-error'} role="status">{notice}</small>}</article>;
}

type ImpactEditorKind = { kind: 'metric'; metric: ImpactMetric | null } | { kind: 'report'; report: ImpactReport | null };

function ImpactTab({ metrics, reports, user, mutate, refresh, setFlash }: { metrics: ImpactMetric[]; reports: ImpactReport[]; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [editor, setEditor] = useState<ImpactEditorKind | null>(null);
  const publishAccess = canPublish(user, 'IMPACT');
  const removeMetric = async (metric: ImpactMetric) => {
    if (!window.confirm(`Delete the “${metric.label}” metric? This removes it from the impact page.`)) return;
    const ok = await mutate(`/api/admin/content/studio/impact/metrics/${metric.id}`, {}, 'DELETE');
    if (ok) setFlash('Metric deleted.');
    refresh();
  };
  const removeReport = async (report: ImpactReport) => {
    if (!window.confirm(`Delete “${report.title}” (${report.reportingYear})? This removes it from the impact page.`)) return;
    const ok = await mutate(`/api/admin/content/studio/impact/reports/${report.id}`, {}, 'DELETE');
    if (ok) setFlash('Report deleted.');
    refresh();
  };
  const setStatus = async (kind: 'metric' | 'report', id: string, status: 'PUBLISHED' | 'DRAFT') => {
    const path = kind === 'metric' ? `/api/admin/content/studio/impact/metrics/${id}` : `/api/admin/content/studio/impact/reports/${id}`;
    const ok = await mutate(path, { status }, 'PATCH');
    if (ok) setFlash(status === 'PUBLISHED' ? (kind === 'metric' ? 'Metric published to the impact page.' : 'Report published to the impact page.') : 'Removed from the public impact page.');
    else setFlash('The server rejected this change. Published figures and reports need a current verification or review date.');
    refresh();
  };
  return (
    <div className="studio-area-content studio-impact-area">
      <div className="studio-area-intro">
        <div><h3>Impact &amp; Reports Management</h3><p>Publish only figures backed by verified records and reports that have been reviewed. Changing a live figure requires a current verification date, and every action is audited.</p></div>
        <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => setEditor({ kind: 'metric', metric: null })}><Plus size={15} /> Add metric</button>
      </div>
      <div className="studio-partner-toolbar"><div><strong>Impact metrics</strong><span>{metrics.length} records · only verified, published figures appear on /impact</span></div></div>
      <div className="studio-list">
        {metrics.map((metric) => (
          <article className="studio-item studio-partner-item" key={metric.id}>
            <div className="studio-partner-thumb"><FileText size={21} /></div>
            <div className="studio-item-main">
              <div className="studio-item-title"><strong>{metric.label}</strong><StudioStatus status={metric.status} /></div>
              <span>{metric.key} · {metric.value}{metric.unit ? ` ${metric.unit}` : ''}{metric.periodStart && metric.periodEnd ? ` · ${metric.periodStart.slice(0, 10)} → ${metric.periodEnd.slice(0, 10)}` : ''}</span>
              <small className="studio-draft-note">{metric.verifiedAt ? `Verified ${metric.verifiedAt.slice(0, 10)}` : 'Not verified yet'} · {metric.sourceReference}</small>
            </div>
            <div className="studio-item-actions">
              <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setEditor({ kind: 'metric', metric })}>Edit</button>
              {publishAccess && metric.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void setStatus('metric', metric.id, 'PUBLISHED')}><Check size={13} /> Publish</button>}
              {publishAccess && metric.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void setStatus('metric', metric.id, 'DRAFT')}>Unpublish</button>}
              {publishAccess && <button type="button" className="studio-icon-button studio-danger" title="Delete metric" aria-label={`Delete ${metric.label}`} onClick={() => void removeMetric(metric)}><Trash2 size={14} /></button>}
            </div>
          </article>
        ))}
        {!metrics.length && <div className="studio-empty"><FileText size={22} /><strong>No impact metrics yet.</strong><span>Add a figure only when its source records have been verified and can be explained.</span></div>}
      </div>
      <div className="studio-area-intro">
        <div><h4>Financial reports</h4><p>Link each reviewed report to a durable HTTPS file. Reports stay private until they are reviewed and published.</p></div>
        <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => setEditor({ kind: 'report', report: null })}><Plus size={15} /> Add report</button>
      </div>
      <div className="studio-list">
        {reports.map((report) => (
          <article className="studio-item studio-partner-item" key={report.id}>
            <div className="studio-partner-thumb"><FileText size={21} /></div>
            <div className="studio-item-main">
              <div className="studio-item-title"><strong>{report.title}</strong><StudioStatus status={report.status} /></div>
              <span>Reporting year {report.reportingYear} · {report.fileUrl}</span>
              <small className="studio-draft-note">{report.reviewedAt ? `Reviewed ${report.reviewedAt.slice(0, 10)}` : 'Not reviewed yet'}{report.publishedAt ? ` · published ${report.publishedAt.slice(0, 10)}` : ''}</small>
            </div>
            <div className="studio-item-actions">
              <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setEditor({ kind: 'report', report })}>Edit</button>
              {publishAccess && report.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void setStatus('report', report.id, 'PUBLISHED')}><Check size={13} /> Publish</button>}
              {publishAccess && report.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void setStatus('report', report.id, 'DRAFT')}>Unpublish</button>}
              {publishAccess && <button type="button" className="studio-icon-button studio-danger" title="Delete report" aria-label={`Delete ${report.title}`} onClick={() => void removeReport(report)}><Trash2 size={14} /></button>}
            </div>
          </article>
        ))}
        {!reports.length && <div className="studio-empty"><FileText size={22} /><strong>No financial reports yet.</strong><span>Add a report only after it has been reviewed and its file location confirmed.</span></div>}
      </div>
      {editor?.kind === 'metric' && <ImpactMetricEditor metric={editor.metric} onClose={() => setEditor(null)} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
      {editor?.kind === 'report' && <ImpactReportEditor report={editor.report} onClose={() => setEditor(null)} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
    </div>
  );
}

function ImpactMetricEditor({ metric, onClose, mutate, refresh, setFlash }: { metric: ImpactMetric | null; onClose: () => void; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [key, setKey] = useState(metric?.key ?? '');
  const [label, setLabel] = useState(metric?.label ?? '');
  const [value, setValue] = useState(metric ? String(metric.value) : '');
  const [unit, setUnit] = useState(metric?.unit ?? '');
  const [periodStart, setPeriodStart] = useState(metric?.periodStart?.slice(0, 10) ?? '');
  const [periodEnd, setPeriodEnd] = useState(metric?.periodEnd?.slice(0, 10) ?? '');
  const [sourceReference, setSourceReference] = useState(metric?.sourceReference ?? '');
  const [verifiedAt, setVerifiedAt] = useState(metric?.verifiedAt?.slice(0, 10) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (publish: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const body = {
      key, label, value: Number(value), unit: unit.trim() || null,
      periodStart: periodStart || null, periodEnd: periodEnd || null,
      sourceReference: sourceReference.trim(), verifiedAt: verifiedAt || null,
      ...(publish ? { status: 'PUBLISHED' } : {}),
    };
    const path = metric ? `/api/admin/content/studio/impact/metrics/${metric.id}` : '/api/admin/content/studio/impact/metrics';
    const ok = await mutate(path, body, metric ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) {
      setFlash(publish ? 'Metric published to the impact page.' : metric?.status === 'PUBLISHED' ? 'Published metric updated on the impact page.' : 'Metric saved as a draft.');
      refresh();
      onClose();
    } else {
      setError('The server rejected this change. A published figure needs a verification date, and changing a live figure requires re-verifying it today.');
    }
  };
  return (
    <form className="studio-editor" onSubmit={(event) => { event.preventDefault(); void save(false); }}>
      <div className="studio-editor-head"><div><span className="dashboard-section-kicker">IMPACT METRIC</span><h4>{metric ? `Edit ${metric.label}` : 'New impact metric'}</h4><p>Every published figure must include its source reference and verification date.</p></div><button type="button" className="studio-icon-button" aria-label="Close metric editor" onClick={onClose}><X size={17} /></button></div>
      <div className="studio-form-grid">
        <label>Key<input value={key} onChange={(event) => setKey(event.target.value)} disabled={Boolean(metric)} pattern="[a-z0-9][a-z0-9-]*" maxLength={100} required placeholder="people-supported" /><small>Stable identifier{metric ? ' · cannot change after creation' : ''}</small></label>
        <label>Label<input value={label} onChange={(event) => setLabel(event.target.value)} minLength={2} maxLength={160} required placeholder="People supported" /></label>
        <label>Value<input type="number" step="any" value={value} onChange={(event) => setValue(event.target.value)} required placeholder="1250" /></label>
        <label>Unit<input value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={40} placeholder="people, %, projects…" /></label>
        <label>Period start<input type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></label>
        <label>Period end<input type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></label>
        <label>Verified at<input type="date" value={verifiedAt} onChange={(event) => setVerifiedAt(event.target.value)} /></label>
        <label className="studio-wide">Source reference<input value={sourceReference} onChange={(event) => setSourceReference(event.target.value)} minLength={3} maxLength={500} required placeholder="Report, dataset or record location that backs this figure" /></label>
      </div>
      {error && <p className="dashboard-form-error" role="alert">{error}</p>}
      <div className="studio-editor-submit">
        <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'} <Save size={14} /></button>
        {(!metric || metric.status !== 'PUBLISHED') && <button className="dashboard-button dashboard-button-primary" type="button" disabled={busy} onClick={() => void save(true)}><Check size={14} /> Save &amp; publish</button>}
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function ImpactReportEditor({ report, onClose, mutate, refresh, setFlash }: { report: ImpactReport | null; onClose: () => void; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [title, setTitle] = useState(report?.title ?? '');
  const [reportingYear, setReportingYear] = useState(String(report?.reportingYear ?? new Date().getFullYear()));
  const [fileUrl, setFileUrl] = useState(report?.fileUrl ?? '');
  const [reviewedAt, setReviewedAt] = useState(report?.reviewedAt?.slice(0, 10) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (publish: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const body = { title: title.trim(), reportingYear: Number(reportingYear), fileUrl: fileUrl.trim(), reviewedAt: reviewedAt || null, ...(publish ? { status: 'PUBLISHED' } : {}) };
    const path = report ? `/api/admin/content/studio/impact/reports/${report.id}` : '/api/admin/content/studio/impact/reports';
    const ok = await mutate(path, body, report ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) {
      setFlash(publish ? 'Report published to the impact page.' : report?.status === 'PUBLISHED' ? 'Published report updated on the impact page.' : 'Report saved as a draft.');
      refresh();
      onClose();
    } else {
      setError('The server rejected this change. Use an HTTPS file link, and re-review the report today before changing a published entry.');
    }
  };
  return (
    <form className="studio-editor" onSubmit={(event) => { event.preventDefault(); void save(false); }}>
      <div className="studio-editor-head"><div><span className="dashboard-section-kicker">FINANCIAL REPORT</span><h4>{report ? `Edit ${report.title}` : 'New financial report'}</h4><p>Link the reviewed file and record the review date before publishing.</p></div><button type="button" className="studio-icon-button" aria-label="Close report editor" onClick={onClose}><X size={17} /></button></div>
      <div className="studio-form-grid">
        <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} minLength={3} maxLength={180} required placeholder="Annual report 2025" /></label>
        <label>Reporting year<input type="number" min={2000} max={2100} value={reportingYear} onChange={(event) => setReportingYear(event.target.value)} required /></label>
        <label className="studio-wide">File URL (HTTPS)<input value={fileUrl} onChange={(event) => setFileUrl(event.target.value)} maxLength={1000} required placeholder="https://…/annual-report-2025.pdf" /></label>
        <label>Reviewed at<input type="date" value={reviewedAt} onChange={(event) => setReviewedAt(event.target.value)} /></label>
      </div>
      {error && <p className="dashboard-form-error" role="alert">{error}</p>}
      <div className="studio-editor-submit">
        <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'} <Save size={14} /></button>
        {(!report || report.status !== 'PUBLISHED') && <button className="dashboard-button dashboard-button-primary" type="button" disabled={busy} onClick={() => void save(true)}><Check size={14} /> Save &amp; publish</button>}
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function EventsTab({ events, user, mutate, refresh, setFlash }: { events: EventRecord[]; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [editor, setEditor] = useState<{ event: EventRecord | null } | null>(null);
  // Keep the derived Upcoming / Starting Soon / Live Now / Event Ended labels
  // current while the tab stays open; every badge is recomputed from the
  // stored instants, never from a cached value.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const publishAccess = canPublish(user, 'EVENTS');
  const remove = async (event: EventRecord) => {
    if (!window.confirm(`Delete “${event.title}”? This removes it from the events page.`)) return;
    const ok = await mutate(`/api/admin/content/studio/events/${event.id}`, {}, 'DELETE');
    if (ok) setFlash('Event deleted.');
    refresh();
  };
  const setStatus = async (event: EventRecord, status: 'PUBLISHED' | 'DRAFT') => {
    const ok = await mutate(`/api/admin/content/studio/events/${event.id}`, { status }, 'PATCH');
    if (ok) setFlash(status === 'PUBLISHED' ? 'Event published to the events page.' : 'Event removed from the public events page.');
    else setFlash('The server rejected this change. A published event needs a confirmed location and must not have already ended.');
    refresh();
  };
  const markEnded = async (event: EventRecord) => {
    if (!window.confirm(`Mark “${event.title}” as ended? It leaves the public events page and is kept in the archive instead of being deleted.`)) return;
    const ok = await mutate(`/api/admin/content/studio/events/${event.id}`, { status: 'ARCHIVED' }, 'PATCH');
    if (ok) setFlash('Event marked as ended and kept in the archive.');
    else setFlash('The server rejected this change.');
    refresh();
  };
  const restore = async (event: EventRecord) => {
    const ok = await mutate(`/api/admin/content/studio/events/${event.id}`, { status: 'DRAFT' }, 'PATCH');
    if (ok) setFlash('Event restored as a draft.');
    refresh();
  };
  const dateLabel = (iso: string, timeZone: string) => new Date(iso).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const timeLabel = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString('en-NG', { timeStyle: 'short', timeZone });
  const endLabel = (event: EventRecord) => !event.endsAt ? '' : wallTimeValueInTimeZone(event.endsAt, event.timezone).slice(0, 10) === wallTimeValueInTimeZone(event.startsAt, event.timezone).slice(0, 10) ? ` → ${timeLabel(event.endsAt, event.timezone)}` : ` → ${dateLabel(event.endsAt, event.timezone)}`;
  return (
    <div className="studio-area-content studio-events-area">
      <div className="studio-area-intro">
        <div><h3>Events Management</h3><p>Publish confirmed dates, venues and registration details only. Every notice must include a location before it can go live, and the public countdown is calculated from the date, time and timezone you set here. Each event is labelled Upcoming, Starting Soon, Live Now or Event Ended automatically from its schedule; use Mark as ended to archive a finished event without deleting it.</p></div>
        <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => setEditor({ event: null })}><Plus size={15} /> Add event</button>
      </div>
      <div className="studio-partner-toolbar"><div><strong>Event records</strong><span>{events.length} total · only published events appear on /events</span></div></div>
      <div className="studio-list">
        {events.map((event) => {
          const liveStatus = getEventDisplayStatus(event, now);
          const hasEnded = liveStatus === 'ENDED';
          return (
            <article className="studio-item" key={event.id}>
              <div className="studio-item-main">
                <div className="studio-item-title"><strong>{event.title}</strong><StudioStatus status={event.status} /><EventStatusBadge status={liveStatus} /></div>
                <span>{dateLabel(event.startsAt, event.timezone)}{endLabel(event)} · {event.timezone}{event.location ? ` · ${event.location}` : ' · location TBC'}</span>
                <small className="studio-draft-note">/events/{event.slug}{event.registrationUrl ? ' · registration link set' : ''}{event.meetingUrl ? ' · online link set' : ''}{event.featuredOnHomepage ? ' · featured on homepage' : ''}{event.scheduledAt ? ` · scheduled ${dateLabel(event.scheduledAt, event.timezone)}` : ''}</small>
              </div>
              <div className="studio-item-actions">
                <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setEditor({ event })}>Edit</button>
                {publishAccess && event.status !== 'PUBLISHED' && event.status !== 'ARCHIVED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void setStatus(event, 'PUBLISHED')}><Check size={13} /> Publish</button>}
                {publishAccess && event.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void setStatus(event, 'DRAFT')}>Unpublish</button>}
                {publishAccess && event.status === 'PUBLISHED' && hasEnded && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void markEnded(event)}>Mark as ended</button>}
                {publishAccess && event.status === 'ARCHIVED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void restore(event)}><RotateCcw size={13} /> Restore</button>}
                {publishAccess && <button type="button" className="studio-icon-button studio-danger" title="Delete event" aria-label={`Delete ${event.title}`} onClick={() => void remove(event)}><Trash2 size={14} /></button>}
              </div>
            </article>
          );
        })}
        {!events.length && <div className="studio-empty"><FileText size={22} /><strong>No event records yet.</strong><span>Add an event only after the date, venue and access details are confirmed.</span></div>}
      </div>
      {editor && <EventEditor event={editor.event} publishAccess={publishAccess} onClose={() => setEditor(null)} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
    </div>
  );
}

function EventEditor({ event, publishAccess, onClose, mutate, refresh, setFlash }: { event: EventRecord | null; publishAccess: boolean; onClose: () => void; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [slug, setSlug] = useState(event?.slug ?? '');
  const [title, setTitle] = useState(event?.title ?? '');
  const [summary, setSummary] = useState(event?.summary ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [address, setAddress] = useState(event?.address ?? '');
  const [timezone, setTimezone] = useState(event?.timezone ?? 'Africa/Lagos');
  const [startsAt, setStartsAt] = useState(event ? wallTimeValueInTimeZone(event.startsAt, event.timezone || 'Africa/Lagos') : '');
  const [endsAt, setEndsAt] = useState(event?.endsAt ? wallTimeValueInTimeZone(event.endsAt, event.timezone || 'Africa/Lagos') : '');
  const [meetingUrl, setMeetingUrl] = useState(event?.meetingUrl ?? '');
  const [registrationUrl, setRegistrationUrl] = useState(event?.registrationUrl ?? '');
  const [imageUrl, setImageUrl] = useState(event?.imageUrl ?? '');
  const [featuredOnHomepage, setFeaturedOnHomepage] = useState(event?.featuredOnHomepage ?? false);
  const [schedule, setSchedule] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timeZoneOptions = useMemo(() => [...new Set([
    event?.timezone ?? '', getVisitorTimeZone(), 'Africa/Lagos', 'UTC', 'Africa/Accra', 'Africa/Nairobi',
    'Africa/Johannesburg', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago',
    'America/Los_Angeles', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney',
  ])].filter(Boolean), [event?.timezone]);
  const save = async (mode: 'draft' | 'publish' | 'schedule') => {
    if (busy) return;
    if (!isValidTimeZone(timezone)) { setError('Choose a valid event timezone.'); return; }
    const startInstant = wallTimeToDate(startsAt, timezone);
    const endInstant = endsAt ? wallTimeToDate(endsAt, timezone) : null;
    if (Number.isNaN(startInstant.getTime()) || (endInstant && Number.isNaN(endInstant.getTime()))) { setError('Enter a valid start date and time.'); return; }
    if (endInstant && endInstant < startInstant) { setError('The event end time must be after its start time.'); return; }
    const effectiveEnd = endInstant ?? startInstant;
    if (mode === 'publish' && !location.trim()) { setError('Add a confirmed location (or “Online”) before publishing this event.'); return; }
    if (mode === 'publish' && effectiveEnd <= new Date()) { setError('This event has already ended, so it cannot be published as an upcoming event. Choose a future date or save it as a draft.'); return; }
    let scheduledAt: string | null = null;
    if (mode === 'schedule') {
      if (!event) { setError('Save the event as a draft first, then schedule its publication.'); return; }
      if (!schedule) { setError('Choose a publication date and time to schedule this event.'); return; }
      const scheduledInstant = new Date(schedule);
      if (Number.isNaN(scheduledInstant.getTime()) || scheduledInstant <= new Date()) { setError('Choose a publication time in the future.'); return; }
      if (scheduledInstant >= effectiveEnd) { setError('Schedule publication before the event ends.'); return; }
      scheduledAt = scheduledInstant.toISOString();
    }
    setBusy(true);
    setError('');
    const body = {
      slug, title,
      summary: summary.trim() || null,
      description: description.trim() || null,
      location: location.trim() || null,
      address: address.trim() || null,
      startsAt,
      endsAt: endsAt || null,
      timezone,
      meetingUrl: meetingUrl.trim() || null,
      registrationUrl: registrationUrl.trim() || null,
      imageUrl: imageUrl.trim() || null,
      featuredOnHomepage,
      ...(mode === 'publish' ? { status: 'PUBLISHED' } : {}),
      ...(mode === 'schedule' ? { status: 'SCHEDULED', scheduledAt } : {}),
    };
    const path = event ? `/api/admin/content/studio/events/${event.id}` : '/api/admin/content/studio/events';
    const ok = await mutate(path, body, event ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) {
      setFlash(mode === 'publish' ? 'Event published to the events page.' : mode === 'schedule' ? 'Event scheduled for publication.' : event?.status === 'PUBLISHED' ? 'Published event updated on the events page.' : 'Event saved as a draft.');
      refresh();
      onClose();
    } else {
      setError('The server rejected this change. Check the dates and timezone, use https links, and add a location before publishing. An event that has already ended cannot be published.');
    }
  };
  return (
    <form className="studio-editor" onSubmit={(formEvent) => { formEvent.preventDefault(); void save('draft'); }}>
      <div className="studio-editor-head"><div><span className="dashboard-section-kicker">EVENT</span><h4>{event ? `Edit ${event.title}` : 'New event'}</h4><p>Publication requires a confirmed location. The date, time and timezone below drive the public live countdown. Registration, online and image links must use https.</p></div><button type="button" className="studio-icon-button" aria-label="Close event editor" onClick={onClose}><X size={17} /></button></div>
      <div className="studio-form-grid">
        <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={180} required placeholder="Community health day" /></label>
        <label>URL slug<input value={slug} onChange={(e) => setSlug(e.target.value)} disabled={Boolean(event)} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={120} required placeholder="community-health-day" /><small>{event ? 'Cannot change after creation' : 'Lowercase letters, numbers and hyphens'}</small></label>
        <label>Event timezone<select value={timezone} onChange={(e) => setTimezone(e.target.value)} required>{timeZoneOptions.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select><small>Official timezone shown to visitors; times below are in this zone</small></label>
        <label className="studio-checkbox-label"><input type="checkbox" checked={featuredOnHomepage} onChange={(e) => setFeaturedOnHomepage(e.target.checked)} /> Feature on homepage</label>
        <label>Starts at<input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required /></label>
        <label>Ends at<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
        <label>Location<input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} placeholder="Venue name or ‘Online’" /></label>
        <label>Address<input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} placeholder="Street, city, access notes" /></label>
        <label className="studio-wide">Short summary<input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={400} placeholder="One or two lines shown on the events list" /></label>
        <label className="studio-wide">Full description<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={6000} placeholder="Schedule, programme, what to bring, accessibility information…" /></label>
        <label className="studio-wide">Online event link (https)<input value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} maxLength={1000} placeholder="https://… (meeting or livestream link for online events)" /></label>
        <label className="studio-wide">Registration link (https)<input value={registrationUrl} onChange={(e) => setRegistrationUrl(e.target.value)} maxLength={1000} placeholder="https://…" /></label>
        <label className="studio-wide">Banner image URL (https or media)<input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} maxLength={1000} placeholder="https://… or /api/content/media/…" /></label>
        {publishAccess && event && event.status !== 'PUBLISHED' && <label>Schedule publication<input type="datetime-local" value={schedule} onChange={(e) => setSchedule(e.target.value)} /><small>Publishes automatically at this time (your local time)</small></label>}
      </div>
      {error && <p className="dashboard-form-error" role="alert">{error}</p>}
      <div className="studio-editor-submit">
        <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft'} <Save size={14} /></button>
        {publishAccess && (!event || event.status !== 'PUBLISHED') && <button className="dashboard-button dashboard-button-primary" type="button" disabled={busy} onClick={() => void save('publish')}><Check size={14} /> Save &amp; publish</button>}
        {publishAccess && event && event.status !== 'PUBLISHED' && schedule && <button className="dashboard-button dashboard-button-secondary" type="button" disabled={busy} onClick={() => void save('schedule')}>Schedule publication</button>}
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function GalleryTab({ images, user, mutate, refresh, setFlash }: { images: GalleryImageRecord[]; user: StudioUser; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [editor, setEditor] = useState<{ image: GalleryImageRecord | null } | null>(null);
  const publishAccess = canPublish(user, 'GALLERY');
  const remove = async (image: GalleryImageRecord) => {
    if (!window.confirm('Remove this photograph from the gallery?')) return;
    const ok = await mutate(`/api/admin/content/studio/gallery/${image.id}`, {}, 'DELETE');
    if (ok) setFlash('Photograph removed from the gallery.');
    refresh();
  };
  const setStatus = async (image: GalleryImageRecord, status: 'PUBLISHED' | 'DRAFT') => {
    const ok = await mutate(`/api/admin/content/studio/gallery/${image.id}`, { status }, 'PATCH');
    if (ok) setFlash(status === 'PUBLISHED' ? 'Photograph published to the gallery.' : 'Photograph removed from the public gallery.');
    else setFlash('The server rejected this change. Publishing requires a documented consent date.');
    refresh();
  };
  return (
    <div className="studio-area-content studio-gallery-area">
      <div className="studio-area-intro">
        <div><h3>Gallery Management</h3><p>Publish only photographs with documented consent, accurate alt text and appropriate context. Every image needs a consent date before it can go live.</p></div>
        <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => setEditor({ image: null })}><Plus size={15} /> Add photograph</button>
      </div>
      <div className="studio-partner-toolbar"><div><strong>Gallery photographs</strong><span>{images.length} total · only consent-verified, published images appear on /gallery</span></div></div>
      <div className="studio-list">
        {images.map((image) => (
          <article className="studio-item studio-partner-item" key={image.id}>
            <div className="studio-partner-thumb">{/^https?:|^\/api\//.test(image.imageUrl) ? <img src={image.imageUrl} alt="" loading="lazy" /> : <FileText size={21} />}</div>
            <div className="studio-item-main">
              <div className="studio-item-title"><strong>{image.caption || image.altText}</strong><StudioStatus status={image.status} /></div>
              <span>Order {image.sortOrder} · {image.altText}</span>
              <small className="studio-draft-note">{image.consentVerifiedAt ? `Consent documented ${image.consentVerifiedAt.slice(0, 10)}` : 'Consent not documented yet'} · {image.imageUrl}</small>
            </div>
            <div className="studio-item-actions">
              <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => setEditor({ image })}>Edit</button>
              {publishAccess && image.status !== 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void setStatus(image, 'PUBLISHED')}><Check size={13} /> Publish</button>}
              {publishAccess && image.status === 'PUBLISHED' && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void setStatus(image, 'DRAFT')}>Unpublish</button>}
              {publishAccess && <button type="button" className="studio-icon-button studio-danger" title="Remove photograph" aria-label="Remove photograph" onClick={() => void remove(image)}><Trash2 size={14} /></button>}
            </div>
          </article>
        ))}
        {!images.length && <div className="studio-empty"><FileText size={22} /><strong>No gallery photographs yet.</strong><span>Add a photograph only after its consent, caption and context have been reviewed.</span></div>}
      </div>
      {editor && <GalleryImageEditor image={editor.image} onClose={() => setEditor(null)} mutate={mutate} refresh={refresh} setFlash={setFlash} />}
    </div>
  );
}

function GalleryImageEditor({ image, onClose, mutate, refresh, setFlash }: { image: GalleryImageRecord | null; onClose: () => void; mutate: Props['mutate']; refresh: () => void; setFlash: (message: string) => void }) {
  const [imageUrl, setImageUrl] = useState(image?.imageUrl ?? '');
  const [altText, setAltText] = useState(image?.altText ?? '');
  const [caption, setCaption] = useState(image?.caption ?? '');
  const [sortOrder, setSortOrder] = useState(String(image?.sortOrder ?? 0));
  const [consentVerifiedAt, setConsentVerifiedAt] = useState(image?.consentVerifiedAt?.slice(0, 10) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (publish: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const body = {
      imageUrl: imageUrl.trim(),
      altText: altText.trim(),
      caption: caption.trim() || null,
      sortOrder: Number(sortOrder) || 0,
      consentVerifiedAt: consentVerifiedAt || null,
      ...(publish ? { status: 'PUBLISHED' } : {}),
    };
    const path = image ? `/api/admin/content/studio/gallery/${image.id}` : '/api/admin/content/studio/gallery';
    const ok = await mutate(path, body, image ? 'PATCH' : 'POST');
    setBusy(false);
    if (ok) {
      setFlash(publish ? 'Photograph published to the gallery.' : image?.status === 'PUBLISHED' ? 'Published photograph updated on the gallery.' : 'Photograph saved as a draft.');
      refresh();
      onClose();
    } else {
      setError('The server rejected this change. Use a Media Library or https image link, and record the consent date before publishing.');
    }
  };
  return (
    <form className="studio-editor" onSubmit={(event) => { event.preventDefault(); void save(false); }}>
      <div className="studio-editor-head"><div><span className="dashboard-section-kicker">GALLERY PHOTOGRAPH</span><h4>{image ? 'Edit photograph' : 'New photograph'}</h4><p>Copy an image URL from the Media Library (or use an https link). Publication requires a documented consent date.</p></div><button type="button" className="studio-icon-button" aria-label="Close photograph editor" onClick={onClose}><X size={17} /></button></div>
      <div className="studio-form-grid">
        <label className="studio-wide">Image URL<input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} maxLength={1000} required placeholder="/api/content/media/… or https://…" /></label>
        <label className="studio-wide">Alt text (required)<input value={altText} onChange={(e) => setAltText(e.target.value)} minLength={3} maxLength={300} required placeholder="Describe what the photograph shows, without assuming identity or consent" /></label>
        <label className="studio-wide">Caption<input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={400} placeholder="Short caption shown under the image (optional)" /></label>
        <label>Sort order<input type="number" min={0} max={9999} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></label>
        <label>Consent documented<input type="date" value={consentVerifiedAt} onChange={(e) => setConsentVerifiedAt(e.target.value)} /></label>
      </div>
      {error && <p className="dashboard-form-error" role="alert">{error}</p>}
      <div className="studio-editor-submit">
        <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'} <Save size={14} /></button>
        {(!image || image.status !== 'PUBLISHED') && <button className="dashboard-button dashboard-button-primary" type="button" disabled={busy} onClick={() => void save(true)}><Check size={14} /> Save &amp; publish</button>}
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function StudioStatus({ status }: { status: string }) {
  return <span className={`studio-status studio-status-${status.toLowerCase()}`}>{status.replaceAll('_', ' ')}</span>;
}
