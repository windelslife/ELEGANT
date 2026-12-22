import { type CSSProperties, FormEvent, type MouseEvent as ReactMouseEvent, ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import EvfcLogo from './EvfcLogo';
import { applyPageSeo } from './seo';
import { AdminDashboard, DonorPortal } from './Dashboards';
import { LeadershipDirectoryPage, LeadershipNotFound, LeadershipProfileLoading, LeadershipProfilePage, LeadershipShowcaseSection, type PublicLeadershipData, type PublicTeamMember } from './LeadershipShowcase';
import { ImpactSection } from './ImpactSection';
import { AccessibilityWidget } from './AccessibilityWidget';
import { FaqPage } from './FaqPage';
import { ReviewsPage } from './ReviewsPage';
import { DonateModal } from './DonateModal';
import { ContactDropdown, MAP_EMBED_URL, MAP_EXTERNAL_URL, OFFICE_ADDRESS } from './ContactDropdown';
import { WorldMapSection } from './WorldMapSection';
import {
  type AnnouncementBarConfig,
  defaultAnnouncementBar,
  getAnnouncementBarTheme,
  isExternalAnnouncementLink,
  isSafeAnnouncementLink,
} from './announcement-bar';
import { EventCountdown, EventStatusBadge, useNow } from './EventCountdown';
import {
  eventDayBadge,
  eventMonthBadge,
  eventTimeZone,
  formatEventStartInZone,
  formatEventWhen,
  getEventDisplayStatus,
  getVisitorTimeZone,
  timeZoneAbbreviation,
} from './eventCountdown';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileText,
  Globe2,
  HandHeart,
  Heart,
  Leaf,
  LockKeyhole,
  Mail,
  MapPin,
  Menu,
  Phone,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';

type Currency = 'NGN' | 'KES' | 'GHS' | 'ZAR' | 'USD' | 'GBP' | 'EUR' | 'CAD';
type Frequency = 'once' | 'monthly';
type PageLink = { label: string; href: string };
type PublicCmsSection = { type?: 'text' | 'image' | 'video' | 'cta' | 'columns'; heading?: string; body?: string; imageUrl?: string | null; imageAlt?: string | null; videoUrl?: string | null; linkLabel?: string | null; href?: string | null; items?: { heading: string; body: string }[] };
type PublicCmsPage = { slug: string; title: string; content: { introduction?: string; sections?: PublicCmsSection[] }; metaTitle: string | null; metaDescription: string | null; publishedAt?: string | null };
type PublicCmsStory = { slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; publishedAt: string | null };
type PublicCmsPost = { slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; videoUrl?: string | null; sortOrder?: number; showOnHomepage?: boolean; categoryName: string | null; publishedAt: string | null; metaTitle: string | null; metaDescription: string | null };
type PublicCampaign = { slug: string; title: string; summary: string; description: string; targetAmountMinor: string | null; targetCurrency: string | null; startsAt: string | null; endsAt: string | null; publishedAt: string | null };
type PublicPartner = { id: string; name: string; description: string | null; websiteUrl: string | null; logoUrl: string; sortOrder: number };
type PublicPartnerShowcase = { eyebrow: string; headline: string; description: string; direction: 'LEFT' | 'RIGHT'; speedSeconds: number; layout: 'CAROUSEL' | 'GRID' };
type PublicPartnerShowcaseData = { showcase: PublicPartnerShowcase | null; partners: PublicPartner[] };
type PublicEvent = { slug: string; title: string; summary: string | null; description: string | null; location: string | null; address: string | null; startsAt: string; endsAt: string | null; timezone: string; meetingUrl: string | null; registrationUrl: string | null; imageUrl: string | null; featuredOnHomepage: boolean; publishedAt: string | null };
type PublicGalleryImage = { id: string; imageUrl: string; altText: string; caption: string | null; sortOrder: number };
type PublicImpactMetric = { key: string; label: string; value: string; unit: string | null; periodStart: string | null; periodEnd: string | null; sourceReference: string; verifiedAt: string | null };
type PublicImpactReport = { id: string; title: string; reportingYear: number; fileUrl: string; reviewedAt: string | null; publishedAt: string | null };
type PublicImpactData = { metrics: PublicImpactMetric[]; reports: PublicImpactReport[] };
type PublicNavGroup = { title: string; links: PageLink[] };

type PublicSiteSettings = { announcement?: string; contactEmail?: string; newsletterKicker?: string; newsletterTitle?: string; newsletterDescription?: string; newsletterConsent?: string; announcementBar?: AnnouncementBarConfig | null; brand?: { palette?: string; tagline?: string }; navigation?: { main?: PublicNavGroup[]; footer?: PublicNavGroup[] } };

const currencyLocales: Record<Currency, string> = {
  NGN: 'en-NG', KES: 'en-KE', GHS: 'en-GH', ZAR: 'en-ZA', USD: 'en-US', GBP: 'en-GB', EUR: 'en-IE', CAD: 'en-CA',
};
const suggestedAmounts: Record<Currency, number[]> = {
  NGN: [5000, 10000, 25000, 50000],
  KES: [1000, 2500, 5000, 10000],
  GHS: [50, 100, 250, 500],
  ZAR: [100, 250, 500, 1000],
  USD: [15, 30, 75, 150],
  GBP: [10, 25, 50, 100],
  EUR: [10, 25, 50, 100],
  CAD: [15, 35, 75, 150],
};

/** Selector order follows the EVFC currency brief: African local currencies first, then international. */
const donationCurrencyOptions: { code: Currency; label: string }[] = [
  { code: 'NGN', label: 'NGN · ₦ Nigerian naira' },
  { code: 'KES', label: 'KES · KSh Kenyan shilling' },
  { code: 'GHS', label: 'GHS · GH₵ Ghanaian cedi' },
  { code: 'ZAR', label: 'ZAR · R South African rand' },
  { code: 'USD', label: 'USD · $ US dollar' },
  { code: 'GBP', label: 'GBP · £ British pound' },
  { code: 'EUR', label: 'EUR · € Euro' },
  { code: 'CAD', label: 'CAD · C$ Canadian dollar' },
];

type PaymentConfig = {
  paymentsEnabled: boolean;
  supportedCurrencies: Currency[];
  recurringEnabled: boolean;
  autoDetectCountry?: boolean;
  fallbackCurrency?: Currency;
  countryMap?: Record<string, Currency>;
  defaultCurrency?: Currency;
  providers?: PaymentProviderOption[];
  exchangeRate?: { base: string; rates: Record<string, number>; fetchedAt: string } | null;
};

/** Resolves only a country code supplied by the server-side country detection endpoint. */
function suggestLocalCurrency(config: PaymentConfig, country: string | null): Currency | null {
  if (!country) return null;
  const mapped = config.countryMap?.[country.trim().toUpperCase()];
  return mapped && config.supportedCurrencies.includes(mapped) ? mapped : null;
}

const donationCurrencyPreferenceKey = 'evfc-donation-currency-v1';
function readDonationCurrencyPreference(): { currency: Currency; manual: boolean } | null {
  try {
    const saved = sessionStorage.getItem(donationCurrencyPreferenceKey);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as { currency?: string; manual?: boolean };
    if ((donationCurrencyOptions as { code: string }[]).some((item) => item.code === parsed.currency) && parsed.manual) {
      return { currency: parsed.currency as Currency, manual: true };
    }
  } catch { /* session storage is optional */ }
  return null;
}

function formatCurrency(amount: number, currency: Currency) {
  return new Intl.NumberFormat(currencyLocales[currency], {
    style: 'currency', currency,
    maximumFractionDigits: currency === 'NGN' ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(amount);
}

function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <a className={`brand brand-logo${inverse ? ' brand-inverse' : ''}`} href="/" aria-label="Elegant Vision Foundation & Charity home">
      <EvfcLogo />
    </a>
  );
}

function TopMissionBar({ message }: { message?: string }) {
  return (
    <div className="announcement-bar announcement-bar-top">
      <div className="announcement-inner">
        <span><Sparkles size={14} strokeWidth={1.8} /> {message || 'Humanity. Dignity. Hope. · Together, We Can Change Lives.'}</span>
        <span className="announcement-location"><Globe2 size={13} strokeWidth={1.8} /> Nigeria-focused · Guided by dignity</span>
      </div>
    </div>
  );
}

function AnnouncementBar({ bar }: { bar?: AnnouncementBarConfig | null }) {
  const effectiveBar = bar === undefined ? defaultAnnouncementBar : bar;
  const animated = Boolean(effectiveBar && (effectiveBar.effectiveEnabled ?? effectiveBar.enabled));
  if (!animated || !effectiveBar) return null;
  const cleanItems = effectiveBar.messages.map((item) => item.trim()).filter(Boolean);
  const items = cleanItems.length ? cleanItems : defaultAnnouncementBar.messages;
  const themeVars = getAnnouncementBarTheme(effectiveBar) as CSSProperties;
  const showCta = effectiveBar.ctaEnabled && Boolean(effectiveBar.ctaText.trim()) && isSafeAnnouncementLink(effectiveBar.ctaLink);
  const externalCta = showCta && isExternalAnnouncementLink(effectiveBar.ctaLink);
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
  return (
    <div
      className="announcement-bar announcement-bar-animated"
      style={themeVars}
      role="region"
      aria-label={`EVFC announcements: ${items.join(' ')}`}
    >
      <span className="announcement-label">
        <span className="announcement-label-dot" aria-hidden="true" />
        {effectiveBar.label}
      </span>
      <div className="announcement-viewport">
        <div
          className="announcement-track"
          aria-hidden="true"
          style={{ animationDirection: effectiveBar.direction === 'right' ? 'reverse' : 'normal' }}
        >
          {renderGroup('primary')}
          {renderGroup('clone')}
        </div>
      </div>
      {showCta ? (
        <a
          className="announcement-cta"
          href={effectiveBar.ctaLink.trim()}
          {...(externalCta ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          <span>{effectiveBar.ctaText.trim()}</span>
          <ArrowRight size={12} strokeWidth={2.2} aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}

function NavGroup({ title, links, onNavigate, open, onToggle }: {
  title: string;
  links: PageLink[];
  onNavigate: () => void;
  open: boolean;
  onToggle: (title: string) => void;
}) {
  return (
    <details className="nav-group" open={open}>
      <summary
        aria-expanded={open}
        onClick={(event) => {
          event.preventDefault();
          onToggle(title);
        }}
      >
        {title}<ChevronDown size={12} />
      </summary>
      <div className="nav-dropdown">
        {links.map((link) => <a key={link.href} href={link.href} onClick={onNavigate}>{link.label}<ArrowUpRight size={13} /></a>)}
      </div>
    </details>
  );
}

const defaultMainNavigation: PublicNavGroup[] = [
  { title: 'About', links: [{ label: 'About EVFC', href: '/about' }, { label: 'Mission & vision', href: '/mission' }, { label: 'Leadership & team', href: '/leadership' }, { label: 'Accountability & policies', href: '/accountability' }, { label: 'Contact', href: '/contact' }, { label: 'FAQ', href: '/faq' }] },
  { title: 'Our work', links: [{ label: 'Our humanitarian programmes', href: '/what-we-do' }, { label: 'Projects', href: '/projects' }, { label: 'Campaigns', href: '/campaigns' }, { label: 'Where your money goes', href: '/impact' }, { label: 'Our commitment to accountability', href: '/impact' }, { label: 'Standing for justice', href: '/standing-for-justice' }, { label: 'Gallery', href: '/gallery' }] },
  { title: 'Our voices', links: [{ label: 'Our Voices for Humanity', href: '/voices-for-humanity' }, { label: 'A Call for Courage', href: '/a-call-for-courage' }, { label: 'Standing for Justice', href: '/standing-for-justice' }] },
  { title: 'Stories', links: [{ label: 'Stories of hope', href: '/stories' }, { label: 'Reviews', href: '/reviews' }, { label: 'News & articles', href: '/news' }, { label: 'Events', href: '/events' }] },
  { title: 'Get involved', links: [{ label: 'Volunteer', href: '/volunteer' }, { label: 'Become a partner', href: '/partners' }, { label: 'Fundraise for EVFC', href: '/fundraise' }] },
];

function SiteHeader({ navigation = defaultMainNavigation }: { navigation?: PublicNavGroup[] }) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openNavGroup, setOpenNavGroup] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const voicesNavigation: PublicNavGroup = { title: 'Our voices', links: [{ label: 'Our Voices for Humanity', href: '/voices-for-humanity' }, { label: 'A Call for Courage', href: '/a-call-for-courage' }, { label: 'Standing for Justice', href: '/standing-for-justice' }] };
  const effectiveNavigation = navigation.some((group) => group.links.some((link) => link.href === '/voices-for-humanity')) ? navigation : [...navigation, voicesNavigation];
  const hasHomeLink = effectiveNavigation.some((group) => group.title.trim().toLowerCase() === 'home' || (group.links.length === 1 && group.links[0].href === '/'));
  const toggleNavGroup = (title: string) => setOpenNavGroup((current) => current === title ? null : title);
  const closeMenu = () => {
    setMobileMenuOpen(false);
    setOpenNavGroup(null);
  };
  const toggleMobileMenu = () => {
    setMobileMenuOpen((open) => !open);
    setOpenNavGroup(null);
  };

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (!openNavGroup) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) setOpenNavGroup(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      navRef.current?.querySelector<HTMLElement>('.nav-group[open] > summary')?.focus();
      setOpenNavGroup(null);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [openNavGroup]);

  return (
    <header className={`site-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="site-header-inner">
        <Brand />
        <nav ref={navRef} className={`main-nav${mobileMenuOpen ? ' nav-open' : ''}`} aria-label="Main navigation">
          {!hasHomeLink && (
            <a
              className="nav-direct-link"
              href="/"
              aria-current={currentPath === '/' ? 'page' : undefined}
              onClick={closeMenu}
            >
              Home
            </a>
          )}
          {effectiveNavigation.map((group) => <NavGroup key={group.title} title={group.title} open={openNavGroup === group.title} onToggle={toggleNavGroup} onNavigate={closeMenu} links={group.links} />)}
          <ContactDropdown
            open={openNavGroup === '__contact__'}
            onOpenChange={(isOpen) => setOpenNavGroup((current) => isOpen ? '__contact__' : current === '__contact__' ? null : current)}
            onNavigate={closeMenu}
          />
          <a className="mobile-nav-donate" href="/donate" onClick={closeMenu}>Make a gift <ArrowUpRight size={15} /></a>
        </nav>
        <div className="header-actions">
          <a className="button button-dark header-donate" href="/donate" aria-haspopup="dialog">Donate <ArrowUpRight size={15} /></a>
          <button className="menu-toggle" type="button" aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileMenuOpen} onClick={toggleMobileMenu}>
            {mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </div>
    </header>
  );
}

const defaultFooterNavigation: PublicNavGroup[] = [
  { title: 'ABOUT & ACCOUNTABILITY', links: [{ label: 'About EVFC', href: '/about' }, { label: 'Mission & vision', href: '/mission' }, { label: 'Leadership & team', href: '/leadership' }, { label: 'Our impact', href: '/impact' }, { label: 'Accountability & policies', href: '/accountability' }, { label: 'Contact us', href: '/contact' }, { label: 'FAQ', href: '/faq' }, { label: 'Safeguarding', href: '/safeguarding' }, { label: 'Privacy policy', href: '/privacy' }] },
  { title: 'OUR WORK', links: [{ label: 'What we do', href: '/what-we-do' }, { label: 'Projects', href: '/projects' }, { label: 'Campaigns', href: '/campaigns' }, { label: 'Standing for Justice', href: '/standing-for-justice' }, { label: 'Stories', href: '/stories' }, { label: 'Reviews', href: '/reviews' }, { label: 'News & articles', href: '/news' }, { label: 'Gallery', href: '/gallery' }] },
  { title: 'TAKE PART', links: [{ label: 'Donate', href: '/donate' }, { label: 'Volunteer', href: '/volunteer' }, { label: 'Become a partner', href: '/partners' }, { label: 'Fundraise for EVFC', href: '/fundraise' }, { label: 'Events', href: '/events' }, { label: 'Donation policy', href: '/donation-policy' }, { label: 'Donor portal', href: '/donor' }] },
];

function SiteFooter({ contactEmail, footerGroups = defaultFooterNavigation, tagline, newsletter }: { contactEmail?: string; footerGroups?: PublicNavGroup[]; tagline?: string; newsletter?: { kicker?: string; title?: string; description?: string; consent?: string } }) {
  const kicker = newsletter?.kicker?.trim() || 'STAY CONNECTED WITH EVFC';
  const title = newsletter?.title?.trim() || 'Updates with Purpose.';
  const description = newsletter?.description?.trim() || 'Receive our latest news, programme updates, inspiring stories, and opportunities to make a difference in the lives of others.';
  const consent = newsletter?.consent?.trim() || 'I agree to receive email updates from EVFC. I understand that I can unsubscribe at any time.';
  return (
    <>
      <section className="footer-newsletter" aria-labelledby="newsletter-heading">
        <div className="newsletter-inner page-container">
          <div className="newsletter-intro">
            <span className="newsletter-kicker"><span className="newsletter-kicker-line" aria-hidden="true" />{kicker}</span>
            <h2 id="newsletter-heading">{title}</h2>
            <p className="newsletter-description">{description}</p>
          </div>
          <NewsletterForm consentText={consent} />
        </div>
      </section>
      <footer className="site-footer">
        <div className="footer-main page-container footer-main-multipage">
          <div className="footer-brand-col"><Brand inverse /><p>{tagline || <>Hope. Dignity.<br />A better tomorrow.</>}</p><span className="footer-organization-note">We focus on dignity, opportunity and community wellbeing in Nigeria.</span></div>
          {footerGroups.map((group) => <div className="footer-links-col" key={group.title}><span className="footer-heading">{group.title}</span>{group.links.map((link) => <a key={`${link.href}-${link.label}`} href={link.href}>{link.label}</a>)}</div>)}
          <div className="footer-contact-col">
            <span className="footer-heading">STAY CONNECTED</span>
            <p>
              4C46+V7X, Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, FCT
            </p>
            <p className="footer-contact-direct">
              <a href="tel:+2349048839038">+234 904 883 9038</a>
              <br />
              <a href={`mailto:${contactEmail || 'ngo@elegantcharity.org'}`}>{contactEmail || 'ngo@elegantcharity.org'}</a>
            </p>
            <span className="footer-contact-status"><span /> OFFICIAL CONTACT CHANNELS</span>
          </div>
        </div>
        <div className="footer-bottom page-container"><span className="footer-copyright"><span>© 2026 ELEGANT VISION FOUNDATION &amp; CHARITY</span><span className="footer-powered-by">Proudly Powered by WINDELS GROUP &amp; COMPANY{'\u00AE\uFE0E'}</span></span><span>Made with care. Built on truth.</span><a href="/admin" className="admin-preview-link">Staff sign-in</a></div>
      </footer>
    </>
  );
}

function SiteShell({ children }: { children: ReactNode }) {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const slug = pathname === '/' ? 'home' : pathname.replace(/^\/+|\/+$/g, '').replaceAll('/', '-');
  const isPrivateOrTransactionPage = pathname === '/donor' || pathname.startsWith('/donation/');
  const isLeadershipRoute = pathname === '/leadership' || pathname.startsWith('/leadership/');
  const leadershipSlug = pathname.startsWith('/leadership/') ? pathname.slice('/leadership/'.length) : '';
  const isEventsRoute = pathname === '/events' || pathname.startsWith('/events/');
  const eventSlug = pathname.startsWith('/events/') ? pathname.slice('/events/'.length) : '';
  const voiceArticleSlug = pathname.startsWith('/voices-for-humanity/') ? pathname.slice('/voices-for-humanity/'.length) : '';
  const [cmsPage, setCmsPage] = useState<PublicCmsPage | null>(null);
  const [cmsStories, setCmsStories] = useState<PublicCmsStory[]>([]);
  const [cmsPosts, setCmsPosts] = useState<PublicCmsPost[]>([]);
  const [cmsArticle, setCmsArticle] = useState<PublicCmsPost | null>(null);
  const [cmsArticleLoaded, setCmsArticleLoaded] = useState(false);
  const [cmsCampaigns, setCmsCampaigns] = useState<PublicCampaign[]>([]);
  const [partnerShowcase, setPartnerShowcase] = useState<PublicPartnerShowcaseData | null>(null);
  const [impactData, setImpactData] = useState<PublicImpactData | null>(null);
  const [eventsData, setEventsData] = useState<PublicEvent[] | null>(null);
  const [galleryData, setGalleryData] = useState<PublicGalleryImage[] | null>(null);
  const [eventDetail, setEventDetail] = useState<PublicEvent | null>(null);
  const [eventDetailLoaded, setEventDetailLoaded] = useState(false);
  const [leadershipData, setLeadershipData] = useState<PublicLeadershipData | null>(null);
  const [leadershipMember, setLeadershipMember] = useState<PublicTeamMember | null>(null);
  const [leadershipProfileLoaded, setLeadershipProfileLoaded] = useState(false);
  const [settings, setSettings] = useState<PublicSiteSettings>({});
  const [donateModalOpen, setDonateModalOpen] = useState(false);
  const [donateModalAmount, setDonateModalAmount] = useState<number | 'other' | undefined>(undefined);

  const openDonateModal = (preset?: number | 'other') => {
    setDonateModalAmount(preset);
    setDonateModalOpen(true);
  };

  const handlePublicSiteClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (pathname === '/donate') return;
    const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(target instanceof HTMLAnchorElement)) return;
    if (target.dataset.donatePage === 'true' || target.target === '_blank') return;
    const href = target.getAttribute('href') || '';
    if (href === '/donate' || href.startsWith('/donate?') || href.startsWith('/donate#')) {
      event.preventDefault();
      openDonateModal(undefined);
    }
  };

  useEffect(() => {
    let active = true;
    setCmsPage(null);
    setCmsStories([]);
    setCmsPosts([]);
    setCmsArticle(null);
    setCmsCampaigns([]);
    setPartnerShowcase(null);
    setImpactData(null);
    setEventsData(null);
    setEventDetail(null);
    setEventDetailLoaded(false);
    setGalleryData(null);
    setLeadershipData(null);
    setLeadershipMember(null);
    setLeadershipProfileLoaded(false);
    const load = async () => {
      const settingsRequest = fetch('/api/content/settings', { cache: 'no-store' })
        .then((response) => response.ok ? response.json() as Promise<{ settings: PublicSiteSettings }> : null)
        .then((payload) => { if (active && payload) setSettings(payload.settings || {}); })
        .catch(() => undefined);
      const pageRequest = !isPrivateOrTransactionPage && !isLeadershipRoute && !isEventsRoute
        ? fetch(`/api/content/pages/${encodeURIComponent(slug)}`, { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ page: PublicCmsPage }> : null)
          .then((payload) => { if (active && payload?.page) setCmsPage(payload.page); })
          .catch(() => undefined)
        : Promise.resolve();
      const storiesRequest = pathname === '/stories'
        ? fetch('/api/content/stories', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ stories: PublicCmsStory[] }> : null)
          .then((payload) => { if (active && payload) setCmsStories(payload.stories || []); })
          .catch(() => undefined)
        : Promise.resolve();
      const postsRequest = pathname === '/news' || pathname === '/' || pathname === '/home' || pathname === '/voices-for-humanity' || Boolean(voiceArticleSlug)
        ? fetch('/api/content/posts', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ posts: PublicCmsPost[] }> : null)
          .then((payload) => { if (active && payload) setCmsPosts(payload.posts || []); })
          .catch(() => undefined)
        : Promise.resolve();
      const postSlug = pathname.startsWith('/news/') ? pathname.slice('/news/'.length) : voiceArticleSlug;
      const articleRequest = postSlug
        ? fetch(`/api/content/posts/${encodeURIComponent(postSlug)}`, { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ post: PublicCmsPost }> : null)
          .then((payload) => { if (active) { setCmsArticle(payload?.post || null); setCmsArticleLoaded(true); } })
          .catch(() => { if (active) setCmsArticleLoaded(true); })
        : Promise.resolve();
      const campaignsRequest = pathname === '/campaigns'
        ? fetch('/api/content/campaigns', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ campaigns: PublicCampaign[] }> : null)
          .then((payload) => { if (active && payload) setCmsCampaigns(payload.campaigns || []); })
          .catch(() => undefined)
        : Promise.resolve();
      const partnersRequest = pathname === '/' || pathname === '/home'
        ? fetch('/api/content/partners', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<PublicPartnerShowcaseData> : null)
          .then((payload) => { if (active && payload) setPartnerShowcase(payload); })
          .catch(() => undefined)
        : Promise.resolve();
      const leadershipRequest = pathname === '/' || pathname === '/leadership'
        ? fetch('/api/content/leadership', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<PublicLeadershipData> : null)
          .then((payload) => { if (active && payload) setLeadershipData(payload); })
          .catch(() => undefined)
        : Promise.resolve();
      const impactRequest = pathname === '/impact'
        ? fetch('/api/content/impact', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<PublicImpactData> : null)
          .then((payload) => { if (active && payload) setImpactData(payload); })
          .catch(() => undefined)
        : Promise.resolve();
      const eventsRequest = pathname === '/' || pathname === '/events'
        ? fetch('/api/content/events', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ events: PublicEvent[] }> : null)
          .then((payload) => { if (active && payload) setEventsData(payload.events || []); })
          .catch(() => undefined)
        : Promise.resolve();
      const eventDetailRequest = eventSlug
        ? fetch(`/api/content/events/${encodeURIComponent(eventSlug)}`, { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ event: PublicEvent }> : null)
          .then((payload) => { if (active) { setEventDetail(payload?.event || null); setEventDetailLoaded(true); } })
          .catch(() => { if (active) setEventDetailLoaded(true); })
        : Promise.resolve();
      const galleryRequest = pathname === '/gallery'
        ? fetch('/api/content/gallery', { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ images: PublicGalleryImage[] }> : null)
          .then((payload) => { if (active && payload) setGalleryData(payload.images || []); })
          .catch(() => undefined)
        : Promise.resolve();
      const leadershipMemberRequest = leadershipSlug
        ? fetch(`/api/content/leadership/${encodeURIComponent(leadershipSlug)}`, { cache: 'no-store' })
          .then((response) => response.ok ? response.json() as Promise<{ member: PublicTeamMember }> : null)
          .then((payload) => { if (active) { setLeadershipMember(payload?.member || null); setLeadershipProfileLoaded(true); } })
          .catch(() => { if (active) setLeadershipProfileLoaded(true); })
        : Promise.resolve();
      await Promise.all([settingsRequest, pageRequest, storiesRequest, postsRequest, articleRequest, campaignsRequest, partnersRequest, leadershipRequest, leadershipMemberRequest, impactRequest, eventsRequest, eventDetailRequest, galleryRequest]);
    };
    void load();
    return () => { active = false; };
  }, [isLeadershipRoute, isPrivateOrTransactionPage, leadershipSlug, isEventsRoute, eventSlug, pathname, slug]);

  return (
    <div className="public-site" data-theme={settings.brand?.palette || 'forest'} onClick={handlePublicSiteClick}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <AnnouncementBar bar={settings.announcementBar} />
      <SiteHeader navigation={settings.navigation?.main || defaultMainNavigation} />
      <TopMissionBar message={settings.announcement} />
      {pathname === '/voices-for-humanity' ? <VoicesDirectoryPage posts={cmsPosts} /> : voiceArticleSlug ? cmsArticleLoaded ? cmsArticle && cmsArticle.categoryName === 'Our Voices for Humanity' ? <CmsPostArticle post={cmsArticle} relatedPosts={cmsPosts} editorial /> : <VoicesNotFound /> : <VoicesLoading /> : cmsPage ? pathname === '/' ? <CmsHomePage page={cmsPage} partnerShowcase={partnerShowcase} leadership={leadershipData} news={cmsPosts} events={eventsData} /> : <CmsPublicPage page={cmsPage} /> : cmsArticle ? <CmsPostArticle post={cmsArticle} relatedPosts={cmsPosts} /> : pathname === '/stories' && cmsStories.length ? <CmsStoriesPage stories={cmsStories} /> : pathname === '/campaigns' && cmsCampaigns.length ? <CmsCampaignsPage campaigns={cmsCampaigns} /> : pathname === '/news' && cmsPosts.some((post) => post.categoryName !== humanitarianCategoryName) ? <CmsPostsPage posts={cmsPosts} /> : pathname === '/' ? <HomePage partnerShowcase={partnerShowcase} leadership={leadershipData} news={cmsPosts} events={eventsData} onOpenDonate={openDonateModal} /> : pathname === '/leadership' ? <LeadershipDirectoryPage data={leadershipData} /> : pathname === '/impact' ? <ImpactPage impact={impactData} /> : pathname === '/accountability' ? <AccountabilityPage /> : pathname === '/events' ? <EventsPage events={eventsData} /> : pathname.startsWith('/events/') ? eventDetailLoaded ? eventDetail ? <EventDetailPage event={eventDetail} /> : <EventNotFound /> : <EventDetailLoading /> : pathname === '/gallery' ? <GalleryPage images={galleryData} /> : pathname.startsWith('/leadership/') ? leadershipProfileLoaded ? leadershipMember ? <LeadershipProfilePage member={leadershipMember} /> : <LeadershipNotFound /> : <LeadershipProfileLoading /> : children}
      <SiteFooter contactEmail={settings.contactEmail} footerGroups={settings.navigation?.footer || defaultFooterNavigation} tagline={settings.brand?.tagline} newsletter={{ kicker: settings.newsletterKicker, title: settings.newsletterTitle, description: settings.newsletterDescription, consent: settings.newsletterConsent }} />
      <DonateModal open={donateModalOpen} initialAmount={donateModalAmount} onClose={() => setDonateModalOpen(false)} />
      <AccessibilityWidget />
    </div>
  );
}

function CmsHomePage({ page, partnerShowcase, leadership, news, events }: { page: PublicCmsPage; partnerShowcase: PublicPartnerShowcaseData | null; leadership: PublicLeadershipData | null; news: PublicCmsPost[]; events: PublicEvent[] | null }) {
  const title = page.title || 'Hope. Dignity. A better tomorrow.';
  const introduction = page.content.introduction?.trim() || 'We focus on dignity, wellbeing and opportunity for children, families and communities in Nigeria.';
  useEffect(() => {
    applyPageSeo({ title: page.metaTitle || `${page.title} — EVFC`, description: page.metaDescription || introduction, pathname: window.location.pathname });
  }, [introduction, page]);
  return <main id="main-content" className="cms-home-page"><section className="cms-home-hero"><div className="page-container"><p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> ELEGANT VISION FOUNDATION &amp; CHARITY</p><h1>{title}</h1><p>{introduction}</p><div className="hero-actions"><a className="button button-gold" href="/donate">Be part of the change <ArrowUpRight size={16} /></a><a className="button button-outline-light" href="/about">Discover EVFC <ArrowRight size={15} /></a></div></div></section><section className="page-section"><div className="page-container cms-public-content">{page.content.sections?.map((section, index) => <CmsSection key={`${page.slug}-${index}`} section={section} fallbackTitle={page.title} />)}</div></section><PartnerShowcaseSection data={partnerShowcase} /><LeadershipShowcaseSection data={leadership} /><HomepageVoicesSection posts={news} /><HomepageEventsSection events={events} /><HomepageNewsSection posts={news} /><InstagramUpdatesSection /></main>;
}

function PartnerShowcaseSection({ data }: { data: PublicPartnerShowcaseData | null }) {
  const showcase = data?.showcase;
  const carouselRef = useRef<HTMLDivElement>(null);
  const [copyRepeats, setCopyRepeats] = useState(1);
  const partners = useMemo(() => (data?.partners || []).filter((partner) => partner.name && partner.logoUrl), [data?.partners]);
  // Seamless loop: repeat the partner set enough times that one half of the
  // track always fills the viewport, then loop by exactly half the track
  // width (-50%) so the first partner follows the last with no gap or stop.
  useLayoutEffect(() => {
    const viewport = carouselRef.current;
    if (!viewport || showcase?.layout !== 'CAROUSEL' || partners.length === 0) {
      setCopyRepeats(1);
      return;
    }
    const group = viewport.querySelector<HTMLElement>('.partner-carousel-group:not([aria-hidden="true"])');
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
  }, [partners, showcase?.layout]);
  if (!showcase) return null;
  const duration = Number.isFinite(showcase.speedSeconds) ? Math.min(80, Math.max(12, showcase.speedSeconds)) : 32;
  return <section className={`partner-showcase partner-showcase-${showcase.layout.toLowerCase()}`} id="home-partners" aria-labelledby="partner-showcase-title">
    <div className="partner-showcase-pattern" aria-hidden="true" />
    <div className="partner-showcase-heading page-container"><p className="partner-showcase-eyebrow"><span />{showcase.eyebrow}</p><h2 id="partner-showcase-title">{showcase.headline}</h2><p>{showcase.description}</p></div>
    {partners.length === 0
      ? <p className="partner-showcase-empty" role="status">Only confirmed and approved partner organizations will appear here.</p>
      : showcase.layout === 'GRID'
        ? <div className="partner-logo-grid page-container">{partners.map((partner) => <PartnerLogoCard key={partner.id} partner={partner} />)}</div>
        : <div className="partner-carousel-wrap" ref={carouselRef} role="region" aria-label="EVFC approved partners" tabIndex={0}>
          <div className={`partner-carousel-track partner-carousel-${showcase.direction.toLowerCase()}`} style={{ '--partner-loop-duration': `${duration * copyRepeats}s` } as CSSProperties}>
            {[0, 1].map((half) => (
              <div className="partner-carousel-group" key={half} aria-hidden={half === 1 ? true : undefined}>
                {Array.from({ length: copyRepeats }, (_, copy) => partners.map((partner) => <PartnerLogoCard key={`${half}-${copy}-${partner.id}`} partner={partner} duplicate={half === 1 || copy > 0} />))}
              </div>
            ))}
          </div>
        </div>}
  </section>;
}

function PartnerLogoCard({ partner, duplicate = false }: { partner: PublicPartner; duplicate?: boolean }) {
  const cardContent = <><span className="partner-logo-frame"><img src={partner.logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /></span><span className="partner-logo-copy"><strong>{partner.name}</strong>{partner.description && <span className="partner-logo-description">{partner.description}</span>}{partner.websiteUrl && <span className="partner-logo-website">Official website <ArrowUpRight size={13} /></span>}</span></>;
  return partner.websiteUrl
    ? <a className="partner-logo-card" href={partner.websiteUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`${partner.name} official website`} tabIndex={duplicate ? -1 : undefined}>{cardContent}</a>
    : <article className="partner-logo-card">{cardContent}</article>;
}

function CmsPublicPage({ page }: { page: PublicCmsPage }) {
  const introduction = page.content.introduction?.trim() || page.content.sections?.[0]?.body || 'We will add confirmed information to this page when it is ready to publish.';
  useEffect(() => {
    const title = page.metaTitle || `${page.title} — EVFC`;
    const descriptionText = page.metaDescription || introduction;
    applyPageSeo({ title, description: descriptionText, pathname: window.location.pathname });
  }, [introduction, page]);
  return <main id="main-content" className="inner-page cms-public-page"><PageHero kicker="FROM EVFC" crumb={page.title} title={page.title} description={introduction} /><section className="page-section"><div className="page-container cms-public-content">{page.content.sections?.map((section, index) => <CmsSection key={`${page.slug}-${index}`} section={section} fallbackTitle={page.title} />)}</div></section></main>;
}

function CmsSection({ section, fallbackTitle }: { section: PublicCmsSection; fallbackTitle: string }) {
  const type = section.type || 'text';
  return <article className={`cms-public-section cms-public-section-${type}`}>
    {section.heading && <h2>{section.heading}</h2>}
    {section.body && <p>{section.body}</p>}
    {type === 'image' && section.imageUrl && <figure><img src={section.imageUrl} alt={section.imageAlt || ''} loading="lazy" referrerPolicy="no-referrer" />{section.imageAlt && <figcaption>{section.imageAlt}</figcaption>}</figure>}
    {type === 'video' && section.videoUrl && <SafeCmsVideo url={section.videoUrl} title={section.heading || fallbackTitle} />}
    {type === 'cta' && section.href && <a className="button button-dark cms-public-cta" href={section.href}>{section.linkLabel || 'Learn more'} <ArrowUpRight size={15} /></a>}
    {type === 'columns' && section.items && <div className="cms-public-columns">{section.items.map((item, index) => <article key={`${item.heading}-${index}`}><h3>{item.heading}</h3><p>{item.body}</p></article>)}</div>}
  </article>;
}

function SafeCmsVideo({ url, title }: { url: string; title: string }) {
  const embed = getCmsEmbedUrl(url);
  if (!embed) return null;
  return <iframe className="cms-public-video" src={embed} title={title} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />;
}
function getCmsEmbedUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (url.protocol !== 'https:') return '';
    if (host === 'youtu.be') { const id = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1]; return id ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'youtube.com' || host === 'm.youtube.com') { const id = url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})$/)?.[1] || ''; return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'youtube-nocookie.com') { const id = url.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1]; return id ? `https://www.youtube-nocookie.com/embed/${id}` : ''; }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') { const id = url.pathname.match(/(?:^|\/)(\d{6,12})\/?$/)?.[1]; return id ? `https://player.vimeo.com/video/${id}` : ''; }
    return '';
  } catch { return ''; }
}

function CmsPostsPage({ posts }: { posts: PublicCmsPost[] }) {
  const articles = posts.filter((post) => post.categoryName !== 'Our Voices for Humanity');
  useEffect(() => { applyPageSeo({ title: 'News & Articles — EVFC', description: 'Read verified news and updates from Elegant Vision Foundation & Charity.', pathname: window.location.pathname }); }, []);
  return <main id="main-content" className="inner-page cms-public-page"><PageHero kicker="NEWS &amp; ARTICLES" crumb="News" title={<>Updates with <em>purpose.</em></>} description="Read verified news and updates from Elegant Vision Foundation & Charity." /><section className="page-section"><div className="page-container cms-news-grid">{articles.map((post) => <article className="cms-news-card" key={post.slug}>{post.imageUrl && <a href={`/news/${post.slug}`}><img src={post.imageUrl} alt={post.imageAlt || ''} loading="lazy" referrerPolicy="no-referrer" /></a>}<div><span className="proposal-label proposal-label-green">{post.categoryName || 'EVFC UPDATE'}</span><h2><a href={`/news/${post.slug}`}>{post.title}</a></h2><p className="cms-news-excerpt">{post.excerpt}</p><a className="text-link" href={`/news/${post.slug}`}>Read article <ArrowRight size={14} /></a></div></article>)}</div></section></main>;
}

const humanitarianCategoryName = 'Our Voices for Humanity';
const humanitarianDescription = 'Stories, principles, and movements that inspire us to stand for a better world.';
function humanitarianPosts(posts: PublicCmsPost[]) {
  return posts.filter((post) => post.categoryName === humanitarianCategoryName).sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0));
}

function HumanitarianTopicCard({ post }: { post: PublicCmsPost }) {
  return <article className="voices-topic-card"><a className="voices-topic-image" href={`/voices-for-humanity/${encodeURIComponent(post.slug)}`} aria-label={`Read ${post.title}`}><img src={post.imageUrl || '/media/evfc-volunteers-outreach.jpg'} alt={post.imageAlt || ''} loading="lazy" decoding="async" /><span>READ THE VOICE <ArrowUpRight size={14} /></span></a><div className="voices-topic-copy"><span className="voices-topic-label">OUR VOICES FOR HUMANITY</span><h3><a href={`/voices-for-humanity/${encodeURIComponent(post.slug)}`}>{post.title}</a></h3><p>{post.excerpt}</p><a className="text-link" href={`/voices-for-humanity/${encodeURIComponent(post.slug)}`}>Read more <ArrowRight size={14} /></a></div></article>;
}

function HomepageVoicesSection({ posts }: { posts: PublicCmsPost[] }) {
  const featured = humanitarianPosts(posts).filter((post) => post.showOnHomepage).slice(0, 4);
  return <section className="home-voices-section section-pad" aria-labelledby="home-voices-title"><div className="page-container"><div className="home-voices-heading"><div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR VOICES FOR HUMANITY</p><h2 id="home-voices-title">Giving a Voice to Humanity.<br /><em>Inspiring a World of Hope.</em></h2><p>{humanitarianDescription}</p></div><a className="text-link" href="/voices-for-humanity">Explore all voices <ArrowUpRight size={15} /></a></div>{featured.length ? <div className="voices-card-grid">{featured.map((post) => <HumanitarianTopicCard key={post.slug} post={post} />)}</div> : <div className="voices-home-empty"><p>At Elegant Vision Foundation &amp; Charity, we believe every human life has value, every voice deserves to be heard, and every act of compassion has the power to change the world. Through our voices, actions, and commitment, we stand for justice, dignity, equality, and a future where no one is forgotten.</p><a className="button button-dark" href="/voices-for-humanity">Explore All Voices <ArrowRight size={15} /></a></div>}{featured.length > 0 && <a className="button button-dark voices-explore-button" href="/voices-for-humanity">Explore All Voices <ArrowRight size={15} /></a>}</div></section>;
}

function VoicesDirectoryPage({ posts }: { posts: PublicCmsPost[] }) {
  const topics = humanitarianPosts(posts);
  useEffect(() => { applyPageSeo({ title: 'Our Voices for Humanity — EVFC', description: 'Giving a Voice to Humanity. Inspiring a World of Hope. Explore EVFC’s humanitarian principles and editorial topics.', pathname: window.location.pathname }); }, []);
  return <main id="main-content" className="inner-page voices-directory-page"><PageHero kicker="OUR VOICES FOR HUMANITY" crumb="Our Voices for Humanity" title={<>Giving a Voice to Humanity.<br /><em>Inspiring a World of Hope.</em></>} description="At Elegant Vision Foundation & Charity, we believe every human life has value, every voice deserves to be heard, and every act of compassion has the power to change the world. Through our voices, actions, and commitment, we stand for justice, dignity, equality, and a future where no one is forgotten." /><section className="page-section"><div className="page-container"><div className="voices-directory-intro"><p>Stories, principles, and movements that inspire us to stand for a better world.</p><span>HUMANITY · COMPASSION · DIGNITY · HOPE</span></div>{topics.length ? <div className="voices-card-grid voices-directory-grid">{topics.map((post) => <HumanitarianTopicCard key={post.slug} post={post} />)}</div> : <div className="empty-state-panel voices-editorial-empty"><span className="proposal-label proposal-label-green">EDITORIAL TOPICS</span><h2>Our voices are being prepared.</h2><p>Published humanitarian topics will appear here. EVFC’s editorial team manages drafts, images and publication through Website Studio.</p><a className="button button-dark" href="/contact">Contact EVFC <ArrowRight size={15} /></a></div>}<div className="voices-directory-cta"><h2>Be part of a more compassionate world.</h2><p>Support dignity, opportunity and thoughtful community action.</p><a className="button button-gold" href="/donate">Support EVFC <ArrowUpRight size={15} /></a></div></div></section></main>;
}

function VoicesLoading() {
  return <main id="main-content" className="inner-page"><PageHero kicker="OUR VOICES FOR HUMANITY" crumb="Loading topic" title={<>A voice for <em>humanity.</em></>} description="Loading this EVFC editorial topic." /><section className="page-section"><div className="page-container" role="status">Loading the published topic…</div></section></main>;
}

function VoicesNotFound() {
  return <main id="main-content" className="inner-page"><PageHero kicker="OUR VOICES FOR HUMANITY" crumb="Topic not found" title={<>This voice is not <em>available yet.</em></>} description="The topic may be unpublished or the address may have changed. Browse the published voices below." /><section className="page-section"><div className="page-container"><a className="button button-dark" href="/voices-for-humanity">Explore all voices <ArrowRight size={15} /></a></div></section></main>;
}

function HomepageNewsSection({ posts }: { posts: PublicCmsPost[] }) {
  const latest = posts.filter((post) => post.categoryName !== 'Our Voices for Humanity').slice(0, 4);
  return <section className="home-news-section section-pad" aria-labelledby="home-news-title"><div className="page-container"><div className="home-news-heading"><div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> NEWS &amp; UPDATES</p><h2 id="home-news-title">News with <em>purpose.</em></h2><p>Verified updates from Elegant Vision Foundation &amp; Charity.</p></div><a className="text-link" href="/news">All news &amp; articles <ArrowRight size={15} /></a></div>{latest.length ? <div className="home-news-grid">{latest.map((post) => <article className="home-news-card" key={post.slug}>{post.imageUrl && <a className="home-news-image" href={`/news/${encodeURIComponent(post.slug)}`} tabIndex={-1} aria-hidden="true"><img src={post.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /></a>}<div className="home-news-card-copy"><span className="home-news-kicker">{post.categoryName || 'EVFC UPDATE'}{post.publishedAt ? ` · ${new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(post.publishedAt))}` : ''}</span><h3><a href={`/news/${encodeURIComponent(post.slug)}`}>{post.title}</a></h3><p>{post.excerpt}</p><a className="text-link" href={`/news/${encodeURIComponent(post.slug)}`}>Read update <ArrowRight size={14} /></a></div></article>)}</div> : <div className="home-news-empty" role="status"><span>UPDATES ARE BEING PREPARED</span><p>No approved news articles have been published yet. Verified EVFC updates will appear here once ready.</p><a href="/news">Visit News &amp; Articles <ArrowRight size={14} /></a></div>}</div></section>;
}

const instagramHighlights = [
  { id: 'DMx4j8TNbPA', title: 'Strategic meeting · skills development initiative', date: '31 July 2025' },
  { id: 'DK5xaWVqw33', title: 'Community outreach · Lifting Each Other', date: '15 June 2025' },
  { id: 'DKP6FIRNtds', title: 'Learning and community visit · Jikwoyi Dagbana', date: '29 May 2025' },
];

function InstagramUpdatesSection() {
  return <section className="instagram-updates-section section-pad" aria-labelledby="instagram-updates-title"><div className="page-container"><div className="instagram-updates-heading"><div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> EVFC COMMUNITY UPDATES</p><h2 id="instagram-updates-title">From our <em>Instagram.</em></h2><p>Public posts from EVFC’s official account, embedded directly from Instagram.</p></div><a className="text-link" href="https://www.instagram.com/elegant.charity/" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Follow @elegant.charity <ArrowUpRight size={15} /></a></div><div className="instagram-updates-grid">{instagramHighlights.map((item) => <article className="instagram-update-card" key={item.id}><iframe src={`https://www.instagram.com/p/${item.id}/embed/`} title={`Instagram post: ${item.title}`} loading="lazy" referrerPolicy="no-referrer" allow="encrypted-media; picture-in-picture; web-share" allowFullScreen /><div className="instagram-update-footer"><span><strong>{item.title}</strong><small>{item.date} · Official EVFC post</small></span><a href={`https://www.instagram.com/p/${item.id}/`} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`Open Instagram post: ${item.title}`}><ArrowUpRight size={15} /></a></div></article>)}</div><p className="instagram-privacy-note">Instagram content is served by Instagram when the embeds load. If an embed is unavailable, use the link above to view EVFC’s official profile.</p></div></section>;
}

function CmsPostArticle({ post, relatedPosts = [], editorial = false }: { post: PublicCmsPost; relatedPosts?: PublicCmsPost[]; editorial?: boolean }) {
  const description = post.metaDescription || post.excerpt;
  useEffect(() => {
    applyPageSeo({ title: post.metaTitle || `${post.title} — EVFC`, description, pathname: window.location.pathname, image: post.imageUrl || undefined });
  }, [description, post]);
  if (editorial) {
    const related = relatedPosts.filter((item) => item.categoryName === 'Our Voices for Humanity' && item.slug !== post.slug).slice(0, 3);
    const shareText = encodeURIComponent(`${post.title} — ${window.location.href}`);
    return <main id="main-content" className="inner-page voices-editorial-page"><PageHero kicker="OUR VOICES FOR HUMANITY" crumb="Our Voices for Humanity" title={post.title} description={post.excerpt} /><section className="page-section"><div className="page-container"><article className="voices-editorial-article">{(post.imageUrl || post.videoUrl) && <figure className="voices-editorial-image">{post.imageUrl && <img src={post.imageUrl} alt={post.imageAlt || ''} loading="lazy" decoding="async" />}{post.videoUrl && <video controls preload="metadata" aria-label={`Video for ${post.title}`}><source src={post.videoUrl} /></video>}{post.imageUrl && <figcaption>Illustrative image · EVFC</figcaption>}</figure>}<div className="voices-editorial-copy"><p className="voices-mission-kicker">OUR MISSION</p><blockquote>{post.body.split(/\n+/).find((paragraph) => paragraph.trim()) || post.excerpt}</blockquote>{post.body.split(/\n+/).slice(1).map((paragraph, index) => paragraph.trim() ? <p key={index}>{paragraph.trim()}</p> : null)}<div className="voices-article-actions"><div className="voices-topic-ctas"><a className="button button-gold" href="/donate">Support EVFC <ArrowRight size={15} /></a><a className="text-link" href="/campaigns">Explore campaigns <ArrowUpRight size={14} /></a></div><div className="voices-share-links" aria-label="Share this topic"><span>SHARE THIS VOICE</span><a href={`https://wa.me/?text=${shareText}`} target="_blank" rel="noopener noreferrer">WhatsApp</a><a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`} target="_blank" rel="noopener noreferrer">Facebook</a><a href={`mailto:?subject=${encodeURIComponent(post.title)}&body=${shareText}`}>Email</a></div></div></div></article>{related.length > 0 && <section className="voices-related" aria-labelledby="voices-related-title"><div className="section-heading"><div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> CONTINUE EXPLORING</p><h2 id="voices-related-title">Related <em>voices.</em></h2></div><a className="text-link" href="/voices-for-humanity">Explore all voices <ArrowRight size={15} /></a></div><div className="voices-card-grid">{related.map((item) => <HumanitarianTopicCard key={item.slug} post={item} />)}</div></section>}</div></section></main>;
  }
  return <main id="main-content" className="inner-page cms-public-page"><PageHero kicker={post.categoryName || 'EVFC NEWS'} crumb="News article" title={post.title} description={post.excerpt} /><section className="page-section"><article className="page-container cms-news-article">{post.imageUrl && <img src={post.imageUrl} alt={post.imageAlt || ''} loading="lazy" referrerPolicy="no-referrer" />}<div className="cms-news-article-meta"><span>{post.categoryName || 'EVFC UPDATE'}</span>{post.publishedAt && <time dateTime={post.publishedAt}>{new Intl.DateTimeFormat('en-NG', { dateStyle: 'long' }).format(new Date(post.publishedAt))}</time>}</div>{post.body.split(/\n+/).map((paragraph, index) => paragraph.trim() ? <p key={index}>{paragraph.trim()}</p> : null)}<a className="text-link" href="/news"><ArrowLeft size={14} /> Back to News &amp; Articles</a></article></section></main>;
}
function CmsStoriesPage({ stories }: { stories: PublicCmsStory[] }) {
  return <main id="main-content" className="inner-page cms-public-page"><PageHero kicker="STORIES FROM OUR COMMUNITY" crumb="Stories" title={<>Stories, shared with <em>care.</em></>} description="We share stories with accuracy, informed consent and respect for each person’s agency, privacy and dignity." /><section className="page-section"><div className="page-container cms-story-grid">{stories.map((story) => <article className="cms-story-card" key={story.slug}>{story.imageUrl && <img src={story.imageUrl} alt={story.imageAlt || ''} loading="lazy" referrerPolicy="no-referrer" />}<div><span className="proposal-label proposal-label-green">EVFC STORY</span><h2>{story.title}</h2><p className="cms-story-excerpt">{story.excerpt}</p>{story.body.split(/\n+/).map((paragraph, index) => paragraph.trim() ? <p key={`${story.slug}-${index}`}>{paragraph.trim()}</p> : null)}</div></article>)}</div></section></main>;
}

function CmsCampaignsPage({ campaigns }: { campaigns: PublicCampaign[] }) {
  return <main id="main-content" className="inner-page cms-public-page"><PageHero kicker="CURRENT EVFC APPEALS" crumb="Campaigns" title={<>Campaigns, shaped by <em>purpose.</em></>} description="Explore the appeals EVFC has open for support. Each published campaign explains its purpose and displays any confirmed target or closing date." /><section className="page-section"><div className="page-container cms-campaign-grid">{campaigns.map((campaign) => <article className="cms-campaign-card" key={campaign.slug}><span className="proposal-label proposal-label-green">OPEN EVFC CAMPAIGN</span><h2>{campaign.title}</h2><p className="cms-campaign-summary">{campaign.summary}</p><p>{campaign.description}</p>{campaign.targetAmountMinor && campaign.targetCurrency && <div className="cms-campaign-target"><span>Campaign target</span><strong>{formatPublicCampaignTarget(campaign.targetAmountMinor, campaign.targetCurrency)}</strong></div>}{campaign.endsAt && <p className="cms-campaign-date">Campaign end date · {new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(new Date(campaign.endsAt))}</p>}</article>)}</div></section></main>;
}

function formatPublicCampaignTarget(amountMinor: string, currency: string) {
  const amount = Number(amountMinor) / 100;
  if (!Number.isFinite(amount)) return 'Target not available';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return `${currency} ${amount.toFixed(2)}`; }
}

type PaymentProviderOption = {
  id: string;
  label: string;
  blurb: string;
  state: string;
  mode: string | null;
  currencies: string[];
  recurring: boolean;
  checkoutHosts: string[];
};

const providerSuggestionPriority: Record<string, string[]> = {
  NGN: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  KES: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  GHS: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  ZAR: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  USD: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  GBP: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  EUR: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  CAD: ['STRIPE', 'PAYPAL', 'PAYSTACK', 'FLUTTERWAVE'],
};

function suggestPaymentProvider(available: string[], currency: string): string {
  const priority = providerSuggestionPriority[currency] ?? providerSuggestionPriority.USD;
  for (const provider of priority) if (available.includes(provider)) return provider;
  return available[0] ?? '';
}

function providerLogoClass(providerId: string) {
  return `provider-logo provider-logo-${providerId.toLowerCase()}`;
}

function DonationForm({ compact = false }: { compact?: boolean }) {
  const savedCurrencyPreference = readDonationCurrencyPreference();
  const initialCurrency = savedCurrencyPreference?.currency ?? 'USD';
  const [frequency, setFrequency] = useState<Frequency>('once');
  const [currency, setCurrency] = useState<Currency>(initialCurrency);
  const currencyTouchedRef = useRef(Boolean(savedCurrencyPreference?.manual));
  const [selectedAmount, setSelectedAmount] = useState<number | null>(suggestedAmounts[initialCurrency][1]);
  const [customAmount, setCustomAmount] = useState('');
  const [cause, setCause] = useState('General support');
  const [anonymous, setAnonymous] = useState(false);
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorPhone, setDonorPhone] = useState('');
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const amount = selectedAmount ?? Number(customAmount);
  const amountIsValid = Number.isFinite(amount) && amount > 0;

  useEffect(() => {
    let active = true;
    fetch('/api/payments/config', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('PAYMENT_STATUS_UNAVAILABLE');
        return await response.json() as PaymentConfig;
      })
      .then(async (config) => {
        if (!active) return;
        setPaymentConfig(config);
        if (currencyTouchedRef.current) {
          if (config.paymentsEnabled && !config.supportedCurrencies.includes(currency)) setNotice(`${currency} is not currently available through an eligible payment gateway. Choose an available currency to continue.`);
          return;
        }
        if (!config.paymentsEnabled) return;
        let country: string | null = null;
        if (config.autoDetectCountry) {
          try {
            const locationResponse = await fetch('/api/payments/location', { cache: 'no-store' });
            if (locationResponse.ok) {
              const location = await locationResponse.json() as { country?: string | null };
              country = location.country ?? null;
            }
          } catch { /* detection failure uses the configured USD fallback */ }
        }
        if (!active || currencyTouchedRef.current) return;
        const eligible = (code: Currency) => config.supportedCurrencies.includes(code)
          && (config.providers ?? []).some((provider) => ['SANDBOX', 'LIVE'].includes(provider.state) && provider.currencies.includes(code));
        const detected = config.autoDetectCountry ? suggestLocalCurrency(config, country) : config.defaultCurrency ?? null;
        const fallback = config.fallbackCurrency ?? 'USD';
        const suggestion = detected && eligible(detected) ? detected : eligible(fallback) ? fallback : null;
        if (suggestion) {
          setCurrency(suggestion);
          setSelectedAmount(suggestedAmounts[suggestion][1]);
        } else {
          setCurrency(fallback);
          setNotice(`${fallback} is the configured fallback, but no available gateway can accept it. Choose an available currency before continuing.`);
        }
      })
      .catch(() => { if (active) setPaymentConfig({ paymentsEnabled: false, supportedCurrencies: [], recurringEnabled: false, providers: [] }); });
    return () => { active = false; };
  }, []);

  const paymentReadyForCurrency = paymentConfig?.paymentsEnabled === true && paymentConfig.supportedCurrencies.includes(currency);
  const availableProviders = (paymentConfig?.providers ?? []).filter((provider) =>
    (provider.state === 'SANDBOX' || provider.state === 'LIVE')
    && provider.currencies.includes(currency)
    && (frequency === 'once' || provider.recurring));
  const effectiveProvider = availableProviders.some((provider) => provider.id === selectedProvider)
    ? selectedProvider
    : suggestPaymentProvider(availableProviders.map((provider) => provider.id), currency);
  const providerOption = availableProviders.find((provider) => provider.id === effectiveProvider) ?? null;
  const canSubmit = paymentReadyForCurrency && amountIsValid && !isSubmitting && Boolean(providerOption) && (frequency === 'once' || paymentConfig?.recurringEnabled === true);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!amountIsValid) { setNotice('Please choose or enter a valid gift amount to continue.'); return; }
    if (!paymentReadyForCurrency) {
      setNotice('Secure giving is not currently available for this currency. No gift or contact information has been submitted.');
      return;
    }
    if (frequency === 'monthly' && !paymentConfig?.recurringEnabled) {
      setNotice('Monthly giving is not currently available. No gift has been submitted.');
      return;
    }
    if (!providerOption) {
      setNotice('No payment method is available for this currency. No gift or contact information has been submitted.');
      return;
    }

    setIsSubmitting(true);
    let donationRequestStarted = false;
    try {
      const configResponse = await fetch('/api/payments/config', { cache: 'no-store' });
      if (!configResponse.ok) {
        setNotice('We could not check online giving availability. No gift or contact information has been submitted.');
        return;
      }
      const config = await configResponse.json() as { paymentsEnabled: boolean; supportedCurrencies: Currency[]; recurringEnabled: boolean; providers?: PaymentProviderOption[] };
      setPaymentConfig(config);
      if (!config.paymentsEnabled) {
        setNotice('Online giving is currently unavailable. No gift or contact information has been submitted.');
        return;
      }
      if (frequency === 'monthly' && !config.recurringEnabled) {
        setNotice('Monthly giving is not currently available. No gift has been submitted.');
        return;
      }
      if (!config.supportedCurrencies.includes(currency)) {
        setNotice(`${currency} giving is not available through the current payment account. No gift has been submitted.`);
        return;
      }
      const currentProvider = config.providers?.find((provider) => provider.id === effectiveProvider);
      if (!currentProvider || !['SANDBOX', 'LIVE'].includes(currentProvider.state) || !currentProvider.currencies.includes(currency)) {
        setNotice('The selected payment method is not available for this currency. No gift or contact information has been submitted.');
        return;
      }
      const designation = cause.startsWith('Education') ? 'education' : cause.startsWith('Health') ? 'health' : cause.startsWith('Community') || cause.startsWith('Women') ? 'community' : 'general';
      donationRequestStarted = true;
      const paymentResponse = await fetch('/api/donations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount, currency, frequency, designation,
          provider: currentProvider.id,
          donor: { email: donorEmail, name: anonymous ? undefined : donorName, phone: donorPhone || undefined, anonymous },
        }),
      });
      const payload = await paymentResponse.json() as { checkoutUrl?: string; message?: string; error?: string };
      if (paymentResponse.ok && payload.checkoutUrl) {
        const checkout = new URL(payload.checkoutUrl);
        const hostAllowed = currentProvider.checkoutHosts.some((host) => checkout.hostname === host || checkout.hostname.endsWith(`.${host}`));
        if (checkout.protocol === 'https:' && hostAllowed) {
          window.location.assign(checkout.toString());
          return;
        }
        setNotice('The payment provider returned an invalid checkout address. No redirect was made.');
        return;
      }
      setNotice(payload.message || 'Payment setup could not be completed. No payment has been confirmed.');
    } catch {
      setNotice(donationRequestStarted
        ? 'We could not confirm the checkout response. Please check your payment account before trying again.'
        : 'We could not confirm online giving availability. No gift or contact information has been submitted.');
    } finally {
      setIsSubmitting(false);
    }
  };
  const changeCurrency = (value: Currency) => {
    currencyTouchedRef.current = true;
    try { sessionStorage.setItem(donationCurrencyPreferenceKey, JSON.stringify({ currency: value, manual: true })); } catch { /* optional */ }
    setCurrency(value); setSelectedAmount(suggestedAmounts[value][1]); setCustomAmount(''); setNotice('');
  };
  const returnToAutomaticCurrency = async () => {
    currencyTouchedRef.current = false;
    try { sessionStorage.removeItem(donationCurrencyPreferenceKey); } catch { /* optional */ }
    const config = paymentConfig;
    if (!config) return;
    let country: string | null = null;
    if (config.autoDetectCountry) {
      try {
        const response = await fetch('/api/payments/location', { cache: 'no-store' });
        if (response.ok) country = ((await response.json()) as { country?: string | null }).country ?? null;
      } catch { /* use configured fallback */ }
    }
    if (currencyTouchedRef.current) return;
    const eligible = (code: Currency) => config.supportedCurrencies.includes(code)
      && (config.providers ?? []).some((provider) => ['SANDBOX', 'LIVE'].includes(provider.state) && provider.currencies.includes(code));
    const detected = config.autoDetectCountry ? suggestLocalCurrency(config, country) : config.defaultCurrency ?? null;
    const fallback = config.fallbackCurrency ?? 'USD';
    const next = detected && eligible(detected) ? detected : eligible(fallback) ? fallback : null;
    if (next) { setCurrency(next); setSelectedAmount(suggestedAmounts[next][1]); setCustomAmount(''); setNotice(''); }
    else { setCurrency(fallback); setNotice(`${fallback} is the configured fallback, but no available gateway can accept it. Choose an available currency before continuing.`); }
  };

  return (
    <>
      <div className={`donation-card${compact ? ' donation-card-compact' : ''}`}>
        <div className="donation-card-head"><div><span className="card-kicker">YOUR GENEROSITY, YOUR WAY</span><h3>Choose your gift</h3></div><span className="donation-leaf"><Leaf size={18} /></span></div>
        <form className="donation-form" onSubmit={handleSubmit}>
          <div className="frequency-switch" role="group" aria-label="Gift frequency">
            <button type="button" className={frequency === 'once' ? 'selected' : ''} aria-pressed={frequency === 'once'} onClick={() => setFrequency('once')}>One-time</button>
            <button type="button" className={frequency === 'monthly' ? 'selected' : ''} aria-pressed={frequency === 'monthly'} disabled={!paymentConfig?.recurringEnabled} onClick={() => setFrequency('monthly')}>Monthly <span className="frequency-spark">{paymentConfig?.recurringEnabled ? '✳' : 'Not available'}</span></button>
          </div>
          <div className="donation-field-row"><label className="field-label" htmlFor={compact ? 'home-currency' : 'page-currency'}>Currency</label><div className="select-wrap currency-select-wrap"><select id={compact ? 'home-currency' : 'page-currency'} value={currency} onChange={(event) => changeCurrency(event.target.value as Currency)}>{donationCurrencyOptions.filter((option) => option.code === currency || paymentConfig?.paymentsEnabled !== true || paymentConfig.supportedCurrencies.includes(option.code)).map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}</select><ChevronDown size={15} aria-hidden="true" /></div>{currencyTouchedRef.current && <button className="currency-auto-reset" type="button" onClick={() => void returnToAutomaticCurrency()}>Use automatically detected currency</button>}{paymentConfig?.exchangeRate && paymentConfig.exchangeRate.base !== currency && paymentConfig.exchangeRate.rates[currency] ? <small className="currency-rate-note" role="status">Indicative rate: 1 {paymentConfig.exchangeRate.base} = {new Intl.NumberFormat(currencyLocales[currency], { maximumFractionDigits: 2 }).format(paymentConfig.exchangeRate.rates[currency])} {currency} · updated {new Date(paymentConfig.exchangeRate.fetchedAt).toLocaleDateString()}</small> : null}</div>
          {paymentReadyForCurrency && availableProviders.length > 0 && (
            <fieldset className="provider-picker">
              <legend className="field-label">Payment method</legend>
              <div className="provider-options" role="radiogroup" aria-label="Payment method">
                {availableProviders.map((provider) => (
                  <label key={provider.id} className={`provider-option${effectiveProvider === provider.id ? ' is-selected' : ''}`}>
                    <input type="radio" name="payment-provider" value={provider.id} checked={effectiveProvider === provider.id} onChange={() => { setSelectedProvider(provider.id); setNotice(''); }} />
                    <span className={providerLogoClass(provider.id)} aria-hidden="true">{provider.label}</span>
                    <span className="provider-option-copy">
                      <strong>{provider.label}</strong>
                      <span>{provider.blurb}</span>
                    </span>
                    {provider.mode === 'sandbox' && <span className="provider-mode-tag">TEST MODE</span>}
                  </label>
                ))}
              </div>
              <p className="amount-note" role="status">
                {availableProviders.length > 1
                  ? `Recommended for ${currency} giving: ${providerOption?.label}. You may choose a different method.`
                  : `You will confirm your gift through ${providerOption?.label} checkout.`}
              </p>
            </fieldset>
          )}
          <div className="amount-grid" aria-label="Choose a gift amount">{suggestedAmounts[currency].map((value) => <button key={value} type="button" className={`amount-option${selectedAmount === value ? ' is-selected' : ''}`} aria-pressed={selectedAmount === value} onClick={() => { setSelectedAmount(value); setCustomAmount(''); setNotice(''); }}>{formatCurrency(value, currency)}</button>)}</div>
          <label className="field-label custom-label" htmlFor={compact ? 'home-custom-amount' : 'page-custom-amount'}>Or enter a custom amount</label>
          <div className="custom-amount-wrap"><span>{currency}</span><input id={compact ? 'home-custom-amount' : 'page-custom-amount'} type="number" min="1" step={currency === 'NGN' ? '1' : '0.01'} inputMode="decimal" placeholder="Enter amount" value={customAmount} onChange={(event) => { setCustomAmount(event.target.value); setSelectedAmount(null); setNotice(''); }} aria-describedby={compact ? 'home-amount-note' : 'page-amount-note'} /></div>
          <p className="amount-note" id={compact ? 'home-amount-note' : 'page-amount-note'} role="status">
            {paymentConfig === null
              ? 'Checking online giving availability…'
              : !paymentConfig.paymentsEnabled
                ? 'Online giving is currently unavailable. No payment or contact information will be submitted.'
                : !paymentReadyForCurrency
                  ? `${currency} giving is not available. Choose an accepted currency: ${paymentConfig.supportedCurrencies.join(', ')}.`
                  : `You will confirm your gift through secure ${providerOption?.label ?? 'payment'} checkout. Card details are entered only on ${providerOption?.label ?? 'the payment provider’s'} checkout, not on EVFC’s website.`}
          </p>
          <label className="field-label cause-label" htmlFor={compact ? 'home-cause' : 'page-cause'}>Which priority area interests you most?</label>
          <div className="select-wrap"><select id={compact ? 'home-cause' : 'page-cause'} value={cause} onChange={(event) => { setCause(event.target.value); setNotice(''); }}><option>General support</option><option>Education &amp; opportunity</option><option>Health &amp; wellbeing</option><option>Women &amp; youth empowerment</option><option>Community &amp; social support</option></select><ChevronDown size={15} aria-hidden="true" /></div>
          <p className="amount-note">Your selection records an area of interest; it does not restrict your gift to a specific programme or project.</p>
          <div className="donor-details">
            <div className="input-pair">
              <label className="sr-only" htmlFor={compact ? 'home-donor-name' : 'page-donor-name'}>Your name</label>
              <input id={compact ? 'home-donor-name' : 'page-donor-name'} type="text" autoComplete="name" placeholder={anonymous ? 'Name hidden for anonymous gift' : 'Full name'} required={!anonymous} disabled={anonymous || !paymentReadyForCurrency} value={donorName} onChange={(event) => setDonorName(event.target.value)} />
              <label className="sr-only" htmlFor={compact ? 'home-donor-email' : 'page-donor-email'}>Email address</label>
              <input id={compact ? 'home-donor-email' : 'page-donor-email'} type="email" autoComplete="email" placeholder="Email address" required disabled={!paymentReadyForCurrency} value={donorEmail} onChange={(event) => setDonorEmail(event.target.value)} />
            </div>
            <label className="sr-only" htmlFor={compact ? 'home-donor-phone' : 'page-donor-phone'}>Phone number (optional)</label>
            <input className="optional-phone-input" id={compact ? 'home-donor-phone' : 'page-donor-phone'} type="tel" autoComplete="tel" placeholder="Phone number (optional)" disabled={!paymentReadyForCurrency} value={donorPhone} onChange={(event) => setDonorPhone(event.target.value)} />
            <label className="anonymous-check"><input type="checkbox" checked={anonymous} disabled={!paymentReadyForCurrency} onChange={(event) => setAnonymous(event.target.checked)} /><span className="checkmark"><Check size={12} /></span><span>Keep my gift anonymous</span></label>
          </div>
          <button className="button button-gold donation-submit" type="submit" disabled={!canSubmit}>
            {isSubmitting ? 'Checking payment options…' : paymentConfig === null ? 'Checking online giving…' : !paymentConfig.paymentsEnabled ? 'Online giving unavailable' : !paymentReadyForCurrency ? 'Currency not available' : frequency === 'monthly' && !paymentConfig.recurringEnabled ? 'Monthly giving unavailable' : 'Continue to secure checkout'} <ArrowRight size={17} />
          </button>
          {notice && <p className="donation-status-message" role="status">{notice}</p>}
          <p className="form-footnote"><LockKeyhole size={13} /> When online giving is available, card details are entered only on {providerOption ? `${providerOption.label}’s hosted checkout` : 'the selected payment provider’s hosted checkout'}, never on this website.</p>
          <p className="donation-privacy-note">When giving is available, EVFC receives your name (unless you choose anonymity), email, optional phone, gift amount, currency and area preference to set up and record the transaction. {providerOption?.label ?? 'The selected payment provider'} receives the information needed to process checkout. <a href="/privacy">Read our privacy notice status</a>.</p>
        </form>
      </div>
    </>
  );
}

const causeAreas = [
  {
    slug: 'education',
    title: 'Education for Every Child',
    short: 'Educational assistance, supplies, scholarships, learning resources, infrastructure and digital learning opportunities for children facing barriers.',
    icon: BookOpen,
    image: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1100&q=85',
    homeImage: '/media/priority-education.jpg',
    homeImageAlt: 'School pupils seated at classroom desks with EVFC volunteers in blue volunteer shirts and caps',
    homeImagePosition: '60% 25%',
  },
  {
    slug: 'health',
    title: 'Healthcare and Human Wellbeing',
    short: 'Community health outreach, medical assistance, health education and preventive initiatives, subject to qualified providers and confirmed activities.',
    icon: Heart,
    image: 'https://images.unsplash.com/photo-1509099836639-18ba1795216d?auto=format&fit=crop&w=1100&q=85',
    homeImage: '/media/priority-health.jpg',
    homeImageAlt: 'Volunteer speaking with community members at a table of medicines during an outdoor health activity',
    homeImagePosition: '45% 50%',
  },
  {
    slug: 'women-youth-empowerment',
    title: 'Women and Girls Empowerment',
    short: 'A commitment to girls’ education, skills development, leadership, entrepreneurship and equal opportunity.',
    icon: UsersRound,
    homeImage: '/media/priority-women-youth.jpg',
    homeImageAlt: 'Group of women and volunteers in blue volunteer shirts standing together outdoors',
    homeImagePosition: '40% 35%',
  },
  {
    slug: 'social-support',
    title: 'Dignity and Care for Vulnerable People',
    short: 'A commitment to inclusion, protection and essential assistance for older people, persons with disabilities and marginalized communities.',
    icon: HandHeart,
    image: 'https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=1100&q=85',
    homeImage: '/media/priority-social-support.jpg',
    homeImageAlt: 'Volunteers in blue volunteer shirts with children gathered at the back of a vehicle',
    homeImagePosition: '62% 30%',
  },
  {
    slug: 'food-for-humanity', title: 'Food for Humanity',
    short: 'A commitment to food distribution, hunger relief, emergency food assistance and community nutrition initiatives.',
    icon: HandHeart, homeImage: '/media/priority-social-support.jpg', homeImageAlt: 'Community members and volunteers gathered together', homeImagePosition: 'center',
  },
  {
    slug: 'youth-empowerment', title: 'Youth Empowerment and Opportunity',
    short: 'A commitment to vocational learning, mentorship, digital skills, entrepreneurship and youth leadership.',
    icon: UsersRound, homeImage: '/media/priority-women-youth.jpg', homeImageAlt: 'Young people and community members gathered outdoors', homeImagePosition: 'center',
  },
  {
    slug: 'emergency-relief', title: 'Emergency Relief and Humanitarian Response',
    short: 'A commitment to responsible crisis response, essential supplies, displacement support and community recovery.',
    icon: ShieldCheck, homeImage: '/media/priority-social-support.jpg', homeImageAlt: 'Community members and volunteers gathered together', homeImagePosition: 'center',
  },
  {
    slug: 'clean-water-community-development', title: 'Clean Water and Community Development',
    short: 'A commitment to safe drinking water, sanitation, sustainable infrastructure and community-led development.',
    icon: Globe2, homeImage: '/media/priority-education.jpg', homeImageAlt: 'Community members gathered in an outdoor setting', homeImagePosition: 'center',
  },
];

function PageHero({ kicker, title, description, crumb }: { kicker: string; title: ReactNode; description: string; crumb: string }) {
  return (
    <section className="inner-hero">
      <div className="inner-hero-ornament" aria-hidden="true"><span>EVFC</span></div>
      <div className="page-container inner-hero-content">
        <div className="breadcrumbs"><a href="/">Home</a><ChevronRight size={12} /><span>{crumb}</span></div>
        <p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> {kicker}</p>
        <h1>{title}</h1>
        <p className="inner-hero-description">{description}</p>
      </div>
      <div className="inner-hero-bottom"><span>HOPE · DIGNITY · A BETTER TOMORROW</span><span>EVFC / {crumb.toUpperCase()}</span></div>
    </section>
  );
}

function PageIntro({ kicker, title, children }: { kicker?: string; title: ReactNode; children: ReactNode }) {
  return <div className="page-intro-block"><div>{kicker && <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> {kicker}</p>}<h2>{title}</h2></div><div className="page-intro-copy">{children}</div></div>;
}

function StatusNote({ children, tone = 'light' }: { children: ReactNode; tone?: 'light' | 'dark' }) {
  return <div className={`status-note status-note-${tone}`}><span><CircleHelp size={17} /></span><p>{children}</p></div>;
}

function HomePage({ partnerShowcase = null, leadership = null, news = [], events = null, onOpenDonate }: { partnerShowcase?: PublicPartnerShowcaseData | null; leadership?: PublicLeadershipData | null; news?: PublicCmsPost[]; events?: PublicEvent[] | null; onOpenDonate?: (preset?: number | 'other') => void }) {
  return (
    <main id="main-content" className="home-page">
      <section className="hero" aria-labelledby="hero-title">
        <video className="hero-video" autoPlay muted loop playsInline preload="metadata" poster="/media/tbc-slider-poster.jpg" aria-hidden="true" tabIndex={-1}>
          <source src="/media/tbc-slider-video.mp4" type="video/mp4" />
        </video>
        <div className="hero-shade" /><div className="hero-grain" aria-hidden="true" />
        <div className="hero-content page-container"><div className="hero-copy"><div className="eyebrow eyebrow-light"><span className="eyebrow-line" /> ELEGANT VISION FOUNDATION &amp; CHARITY</div><h1 id="hero-title">Dignity opens the door to <em>possibility.</em></h1><p>We are Elegant Vision Foundation &amp; Charity (EVFC), an organisation focused on dignity, wellbeing and opportunity for children, families and communities in Nigeria.</p><div className="hero-actions"><a className="button button-gold" href="/donate">Be part of the change <ArrowUpRight size={17} /></a><a className="button button-outline-light" href="/about">Discover EVFC <ArrowRight size={16} /></a><a className="hero-watch-link" href="#home-videos"><ArrowDownRight size={16} /> Video updates <ArrowRight size={13} /></a></div></div><div className="hero-bottomline"><span className="hero-image-caption"><span className="caption-dot" /> Illustrative video</span><a href="#home-intro" className="hero-scroll" aria-label="Scroll to discover our approach"><span>SCROLL TO DISCOVER</span><ArrowDownRight size={17} /></a><span className="hero-index">01 <span /> HOME</span></div></div>
        <div className="hero-side-note" aria-hidden="true"><span>HOPE · DIGNITY · A BETTER TOMORROW</span></div>
      </section>
      <div className="ribbon-bar"><div className="ribbon-inner"><span>Compassion, with purpose</span><i /><span>People before statistics</span><i /><span>Progress with accountability</span><i /><span className="ribbon-last">Hope that moves forward</span></div></div>

      <section className="intro-section section-pad" id="home-intro">
        <div className="intro-grid page-container"><div className="intro-aside"><span className="section-index">01 / OUR APPROACH</span><div className="intro-aside-mark"><Leaf size={28} strokeWidth={1.25} /><span>PEOPLE</span><span>WITH CARE</span></div></div><div className="intro-main"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> HOPE. DIGNITY. A BETTER TOMORROW.</p><h2>Good intentions deserve <em>thoughtful action.</em></h2><div className="intro-bottom"><p className="intro-lead">Our priorities are education, health, social support, and the empowerment of women and young people. We believe lasting progress begins with listening, partnership, respect for local knowledge and responsible action.</p><a className="text-link" href="/about">Get to know EVFC <ArrowUpRight size={16} /></a></div></div></div>
        <div className="values-row page-container"><article className="value-item"><span className="value-icon"><Heart size={20} strokeWidth={1.55} /></span><div><h3>People, always</h3><p>Every person deserves to be met with care, respect and dignity.</p></div></article><article className="value-item"><span className="value-icon"><BookOpen size={20} strokeWidth={1.55} /></span><div><h3>Integrity in every detail</h3><p>We communicate clearly, steward resources responsibly and report only what we can substantiate.</p></div></article><article className="value-item"><span className="value-icon"><Leaf size={20} strokeWidth={1.55} /></span><div><h3>Progress built to last</h3><p>We value community insight, practical solutions and learning that strengthens future work.</p></div></article></div>
      </section>



      <section className="humanity-banner" aria-labelledby="humanity-banner-title">
        <div className="humanity-banner-media">
          <img src="/media/evfc-volunteers-outreach.jpg" alt="EVFC volunteers sharing medicines with community members under an outdoor canopy" loading="lazy" decoding="async" />
          <div className="humanity-banner-fade" aria-hidden="true" />
        </div>
        <div className="humanity-banner-inner page-container">
          <div className="humanity-banner-copy">
            <p className="humanity-banner-kicker">WE HELP PEOPLE</p>
            <h2 id="humanity-banner-title">TOGETHER WITH HOPE</h2>
            <p className="humanity-banner-lead">
              Focused on dignity, wellbeing, and opportunity in Nigeria, we bring together people, care, and practical vision to support education, health, women and youth empowerment, and community support.
            </p>
            <div className="humanity-banner-actions">
              <a className="humanity-banner-btn humanity-banner-btn-primary" href="/contact">CONTACT US</a>
              <a className="humanity-banner-btn humanity-banner-btn-outline" href="/campaigns">OUR CAMPAIGNS</a>
            </div>
          </div>
        </div>
        <span className="humanity-banner-caption">EVFC outreach</span>
      </section>

      <section className="humanity-donate-strip" id="quick-donate" aria-labelledby="quick-donate-title">
        <div className="page-container">
          <div className="humanity-donate-bar">
            <div className="humanity-donate-copy">
              <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> QUICK DONATION</p>
              <h2 id="quick-donate-title">Support dignified action <em>today.</em></h2>
            </div>
            <div className="humanity-donate-controls">
              <div className="humanity-donate-presets" role="group" aria-label="Choose an amount to open the donation pop-up">
                {([10, 25, 50, 100, 250] as const).map((amount) => (
                  <button
                    key={amount}
                    type="button"
                    aria-haspopup="dialog"
                    className={`humanity-donate-chip${amount === 100 ? ' is-featured' : ''}`}
                    onClick={() => onOpenDonate?.(amount)}
                  >
                    ${amount}
                  </button>
                ))}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  className="humanity-donate-chip"
                  onClick={() => onOpenDonate?.('other')}
                >
                  Other
                </button>
              </div>
              <button
                type="button"
                aria-haspopup="dialog"
                className="humanity-donate-cta"
                onClick={() => onOpenDonate?.(100)}
              >
                DONATE NOW
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="focus-section section-pad" id="humanitarian-programmes"><div className="section-heading page-container"><div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR HUMANITARIAN PROGRAMMES</p><h2>Humanity. Dignity. <em>Hope.</em></h2></div><p className="section-heading-copy">Our strategic priorities bring together education, health, women and youth empowerment, and social support. We will share programme details and results when they are confirmed and reviewed.</p></div><div className="focus-grid page-container">{causeAreas.map((cause, index) => { const Icon = cause.icon; return <article className={`focus-card${index === 0 ? ' focus-card-large' : ''}`} key={cause.slug}><img src={cause.homeImage} alt={cause.homeImageAlt} style={{ objectPosition: cause.homeImagePosition }} loading="lazy" decoding="async" /><div className="focus-card-overlay" /><div className="focus-card-top"><span>PRIORITY 0{index + 1}</span><span className="focus-icon"><Icon size={18} /></span></div><div className="focus-card-content"><span className="proposal-label">STRATEGIC PRIORITY</span><h3>{cause.title}</h3><p>{cause.short}</p><a href={`/causes/${cause.slug}`}>Read about this priority <ArrowUpRight size={15} /></a></div></article>; })}</div><div className="focus-disclaimer page-container"><span className="disclaimer-mark"><CircleHelp size={16} /></span><p><strong>Our commitment to clear reporting:</strong> These priorities guide our direction. We will publish programme scope, partners, budgets and results once each has been confirmed and approved for public reporting. <a href="/what-we-do">Explore all our priorities <ArrowRight size={13} /></a></p></div></section>

      {/* The Giving Impact — live verified statistics */}
      <ImpactSection />

      <section className="giving-section" id="home-giving"><div className="giving-decoration" aria-hidden="true"><span>EVFC</span></div><div className="giving-layout page-container"><div className="giving-copy"><p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> MAKE A DIFFERENCE</p><h2>Give with intention.<br /><em>Make room for hope.</em></h2><p className="giving-lead">Your generosity helps advance our priorities and strengthen community wellbeing. Every gift deserves careful stewardship and clear information.</p><div className="giving-reassurance"><span className="reassurance-icon"><ShieldCheck size={19} /></span><div><strong>Responsible giving</strong><p>We are committed to explaining each appeal, verifying payments and reporting confirmed progress.</p></div></div><div className="currency-note"><Globe2 size={15} /> Currency availability is confirmed before secure checkout</div><a className="giving-details-link" href="/donate">Explore the donation experience <ArrowRight size={15} /></a></div><DonationForm compact /></div><div className="giving-bottom page-container"><span>THE ELEGANT VISION FOUNDATION &amp; CHARITY</span><span>GIVING IS A CHOICE. TRUST IS OUR RESPONSIBILITY.</span></div></section>

      <section className="impact-section"><div className="impact-orb impact-orb-one" aria-hidden="true" /><div className="impact-orb impact-orb-two" aria-hidden="true" /><div className="impact-layout page-container"><div className="impact-copy"><p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> TRUST, TRANSPARENCY &amp; ACCOUNTABILITY</p><h2>Trust is built in <em>the details.</em></h2><p>Accountability is part of our work. We are committed to publishing information supported by records, explaining what the figures mean and updating our reporting as it is reviewed.</p><div className="impact-signature"><span className="signature-mark"><ShieldCheck size={19} /></span><span>Our commitment: <strong>truth before totals.</strong></span></div><a href="/impact" className="impact-page-link">Visit our impact &amp; accountability page <ArrowRight size={15} /></a></div><div className="transparency-panel"><div className="transparency-head"><span>THE EVFC STANDARD</span><span className="status-pill"><i /> PUBLIC REPORTS NOT YET PUBLISHED</span></div><div className="transparency-row"><span className="transparency-icon"><FileText size={18} /></span><div><h3>Financial reporting</h3><p>We will publish reviewed financial reports and explain how gifts are allocated.</p></div><span className="pending-tag">NOT YET PUBLISHED</span></div><div className="transparency-row"><span className="transparency-icon"><BookOpen size={18} /></span><div><h3>Programmes &amp; outcomes</h3><p>Our updates will describe confirmed goals, locations, activities and outcomes.</p></div><span className="pending-tag">NOT YET PUBLISHED</span></div><div className="transparency-row"><span className="transparency-icon"><UsersRound size={18} /></span><div><h3>Governance &amp; safeguarding</h3><p>We will publish approved governance and safeguarding information as it is confirmed.</p></div><span className="pending-tag">NOT YET PUBLISHED</span></div><div className="transparency-foot"><span>Clear records. Dignified storytelling. Accountable action.</span><ArrowUpRight size={16} /></div></div></div></section>

      <PartnerShowcaseSection data={partnerShowcase} />

      <section className="video-section section-pad" id="home-videos" aria-labelledby="home-videos-title">
        <div className="page-container video-layout">
          <div className="video-copy">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> VIDEO UPDATES</p>
            <h2 id="home-videos-title">Verified stories, <em>when ready.</em></h2>
            <p>We will publish an official video collection here once the EVFC channel and its content have been confirmed. No public channel link is available on this page yet.</p>
          </div>
          <div className="video-channel-card video-channel-card-pending" role="status">
            <span className="video-channel-art" aria-hidden="true">
              <span className="video-art-orbit video-art-orbit-one" />
              <span className="video-art-orbit video-art-orbit-two" />
              <span className="video-art-label"><CircleHelp size={17} /> VIDEO CHANNEL STATUS</span>
              <span className="video-art-mark">EVFC</span>
              <span className="video-art-bottom">OFFICIAL CHANNEL LINK NOT YET PUBLISHED</span>
            </span>
            <span className="video-card-caption">
              <span><strong>Video updates</strong><small>We will share a verified link here.</small></span>
              <span className="video-card-status">NOT YET AVAILABLE</span>
            </span>
          </div>
        </div>
      </section>

      <LeadershipShowcaseSection data={leadership} />

      <section className="stories-section section-pad"><div className="stories-layout page-container"><div className="stories-copy"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> STORIES OF HOPE</p><h2>Every story deserves to be told <em>with care.</em></h2><p>Human stories are never marketing props. When EVFC shares a story, it should be accurate, consent-led and centred on the strength and agency of the people who live it.</p><a className="text-link" href="/stories">Visit stories of hope <ArrowUpRight size={16} /></a></div><div className="story-feature"><div className="story-image-wrap"><img src="https://images.unsplash.com/photo-1469571486292-0ba58a3f068b?auto=format&fit=crop&w=1100&q=85" alt="Illustrative image of people joining hands in a circle" loading="lazy" /><span className="story-image-tag"><span /> ILLUSTRATIVE IMAGE</span><span className="story-number">01</span></div><div className="story-feature-copy"><div><span className="coming-label">A NOTE ON OUR STORIES</span><h3>People first. Always.</h3></div><p>Verified stories will appear here when there is something meaningful to share — and permission to share it.</p><ArrowUpRight className="story-arrow" size={20} /></div></div></div></section>



      <HomepageEventsSection events={events} />
      <HomepageVoicesSection posts={news} />
      <HomepageNewsSection posts={news} />
      <InstagramUpdatesSection />

      <section className="together-section"><div className="together-inner page-container"><div className="together-heading"><div><p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> A BETTER TOMORROW, TOGETHER</p><h2>There is room for <em>every kind of care.</em></h2></div><a href="/fundraise" className="together-explore">See all ways to take part <ArrowRight size={15} /></a></div><div className="involvement-options"><article className="involvement-card"><span className="involvement-icon"><HandHeart size={22} /></span><div><span className="involvement-kicker">LEND YOUR TIME</span><h3>Volunteer</h3><p>Bring your time, skills and perspective to a purpose-led community.</p><a className="involvement-link" href="/volunteer">Explore volunteering <ArrowUpRight size={15} /></a></div></article><article className="involvement-card"><span className="involvement-icon"><Building2 size={22} /></span><div><span className="involvement-kicker">WORK WITH US</span><h3>Partner</h3><p>Explore the possibility of building thoughtful, lasting change together.</p><a className="involvement-link" href="/partners">Explore partnership <ArrowUpRight size={15} /></a></div></article></div><div className="together-bottom"><span>For those who believe a little care can change a lot.</span><a href="/donate">Make a gift <ArrowUpRight size={16} /></a></div></div></section>
      <WorldMapSection />
      <DirectoryLinks />
    </main>
  );
}

function HomepageEventsSection({ events }: { events: PublicEvent[] | null }) {
  const now = useNow();
  const byStartAsc = (left: PublicEvent, right: PublicEvent) => Date.parse(left.startsAt) - Date.parse(right.startsAt);
  const active = (events || [])
    .filter((event) => getEventDisplayStatus(event, now) !== 'ENDED')
    .sort(byStartAsc);
  // Show four upcoming events on the homepage: CMS-featured events first,
  // then the soonest other upcoming events to fill the row.
  const featured = active.filter((event) => event.featuredOnHomepage);
  const others = active.filter((event) => !event.featuredOnHomepage);
  const upcoming = [...featured, ...others].slice(0, 4);
  return (
    <section className="homepage-events-section section-pad" aria-labelledby="homepage-events-title">
      <div className="page-container">
        <div className="section-heading homepage-events-heading">
          <div>
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> GATHER WITH EVFC</p>
            <h2 id="homepage-events-title">Upcoming <em>Events</em></h2>
            <p className="homepage-events-subtitle">Join us as we bring hope, compassion, and meaningful change to communities.</p>
          </div>
          <a className="text-link" href="/events">View all events <ArrowUpRight size={15} /></a>
        </div>
        {upcoming.length
          ? <div className="event-list homepage-events-list">{upcoming.map((event) => <EventCard key={event.slug} event={event} now={now} />)}</div>
          : <div className="homepage-events-empty"><span><CalendarDays size={20} /></span><p>Confirmed event dates and details will be shared here as they are announced.</p><a href="/events">Visit the events page <ArrowRight size={14} /></a></div>}
      </div>
    </section>
  );
}

function DirectoryLinks() {
  const cards = [
    { title: 'Projects & campaigns', body: 'Explore EVFC priorities and check for published campaigns.', href: '/projects', icon: Heart },
    { title: 'Upcoming events', body: 'Find confirmed event dates, venues and registration details from EVFC.', href: '/events', icon: CalendarDays },
    { title: 'Gallery', body: 'View illustrative photography and our standards for consent and context.', href: '/gallery', icon: Sparkles },
    { title: 'Contact EVFC', body: 'Find our official contact channels as they are published.', href: '/contact', icon: Mail },
  ];
  return <section className="directory-section"><div className="page-container"><div className="directory-heading"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> EXPLORE EVFC</p><h2>More ways to <em>stay connected.</em></h2></div><div className="directory-grid">{cards.map(({ title, body, href, icon: Icon }) => <a className="directory-card" key={href} href={href}><span className="directory-icon"><Icon size={19} /></span><h3>{title}</h3><p>{body}</p><span className="directory-arrow"><ArrowUpRight size={16} /></span></a>)}</div></div></section>;
}

function AboutPage() {
  return (
    <main id="main-content" className="inner-page about-page">
      <PageHero
        kicker="ABOUT EVFC"
        crumb="About EVFC"
        title={<>A Nigeria-focused organisation for <em>dignity and opportunity.</em></>}
        description="Elegant Vision Foundation & Charity (EVFC) is an organisation focused on strengthening wellbeing and widening opportunity for children, families and communities in Nigeria."
      />
      <section className="page-section about-page-section">
        <div className="page-container">
          <PageIntro kicker="WHO WE ARE" title={<>We believe every person deserves the chance to <em>thrive.</em></>}>
            <p>We are guided by a simple conviction: dignity, access and opportunity should not depend on where a person is born, their income or their circumstances. Our purpose is to help children, families and communities build safer, healthier and more fulfilling futures.</p>
            <p>Our priorities span education and child development, health awareness and access, women and youth empowerment, and social support. We approach these priorities with compassion, respect for local knowledge and a commitment to accountability.</p>
          </PageIntro>

          <div className="about-profile-grid" aria-label="EVFC at a glance">
            <article>
              <span className="about-profile-label">OUR FOCUS</span>
              <strong>Nigeria</strong>
              <p>We are rooted in Nigeria and committed to strengthening opportunity across diverse communities.</p>
            </article>
            <article>
              <span className="about-profile-label">PEOPLE AT THE CENTRE</span>
              <strong>Children, families &amp; communities</strong>
              <p>We give particular attention to people facing barriers linked to age, disability, gender or economic hardship.</p>
            </article>
            <article>
              <span className="about-profile-label">OUR COMMITMENT</span>
              <strong>Dignity &amp; accountability</strong>
              <p>We aim to listen, work in partnership, steward resources responsibly and report progress honestly.</p>
            </article>
          </div>

          <p className="about-section-kicker">WHAT GUIDES US</p>
          <div className="about-values-grid">
            <article><span>01</span><Heart size={21} /><h3>Compassion with dignity</h3><p>We listen, respect each person’s agency and respond with care.</p></article>
            <article><span>02</span><BookOpen size={21} /><h3>Opportunity that lasts</h3><p>We focus on connected pathways in education, health, empowerment and social support.</p></article>
            <article><span>03</span><ShieldCheck size={21} /><h3>Accountability in action</h3><p>We value careful stewardship, informed consent and evidence-led reporting.</p></article>
          </div>

          <StatusNote><strong>Our standard of accountability:</strong> We publish organisational and programme information only when it is accurate, approved and supported by records. This profile describes EVFC’s purpose and priorities; it does not claim specific programme results.</StatusNote>
          <div className="page-cta-row">
            <a className="button button-dark" href="/what-we-do">Explore our priorities <ArrowRight size={16} /></a>
            <a className="text-link" href="/mission">Read our mission &amp; vision <ArrowUpRight size={15} /></a>
          </div>
        </div>
      </section>
    </main>
  );
}

function MissionPage() {
  return (
    <main id="main-content" className="inner-page mission-page">
      <PageHero
        kicker="OUR MISSION & VISION"
        crumb="Mission & vision"
        title={<>Care that opens doors.<br /><em>Opportunity that lasts.</em></>}
        description="Our mission and vision express why we exist and the future we work toward: a future shaped by dignity, wellbeing and meaningful opportunity."
      />
      <section className="page-section">
        <div className="page-container">
          <div className="mission-banner">
            <div>
              <span className="proposal-label proposal-label-green">OUR PURPOSE</span>
              <h2>“Hope. Dignity. <em>A better tomorrow.</em>”</h2>
            </div>
            <span className="mission-mark"><Leaf size={28} /></span>
          </div>
          <div className="mission-columns">
            <article>
              <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR MISSION</p>
              <h3>We work to widen access to education, health and practical social support, helping children, families and underserved communities build safer, healthier futures with dignity.</h3>
              <p>We focus on the barriers that limit people’s ability to learn, stay well and participate fully in their communities.</p>
            </article>
            <article>
              <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR VISION</p>
              <h3>A society where every person can live with dignity, contribute meaningfully and access the opportunities needed to thrive.</h3>
              <p>We envision communities where care, fairness and opportunity are part of everyday life.</p>
            </article>
          </div>
          <h2 className="section-subheading">The principles behind our work</h2>
          <div className="principle-list">
            <div><span>01</span><strong>Compassion and dignity</strong><p>We listen, respect each person’s agency and respond to people with care.</p></div>
            <div><span>02</span><strong>Equity and opportunity</strong><p>We seek to reduce barriers to essential services and meaningful opportunity.</p></div>
            <div><span>03</span><strong>Partnership and learning</strong><p>We value community insight, collaboration and continuous learning.</p></div>
            <div><span>04</span><strong>Accountability</strong><p>We steward resources carefully and communicate progress with honesty and context.</p></div>
          </div>
          <StatusNote><strong>Our commitment:</strong> These statements set our direction. Programme activity and measured outcomes will be reported separately, with evidence and context.</StatusNote>
          <div className="page-cta-row"><a className="button button-dark" href="/what-we-do">Explore our priorities <ArrowRight size={16} /></a><a className="text-link" href="/about">About EVFC <ArrowUpRight size={15} /></a></div>
        </div>
      </section>
    </main>
  );
}

function CausesPage() {
  return (
    <main id="main-content" className="inner-page what-we-do-page">
      <PageHero
        kicker="OUR WORK"
        crumb="What we do"
        title={<>Turning compassion into <em>practical opportunity.</em></>}
        description="Our priorities bring together education, health, women and youth empowerment, and social support for children, families and communities across Nigeria."
      />
      <section className="page-section">
        <div className="page-container">
          <PageIntro kicker="OUR STRATEGIC PRIORITIES" title={<>Four priorities.<br /><em>One human purpose.</em></>}>
            <p>At EVFC, we see opportunity as interconnected. Learning, health, economic agency and reliable social support all contribute to individual and community wellbeing.</p>
            <p>We are committed to approaches shaped by local insight, respect for people’s dignity and clear accountability for resources and results.</p>
          </PageIntro>

          <div className="causes-directory">
            {causeAreas.map(({ slug, title, short, icon: Icon, image }, index) => (
              <a className={`cause-directory-card${image ? ' has-image' : ''}`} href={`/causes/${slug}`} key={slug}>
                {image && <img src={image} alt={`Illustrative stock image representing ${title}`} loading="lazy" />}
                <div className="cause-directory-card-shade" />
                <div className="cause-directory-head"><span>OUR PRIORITY {String(index + 1).padStart(2, '0')}</span><span className="cause-directory-icon"><Icon size={18} /></span></div>
                <div className="cause-directory-body"><span className="proposal-label">STRATEGIC PRIORITY</span><h3>{title}</h3><p>{short}</p><span className="directory-text-link">Explore this priority <ArrowUpRight size={15} /></span></div>
              </a>
            ))}
          </div>

          <section className="what-we-do-audience" aria-labelledby="audience-heading">
            <div>
              <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> WHO WE SEEK TO SERVE</p>
              <h2 id="audience-heading">People and communities <em>at the centre.</em></h2>
              <p>Our priorities centre children and families, with particular attention to women, young people, older adults, people with disabilities and communities facing barriers to essential services.</p>
            </div>
            <div className="what-we-do-audience-list">
              <span>Children &amp; young people</span>
              <span>Women &amp; families</span>
              <span>Underserved communities</span>
              <span>Older adults &amp; people with disabilities</span>
            </div>
          </section>

          <div className="what-we-do-approach">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> HOW WE WORK</p>
            <div className="what-we-do-approach-grid">
              <article><span>01</span><h3>Listen and collaborate</h3><p>We value lived experience, community knowledge and partnerships built around shared goals.</p></article>
              <article><span>02</span><h3>Build practical opportunity</h3><p>We focus on pathways that strengthen learning, health, skills and social wellbeing.</p></article>
              <article><span>03</span><h3>Measure and learn</h3><p>We are committed to tracking activity, learning from results and reporting progress clearly.</p></article>
            </div>
          </div>

          <div className="what-we-do-visual-note"><CircleHelp size={16} /><p>Photography on this page is illustrative stock imagery. It does not depict EVFC projects, participants or partner communities.</p></div>
          <StatusNote><strong>Programme status:</strong> These priorities guide EVFC’s direction; they are not a list of services currently open for enrolment. We will publish programme scope, locations, eligibility and referral information once a specific activity is confirmed and approved.</StatusNote>
          <div className="justice-related-link"><div><span className="justice-related-kicker">OUR ADVOCACY</span><h2>Standing for Justice</h2><p>Explore EVFC’s position on fairness, human dignity and the consequences of unjust incarceration. This is an advocacy statement, not a legal service.</p></div><a className="button button-dark" href="/standing-for-justice">Read our statement <ArrowUpRight size={15} /></a></div>
          <div className="page-cta-row"><a className="button button-dark" href="/mission">Read our mission &amp; vision <ArrowRight size={16} /></a><a className="text-link" href="/about">More about EVFC <ArrowUpRight size={15} /></a></div>
        </div>
      </section>
    </main>
  );
}

function CauseDetailPage({ slug }: { slug: string }) {
  const cause = causeAreas.find((item) => item.slug === slug);
  if (!cause) return <EmptyPage />;
  const Icon = cause.icon;
  const details: Record<string, { statement: string; delivery: string; evidence: string }> = {
    education: {
      statement: 'We see learning as a foundation for choice, confidence and lifelong opportunity. Our priority is to address barriers that keep children and young people—including those out of school—from accessing education.',
      delivery: 'Programme locations, curriculum, eligibility and school partnerships are not currently published. We will share the details of any confirmed activity before inviting applications.',
      evidence: 'We are committed to reporting participation and learning progress through verified programme records. No impact figures are published on this page.',
    },
    health: {
      statement: 'We aim to advance health awareness and access to appropriate services, with an emphasis on dignity, reliable information and responsible community engagement.',
      delivery: 'Specific services, locations, eligibility, qualified providers and referral pathways will be published before any activity begins.',
      evidence: 'No clinical service or health outcome figures are reported here. Future updates will be grounded in approved records and appropriate safeguards.',
    },
    'women-youth-empowerment': {
      statement: 'We believe women and young people should have access to practical skills, economic opportunity and a meaningful voice in community life.',
      delivery: 'Training areas, eligibility, locations, partners and programme dates will be published when a specific activity is confirmed.',
      evidence: 'We are committed to tracking participation and outcomes responsibly. No participant or economic outcome figures are published here.',
    },
    'social-support': {
      statement: 'We aim to advance practical, dignified support that helps children, families and underserved communities meet essential needs and strengthen wellbeing.',
      delivery: 'The form of support, eligibility, local referral routes and safeguarding arrangements will be confirmed before any service is announced.',
      evidence: 'This page does not represent current casework or distributions. We will publish results only when they are supported by appropriate, consented records.',
    },
  };
  const detail = details[cause.slug] || {
    statement: `EVFC’s ${cause.title.toLowerCase()} programme is a strategic commitment, not a claim that services are currently operating. We aim to develop responsible, community-informed approaches that uphold dignity.`,
    delivery: 'Specific projects, eligibility, locations, timelines and delivery partners will be published only after they have been confirmed and approved.',
    evidence: 'No programme progress or outcome figures are currently claimed here. Future reporting will be based on verified records and reviewed before publication.',
  };
  return (
    <main id="main-content" className="inner-page cause-detail-page">
      <PageHero
        kicker="EVFC PRIORITY"
        crumb={`What we do / ${cause.title}`}
        title={<>{cause.title.split(' ').slice(0, -1).join(' ')} <em>{cause.title.split(' ').slice(-1)}</em></>}
        description={cause.short}
      />
      <section className="page-section">
        <div className="page-container">
          <div className="cause-detail-intro">
            <span className="cause-detail-icon"><Icon size={24} /></span>
            <div>
              <span className="proposal-label proposal-label-green">OUR PRIORITY</span>
              <h2>What this priority means to us.</h2>
              <p>{detail.statement}</p>
            </div>
          </div>
          <div className="cause-detail-grid">
            <article><span>01 / PURPOSE</span><h3>Why this matters</h3><p>{detail.statement}</p></article>
            <article><span>02 / DELIVERY &amp; ACCESS</span><h3>How this priority becomes action</h3><p>{detail.delivery}</p></article>
            <article><span>03 / EVIDENCE &amp; ACCOUNTABILITY</span><h3>How we will report progress</h3><p>{detail.evidence}</p></article>
          </div>
          <div className="cause-detail-grid cause-programme-details"><article><span>PROGRAMME OBJECTIVES</span><h3>Our intended focus</h3><p>{cause.short} Any objectives, budgets and delivery plans for a specific project will be published after review and approval.</p></article><article><span>PEOPLE &amp; ACTIVITIES</span><h3>Beneficiaries and activities</h3><p>Activities are designed around the needs of intended communities. No active project, location or beneficiary group is represented as confirmed on this page; project details will be added when verified.</p></article><article><span>PROJECTS &amp; CAMPAIGNS</span><h3>Current work</h3><p>No current project or campaign is listed for this programme yet. We will link approved projects and related campaigns here when available.</p></article></div>
          <div className="cause-detail-actions"><a className="button button-dark" href="/donate">Support EVFC <Heart size={16} /></a><a className="text-link" href="/volunteer">Explore volunteering <ArrowUpRight size={15} /></a><a className="text-link" href="/what-we-do">All programmes <ArrowLeft size={15} /></a></div>
          <StatusNote>This page describes EVFC’s strategic direction; it is not a service directory or an active appeal. Availability, eligibility and referral details will be published when a specific programme is confirmed.</StatusNote>
        </div>
      </section>
    </main>
  );
}
function DonatePage() {
  return (
    <main id="main-content" className="inner-page donate-page">
      <PageHero
        kicker="SUPPORT EVFC"
        crumb="Donate"
        title={<>Your generosity can <em>advance opportunity.</em></>}
        description="Choose a gift amount and priority. We check payment availability before checkout, and every successful payment is verified with the provider."
      />
      <section className="page-section donate-page-section">
        <div className="page-container donate-page-grid">
          <div className="donate-page-copy">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> GIVING TO EVFC</p>
            <h2>Give with confidence.<br /><em>Know what happens next.</em></h2>
            <p>Our priorities include education, health, women and youth empowerment, and social support. A gift through this form supports EVFC’s broader work; your priority selection records an interest, not a restriction to a specific programme or project. Review any published campaign terms before giving.</p>
            <div className="donate-promise-list">
              <div><span><Check size={14} /></span><p>Secure hosted checkout through your chosen payment provider when online giving is available</p></div>
              <div><span><Check size={14} /></span><p>Provider verification before a payment is shown as successful</p></div>
              <div><span><Check size={14} /></span><p>Card details are never entered or stored on this website</p></div>
            </div>
            <div className="donate-transparency-link"><ShieldCheck size={19} /><span><strong>Every gift deserves clear information.</strong><br />If secure checkout is unavailable, no payment will be taken.</span></div>
            <a className="text-link" href="/impact">Explore our accountability commitments <ArrowUpRight size={15} /></a>
          </div>
          <DonationForm />
        </div>
      </section>
      <section className="page-bottom-cta"><div className="page-container"><span className="eyebrow eyebrow-light"><span className="eyebrow-line" /> BEFORE YOU GIVE</span><p>Our commitment is to care for every contribution and communicate its purpose clearly.</p><a href="/impact">Visit impact &amp; accountability <ArrowRight size={15} /></a></div></section>
    </main>
  );
}
const impactDateFormat = new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeZone: 'UTC' });
const impactDateLabel = (iso: string | null) => (iso ? impactDateFormat.format(new Date(`${iso}T00:00:00Z`)) : '');

function AccountabilityPage() {
  const commitments = [
    ['Governance and leadership', 'Governance structure and approved leadership information will be published here when confirmed.'],
    ['Financial statements and annual reports', 'Only reports reviewed and approved for publication will be listed in the financial transparency centre.'],
    ['Donation policy', 'Donation terms and any restrictions will be published in an approved policy before they are represented as official.'],
    ['Privacy and data protection', 'Information about personal-data handling is available through our privacy notice.'],
    ['Safeguarding and child protection', 'Safeguarding procedures and child-protection policy are not yet published on this page.'],
    ['Anti-fraud and conflict of interest', 'Approved anti-fraud and conflict-of-interest policies will be made available here.'],
    ['Whistleblowing and complaints', 'Formal reporting channels and complaint procedures will be published when verified and operational.'],
    ['Registration and official records', 'No registration number or certification is asserted here. Official organization details will be published only after verification.'],
  ];
  return <main id="main-content" className="inner-page accountability-page"><PageHero kicker="OUR COMMITMENT TO ACCOUNTABILITY" crumb="Accountability" title={<>Trust through <em>openness.</em></>} description="We aim to be clear about what is confirmed, what is still being prepared, and how to contact EVFC with questions. We will not present unpublished policies, financial records or credentials as established facts." /><section className="page-section"><div className="page-container"><PageIntro kicker="PUBLIC INFORMATION" title={<>Clear commitments. <em>Honest status.</em></>}><p>Public accountability information belongs here. Items marked as pending are not yet published as approved documents. The financial and impact reporting page lists verified figures and reports when available.</p></PageIntro><div className="transparency-library">{commitments.map(([title, description]) => <article key={title}><span className="library-icon"><ShieldCheck size={18} /></span><div><h3>{title}</h3><p>{description}</p></div><span className="pending-tag-dark">PENDING PUBLICATION</span></article>)}</div><div className="cause-detail-actions"><a className="button button-dark" href="/impact">Financial transparency &amp; reports <ArrowRight size={16} /></a><a className="text-link" href="/contact">Ask EVFC a question <ArrowUpRight size={15} /></a></div><StatusNote>Only documents formally approved and published by EVFC should be treated as official policy. For immediate safeguarding or service concerns, use the contact details on our contact page.</StatusNote></div></section></main>;
}

function ImpactPage({ impact = null }: { impact?: PublicImpactData | null }) {
  const metrics = impact?.metrics || [];
  const reports = impact?.reports || [];
  const formatMetricValue = (metric: PublicImpactMetric) => {
    const numeric = Number(metric.value);
    const formatted = Number.isFinite(numeric) ? new Intl.NumberFormat('en-NG', { maximumFractionDigits: 4 }).format(numeric) : metric.value;
    return `${formatted}${metric.unit === '%' ? '%' : metric.unit ? ` ${metric.unit}` : ''}`;
  };
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="IMPACT & ACCOUNTABILITY" crumb="Impact" title={<>Trust is built <em>with evidence.</em></>} description="We are committed to reporting progress with evidence, context and candour. Figures are published only when the underlying records have been verified and approved." />
      <section className="page-section">
        <div className="page-container">
          <div className="impact-intro-grid">
            <div><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR REPORTING COMMITMENT</p><h2>We will not fill the gaps <em>with estimates.</em></h2></div>
            <p>{metrics.length ? 'Each figure below is backed by a verified source record and an approved verification date. Where a figure is not yet published, it is because the supporting records are not yet ready — never because of an estimate.' : 'We do not currently publish verified totals for people reached, projects completed, communities served or active volunteers. We will add figures when reliable records are available and their meaning can be explained clearly.'}</p>
          </div>
          <div className="impact-stat-grid">
            {metrics.length
              ? metrics.map((metric) => <article key={metric.key}><span>{metric.label.toUpperCase()}</span><strong>{formatMetricValue(metric)}</strong><p>{metric.periodStart && metric.periodEnd ? `${impactDateLabel(metric.periodStart)} – ${impactDateLabel(metric.periodEnd)}` : `Verified ${impactDateLabel(metric.verifiedAt)}`}</p></article>)
              : <>
                <article><span>PEOPLE SUPPORTED</span><strong>—</strong><p>Figure not yet published</p></article>
                <article><span>PROJECTS COMPLETED</span><strong>—</strong><p>Figure not yet published</p></article>
                <article><span>COMMUNITIES REACHED</span><strong>—</strong><p>Figure not yet published</p></article>
                <article><span>ACTIVE VOLUNTEERS</span><strong>—</strong><p>Figure not yet published</p></article>
              </>}
          </div>
          {reports.length > 0 && <>
            <h2 className="section-subheading">Published reports</h2>
            <div className="transparency-library">
              {reports.map((report) => (
                <article key={report.id}>
                  <span className="library-icon"><FileText size={18} /></span>
                  <div><h3>{report.title}</h3><p>Reporting year {report.reportingYear}{report.reviewedAt ? ` · Reviewed ${impactDateLabel(report.reviewedAt)}` : ''}</p></div>
                  <a className="library-download" href={report.fileUrl} target="_blank" rel="noopener noreferrer">VIEW REPORT <ArrowUpRight size={13} /></a>
                </article>
              ))}
            </div>
          </>}
          <h2 className="section-subheading">Our transparency library</h2>
          <div className="transparency-library">
            <article><span className="library-icon"><FileText size={18} /></span><div><h3>Annual &amp; financial reporting</h3><p>We will publish reviewed reports and explain how resources are allocated.</p></div><span className="pending-tag-dark">NOT YET PUBLISHED</span></article>
            <article><span className="library-icon"><BookOpen size={18} /></span><div><h3>Programme updates</h3><p>Our updates will describe confirmed goals, activities, learning and outcomes.</p></div><span className="pending-tag-dark">NOT YET PUBLISHED</span></article>
            <article><span className="library-icon"><ShieldCheck size={18} /></span><div><h3>Governance &amp; safeguarding</h3><p>We will publish approved governance and safeguarding information as it is confirmed.</p></div><span className="pending-tag-dark">NOT YET PUBLISHED</span></article>
          </div>
          <StatusNote>A dash means a verified figure is not currently published; it does not mean zero activity. We will report results with dates, definitions and relevant context.</StatusNote>
        </div>
      </section>
    </main>
  );
}

type DirectoryProject = {
  slug: string;
  title: string;
  summary: string;
  location: string | null;
  timeframe: string | null;
  publishedAt: string | null;
};

type ProjectProfile = DirectoryProject & {
  description: string;
  participants: string | null;
  partners: string | null;
  measurement: string | null;
  imageUrl: string | null;
};

function formatProjectDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function ProjectsPage() {
  const [projects, setProjects] = useState<DirectoryProject[] | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/api/content/projects', { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('projects unavailable'))))
      .then((body: { projects?: DirectoryProject[] }) => { if (active) setProjects(Array.isArray(body.projects) ? body.projects : []); })
      .catch(() => { if (active) setProjects([]); });
    return () => { active = false; };
  }, []);
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="OUR PROJECTS" crumb="Projects" title={<>Projects shaped by purpose.<br /><em>Progress with evidence.</em></>} description="We aim to design projects around clearly understood needs, community insight and measurable goals." />
      <section className="page-section">
        <div className="page-container">
          {projects === null ? (
            <div className="project-directory-status" role="status">Loading published projects…</div>
          ) : projects.length ? (
            <div className="project-directory">
              {projects.map((project) => (
                <a key={project.slug} className="project-card" href={`/projects/${project.slug}`}>
                  <span className="proposal-label proposal-label-green">PROJECT</span>
                  <h3>{project.title}</h3>
                  <p>{project.summary}</p>
                  <div className="project-card-footer">
                    <span className="project-card-location">{project.location || 'Location to be confirmed'}{project.timeframe ? ` · ${project.timeframe}` : ''}</span>
                    <span className="project-card-cta">Read profile <ArrowRight size={14} /></span>
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <div className="empty-state-panel">
              <span className="empty-state-icon"><Building2 size={25} /></span>
              <span className="proposal-label proposal-label-green">PROJECT DIRECTORY</span>
              <h2>No project profiles are currently published.</h2>
              <p>When a project is approved for publication, its profile will set out the purpose, location, intended participants, timeframe, partners and how progress will be measured.</p>
              <a className="button button-dark" href="/what-we-do">Explore our priorities <ArrowRight size={16} /></a>
            </div>
          )}
          <div className="project-guidance-grid">
            <article><span>01</span><h3>Purpose &amp; context</h3><p>Each project will explain the need it addresses and the community context.</p></article>
            <article><span>02</span><h3>Delivery &amp; learning</h3><p>We will share confirmed activities, timelines and what we learn along the way.</p></article>
            <article><span>03</span><h3>Progress &amp; stewardship</h3><p>Updates will connect verified results with clear information on how resources are used.</p></article>
          </div>
        </div>
      </section>
    </main>
  );
}

function ProjectDetailPage({ slug }: { slug: string }) {
  const [project, setProject] = useState<ProjectProfile | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    fetch(`/api/content/projects/${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { project?: ProjectProfile } | null) => { if (active) setProject(body?.project ?? null); })
      .catch(() => { if (active) setProject(null); });
    return () => { active = false; };
  }, [slug]);
  useEffect(() => {
    if (project) applyPageSeo({ title: `${project.title} — EVFC`, description: project.summary, pathname: window.location.pathname });
  }, [project]);
  if (project === undefined) {
    return (
      <main id="main-content" className="inner-page">
        <section className="page-section"><div className="page-container"><div className="project-directory-status" role="status">Loading project profile…</div></div></section>
      </main>
    );
  }
  if (project === null) {
    return (
      <main id="main-content" className="inner-page">
        <section className="page-section">
          <div className="page-container">
            <div className="empty-state-panel">
              <span className="empty-state-icon"><Building2 size={25} /></span>
              <span className="proposal-label proposal-label-green">PROJECTS</span>
              <h2>This project profile could not be found.</h2>
              <p>It may have been unpublished, or the address may be incorrect. Confirmed project profiles are listed on the projects page.</p>
              <a className="button button-dark" href="/projects">See all projects <ArrowRight size={16} /></a>
            </div>
          </div>
        </section>
      </main>
    );
  }
  const published = formatProjectDate(project.publishedAt);
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="PROJECT PROFILE" crumb="Projects" title={project.title} description={project.summary} />
      <section className="page-section">
        <div className="page-container">
          {project.imageUrl ? <img className="project-detail-image" src={project.imageUrl} alt="" /> : null}
          <div className="event-detail-meta">
            <div><span>LOCATION</span><strong>{project.location || 'To be confirmed'}</strong></div>
            <div><span>TIMEFRAME</span><strong>{project.timeframe || 'To be confirmed'}</strong></div>
            <div><span>PUBLISHED</span><strong>{published || 'Date to be confirmed'}</strong></div>
          </div>
          <div className="event-detail-body">{project.description}</div>
          <div className="project-detail-facts">
            {project.participants ? <div><h3>Intended participants</h3><p>{project.participants}</p></div> : null}
            {project.partners ? <div><h3>Partners</h3><p>{project.partners}</p></div> : null}
            {project.measurement ? <div><h3>How progress will be measured</h3><p>{project.measurement}</p></div> : null}
          </div>
          <div className="event-detail-footer">
            <a className="button button-outline" href="/projects">Back to all projects</a>
            <a className="button button-dark" href="/what-we-do">Explore our priorities <ArrowRight size={16} /></a>
          </div>
        </div>
      </section>
    </main>
  );
}

function CampaignsPage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="EVFC CAMPAIGNS" crumb="Campaigns" title={<>A clear purpose for <em>every appeal.</em></>} description="Every EVFC appeal should explain the need, the intended use of funds, the timeframe and how progress will be reported." />
      <section className="page-section">
        <div className="page-container">
          <div className="campaign-status-banner">
            <div className="campaign-status-icon"><Heart size={23} /></div>
            <div><span className="proposal-label proposal-label-green">CAMPAIGN DIRECTORY</span><h2>No campaign listings are available here right now.</h2><p>This page will display an appeal when its purpose, target, timeframe and payment arrangements have been confirmed and published.</p></div>
          </div>
          <div className="campaign-standards">
            <h2>What every campaign will make clear.</h2>
            <div className="campaign-standards-grid">
              <div><Check size={16} /><span>The need the appeal is designed to address</span></div>
              <div><Check size={16} /><span>Who the campaign intends to support</span></div>
              <div><Check size={16} /><span>How funds will be used and progress reported</span></div>
              <div><Check size={16} /><span>The goal, dates and verified giving total</span></div>
            </div>
            <a className="button button-dark" href="/donate">Explore giving to EVFC <ArrowRight size={16} /></a>
          </div>
          <StatusNote>We show campaign goals, amounts raised and deadlines only when an approved campaign is open and its records are available.</StatusNote>
        </div>
      </section>
    </main>
  );
}

function CouragePage() {
  return (
    <main id="main-content" className="inner-page courage-page">
      <PageHero kicker="A MESSAGE FROM EVFC" crumb="A Call for Courage" title={<>A Call for Courage,<br /><em>Unity &amp; Love Before It’s Too Late</em></>} description="We believe courage, compassion and solidarity can help build communities where every person is seen, respected and able to thrive." />
      <section className="page-section courage-section">
        <div className="page-container">
          <div className="courage-opening">
            <span className="courage-opening-mark">EVFC<br />/ VOICE</span>
            <p>At EVFC, we believe care is not a private virtue alone; it is a shared responsibility. When hardship, exclusion or injustice touches one person, its effects can reach families and communities.</p>
          </div>
          <figure className="editorial-image courage-editorial-image">
            <img src="/images/courage-nigeria-community.jpg" alt="A group of children laughing and playing together in a Nigerian village" loading="lazy" />
            <figcaption>Children sharing a joyful moment in a Nigerian community. <a href="https://www.pexels.com/search/nigerian%20kids/" target="_blank" rel="noopener noreferrer">Photo via Pexels</a></figcaption>
          </figure>
          <div className="courage-reading-layout">
            <aside className="courage-rail">
              <span className="courage-rail-kicker">THE HEART OF OUR MESSAGE</span>
              <blockquote>A society is strongest when it safeguards the dignity of every person.</blockquote>
              <span className="courage-rail-rule" />
              <span className="courage-rail-note">ONE WORLD.<br />SHARED RESPONSIBILITY.</span>
            </aside>
            <article className="courage-article">
              <p className="courage-article-kicker">COURAGE · UNITY · LOVE</p>
              <p>There has never been a more important time to have the courage of our convictions. We face more than a crisis of resources or opportunity: we face a crisis of conscience. Somewhere along the way, we forgot something essential — <strong>we need each other.</strong> Looking out for one another is not simply a kindness. It is how we survive and flourish together.</p>
              <p>If the least of us is not cared for, the best of us will not survive. Success, wealth and influence cannot insulate anyone from the consequences of a community left to struggle. When one person is pushed aside, the whole community is made less safe, less just and less whole.</p>
              <h2>One world. <em>Many ways to belong.</em></h2>
              <p>This is one world, and it is a small one. Across continents, people speak different languages, practise different faiths and carry different traditions. Yet beneath those differences are shared hopes: safety, belonging, a fair chance and a future for the people we love. We are not as far apart as we have been taught to believe.</p>
              <p>Our connections are closer than ever. That asks something of us: to meet one another with respect, and to loosen our grip on status, material wealth and superficial pride. Those things matter little when a neighbour is in crisis and we have the chance to help.</p>
              <p>The greatest mistake is staying silent when we know something is wrong. Looking away can give injustice room to grow. Courage is not reserved for grand gestures; often it is the ordinary decision to speak honestly, stand beside someone and do what is right even when nobody is watching.</p>
              <h2>Children remind us <em>how it begins.</em></h2>
              <p>Imagine children from every part of the world sharing one room: different races, colours, languages and traditions. You would see them playing, helping, laughing and learning together. They would not begin with a verdict about who belongs. They would begin with curiosity.</p>
              <p>Division is learned. Fear and prejudice are passed on when we teach children to see “us” and “them” where there is, in truth, only us. We adults could learn from their openness: our differences need not prevent connection, and community is something we make together.</p>
              <blockquote className="courage-pullquote">“If the least of us is not cared for, then the best of us <em>will not survive.</em>”</blockquote>
              <h2>Turn belief into <em>everyday courage.</em></h2>
              <p>It is easy to be consumed by bills, work and obligations. But we were never meant to live as isolated people chasing private glory. We are made to build community, support one another and lift each other up. When one of us succeeds, the whole community gains; when one of us falls, we all feel the consequences.</p>
              <p>So this is a call to you: speak up when something is not right. Lend a hand when someone needs it. Love not only those who look or live like you, but also those whose experiences seem unfamiliar. Those differences are smaller than the humanity we share.</p>
              <p>The world does not need more people chasing wealth, fame or power. It needs people with the courage to care — the courage to say, “This is wrong, and I will not allow it to continue,” and then to act with compassion, fairness and resolve.</p>
              <p>If you see someone hurting, help them. If you see injustice, call it out. If you see division, be the bridge. And if you are afraid to speak, speak anyway. Your voice matters more than you think.</p>
              <p>Because if the least of us is not cared for, the best of us will not survive. <strong>The time for courage is now.</strong></p>
            </article>
          </div>
          <div className="courage-endnote">
            <span className="eyebrow eyebrow-light"><span className="eyebrow-line" /> THE TIME FOR COURAGE IS NOW</span>
            <h2>Care is a choice we make <em>together.</em></h2>
            <p>Listen. Speak up. Lend a hand. Build communities where people can count on one another.</p>
            <div className="courage-end-actions">
              <a className="button button-gold" href="/volunteer">Explore volunteering <ArrowUpRight size={15} /></a>
              <a className="button button-outline-light" href="/donate">Support EVFC <ArrowRight size={15} /></a>
              <a className="courage-text-link" href="/mission">Read our mission &amp; vision <ArrowUpRight size={15} /></a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
function JusticePage() {
  return (
    <main id="main-content" className="inner-page justice-page">
      <PageHero
        kicker="JUSTICE & HUMAN DIGNITY"
        crumb="Standing for Justice"
        title={<>Standing for Justice<br /><em>Fairness. Dignity. Due process.</em></>}
        description="EVFC advocates against unjust incarceration and for a fairer approach that recognises human dignity, individual circumstances and the wider impact on families and communities."
      />
      <section className="page-section justice-section">
        <div className="page-container">
          <div className="justice-disclosure" role="note">
            <span className="justice-disclosure-icon"><ShieldCheck size={19} /></span>
            <div>
              <strong>Our position and scope</strong>
              <p>This page expresses EVFC’s advocacy position. We do not provide legal advice, representation or casework through this website. The information here is not a substitute for advice from a qualified legal professional.</p>
            </div>
          </div>

          <div className="justice-opening">
            <span className="justice-opening-index">A STATEMENT ON FAIRNESS</span>
            <p>Justice should protect people and <em>strengthen communities.</em></p>
            <span className="justice-opening-rule" />
          </div>

          <figure className="editorial-image justice-editorial-image">
            <img src="/images/justice-abuja-high-court.jpg" alt="The Federal High Court Complex in Abuja, Nigeria" loading="lazy" />
            <figcaption>A symbol of our shared hope for justice that is fair, accessible and grounded in dignity. <a href="/image-credits.html">Image credits</a></figcaption>
          </figure>
          <div className="justice-reading-layout">
            <aside className="justice-rail" aria-label="Justice advocacy principle">
              <span className="justice-rail-kicker">THE PRINCIPLE</span>
              <blockquote>“Rehabilitation over punishment. Fairness over bureaucracy.”</blockquote>
              <span className="justice-rail-rule" />
              <span className="justice-rail-note">EMPATHY · VISION<br />FAIRNESS · COMMITMENT</span>
            </aside>

            <article className="justice-article">
              <p className="justice-article-kicker">EVFC · STANDING FOR JUSTICE</p>
              <p>Injustice thrives when good people stay silent. Across the world, people can be incarcerated for minor, nonviolent offences or for circumstances rooted in poverty and survival. A sentence can separate families, interrupt livelihoods and leave communities carrying the consequences long after a person returns home.</p>
              <p>Justice should protect due process, equality before the law and proportionate responses. A minor offence or inability to pay a fine should never make a person’s dignity invisible. We believe communities need informed advocacy and thoughtful reform that respond to harm without deepening it.</p>

              <h2>Minor offences.<br /><em>Major consequences.</em></h2>
              <div className="justice-case-note" role="note">
                <span className="justice-case-label">HYPOTHETICAL SCENARIO · NOT AN EVFC CASE</span>
                <p>Imagine Maria, a single parent, jailed for six months over unpaid parking tickets. A financial setback becomes an unpayable fine; incarceration then separates her from her children and puts her work and housing at risk. This composite illustration is hypothetical, not a verified case or a claim about an actual person or EVFC service.</p>
                <p className="justice-case-disclaimer">Every matter requires individual assessment, due process and advice from a qualified legal professional. EVFC does not provide legal representation or casework through this website.</p>
              </div>
              <p>Stories like this illustrate how financial hardship can become a cycle: fines grow, options narrow and punishment compounds the original strain. Such systems can disproportionately affect marginalised communities and perpetuate poverty and inequality. Responses should account for circumstances and avoid consequences that far outweigh the harm.</p>

              <h2>Why we must stand <em>for justice.</em></h2>
              <p>Unjust incarceration reaches beyond the individual. Children may lose a parent’s daily care, people can lose jobs and housing, and communities lose neighbours and contributors. Public resources are spent on imprisonment where proportionate alternatives may better support safety, accountability and rehabilitation.</p>
              <p>Advocating for fair treatment is not only about one person; it is a commitment to a society where rights are respected, institutions are trusted and no one is defined only by their worst moment or their inability to pay.</p>
              <div className="justice-impact-grid">
                <article>
                  <span>01 / PEOPLE &amp; FAMILIES</span>
                  <h3>Protect dignity</h3>
                  <p>Every person deserves due process and treatment that recognises their humanity and circumstances.</p>
                </article>
                <article>
                  <span>02 / COMMUNITIES</span>
                  <h3>Prevent deeper hardship</h3>
                  <p>Proportionate responses can help avoid compounding financial strain and family disruption.</p>
                </article>
                <article>
                  <span>03 / PUBLIC RESPONSIBILITY</span>
                  <h3>Build fair institutions</h3>
                  <p>Transparent, consistent systems strengthen public trust and equal treatment under the law.</p>
                </article>
              </div>

              <blockquote className="justice-pullquote">“Advocate persistently, knowing that lasting change takes <em>time and dedication.</em>”</blockquote>

              <h2>The EVFC framework <em>for advocacy.</em></h2>
              <p>The EVFC framework — Empathy, Vision, Fairness and Commitment — is a practical lens for advocacy. These principles keep lived experience in view while helping us work toward a justice system that is more humane and equitable.</p>
              <div className="justice-framework-grid">
                <article>
                  <span className="justice-framework-index">01</span>
                  <span className="justice-framework-label">EMPATHY</span>
                  <h3>Understand the human story</h3>
                  <p>Understand the human stories behind the statistics, including the pain of family separation and the lasting effects of a minor offence.</p>
                </article>
                <article>
                  <span className="justice-framework-index">02</span>
                  <span className="justice-framework-label">VISION</span>
                  <h3>Imagine a fairer system</h3>
                  <p>Envision a system that prioritises rehabilitation over punishment and fairness over bureaucracy, while protecting rights and public safety.</p>
                </article>
                <article>
                  <span className="justice-framework-index">03</span>
                  <span className="justice-framework-label">FAIRNESS</span>
                  <h3>Stand for equal treatment</h3>
                  <p>Advocate for equitable treatment under the law regardless of race, class or background, with decisions that are consistent and proportionate.</p>
                </article>
                <article>
                  <span className="justice-framework-index">04</span>
                  <span className="justice-framework-label">COMMITMENT</span>
                  <h3>Stay with the work</h3>
                  <p>Keep advocating with care and persistence, recognising that lasting reform takes time, collaboration and dedication.</p>
                </article>
              </div>
              <p className="justice-editor-note">This statement sets out EVFC’s advocacy position. It does not describe an active legal service or provide guidance on an individual case.</p>
            </article>
          </div>

          <div className="justice-endnote">
            <span className="eyebrow eyebrow-light"><span className="eyebrow-line" /> STANDING FOR JUSTICE</span>
            <h2>Empathy, fairness and <em>the courage to act.</em></h2>
            <p>If you or someone you know in Nigeria is affected by injustice or unjust incarceration, please contact EVFC. We are ready to stand by you, listen with care and explore appropriate ways to support the call for fair treatment and human dignity.</p>
            <div className="justice-end-actions">
              <a className="button button-gold" href="/contact">Contact us about a justice concern <ArrowRight size={15} /></a>
              <a className="button button-outline-light" href="/a-call-for-courage">Read our call for courage <ArrowUpRight size={15} /></a>
              <a className="courage-text-link" href="/mission">Read our mission &amp; vision <ArrowRight size={15} /></a>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
function StoriesPage() {
  return <main id="main-content" className="inner-page"><PageHero kicker="STORIES FROM OUR COMMUNITY" crumb="Stories" title={<>Stories that honour <em>the people in them.</em></>} description="We share stories with accuracy, informed consent and respect for each person’s agency, privacy and dignity." /><section className="page-section"><div className="page-container stories-page-grid"><div className="story-principles"><p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR STORY STANDARD</p><h2>People are never <em>props.</em></h2><p>We share community stories only when details have been checked, consent is informed and each person’s dignity is protected.</p><div className="principle-list"><div><span>01</span><strong>Consent, first</strong><p>Clear permission for words, images and the context in which they appear.</p></div><div><span>02</span><strong>Context, always</strong><p>Accurate descriptions that avoid simplifying people’s lives into a fundraising hook.</p></div><div><span>03</span><strong>Outcomes, verified</strong><p>Any result or impact claim supported by an appropriate record.</p></div></div></div><div className="empty-state-panel story-empty-panel"><span className="empty-state-icon"><BookOpen size={24} /></span><span className="proposal-label proposal-label-green">FEATURED REFLECTION</span><h2>A Call for Courage, Unity &amp; Love Before It’s Too Late</h2><p>A reflection on shared humanity, the courage to care and the responsibility to stand up for one another.</p><a className="button button-dark" href="/a-call-for-courage">Read the call <ArrowRight size={15} /></a><p className="story-no-case-studies">Beneficiary stories will be published only when facts and informed consent are confirmed.</p></div></div></section></main>;
}

function VolunteerPage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="VOLUNTEER WITH EVFC" crumb="Volunteer" title={<>Bring your skills.<br /><em>Strengthen community.</em></>} description="We value people who share our commitment to dignity, opportunity and practical community support." />
      <section className="page-section">
        <div className="page-container involvement-page-grid">
          <div className="involvement-page-copy">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> VOLUNTEERING AT EVFC</p>
            <h2>Good work is built <em>together.</em></h2>
            <p>When recruitment opens, we will publish clear roles that match our priorities and respect each person’s time, skills and experience. Role expectations, safeguarding requirements and the support available will be set out before applications begin.</p>
            <div className="involvement-checklist">
              <div><Check size={15} /> Clear role descriptions and time commitments</div>
              <div><Check size={15} /> Appropriate safeguarding and screening processes</div>
              <div><Check size={15} /> Named supervision and ongoing support</div>
              <div><Check size={15} /> Secure and respectful handling of applicant information</div>
            </div>
            <StatusNote>Formal recruitment is not open yet — registering your interest is not an application. Our team reviews every submission before confirmed roles are published.</StatusNote>
          </div>
          <InterestForm mode="volunteer" />
        </div>
      </section>
    </main>
  );
}

function PartnersPage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="PARTNER WITH EVFC" crumb="Partners" title={<>Purpose grows when <em>we work together.</em></>} description="We value collaboration with organisations, institutions and community groups that share our commitment to human dignity and opportunity." />
      <section className="page-section">
        <div className="page-container involvement-page-grid">
          <div className="involvement-page-copy">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> PARTNERSHIPS</p>
            <h2>Start with shared <em>values.</em></h2>
            <p>We believe strong partnerships are built on shared purpose, mutual respect and clear accountability. As our programme plans and partnership criteria are confirmed, we will publish opportunities and explain how to explore collaboration with EVFC.</p>
            <div className="partner-types">
              <span>Community collaboration</span><span>Institutional partnership</span><span>Corporate social impact</span><span>Campaign sponsorship</span>
            </div>
            <StatusNote>EVFC has no open partnership call on this page at present. No affiliation, endorsement or agreement is implied by this list of possible collaboration areas. Enquiries are reviewed by our team and do not create any partnership.</StatusNote>
          </div>
          <InterestForm mode="partner" />
        </div>
      </section>
    </main>
  );
}

function FundraisePage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="FUNDRAISE FOR EVFC" crumb="Fundraise" title={<>Bring people together <em>for good.</em></>} description="Community fundraising can help advance a shared purpose when it is authorised, transparent and carefully managed." />
      <section className="page-section">
        <div className="page-container">
          <PageIntro kicker="FUNDRAISING WITH EVFC" title={<>Every appeal must be <em>safe and accountable.</em></>}>
            <p>We want supporters to have clear guidance before raising funds in EVFC’s name. Any authorised fundraiser must connect to a confirmed purpose, use approved materials and explain how contributions are handled.</p>
            <p>Fundraising pages, matching gifts and peer-to-peer campaigns are not currently open through this website.</p>
          </PageIntro>
          <div className="fundraise-steps">
            <article><span>01</span><h3>Confirm the purpose</h3><p>Raise funds only for a purpose or campaign authorised by EVFC.</p></article>
            <article><span>02</span><h3>Use approved materials</h3><p>Share accurate campaign information and the official giving route.</p></article>
            <article><span>03</span><h3>Report responsibly</h3><p>Share confirmed progress and handle contributions transparently.</p></article>
          </div>
          <div className="fundraise-note"><ShieldCheck size={20} /><p><strong>Fundraising through this website is not currently open.</strong><br />Please do not create or circulate an EVFC fundraising page without written authorisation.</p></div>
          <a className="button button-dark" href="/donate">Explore giving to EVFC <ArrowRight size={16} /></a>
        </div>
      </section>
    </main>
  );
}

/** External links open safely in a new tab; internal site links (such as demo registrations to /contact) navigate in place. */
const eventActionLinkProps = (url: string) => (/^https?:\/\//i.test(url) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/**
 * Meeting links open in a new tab on the live site, but in the same tab when
 * the site is embedded in an iframe (such as the Arena preview), where
 * popup/new-tab navigation can be blocked and the click appears dead.
 */
const meetingLinkProps = (url: string) => (/^https?:\/\//i.test(url) && (typeof window === 'undefined' || window.self === window.top) ? { target: '_blank', rel: 'noopener noreferrer' } : {});

function EventCard({ event, now }: { event: PublicEvent; now: number }) {
  const status = getEventDisplayStatus(event, now);
  const timeZone = eventTimeZone(event);
  const visitorZone = getVisitorTimeZone();
  const registerLabel = status === 'LIVE_NOW' ? 'Join Event' : 'Register';
  return (
    <article className={`event-card event-card-${status.toLowerCase()}`}>
      <div className="event-card-media">
        {event.imageUrl
          ? <img src={event.imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
          : <span className="event-card-media-placeholder" aria-hidden="true"><CalendarDays size={34} /></span>}
        <span className="event-date-badge" aria-hidden="true"><strong>{eventDayBadge(event.startsAt, timeZone)}</strong><span>{eventMonthBadge(event.startsAt, timeZone)}</span></span>
        <EventStatusBadge status={status} />
      </div>
      <div className="event-card-body">
        <p className="event-card-meta">
          <time dateTime={event.startsAt}>{formatEventWhen(event)}</time>
          {event.location && <><span aria-hidden="true"> · </span><MapPin size={12} aria-hidden="true" /> {event.location}</>}
        </p>
        {visitorZone !== timeZone && (
          <p className="event-local-time">Your time: {formatEventStartInZone(event.startsAt, visitorZone)}</p>
        )}
        <h3>{event.title}</h3>
        {event.summary && <p className="event-card-summary">{event.summary}</p>}
        <EventCountdown event={event} now={now} />
        <div className="event-card-actions">
          <a className="text-link" href={`/events/${event.slug}`}>View Event</a>
          {status !== 'ENDED' && event.meetingUrl && <a className="button button-outline" href={event.meetingUrl} {...meetingLinkProps(event.meetingUrl)}>Join Online Event</a>}
          {status !== 'ENDED' && event.registrationUrl && <a className="button button-dark" href={event.registrationUrl} {...eventActionLinkProps(event.registrationUrl)}>{registerLabel}</a>}
          {status !== 'ENDED' && <a className="button button-gold" href="/donate">Donate to Support</a>}
        </div>
      </div>
    </article>
  );
}

function EventsPage({ events = null }: { events?: PublicEvent[] | null }) {
  const list = events || [];
  const now = useNow();
  const upcoming = list.filter((event) => getEventDisplayStatus(event, now) !== 'ENDED').sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  const past = list.filter((event) => getEventDisplayStatus(event, now) === 'ENDED').sort((left, right) => Date.parse(right.startsAt) - Date.parse(left.startsAt));
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="EVFC EVENTS" crumb="Events" title={<>Come together with <em>purpose.</em></>} description="We aim to create space for learning, connection and practical action in support of stronger communities." />
      <section className="page-section">
        <div className="page-container">
          {!list.length ? (
            <div className="empty-state-panel">
              <span className="empty-state-icon"><CalendarDays size={25} /></span>
              <span className="proposal-label proposal-label-green">EVENTS &amp; GATHERINGS</span>
              <h2>No confirmed EVFC events are listed here yet.</h2>
              <p>We will publish event dates, venues, registration details and accessibility information once each gathering is confirmed.</p>
              <a className="button button-dark" href="/contact">Contact EVFC <ArrowRight size={16} /></a>
            </div>
          ) : (
            <>
              {upcoming.length > 0 && <div className="event-section"><h2 className="section-subheading">Upcoming events</h2><div className="event-list">{upcoming.map((event) => <EventCard key={event.slug} event={event} now={now} />)}</div></div>}
              {past.length > 0 && <div className="event-section"><h2 className="section-subheading">Past events</h2><div className="event-list event-list-past">{past.map((event) => <EventCard key={event.slug} event={event} now={now} />)}</div></div>}
              {!upcoming.length && <div className="event-section"><div className="empty-state-panel"><span className="empty-state-icon"><CalendarDays size={25} /></span><span className="proposal-label proposal-label-green">EVENTS &amp; GATHERINGS</span><h2>No upcoming events are confirmed yet.</h2><p>New dates will be published here once each gathering is confirmed. Past events are listed below.</p><a className="button button-dark" href="/contact">Contact EVFC <ArrowRight size={16} /></a></div></div>}
            </>
          )}
          <div className="events-guidance"><span><MapPin size={17} /></span><p>Every event notice will include location and access information.</p><span><CalendarDays size={17} /></span><p>Dates and registration details will be shared only after confirmation.</p></div>
        </div>
      </section>
    </main>
  );
}

function EventDetailPage({ event }: { event: PublicEvent }) {
  const now = useNow();
  const status = getEventDisplayStatus(event, now);
  const timeZone = eventTimeZone(event);
  const visitorZone = getVisitorTimeZone();
  const registerLabel = status === 'LIVE_NOW' ? 'Join Event' : 'Register';
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="EVFC EVENTS" crumb="Events" title={event.title} description={event.summary || 'Confirmed event details from EVFC.'} />
      <section className="page-section">
        <div className="page-container event-detail">
          {event.imageUrl && <div className="event-detail-banner"><img src={event.imageUrl} alt="" decoding="async" referrerPolicy="no-referrer" /></div>}
          <div className="event-detail-meta">
            <div><span>DATE &amp; TIME</span><strong><time dateTime={event.startsAt}>{formatEventWhen(event)}</time></strong></div>
            <div><span>STATUS</span><strong><EventStatusBadge status={status} /></strong></div>
            <div><span>EVENT TIMEZONE</span><strong>{timeZone} ({timeZoneAbbreviation(event.startsAt, timeZone)})</strong></div>
            {visitorZone !== timeZone && <div><span>YOUR LOCAL TIME</span><strong>{formatEventStartInZone(event.startsAt, visitorZone)}</strong></div>}
            <div><span>LOCATION</span><strong>{event.location || 'To be confirmed'}</strong></div>
            {event.address && <div><span>ADDRESS &amp; ACCESS</span><strong>{event.address}</strong></div>}
            {status !== 'ENDED' && event.meetingUrl && <div><span>ONLINE EVENT</span><strong><a href={event.meetingUrl} {...meetingLinkProps(event.meetingUrl)}><Globe2 size={13} /> Join the online event</a></strong></div>}
            {status !== 'ENDED' && event.registrationUrl && <div><span>REGISTRATION</span><strong><a href={event.registrationUrl} {...eventActionLinkProps(event.registrationUrl)}>{registerLabel === 'Join Event' ? 'Join this event' : 'Register for this event'} <ArrowUpRight size={13} /></a></strong></div>}
          </div>
          <EventCountdown event={event} now={now} variant="detail" />
          {event.description && <div className="event-detail-body">{event.description}</div>}
          <div className="event-detail-footer">
            <a className="text-link" href="/events"><ArrowRight size={14} /> Back to all events</a>
            {status !== 'ENDED' && event.meetingUrl && <a className="button button-outline" href={event.meetingUrl} {...meetingLinkProps(event.meetingUrl)}><Globe2 size={14} /> Join Online Event</a>}
            {status !== 'ENDED' && event.registrationUrl && <a className="button button-dark" href={event.registrationUrl} {...eventActionLinkProps(event.registrationUrl)}>{registerLabel} <ArrowUpRight size={14} /></a>}
            {status !== 'ENDED' && <a className="button button-gold" href="/donate"><Heart size={14} /> Donate to Support This Event</a>}
          </div>
        </div>
      </section>
    </main>
  );
}

function EventDetailLoading() {
  return <main id="main-content" className="inner-page"><section className="page-section"><div className="page-container"><div className="empty-state-panel"><span className="empty-state-icon"><CalendarDays size={25} /></span><h2>Loading event…</h2></div></div></section></main>;
}

function EventNotFound() {
  return (
    <main id="main-content" className="inner-page">
      <section className="page-section">
        <div className="page-container">
          <div className="empty-state-panel">
            <span className="empty-state-icon"><CalendarDays size={25} /></span>
            <span className="proposal-label proposal-label-green">EVENTS</span>
            <h2>This event could not be found.</h2>
            <p>It may have been unpublished, or the address may be incorrect. All confirmed events are listed on the events page.</p>
            <a className="button button-dark" href="/events">See all events <ArrowRight size={16} /></a>
          </div>
        </div>
      </section>
    </main>
  );
}

function NewsPage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="NEWS &amp; INSIGHTS" crumb="News & articles" title={<>Updates worth <em>your attention.</em></>} description="Here we share announcements, perspectives and verified updates from EVFC’s work and community." />
      <section className="page-section">
        <div className="page-container news-page-layout">
          <div className="news-feature-empty">
            <span className="proposal-label proposal-label-green">FROM EVFC</span>
            <h2>No EVFC articles are listed here yet.</h2>
            <p>We will share useful, accurate updates when we have confirmed information to report. We will add context to each article and correct significant errors as soon as practicable.</p>
            <a className="text-link" href="/stories">Read how we share stories <ArrowUpRight size={15} /></a>
          </div>
          <aside className="news-sidebar">
            <span className="eyebrow eyebrow-green"><span className="eyebrow-line" /> OUR EDITORIAL STANDARD</span>
            <h3>Useful. Accurate. Human.</h3>
            <p>We communicate with care, name the context and distinguish confirmed information from opinion.</p>
            <a href="/impact">Explore accountability <ArrowRight size={14} /></a>
            <a href="/events">See EVFC events <ArrowRight size={14} /></a>
          </aside>
        </div>
      </section>
    </main>
  );
}

const galleryImages = [
  { url: 'https://images.unsplash.com/photo-1488521787991-ed7bbaae773c?auto=format&fit=crop&w=1000&q=85', alt: 'Illustrative image of children outdoors', label: 'A moment of possibility' },
  { url: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?auto=format&fit=crop&w=1000&q=85', alt: 'Illustrative classroom scene', label: 'Space to learn' },
  { url: 'https://images.unsplash.com/photo-1509099836639-18ba1795216d?auto=format&fit=crop&w=1000&q=85', alt: 'Illustrative portrait of young people', label: 'The promise of tomorrow' },
  { url: 'https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=1000&q=85', alt: 'Illustrative image of a community working together', label: 'Stronger together' },
  { url: 'https://images.unsplash.com/photo-1469571486292-0ba58a3f068b?auto=format&fit=crop&w=1000&q=85', alt: 'Illustrative image of people joining hands', label: 'Care in community' },
];

function GalleryPage({ images = null }: { images?: PublicGalleryImage[] | null }) {
  const list = images || [];
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="EVFC GALLERY" crumb="Gallery" title={<>A visual space for <em>careful storytelling.</em></>} description="We believe images should honour people, reflect their context and be shared only with informed consent." />
      <section className="page-section">
        <div className="page-container">
          {list.length ? (
            <>
              <div className="gallery-grid">{list.map((image, index) => <figure className="gallery-tile" key={image.id}><img src={image.imageUrl} alt={image.altText} loading="lazy" /><figcaption><span>EVFC PHOTOGRAPHY · {String(index + 1).padStart(2, '0')}</span><strong>{image.caption || image.altText}</strong></figcaption></figure>)}</div>
              <StatusNote>These photographs are published with accurate captions, appropriate context and documented consent.</StatusNote>
            </>
          ) : (
            <>
              <div className="gallery-notice"><Sparkles size={19} /><p><strong>Illustrative photography.</strong> The images on this page are stock photographs. They do not depict EVFC programmes, participants or partner communities.</p></div>
              <div className="gallery-grid">{galleryImages.map((image, index) => <figure className={`gallery-tile gallery-tile-${index + 1}`} key={image.url}><img src={image.url} alt={image.alt} loading="lazy" /><figcaption><span>ILLUSTRATIVE · {String(index + 1).padStart(2, '0')}</span><strong>{image.label}</strong></figcaption></figure>)}</div>
              <StatusNote>We will publish EVFC photography with accurate captions, appropriate context and documented consent.</StatusNote>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function ContactPage() {
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="CONTACT EVFC" crumb="Contact" title={<>A conversation begins <em>with listening.</em></>} description="Reach the Elegant Vision Foundation & Charity team using the details below, or send a direct message." />
      <section className="page-section">
        <div className="page-container contact-page-grid">
          <div className="contact-info-panel">
            <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> GET IN TOUCH</p>
            <h2>We are here to <em>listen and respond.</em></h2>
            <p>Connect with our team directly by email, telephone, or visit our office in Gwarinpa Estate, Abuja.</p>
            <div className="contact-detail-pending"><span><Mail size={18} /></span><div><strong>Email</strong><p><a href="mailto:ngo@elegantcharity.org">ngo@elegantcharity.org</a></p></div></div>
            <div className="contact-detail-pending"><span><Phone size={18} /></span><div><strong>Telephone</strong><p><a href="tel:+2349048839038">+234 904 883 9038</a></p></div></div>
            <div className="contact-detail-pending"><span><MapPin size={18} /></span><div><strong>Office</strong><p>4C46+V7X, Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, Federal Capital Territory</p></div></div>
            <StatusNote>Reach out regarding education, health, women and youth empowerment, partnerships, or volunteering.</StatusNote>
          </div>
          <InterestForm mode="contact" />
        </div>
      </section>
      <section className="contact-map-section" aria-labelledby="contact-map-heading">
        <div className="page-container">
          <div className="contact-map-section-head">
            <div>
              <p className="eyebrow eyebrow-green"><span className="eyebrow-line" /> FIND OUR OFFICE</p>
              <h2 id="contact-map-heading">Visit us in <em>Gwarinpa Estate, Abuja.</em></h2>
            </div>
            <a
              href={MAP_EXTERNAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="contact-map-section-link"
            >
              Open in Google Maps <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="contact-map-frame">
            <iframe
              src={MAP_EMBED_URL}
              title="EVFC office location map — Tai Solarin Ave, Gwarinpa Estate, Abuja"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
            <div className="contact-map-frame-bar">
              <div>
                <strong><MapPin size={15} aria-hidden="true" /> Elegant Vision Foundation &amp; Charity</strong>
                <span>{OFFICE_ADDRESS}</span>
              </div>
              <div className="contact-map-frame-contacts">
                <a href="tel:+2349048839038">+234 904 883 9038</a>
                <a href="mailto:ngo@elegantcharity.org">ngo@elegantcharity.org</a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function PolicyPage({ policy }: { policy: 'privacy' | 'safeguarding' | 'donation-policy' }) {
  const copy = {
    privacy: { label: 'PRIVACY & DATA', crumb: 'Privacy policy', description: 'We take the privacy and dignity of everyone who engages with EVFC seriously.' },
    safeguarding: { label: 'SAFEGUARDING', crumb: 'Safeguarding', description: 'Safety, respect and protection from harm must guide every interaction with people and communities.' },
    'donation-policy': { label: 'GIVING WITH CONFIDENCE', crumb: 'Donation policy', description: 'We are committed to clear, responsible and respectful stewardship of every contribution.' },
  }[policy];
  const title = policy === 'privacy' ? <>Your privacy, treated with <em>care.</em></> : policy === 'safeguarding' ? <>Safety and dignity <em>come first.</em></> : <>Every gift deserves <em>clear terms.</em></>;
  const requirements = policy === 'privacy'
    ? ['What information we collect and why', 'How information is protected and how long it is kept', 'How you can access, correct or raise a concern about your information']
    : policy === 'safeguarding'
      ? ['Who is responsible for safeguarding and reporting concerns', 'How we protect children and adults at risk', 'How we obtain consent and use images safely']
      : ['Which payment methods and giving types are accepted', 'How refunds, cancellations and failed payments are handled', 'How currencies, fees and designated gifts are treated'];
  const currentNotice = policy === 'privacy'
    ? 'The contact, volunteer, partner and email-update sections on this website do not have submission forms. When online giving is enabled, details entered into the donation form are sent to EVFC to set up and record the gift; information needed to process checkout is sent to the selected payment provider (for example Flutterwave, PayPal, Stripe or Paystack), where card details are entered rather than on this website. Staff and donor sign-in are enabled only after required database, site-origin and email-delivery settings are configured; donor sign-in uses a one-time email link. This notice is not a complete privacy policy and does not yet set out approved retention periods or data-rights procedures.'
    : policy === 'safeguarding'
      ? 'No dedicated safeguarding reporting form or contact is published on this website. Volunteer recruitment is not open here, and the volunteer and partner pages do not collect applications. If someone is in immediate danger, contact local emergency services or an appropriate local safeguarding authority.'
      : 'When online giving is enabled, this website supports one-time hosted checkout through the enabled payment providers; recurring gifts appear only where a provider supports them. Card details are entered on the payment provider’s checkout, not on this website. Confirmed gifts receive a receipt number, and email receipts are sent when delivery is configured. Refunds are performed in the provider dashboard and synced to this site after server-side verification. Check any published campaign terms before giving.';
  const policyName = policy === 'privacy' ? 'privacy notice' : policy === 'safeguarding' ? 'safeguarding policy' : 'donation terms';
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker={copy.label} crumb={copy.crumb} title={title} description={copy.description} />
      <section className="page-section">
        <div className="page-container">
          <div className="policy-status-card">
            <span className="policy-status-icon"><ShieldCheck size={23} /></span>
            <div><span className="proposal-label proposal-label-green">POLICY STATUS</span><h2>Our official {policyName} is not yet approved for publication.</h2><p>This page explains the information our {policyName} will cover. It is a status notice, not an approved policy or a substitute for legal advice.</p></div>
          </div>
          <div className="policy-current-disclosure" role="note"><span className="proposal-label proposal-label-green">WHAT THIS MEANS TODAY</span><p>{currentNotice}</p></div>
          <div className="policy-requirements"><h3>Our published policy will explain:</h3>{requirements.map((item) => <div key={item}><Check size={15} /><span>{item}</span></div>)}</div>
          <StatusNote>We will publish the final policy after it has been reviewed and approved. Until then, this notice does not replace a complete, approved policy.</StatusNote>
        </div>
      </section>
    </main>
  );
}

function DonationResultPage({ cancelled = false }: { cancelled?: boolean }) {
  const reference = new URLSearchParams(window.location.search).get('reference') || '';
  const [state, setState] = useState<'loading' | 'confirmed' | 'pending' | 'failed' | 'refunded' | 'cancelled' | 'unavailable'>('loading');
  const [result, setResult] = useState<{ reference: string; status: string; currency: Currency; amountMinor: string; designation: string; provider?: string | null; receiptNumber?: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    if (cancelled) { setState('cancelled'); return () => { active = false; }; }
    if (!reference) { setState('unavailable'); return () => { active = false; }; }
    setState('loading');
    fetch(`/api/donations/verify?reference=${encodeURIComponent(reference)}`, { cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || 'Verification is not available.');
        return payload as { reference: string; status: string; currency: Currency; amountMinor: string; designation: string; provider?: string | null; receiptNumber?: string | null };
      })
      .then((payload) => {
        if (!active) return;
        setResult(payload);
        setState(payload.status === 'SUCCEEDED' ? 'confirmed' : payload.status === 'REFUNDED' ? 'refunded' : payload.status === 'FAILED' || payload.status === 'CANCELLED' ? 'failed' : 'pending');
      })
      .catch(() => { if (active) setState('unavailable'); });
    return () => { active = false; };
  }, [attempt, cancelled, reference]);

  const title = state === 'confirmed' ? <>Your gift is <em>confirmed.</em></> : state === 'refunded' ? <>Your gift was <em>refunded.</em></> : state === 'cancelled' ? <>You can return <em>whenever you’re ready.</em></> : state === 'failed' ? <>Payment was not <em>confirmed.</em></> : state === 'pending' || state === 'loading' ? <>Checking your <em>gift status.</em></> : <>We couldn’t verify <em>that payment.</em></>;
  const description = state === 'confirmed' ? 'The payment provider has confirmed this transaction. Thank you for your generosity.' : state === 'refunded' ? 'Our payment records show this gift as refunded. For help, use the current public contact details in the site footer.' : state === 'cancelled' ? 'No payment confirmation was received. You can return to the giving page if you would like to try again.' : state === 'failed' ? 'The payment provider did not confirm this transaction. If you believe this is an error, check with your payment provider before retrying.' : state === 'pending' || state === 'loading' ? 'We are checking the payment directly with the provider. Please wait before trying again.' : 'This page cannot confirm a payment unless the server can verify it with the payment provider.';
  const amountMajor = result ? Number(result.amountMinor) / 100 : 0;
  return <main id="main-content" className="inner-page donation-result-page"><PageHero kicker="DONATION STATUS" crumb="Donation status" title={title} description={description} /><section className="page-section"><div className="page-container donation-result-wrap"><div className={`donation-result-card result-${state}`}><span className="result-icon">{state === 'confirmed' ? <Check size={24} /> : state === 'loading' || state === 'pending' ? <Wallet size={24} /> : <CircleHelp size={24} />}</span><p className="proposal-label proposal-label-green">{state === 'confirmed' ? 'PAYMENT CONFIRMED BY PROVIDER' : state === 'refunded' ? 'REFUND RECORDED' : state === 'loading' ? 'VERIFYING WITH PROVIDER' : state === 'pending' ? 'PAYMENT IS STILL PENDING' : state === 'cancelled' ? 'CHECKOUT NOT COMPLETED' : 'STATUS NOT CONFIRMED'}</p><h2>{state === 'confirmed' ? 'Thank you for your generosity.' : state === 'refunded' ? 'The refunded status is recorded.' : state === 'loading' ? 'Please wait while we verify.' : state === 'pending' ? 'Your payment is still processing.' : state === 'cancelled' ? 'No charge has been confirmed.' : 'No successful payment is recorded.'}</h2><p>{state === 'confirmed' ? 'Your payment is confirmed. A receipt has been emailed to the donor email address when delivery is configured; keep the reference and receipt number above for your records.' : state === 'refunded' ? 'This refund status was verified against the EVFC payment record.' : state === 'loading' ? 'This page will show success only after a server-side provider verification.' : state === 'pending' ? 'Do not submit another payment while the provider is still processing this one.' : state === 'cancelled' ? 'You may return to the donation page if you still want to give.' : 'No payment details or card information are shown on this page.'}</p>{result && <div className="result-summary"><div><span>Reference</span><strong>{result.reference}</strong></div><div><span>Status</span><strong>{result.status}</strong></div>{state === 'confirmed' && <div><span>Confirmed gift</span><strong>{formatCurrency(amountMajor, result.currency)}</strong></div>}{state === 'confirmed' && result.provider && <div><span>Paid via</span><strong>{result.provider}</strong></div>}{state === 'confirmed' && result.receiptNumber && <div><span>Receipt</span><strong>{result.receiptNumber}</strong></div>}</div>}{state === 'pending' && <button className="button button-dark" type="button" onClick={() => setAttempt((value) => value + 1)}>Check again <ArrowRight size={15} /></button>}{state === 'unavailable' && reference && <button className="button button-dark" type="button" onClick={() => setAttempt((value) => value + 1)}>Retry verification <ArrowRight size={15} /></button>}<div className="result-links"><a href="/donate">Return to giving <ArrowRight size={14} /></a><a href="/">EVFC home <ArrowUpRight size={14} /></a></div></div></div></section></main>;
}

type InterestMode = 'volunteer' | 'partner' | 'contact';

const interestEndpoints: Record<InterestMode, string> = { volunteer: '/api/volunteers', partner: '/api/partnerships', contact: '/api/contact' };

function InterestForm({ mode }: { mode: InterestMode }) {
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const content = {
    volunteer: {
      label: 'VOLUNTEER WITH EVFC',
      title: 'Register your interest',
      description: 'Formal recruitment opens in stages. Share your details and our team will review them before confirmed roles are published.',
      submit: 'Send my interest',
      consent: 'I agree that EVFC may store these details to review my interest in volunteering.',
      privacy: 'Registering interest is not an application. Details are reviewed by the EVFC team and are never published or sold.',
      success: 'Thank you — your interest has been recorded. Our team will review it before recruitment opens.',
    },
    partner: {
      label: 'WORK WITH EVFC',
      title: 'Partnership enquiry',
      description: 'Tell us about your organisation and the kind of collaboration you have in mind. Every enquiry is reviewed by our team.',
      submit: 'Send enquiry',
      consent: 'I agree that EVFC may store these details to review my partnership enquiry.',
      privacy: 'Sending an enquiry creates no affiliation, endorsement or agreement. Nothing from this form is published.',
      success: 'Thank you — your enquiry has been received and will be reviewed by the EVFC team.',
    },
    contact: {
      label: 'CONTACT EVFC',
      title: 'Send a message',
      description: 'Write to the EVFC team below. Published contact details appear on this page once they are confirmed.',
      submit: 'Send message',
      consent: 'I agree that EVFC may store these details to respond to my message.',
      privacy: 'Messages are stored securely and read only by the EVFC team.',
      success: 'Thank you — your message has been received. The EVFC team will review it.',
    },
  }[mode];

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === 'sending') return;
    const form = event.currentTarget;
    setPhase('sending');
    setError('');
    const entries = Object.fromEntries(new FormData(form).entries());
    try {
      const response = await fetch(interestEndpoints[mode], {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...entries,
          consent: entries.consent === 'on',
          website: typeof entries.website === 'string' ? entries.website : '',
        }),
      });
      if (!response.ok) throw new Error('submission failed');
      setPhase('done');
    } catch {
      setPhase('idle');
      setError('We could not send that just now. Please check your connection and try again.');
    }
  };

  return (
    <section className="interest-form-card" aria-label={content.title}>
      <div className="interest-form-heading">
        <span className="proposal-label proposal-label-green">{content.label}</span>
        <h2>{content.title}</h2>
        <p>{content.description}</p>
      </div>
      {phase === 'done'
        ? <div className="interest-form-notice interest-form-success" role="status"><Check size={15} />{content.success}</div>
        : <>
          <form onSubmit={submit}>
            <div className="interest-form-grid">
              {mode === 'contact' && <>
                <label>Full name<input name="fullName" required minLength={2} maxLength={160} autoComplete="name" /></label>
                <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                <label className="interest-form-wide">Topic<select name="topic" required defaultValue="">
                  <option value="" disabled>Select a topic</option>
                  <option>General enquiry</option>
                  <option>Donations &amp; giving</option>
                  <option>Volunteering</option>
                  <option>Partnerships</option>
                  <option>Media &amp; stories</option>
                  <option>Injustice</option>
                  <option>Other</option>
                </select></label>
                <label className="interest-form-wide">Message<textarea name="message" required minLength={10} maxLength={5000} rows={4} placeholder="How can we help?" /></label>
              </>}
              {mode === 'volunteer' && <>
                <label>Full name<input name="fullName" required minLength={2} maxLength={160} autoComplete="name" /></label>
                <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                <label>Phone (optional)<input name="phone" type="tel" maxLength={32} autoComplete="tel" placeholder="+234…" /></label>
                <label>City or town<input name="location" required minLength={2} maxLength={160} autoComplete="address-level2" /></label>
                <label>Country<input name="country" required minLength={2} maxLength={100} autoComplete="country-name" /></label>
                <label>Area of interest<select name="interestArea" required defaultValue="">
                  <option value="" disabled>Choose an area</option>
                  <option>Community Outreach</option><option>Education Support</option><option>Healthcare Support</option><option>Humanitarian Relief</option><option>Fundraising</option><option>Digital and Technology</option><option>Communications</option><option>Administration</option><option>Youth Development</option>
                </select></label>
                <label>Availability<input name="availability" required minLength={2} maxLength={160} placeholder="Weekdays, weekends, project-based…" /></label>
                <label className="interest-form-wide">Skills<textarea name="skills" required minLength={2} maxLength={4000} rows={2} placeholder="What skills would you like to contribute?" /></label>
                <label className="interest-form-wide">Relevant experience (optional)<textarea name="experience" maxLength={4000} rows={2} placeholder="Relevant roles, training or community experience" /></label>
                <label className="interest-form-wide">Why would you like to volunteer with EVFC?<textarea name="motivation" required minLength={10} maxLength={4000} rows={3} placeholder="Tell us what motivates you." /></label>
              </>}
              {mode === 'partner' && <>
                <label>Organisation<input name="organization" required minLength={2} maxLength={180} autoComplete="organization" /></label>
                <label>Contact name<input name="contactName" required minLength={2} maxLength={160} autoComplete="name" /></label>
                <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                <label>Partnership type<select name="partnershipType" required defaultValue="">
                  <option value="" disabled>Choose a type</option>
                  <option>Community collaboration</option>
                  <option>Institutional partnership</option>
                  <option>Corporate social impact</option>
                  <option>Campaign sponsorship</option>
                  <option>Other</option>
                </select></label>
                <label className="interest-form-wide">Message<textarea name="message" required minLength={10} maxLength={5000} rows={4} placeholder="Describe your organisation and the collaboration you have in mind." /></label>
              </>}
              <label className="interest-consent interest-form-wide"><input type="checkbox" name="consent" required /><span>{content.consent}</span></label>
              <input type="text" name="website" className="interest-honeypot" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            </div>
            {error && <p className="interest-form-error" role="alert">{error}</p>}
            <button className="button button-dark" type="submit" disabled={phase === 'sending'}>{phase === 'sending' ? 'Sending…' : content.submit} <ArrowRight size={15} /></button>
          </form>
          <div className="interest-form-notice"><LockKeyhole size={15} />{content.privacy}</div>
        </>}
    </section>
  );
}

function NewsletterForm({ consentText }: { consentText: string }) {
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === 'sending') return;
    const form = event.currentTarget;
    const email = String(new FormData(form).get('email') || '').trim();
    const consent = new FormData(form).get('consent') === 'on';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!consent) {
      setError('Please confirm your consent to receive email updates.');
      return;
    }
    setPhase('sending');
    setError('');
    const entries = Object.fromEntries(new FormData(form).entries());
    try {
      const response = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          consent,
          source: 'footer_form',
          consentText,
          website: typeof entries.website === 'string' ? entries.website : '',
        }),
      });
      if (!response.ok) throw new Error('subscription failed');
      setPhase('done');
    } catch {
      setPhase('idle');
      setError('We could not complete that just now. Please try again.');
    }
  };
  if (phase === 'done') {
    return (
      <div className="newsletter-form newsletter-success" role="status">
        <span className="newsletter-success-icon" aria-hidden="true"><Check size={18} /></span>
        <div className="newsletter-success-copy">
          <strong>You’re on the list.</strong>
          <p>Thank you — EVFC updates will arrive in your inbox. You can unsubscribe at any time using the link in every email.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="newsletter-form">
      <form onSubmit={submit} noValidate>
        <div className="newsletter-row">
          <label className="sr-only" htmlFor="footer-newsletter-email">Email address</label>
          <input id="footer-newsletter-email" type="email" name="email" required maxLength={254} placeholder="Your email address" autoComplete="email" inputMode="email" />
          <button className="button newsletter-submit" type="submit" disabled={phase === 'sending'}>
            {phase === 'sending' ? 'Joining…' : 'Subscribe'} <ArrowRight size={15} />
          </button>
        </div>
        <label className="newsletter-consent">
          <input type="checkbox" name="consent" required />
          <span className="newsletter-consent-text">{consentText} <a href="/privacy">Privacy notice</a>.</span>
        </label>
        <input type="text" name="website" className="interest-honeypot" tabIndex={-1} autoComplete="off" aria-hidden="true" />
        {error && <p className="newsletter-error" role="alert">{error}</p>}
      </form>
    </div>
  );
}

function NewsletterTokenPage({ kind }: { kind: 'confirm' | 'unsubscribe' }) {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [state, setState] = useState<'checking' | 'done' | 'error'>('checking');
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!/^[0-9a-f]{48}$/i.test(token)) { setState('error'); setMessage('This link is invalid or incomplete.'); return; }
    let active = true;
    fetch(`/api/newsletter/${kind === 'confirm' ? 'confirm' : 'unsubscribe'}?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('request failed');
        const payload = await response.json() as { confirmed?: boolean; unsubscribed?: boolean };
        if (!active) return;
        setState('done');
        setMessage(kind === 'confirm'
          ? (payload.confirmed ? 'Your subscription is confirmed. EVFC updates will now arrive in your inbox.' : 'This subscription is no longer active. You can subscribe again from any page on this site.')
          : 'You have been unsubscribed. You will not receive further EVFC email updates unless you subscribe again.');
      })
      .catch(() => { if (active) { setState('error'); setMessage('This link could not be processed right now. Please try again shortly.'); } });
    return () => { active = false; };
  }, [kind, token]);
  const title = kind === 'confirm' ? <>Newsletter <em>confirmed.</em></> : <>You’ve been <em>unsubscribed.</em></>;
  const description = state === 'checking' ? 'Checking your secure link…' : message;
  return (
    <main id="main-content" className="inner-page">
      <PageHero kicker="NEWSLETTER" crumb={kind === 'confirm' ? 'Confirm subscription' : 'Unsubscribe'} title={title} description={description} />
      <section className="page-section">
        <div className="page-container newsletter-token-card">
          {state === 'checking' && <p role="status">Checking your secure link…</p>}
          {state === 'done' && <><span className="newsletter-success-icon" aria-hidden="true"><Check size={18} /></span><p>{message}</p></>}
          {state === 'error' && <p role="alert">{message}</p>}
          <div className="page-cta-row">
            <a className="button button-dark" href="/">EVFC home <ArrowRight size={15} /></a>
            <a className="text-link" href="/donate">Visit the giving page <ArrowUpRight size={14} /></a>
          </div>
        </div>
      </section>
    </main>
  );
}
function EmptyPage() {
  return <main id="main-content" className="inner-page"><PageHero kicker="PAGE NOT FOUND" crumb="Not found" title={<>Let’s find <em>the right page.</em></>} description="That address does not match a page in this EVFC website." /><section className="page-section"><div className="page-container empty-state-panel"><span className="empty-state-icon"><CircleHelp size={25} /></span><h2>This page isn’t here.</h2><p>Try one of the pages below to continue exploring.</p><div className="page-cta-row"><a className="button button-dark" href="/">Go to homepage <ArrowRight size={15} /></a><a className="text-link" href="/what-we-do">See what we do <ArrowUpRight size={15} /></a></div></div></section></main>;
}

function App() {
  const pathname = useMemo(() => decodeURIComponent(window.location.pathname).replace(/\/+$/, '') || '/', []);
  const pageTitles: Record<string, string> = {
    '/': 'EVFC — Hope. Dignity. A Better Tomorrow.',
    '/about': 'About EVFC — Elegant Vision Foundation & Charity',
    '/mission': 'Mission & Vision — EVFC',
    '/what-we-do': 'What We Do — EVFC',
    '/causes': 'What We Do — EVFC',
    '/donate': 'Donate — EVFC',
    '/impact': 'Impact & Accountability — EVFC',
    '/accountability': 'Our Commitment to Accountability — EVFC',
    '/standing-for-justice': 'Standing for Justice — EVFC',
    '/projects': 'Projects — EVFC',
    '/campaigns': 'Campaigns — EVFC',
    '/stories': 'Stories of Hope — EVFC',
    '/a-call-for-courage': 'A Call for Courage, Unity & Love Before It’s Too Late — EVFC',
    '/volunteer': 'Volunteer — EVFC',
    '/partners': 'Partners — EVFC',
    '/leadership': 'Leadership & Our Team — EVFC',
    '/fundraise': 'Fundraise for EVFC',
    '/events': 'Events — EVFC',
    '/news': 'News & Articles — EVFC',
    '/voices-for-humanity': 'Our Voices for Humanity — EVFC',
    '/gallery': 'Gallery — EVFC',
    '/newsletter/unsubscribe': 'Unsubscribe — EVFC newsletter',
    '/newsletter/confirm': 'Confirm subscription — EVFC newsletter',
    '/contact': 'Contact — EVFC',
    '/faq': 'Frequently Asked Questions — EVFC',
    '/reviews': 'Reviews & Feedback — EVFC',
    '/donor': 'Donor Portal — EVFC',
    '/admin': 'Staff Sign-in — EVFC',
    '/donation/thank-you': 'Donation status — EVFC',
    '/donation/cancelled': 'Donation status — EVFC',
    '/privacy': 'Privacy notice status — EVFC',
    '/safeguarding': 'Safeguarding policy status — EVFC',
    '/donation-policy': 'Donation policy status — EVFC',
  };
  const pageDescriptions: Record<string, string> = {
    '/': 'Elegant Vision Foundation & Charity (EVFC) focuses on dignity, wellbeing and opportunity for children, families and communities in Nigeria.',
    '/about': 'Learn about EVFC’s purpose, values and priorities: education, health, women and youth empowerment, and social support.',
    '/mission': 'Our mission and vision centre on dignity, wellbeing and meaningful opportunity for children, families and communities.',
    '/what-we-do': 'Explore EVFC’s priorities and learn how programme scope, availability and results will be published when confirmed.',
    '/causes': 'Explore EVFC’s priorities and learn how programme scope, availability and results will be published when confirmed.',
    '/donate': 'Check current online-giving availability. Hosted checkout is offered through the enabled payment providers only when the required payment configuration is ready.',
    '/impact': 'See EVFC’s reporting commitments and the current publication status of verified impact figures and reports.',
    '/accountability': 'Review EVFC’s public accountability commitments and the publication status of governance, finance and policy information.',
    '/standing-for-justice': 'Read EVFC’s advocacy position on human dignity, fairness and due process. This page is not legal advice or casework.',
    '/projects': 'Review EVFC’s project directory and publication status. Confirmed project profiles will be added when approved for publication.',
    '/campaigns': 'Review campaign listings published by EVFC, with confirmed targets or closing dates where available.',
    '/stories': 'Read EVFC’s story-sharing standards and community stories when they are published with informed consent.',
    '/a-call-for-courage': 'Read EVFC’s message on courage, unity, compassion and shared responsibility.',
    '/volunteer': 'Volunteer recruitment is not currently open through this website. Confirmed roles and safeguarding requirements will be published here.',
    '/partners': 'See EVFC’s partnership principles and any confirmed opportunities. No affiliation or agreement is implied.',
    '/leadership': 'Meet the appointed leaders and team members of Elegant Vision Foundation & Charity. Only approved, published profiles appear here.',
    '/fundraise': 'Fundraising through this website is not currently open. Read EVFC’s guidance on authorisation and accountability.',
    '/events': 'Find confirmed EVFC event dates and access information when they are published.',
    '/news': 'Read EVFC announcements and verified updates when articles are published.',
    '/voices-for-humanity': 'Giving a Voice to Humanity. Inspiring a World of Hope. Explore EVFC’s humanitarian topics and values.',
    '/gallery': 'View illustrative stock photography and EVFC’s standards for consent, captions and context.',
    '/newsletter/unsubscribe': 'Unsubscribe from EVFC email updates using your secure personal link.',
    '/newsletter/confirm': 'Confirm your EVFC newsletter subscription with your secure link.',
    '/contact': 'Check the site footer for current public contact details. The website contact form is not currently available.',
    '/faq': 'Find answers to common questions about EVFC’s mission, priorities, giving, volunteering, partnerships, policies and Abuja contact details.',
    '/reviews': 'Read reviews shared with permission and approved by EVFC, or share your own honest feedback for our team to review.',
    '/privacy': 'Read the current website data disclosures and publication status of EVFC’s full privacy notice.',
    '/safeguarding': 'Read the current safeguarding disclosures and publication status of EVFC’s full policy and reporting contact.',
    '/donation-policy': 'Review current online-giving limitations and the publication status of EVFC’s full donation terms.',
    '/donor': 'Donor account sign-in and giving history are available only when the required database and email settings are ready.',
    '/admin': 'Staff sign-in is enabled only after the required database, site origin and email delivery settings are ready.',
    '/donation/thank-you': 'Donation status is shown only after server-side verification with the payment provider.',
    '/donation/cancelled': 'Checkout cancellation status. A successful payment is shown only after provider verification.',
  };
  const causeSlug = pathname.startsWith('/causes/') ? pathname.slice('/causes/'.length) : '';
  const causePage = causeAreas.find((cause) => cause.slug === causeSlug);
  const isProjectProfile = pathname.startsWith('/projects/');
  const isHumanitarianArticle = pathname.startsWith('/voices-for-humanity/');
  const isNewsArticle = pathname.startsWith('/news/');
  useEffect(() => {
    const title = pageTitles[pathname] || (causePage ? `${causePage.title} — EVFC` : isHumanitarianArticle ? 'Humanitarian topic — EVFC' : isNewsArticle ? 'News article — EVFC' : isProjectProfile ? 'Project profile — EVFC' : 'Page not found — EVFC');
    const descriptionText = pageDescriptions[pathname] || causePage?.short || (isHumanitarianArticle ? 'An EVFC humanitarian topic on dignity, compassion, equality, justice and hope.' : isNewsArticle ? 'A verified update from Elegant Vision Foundation & Charity.' : isProjectProfile ? 'A published EVFC project profile.' : 'This address does not match a page in the EVFC website.');
    applyPageSeo({ title, description: descriptionText, pathname });
  }, [pathname]);

  if (pathname === '/admin') return <AdminDashboard />;
  if (pathname === '/donor') return <DonorPortal />;
  if (pathname === '/') return <SiteShell><HomePage /></SiteShell>;
  if (pathname === '/about') return <SiteShell><AboutPage /></SiteShell>;
  if (pathname === '/mission') return <SiteShell><MissionPage /></SiteShell>;
  if (pathname === '/what-we-do' || pathname === '/causes') return <SiteShell><CausesPage /></SiteShell>;
  if (pathname.startsWith('/causes/')) return <SiteShell><CauseDetailPage slug={pathname.split('/').filter(Boolean).at(-1) || ''} /></SiteShell>;
  if (pathname === '/donate') return <SiteShell><DonatePage /></SiteShell>;
  if (pathname === '/newsletter/unsubscribe') return <SiteShell><NewsletterTokenPage kind="unsubscribe" /></SiteShell>;
  if (pathname === '/newsletter/confirm') return <SiteShell><NewsletterTokenPage kind="confirm" /></SiteShell>;
  if (pathname === '/donation/thank-you') return <SiteShell><DonationResultPage /></SiteShell>;
  if (pathname === '/donation/cancelled') return <SiteShell><DonationResultPage cancelled /></SiteShell>;
  if (pathname === '/impact') return <SiteShell><ImpactPage /></SiteShell>;
  if (pathname === '/standing-for-justice') return <SiteShell><JusticePage /></SiteShell>;
  if (pathname === '/projects') return <SiteShell><ProjectsPage /></SiteShell>;
  if (pathname.startsWith('/projects/')) return <SiteShell><ProjectDetailPage slug={decodeURIComponent(pathname.slice('/projects/'.length))} /></SiteShell>;
  if (pathname === '/campaigns') return <SiteShell><CampaignsPage /></SiteShell>;
  if (pathname === '/stories') return <SiteShell><StoriesPage /></SiteShell>;
  if (pathname === '/a-call-for-courage') return <SiteShell><CouragePage /></SiteShell>;
  if (pathname === '/volunteer') return <SiteShell><VolunteerPage /></SiteShell>;
  if (pathname === '/partners') return <SiteShell><PartnersPage /></SiteShell>;
  if (pathname === '/leadership') return <SiteShell><LeadershipDirectoryPage data={null} /></SiteShell>;
  if (pathname.startsWith('/leadership/')) return <SiteShell><LeadershipProfileLoading /></SiteShell>;
  if (pathname === '/fundraise') return <SiteShell><FundraisePage /></SiteShell>;
  if (pathname === '/events') return <SiteShell><EventsPage /></SiteShell>;
  if (pathname.startsWith('/events/')) return <SiteShell><EventDetailLoading /></SiteShell>;
  if (pathname === '/news') return <SiteShell><NewsPage /></SiteShell>;
  if (pathname === '/voices-for-humanity' || pathname.startsWith('/voices-for-humanity/')) return <SiteShell><VoicesDirectoryPage posts={[]} /></SiteShell>;
  if (pathname === '/gallery') return <SiteShell><GalleryPage /></SiteShell>;
  if (pathname === '/contact') return <SiteShell><ContactPage /></SiteShell>;
  if (pathname === '/faq') return <SiteShell><FaqPage /></SiteShell>;
  if (pathname === '/reviews') return <SiteShell><ReviewsPage /></SiteShell>;
  if (pathname === '/privacy') return <SiteShell><PolicyPage policy="privacy" /></SiteShell>;
  if (pathname === '/safeguarding') return <SiteShell><PolicyPage policy="safeguarding" /></SiteShell>;
  if (pathname === '/donation-policy') return <SiteShell><PolicyPage policy="donation-policy" /></SiteShell>;
  return <SiteShell><EmptyPage /></SiteShell>;
}

export default App;
