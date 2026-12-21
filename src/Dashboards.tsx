import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp,
  Coins, CreditCard, FileText, FolderOpen, HandHeart, Heart, Inbox, LayoutDashboard, LockKeyhole, LogOut, Mail,
  RefreshCw, Send, ShieldCheck, TrendingUp, UsersRound, Wallet, X,
} from 'lucide-react';
import EvfcLogo from './EvfcLogo';
import { WebsiteStudioPanel } from './WebsiteStudio';
import { MessagesPanel } from './MessagesCenter';
import { ImpactSection, type ImpactSectionData } from './ImpactSection';

type AdminRole = 'SUPER_ADMIN' | 'ADMINISTRATOR' | 'FINANCE_OFFICER' | 'CAMPAIGN_MANAGER' | 'CONTENT_EDITOR' | 'VOLUNTEER_COORDINATOR' | 'AUDITOR';
type CmsArea = 'PAGES' | 'MEDIA' | 'POSTS' | 'BRAND' | 'NAVIGATION' | 'SETTINGS' | 'CAMPAIGNS' | 'PARTNERS' | 'LEADERSHIP' | 'IMPACT' | 'EVENTS' | 'GALLERY';
type CmsGrant = { area: CmsArea; canEdit: boolean; canPublish: boolean };
type AdminUser = { id: string; email: string; fullName: string; role: AdminRole; mustChangePassword: boolean; cmsPermissions?: CmsGrant[] };
type AuthStatus = { staffLoginEnabled: boolean; donorLoginEnabled: boolean; reason?: string | null };
type Capability = { canViewDonations: boolean; canManageCampaigns: boolean; canManageContent: boolean; canManageVolunteers: boolean; canManageTeam: boolean; canReadAudit: boolean };
type Overview = { user: AdminUser; capabilities: Capability; counts: { donors: number | null; campaigns: number | null; activeCampaigns: number | null; volunteers: number | null; pendingVolunteers: number | null }; donationsByCurrency: { currency: string; status: string; amountMinor: string; count: number }[] | null };
type Donation = { id: string; reference: string; status: string; provider?: string; frequency: string; currency: string; amountMinor: string; designation: string; anonymous: boolean; receiptNumber?: string | null; failureCode?: string | null; createdAt: string; confirmedAt: string | null; refundedAt: string | null; donor: { fullName: string | null; email: string } | null };
type GatewayInfo = { id: string; label: string; blurb: string; state: string; mode: string | null; configured: boolean; enabled: boolean; currencies: string[]; recurring: boolean; checkoutHosts: string[]; webhookPath: string; counts: { succeeded: number; pending: number; failed: number; refunded: number } };
type WebhookEventRow = { provider: string; eventType: string; eventId: string; processedAt: string };
type Campaign = { id: string; slug: string; title: string; summary: string; description: string; status: string; targetAmountMinor: string | null; targetCurrency: string | null; startsAt: string | null; endsAt: string | null; donationCount: number; updateCount: number; updatedAt: string };
type Volunteer = { id: string; fullName: string; email: string; phone: string | null; location: string | null; country: string | null; interestArea: string; skills: string | null; experience: string | null; motivation: string | null; availability: string | null; status: string; createdAt: string };
type Story = { id: string; slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; status: string; factsVerifiedAt: string | null; consentVerifiedAt: string | null; publishedAt: string | null; updatedAt: string };
type StaffUser = { id: string; email: string; fullName: string; role: AdminRole; disabledAt: string | null; lastLoginAt: string | null; mustChangePassword: boolean; mfaEnabled: boolean; createdAt: string };
type AuditEvent = { id: string; action: string; entityType: string; entityId: string | null; createdAt: string; actor: { email: string; fullName: string; role: AdminRole } | null };
type Donor = { id: string; email: string; fullName: string | null; emailConsent: boolean };
type DonorDonation = { id: string; reference: string; status: string; frequency: string; currency: string; amountMinor: string; designation: string; anonymous: boolean; createdAt: string; confirmedAt: string | null; refundedAt: string | null };
type DonorSummary = { donationCount: number; confirmedCount: number; totalsByCurrency: { currency: string; status: string; amountMinor: string }[] };
type AdminView = 'Overview' | 'Campaigns' | 'Projects' | 'Donations' | 'Currencies' | 'Impact' | 'Payment gateways' | 'Newsletter' | 'Messages' | 'Volunteers' | 'Inquiries' | 'Website Studio' | 'Staff & roles' | 'Audit log';
type ImpactAdminData = ImpactSectionData & { reportingCurrency: string; availableReporting: string[] };
type ContactInquiryRow = { id: string; fullName: string; email: string; topic: string; message: string; status: string; createdAt: string };
type PartnershipInquiryRow = { id: string; organization: string; contactName: string; email: string; partnershipType: string; message: string; status: string; createdAt: string };
type ReviewRow = { id: string; name: string; email: string; rating: number; topic: string; message: string; status: string; createdAt: string };
type AdminProjectRow = { id: string; slug: string; title: string; summary: string; description: string; location: string | null; participants: string | null; timeframe: string | null; partners: string | null; measurement: string | null; imageUrl: string | null; status: string; publishedAt: string | null; completedAt: string | null; createdAt: string; updatedAt: string };
type NewsletterSubscriberRow = { id: string; email: string; status: string; source: string; consentAt: string; consentText: string | null; confirmedAt: string | null; unsubscribedAt: string | null; createdAt: string };
type NewsletterCampaignRow = { id: string; subject: string; body: string; status: string; recipientCount: number; sentCount: number; failedCount: number; createdByName: string | null; createdAt: string; sentAt: string | null };
type DonorView = 'Overview' | 'Giving history';
type ApiErrorShape = { error?: string; message?: string };

const roleLabels: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super Admin', ADMINISTRATOR: 'Administrator', FINANCE_OFFICER: 'Finance Officer',
  CAMPAIGN_MANAGER: 'Campaign Manager', CONTENT_EDITOR: 'Content Editor', VOLUNTEER_COORDINATOR: 'Volunteer Coordinator', AUDITOR: 'Auditor',
};
const allRoles = Object.keys(roleLabels) as AdminRole[];
const inquiryStatuses = ['RECEIVED', 'IN_REVIEW', 'APPROVED', 'DECLINED', 'CLOSED'];
// SCHEDULED exists in the database enum but is not offered here: projects have no date-based scheduler.
const projectStatuses = ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED'];
const campaignStatuses = ['DRAFT', 'IN_REVIEW', 'ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'];
function canViewStudioArea(user: AdminUser, area: CmsArea) { return user.role === 'SUPER_ADMIN' || Boolean(user.cmsPermissions?.some((grant) => grant.area === area && (grant.canEdit || grant.canPublish))); }

class DashboardApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, payload: ApiErrorShape) {
    super(payload.message || payload.error || `Request failed (${status})`);
    this.status = status;
    this.code = payload.error || 'REQUEST_FAILED';
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
  if (response.status === 204) return undefined as T;
  let payload: T & ApiErrorShape;
  try { payload = await response.json() as T & ApiErrorShape; }
  catch { throw new DashboardApiError(response.status, { error: 'INVALID_SERVER_RESPONSE' }); }
  if (!response.ok) throw new DashboardApiError(response.status, payload);
  return payload;
}

function jsonBody(value: unknown): string { return JSON.stringify(value); }
function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium' }).format(date);
}
function formatMinor(value: string | null | undefined, currency: string | null | undefined) {
  const amount = Number(value ?? '0') / 100;
  if (!Number.isFinite(amount)) return '—';
  try { return new Intl.NumberFormat(currency === 'NGN' ? 'en-NG' : 'en', { style: 'currency', currency: currency || 'NGN', maximumFractionDigits: 2 }).format(amount); }
  catch { return `${currency || ''} ${amount.toFixed(2)}`; }
}
function initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'EV'; }
function displayStatus(status: string) { return status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function errorCopy(error: unknown) {
  if (!(error instanceof DashboardApiError)) return error instanceof Error ? error.message : 'The request could not be completed.';
  const messages: Record<string, string> = {
    ADMIN_AUTH_NOT_CONFIGURED: 'Staff sign-in requires the database, authentication migrations, APP_BASE_URL and a valid TLS email provider configuration.',
    DONOR_SIGN_IN_NOT_CONFIGURED: 'Donor access is disabled until the database, APP_BASE_URL and email provider are configured.',
    DATABASE_SCHEMA_NOT_READY: 'The database or required authentication migrations are not ready yet.',
    EMAIL_DELIVERY_UNAVAILABLE: 'The email provider could not send this link. Please try again later.',
    SUPER_ADMIN_PUBLISH_APPROVAL_REQUIRED: 'Only a Super Admin can publish or archive this item.',
    STORY_REQUIRES_FACT_AND_CONSENT_REVIEW: 'Before publication, a Super Admin must confirm that facts and consent were checked.',
    CURRENT_PASSWORD_INCORRECT: 'The current password does not match.',
    LAST_SUPER_ADMIN_REQUIRED: 'At least one active Super Admin must remain.',
    CANNOT_REMOVE_OWN_SUPER_ADMIN_ACCESS: 'You cannot disable your own Super Admin access.',
    INSUFFICIENT_PERMISSION: 'Your assigned role does not permit this action.',
    INSUFFICIENT_CMS_PERMISSION: 'Your Website Studio permissions do not allow this action. Ask a Super Admin to review your area assignment.',
    CMS_SCHEDULE_TIME_MUST_BE_FUTURE: 'Choose a publication time in the future.',
    EVENT_ALREADY_ENDED: 'This event has already ended, so it cannot be published as an upcoming event. Choose a future date or keep it as a draft.',
    EVENT_TIMES_CONFLICT: 'The event end time must be after its start time.',
    EVENT_LOCATION_REQUIRED: 'Add a confirmed location (or “Online”) before publishing this event.',
    EVENT_TIMEZONE_INVALID: 'Choose a valid timezone for this event.',
    EVENT_MEETING_URL_NOT_ALLOWED: 'The online event link must be a secure https address.',
    EVENT_REGISTRATION_URL_NOT_ALLOWED: 'The registration link must be a secure https address.',
    EVENT_SCHEDULE_AFTER_END: 'Schedule publication before the event ends.',
    EVENT_ALREADY_PUBLISHED: 'This event is already published, so it does not need scheduled publication.',
    CMS_MEDIA_IN_USE: 'This media file is referenced by website content and cannot be deleted yet.',
    CMS_MEDIA_NOT_FOUND: 'One of the selected media assets no longer exists. Refresh the library and try again.',
    CMS_VIDEO_PROVIDER_NOT_ALLOWED: 'Embeds are limited to supported YouTube and Vimeo links.',
    CMS_ASSET_URL_NOT_ALLOWED: 'Images must use HTTPS or an EVFC Media Library URL.',
    INVALID_OR_EXPIRED_LINK: 'This sign-in link is invalid, expired, or already used. Request a new link.',
    INVALID_CREDENTIALS: 'Email or password is incorrect.',
    MFA_REQUIRED: 'Enter the 6-digit code from your authenticator app to finish signing in.',
    INVALID_MFA_CODE: 'That verification code is not correct. Check your authenticator app and try again.',
    MFA_CHALLENGE_INVALID: 'This sign-in verification expired. Sign in with your password again.',
    MFA_NOT_CONFIGURED: 'Two-factor verification is not available for this account right now. Ask a Super Admin to reset it.',
    MFA_ALREADY_ENABLED: 'Two-factor authentication is already turned on for this account.',
    MFA_SETUP_REQUIRED: 'Start the two-factor setup again and scan the new code.',
    MFA_NOT_ENABLED: 'Two-factor authentication is not turned on for this account.',
    MFA_SETUP_FAILED: 'Two-factor setup could not be completed. Please try again.',
    CANNOT_RESET_OWN_MFA: 'You cannot reset your own two-factor authentication. Use your authenticator code to turn it off.',
    UNTRUSTED_ORIGIN: 'This request did not come from the configured website origin. Refresh the page and try again.',
    CAMPAIGN_SLUG_ALREADY_EXISTS: 'That campaign address is already in use.',
    CAMPAIGN_TARGET_CURRENCY_REQUIRED: 'A campaign target must include an explicit currency.',
    CAMPAIGN_DATE_RANGE_INVALID: 'The campaign end date must be on or after its start date.',
    CONCURRENT_ROLE_CHANGE_RETRY: 'Another role change happened at the same time. Refresh the team list and retry.',
    EMAIL_ALREADY_IN_USE: 'A staff account already uses that email address.',
    RATE_PROVIDER_UNAVAILABLE: 'The exchange-rate provider could not be reached. The last cached rates, if any, remain in use.',
    RATE_PROVIDER_INVALID_RESPONSE: 'The exchange-rate provider returned an unexpected response.',
    RATE_PROVIDER_NOT_CONFIGURED: 'No valid exchange-rate provider URL is configured (EXCHANGE_RATE_API_URL).',
    RATE_STORAGE_UNAVAILABLE: 'The database is not available to store exchange rates.',
    INVALID_CURRENCY_SETTINGS: 'Review the currency settings: the default and every country/region mapping must reference enabled currencies.',
    CURRENCY_SETTINGS_UPDATE_FAILED: 'The currency settings could not be saved. Refresh and try again.',
    CURRENCY_DATA_UNAVAILABLE: 'Currency data could not be loaded. Refresh and try again.',
    CURRENCY_UNSUPPORTED: 'That currency is not supported by the platform.',
    DONATION_REPORT_UNAVAILABLE: 'The report could not be generated for that currency.',
    DONATION_NOT_FOUND: 'That donation record no longer exists.',
    INVALID_DONATION_STATUS_CHANGE: 'That status change is not valid for this record.',
    INVALID_DONATION_STATUS_TRANSITION: 'Confirmed or refunded money cannot be changed manually. Use the refund flow for completed gifts.',
    DONATION_NOT_REFUNDABLE: 'Only completed or partially refunded gifts can be refunded.',
    DONATION_MISSING_PROVIDER_TRANSACTION: 'This record has no provider transaction ID that can be refunded automatically.',
    REFUND_PROVIDER_NOT_CONFIGURED: 'Refunds need provider API keys, which are not configured for this environment yet.',
    REFUND_PROVIDER_FAILED: 'The provider rejected the refund. No ledger change was made.',
    PROJECT_SLUG_ALREADY_EXISTS: 'That project address is already in use.',
    PROJECT_PUBLISHED_UNPUBLISH_FIRST: 'Unpublish the project before deleting it.',
    PROJECT_NOT_FOUND: 'That project record no longer exists.',
    INQUIRY_NOT_FOUND: 'That inquiry no longer exists.',
  };
  return messages[error.code] || error.message;
}

function BrandMark({ inverse = false }: { inverse?: boolean }) {
  return <a className={`brand brand-logo${inverse ? ' brand-inverse' : ''}`} href="/" aria-label="EVFC home"><EvfcLogo /></a>;
}

function SecurityPill({ children, good = false }: { children: string; good?: boolean }) {
  return <span className={`dashboard-security-pill${good ? ' is-good' : ''}`}><ShieldCheck size={13} />{children}</span>;
}

function AdminDashboard() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [user, setUser] = useState<AdminUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [checkError, setCheckError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const checkSession = useCallback(async () => {
    setChecking(true);
    setCheckError('');
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
      if (!status.staffLoginEnabled) { setUser(null); return; }
      try {
        const session = await apiRequest<{ user: AdminUser }>('/api/auth/admin/session');
        setUser(session.user);
      } catch (error) {
        if (error instanceof DashboardApiError && error.status === 401) setUser(null);
        else throw error;
      }
    } catch {
      setCheckError('Secure authentication service is not reachable.');
      setUser(null);
    } finally { setChecking(false); }
  }, []);

  useEffect(() => { void checkSession(); }, [checkSession]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<{ user?: AdminUser; mfaRequired?: boolean; challenge?: string }>('/api/auth/admin/login', {
        method: 'POST', body: jsonBody({ email: String(form.get('email') || ''), password: String(form.get('password') || '') }),
      });
      if (result.mfaRequired && result.challenge) {
        setMfaChallenge(result.challenge);
        return;
      }
      if (result.user) setUser(result.user);
    } catch (error) { setLoginError(errorCopy(error)); }
    finally { setLoggingIn(false); }
  };

  const handleMfaVerify = async (code: string) => {
    if (!mfaChallenge) return;
    setLoginError('');
    setLoggingIn(true);
    try {
      const result = await apiRequest<{ user: AdminUser }>('/api/auth/admin/verify-mfa', {
        method: 'POST', body: jsonBody({ challenge: mfaChallenge, code }),
      });
      setMfaChallenge(null);
      setUser(result.user);
    } catch (error) { setLoginError(errorCopy(error)); }
    finally { setLoggingIn(false); }
  };

  const logout = useCallback(async () => {
    try {
      await apiRequest<void>('/api/auth/admin/logout', { method: 'POST' });
      setUser(null); setLoginError('');
      return true;
    } catch (error) {
      setLoginError(errorCopy(error));
      return false;
    }
  }, []);

  return (
    <div className="secure-dashboard-shell">
      {checking ? <div className="dashboard-loading"><div className="dashboard-spinner" /><p>Checking secure staff access…</p></div> : checkError ? <AccessUnavailable message={checkError} onRetry={() => void checkSession()} /> : user ? <AdminWorkspace user={user} onLogout={logout} onUserChange={setUser} /> : <AdminLogin status={authStatus} error={loginError} busy={loggingIn} onSubmit={handleLogin} onRefresh={() => void checkSession()} mfaChallenge={mfaChallenge} onVerifyMfa={handleMfaVerify} onCancelMfa={() => { setMfaChallenge(null); setLoginError(''); }} />}
    </div>
  );
}

function AccessUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <main className="dashboard-access-screen"><BrandMark /><div className="dashboard-access-card"><span className="dashboard-access-icon"><CircleHelp size={24} /></span><p className="dashboard-kicker">EVFC SECURE WORKSPACE</p><h1>Access is <em>not available.</em></h1><p>{message}</p><div className="dashboard-info-note"><LockKeyhole size={17} /><span>No credentials or private data are stored in this browser while the service is unavailable.</span></div><button type="button" className="dashboard-button dashboard-button-primary" onClick={onRetry}>Check again <RefreshCw size={15} /></button><a className="dashboard-back-link" href="/">Return to the public website <ArrowRight size={14} /></a></div></main>;
}

function AdminLogin({ status, error, busy, onSubmit, onRefresh, mfaChallenge, onVerifyMfa, onCancelMfa }: { status: AuthStatus | null; error: string; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onRefresh: () => void; mfaChallenge: string | null; onVerifyMfa: (code: string) => void; onCancelMfa: () => void }) {
  const enabled = status?.staffLoginEnabled === true;
  const disabledMessage = status?.reason === 'EMAIL_PROVIDER_NOT_CONFIGURED'
    ? 'A valid TLS email provider, SMTP credentials and sender address are required before staff or donor sign-in is enabled.'
    : status?.reason === 'DATABASE_SCHEMA_NOT_READY'
      ? 'The database connection and required authentication tables must be ready before sign-in is enabled.'
      : 'The database, authentication tables and public app origin must be configured first.';
  return <main className="dashboard-access-screen">
    <BrandMark />
    <div className="dashboard-access-card">
      <span className="dashboard-access-icon"><ShieldCheck size={24} /></span>
      <p className="dashboard-kicker">EVFC · STAFF ACCESS</p>
      {mfaChallenge ? <>
        <h1>Two-factor <em>check.</em></h1>
        <p>Your password was accepted. Enter the current 6-digit code from your authenticator app to finish signing in.</p>
        <form className="dashboard-form dashboard-login-form" onSubmit={(event) => { event.preventDefault(); const code = String(new FormData(event.currentTarget).get('code') || ''); if (/^\d{6}$/.test(code)) onVerifyMfa(code); }}>
          <label>Authentication code<input name="code" type="text" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required maxLength={6} minLength={6} disabled={busy} autoFocus placeholder="000000" /></label>
          {error && <p className="dashboard-form-error" role="alert">{error}</p>}
          <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify and sign in'} <ArrowRight size={16} /></button>
        </form>
        <button className="dashboard-quiet-button" type="button" onClick={onCancelMfa} disabled={busy}>Use a different account</button>
      </> : <>
        <h1>Welcome <em>back.</em></h1>
        <p>Sign in with your individual EVFC staff account. Access and every sensitive change are checked and recorded by the server.</p>
        <div className={`dashboard-setup-notice${enabled ? ' ready' : ''}`} role="status">
          <LockKeyhole size={17} />
          <span><strong>{enabled ? 'Secure staff sign-in is available.' : 'Secure sign-in is currently disabled.'}</strong><br />{enabled ? 'Use your private account credentials.' : disabledMessage}</span>
        </div>
        <form className="dashboard-form dashboard-login-form" onSubmit={onSubmit}>
          <label>Email address<input type="email" name="email" autoComplete="username" inputMode="email" required maxLength={254} disabled={!enabled || busy} /></label>
          <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} disabled={!enabled || busy} /></label>
          {error && <p className="dashboard-form-error" role="alert">{error}</p>}
          <button className="dashboard-button dashboard-button-primary" type="submit" disabled={!enabled || busy}>{busy ? 'Signing in…' : 'Sign in securely'} <ArrowRight size={16} /></button>
        </form>
        {!enabled && <button className="dashboard-quiet-button" type="button" onClick={onRefresh}><RefreshCw size={14} /> Recheck configuration</button>}
      </>}
      <div className="dashboard-access-foot"><ShieldCheck size={14} /> Staff accounts are created by an authorized Super Admin.</div>
    </div>
    <a className="dashboard-back-link" href="/">Return to the public website <ArrowLeft size={14} /></a>
  </main>;
}

function AdminWorkspace({ user, onLogout, onUserChange }: { user: AdminUser; onLogout: () => Promise<boolean>; onUserChange: (user: AdminUser) => void }) {
  const [active, setActive] = useState<AdminView>('Overview');
  const [refreshKey, setRefreshKey] = useState(0);
  const [flash, setFlash] = useState('');
  const [globalError, setGlobalError] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Record<string, unknown>>({});
  const [overview, setOverview] = useState<Overview | null>(null);
  const [logoutMessage, setLogoutMessage] = useState('');

  const menu = useMemo(() => {
    const items: { label: AdminView; icon: typeof LayoutDashboard; show: boolean }[] = [
      { label: 'Overview', icon: LayoutDashboard, show: true },
      { label: 'Campaigns', icon: Heart, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'CAMPAIGN_MANAGER'].includes(user.role) || user.cmsPermissions?.some((grant) => grant.area === 'CAMPAIGNS' && (grant.canEdit || grant.canPublish)) === true },
      { label: 'Website Studio', icon: FileText, show: user.role === 'SUPER_ADMIN' || user.cmsPermissions?.some((grant) => grant.area !== 'CAMPAIGNS' && (grant.canEdit || grant.canPublish)) === true },
      { label: 'Donations', icon: Wallet, show: ['SUPER_ADMIN', 'FINANCE_OFFICER', 'AUDITOR'].includes(user.role) },
      { label: 'Payment gateways', icon: CreditCard, show: ['SUPER_ADMIN', 'FINANCE_OFFICER', 'AUDITOR'].includes(user.role) },
      { label: 'Newsletter', icon: Mail, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'CONTENT_EDITOR'].includes(user.role) },
      { label: 'Messages', icon: Send, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'FINANCE_OFFICER', 'VOLUNTEER_COORDINATOR'].includes(user.role) },
      { label: 'Volunteers', icon: HandHeart, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'VOLUNTEER_COORDINATOR'].includes(user.role) },
      { label: 'Inquiries', icon: Inbox, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'CONTENT_EDITOR'].includes(user.role) },
      { label: 'Projects', icon: FolderOpen, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'CONTENT_EDITOR'].includes(user.role) },
      { label: 'Currencies', icon: Coins, show: user.role === 'SUPER_ADMIN' },
      { label: 'Impact', icon: TrendingUp, show: ['SUPER_ADMIN', 'ADMINISTRATOR', 'FINANCE_OFFICER', 'AUDITOR'].includes(user.role) },
      { label: 'Staff & roles', icon: UsersRound, show: user.role === 'SUPER_ADMIN' },
      { label: 'Audit log', icon: ShieldCheck, show: ['SUPER_ADMIN', 'AUDITOR'].includes(user.role) },
    ];
    return items.filter((item) => item.show);
  }, [user.role, user.cmsPermissions]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setGlobalError('');
    try {
      let result: Record<string, unknown> = {};
      if (active === 'Overview') {
        const payload = await apiRequest<Overview>('/api/admin/overview');
        setOverview(payload);
        result = { overview: payload };
      } else if (active === 'Donations') {
        result = await apiRequest<{ donations: Donation[] }>('/api/admin/donations?limit=100');
      } else if (active === 'Payment gateways') {
        const [gatewaysPayload, eventsPayload] = await Promise.all([
          apiRequest<{ gateways: GatewayInfo[]; recentEvents: WebhookEventRow[] }>('/api/admin/payments/gateways'),
          apiRequest<{ events: WebhookEventRow[] }>('/api/admin/payments/events'),
        ]);
        result = { gateways: gatewaysPayload.gateways, gatewayEvents: gatewaysPayload.recentEvents, events: eventsPayload.events };
      } else if (active === 'Newsletter') {
        const [subscribersPayload, campaignsPayload] = await Promise.all([
          apiRequest<{ subscribers: NewsletterSubscriberRow[]; counts: Record<string, number> }>('/api/admin/newsletter/subscribers?limit=200'),
          apiRequest<{ campaigns: NewsletterCampaignRow[] }>('/api/admin/newsletter/campaigns'),
        ]);
        result = { newsletterSubscribers: subscribersPayload.subscribers, newsletterCounts: subscribersPayload.counts, newsletterCampaigns: campaignsPayload.campaigns };
      } else if (active === 'Campaigns') {
        result = await apiRequest<{ campaigns: Campaign[] }>('/api/admin/campaigns');
      } else if (active === 'Volunteers') {
        result = await apiRequest<{ applications: Volunteer[] }>('/api/admin/volunteers');
      } else if (active === 'Messages') {
        // The Messages & Email Center manages its own fetching and state.
        result = {};
      } else if (active === 'Inquiries') {
        result = await apiRequest<{ contact: ContactInquiryRow[]; partnerships: PartnershipInquiryRow[]; reviews: ReviewRow[] }>('/api/admin/inquiries');
      } else if (active === 'Projects') {
        result = await apiRequest<{ projects: AdminProjectRow[] }>('/api/admin/projects');
      } else if (active === 'Impact') {
        result = await apiRequest<ImpactAdminData>('/api/admin/impact-stats');
      } else if (active === 'Currencies') {
        result = await apiRequest<CurrencyAdminData>('/api/admin/currencies');
      } else if (active === 'Website Studio') {
        const studio: Record<string, unknown> = {};
        const tasks: Promise<void>[] = [];
        if (canViewStudioArea(user, 'PAGES')) tasks.push(apiRequest<{ pages: unknown[] }>('/api/admin/content/studio/pages').then((payload) => { studio.pages = payload.pages; }));
        if (canViewStudioArea(user, 'MEDIA')) tasks.push(apiRequest<{ media: unknown[] }>('/api/admin/content/studio/media').then((payload) => { studio.media = payload.media; }));
        if (canViewStudioArea(user, 'POSTS')) tasks.push(Promise.all([
          apiRequest<{ posts: unknown[] }>('/api/admin/content/studio/posts'),
          apiRequest<{ categories: unknown[] }>('/api/admin/content/studio/categories'),
          apiRequest<{ stories: Story[] }>('/api/admin/content/stories'),
        ]).then(([posts, categories, stories]) => { studio.posts = posts.posts; studio.categories = categories.categories; studio.stories = stories.stories; }));
        if (canViewStudioArea(user, 'PARTNERS')) tasks.push(Promise.all([
          apiRequest<{ partners: unknown[] }>('/api/admin/content/studio/partners'),
          apiRequest<{ showcase: unknown }>('/api/admin/content/studio/partners/showcase'),
        ]).then(([partners, showcase]) => { studio.partners = partners.partners; studio.partnerShowcase = showcase.showcase; }));
        if (canViewStudioArea(user, 'LEADERSHIP')) tasks.push(Promise.all([
          apiRequest<{ members: unknown[] }>('/api/admin/content/studio/leadership/members'),
          apiRequest<{ categories: unknown[] }>('/api/admin/content/studio/leadership/categories'),
          apiRequest<{ showcase: unknown }>('/api/admin/content/studio/leadership/showcase'),
        ]).then(([members, categories, showcase]) => { studio.teamMembers = members.members; studio.teamCategories = categories.categories; studio.leadershipShowcase = showcase.showcase; }));
        if (canViewStudioArea(user, 'IMPACT')) tasks.push(apiRequest<{ metrics: unknown[]; reports: unknown[] }>('/api/admin/content/studio/impact').then((payload) => { studio.impactMetrics = payload.metrics; studio.impactReports = payload.reports; }));
        if (canViewStudioArea(user, 'EVENTS')) tasks.push(apiRequest<{ events: unknown[] }>('/api/admin/content/studio/events').then((payload) => { studio.events = payload.events; }));
        if (canViewStudioArea(user, 'GALLERY')) tasks.push(apiRequest<{ images: unknown[] }>('/api/admin/content/studio/gallery').then((payload) => { studio.galleryImages = payload.images; }));
        if (canViewStudioArea(user, 'BRAND')) tasks.push(apiRequest<{ brand: unknown }>('/api/admin/content/studio/brand').then((payload) => { studio.brand = payload.brand; }));
        if (canViewStudioArea(user, 'NAVIGATION')) tasks.push(apiRequest<{ navigation: unknown }>('/api/admin/content/studio/navigation').then((payload) => { studio.navigation = payload.navigation; }));
        if (canViewStudioArea(user, 'SETTINGS')) tasks.push(apiRequest<{ settings: unknown; announcementBar?: unknown }>('/api/admin/content/studio/settings').then((payload) => { studio.studioSettings = payload.settings; studio.announcementBar = payload.announcementBar; }));
        if (user.role === 'SUPER_ADMIN') tasks.push(apiRequest<{ users: unknown[] }>('/api/admin/content/studio/permissions').then((payload) => { studio.cmsUsers = payload.users; }));
        await Promise.all(tasks);
        result = studio;
      } else if (active === 'Staff & roles') {
        const [users, settings] = await Promise.all([
          apiRequest<{ users: StaffUser[] }>('/api/admin/users'),
          apiRequest<{ settings: Record<string, string>; definitions: Record<string, { description: string }> }>('/api/admin/settings'),
        ]);
        result = { users: users.users, settings: settings.settings, settingDefinitions: settings.definitions };
      } else if (active === 'Audit log') {
        result = await apiRequest<{ events: AuditEvent[] }>('/api/admin/audit?limit=100');
      }
      setData(result);
    } catch (error) {
      if (error instanceof DashboardApiError && error.status === 401) {
        if (!await onLogout()) setGlobalError('This session has expired and could not be revoked from the server. Refresh and retry sign-out.');
        return;
      }
      setGlobalError(errorCopy(error));
      setData({});
    } finally { setLoading(false); }
  }, [active, onLogout, refreshKey, user]);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);
  useEffect(() => { if (!flash) return; const timer = window.setTimeout(() => setFlash(''), 4500); return () => window.clearTimeout(timer); }, [flash]);

  const mutate = async (path: string, body: unknown, method = 'POST'): Promise<boolean> => {
    setGlobalError('');
    try {
      await apiRequest<unknown>(path, { method, body: jsonBody(body) });
      setFlash('Your change was saved and added to the audit log.');
      setRefreshKey((value) => value + 1);
      return true;
    } catch (error) { setGlobalError(errorCopy(error)); return false; }
  };

  const handleLogout = async () => {
    setLogoutMessage('');
    if (!await onLogout()) setLogoutMessage('Could not revoke this session. You are still signed in; try again when the connection is available.');
  };

  const titles: Record<AdminView, string> = {
    Overview: `Good day, ${user.fullName.split(/\s+/)[0] || 'team'}`,
    Campaigns: 'Campaign management', Projects: 'Project directory', Donations: 'Verified giving records', Currencies: 'Multi-currency management', Impact: 'Impact statistics management', 'Payment gateways': 'Payment gateway management', Newsletter: 'Newsletter subscribers & campaigns', Messages: 'Messages & Email Center', Volunteers: 'Volunteer applications', Inquiries: 'Inquiries & reviews',
    'Website Studio': 'Website Studio', 'Staff & roles': 'Staff, roles & settings', 'Audit log': 'Security & activity log',
  };
  const descriptions: Record<AdminView, string> = {
    Overview: 'A live view of the records your staff role is allowed to access.',
    Campaigns: 'Create and update campaign records. Public publication requires Super Admin approval.',
    Donations: 'Payment records are shown from the server-side ledger. Finance roles can execute provider-backed refunds and audited status corrections.',
    Impact: 'Live homepage statistics computed from the verified ledger: donors, funds, confirmed donations and completed projects. Configure cards, heading and reporting currency with a live preview.',
    Currencies: 'Enable currencies, set defaults and country mapping, review exchange rates and timestamps, configure gateways per currency, and generate currency-specific reports.',
    'Payment gateways': 'Enable providers, review checkout status and monitor signed webhook activity. Secrets remain server-side.',
    Newsletter: 'Manage consented subscribers, export records and send campaigns. Unsubscribed or unconfirmed addresses are never included.',
    Messages: 'One centralized inbox for website enquiries and incoming EVFC email: read, reply, forward, assign and track delivery over the configured SMTP and IMAP mailboxes.',
    Volunteers: 'Review volunteer enquiries and update their workflow status.',
    Inquiries: 'Read messages from the contact and partnership forms, and approve or decline website reviews before they appear publicly.',
    Projects: 'Draft project profiles, then publish the ones approved for the public directory. Published profiles appear on the public projects pages.',
    'Website Studio': 'Create pages, manage partners, media and news, and maintain EVFC’s approved brand, navigation and website settings.',
    'Staff & roles': 'Manage individual staff access and selected public website settings.',
    'Audit log': 'Review recorded sign-ins and sensitive administrative changes.',
  };

  return <div className="admin-app secure-admin-app">
    <aside className="admin-sidebar secure-admin-sidebar">
      <BrandMark inverse />
      <div className="admin-workspace-label">EVFC WORKSPACE <span>SECURE</span></div>
      <nav className="admin-nav" aria-label="Administration"><span className="admin-nav-label">WORKSPACE</span>{menu.map(({ label, icon: Icon }) => <button key={label} type="button" className={`admin-nav-item${active === label ? ' active' : ''}`} onClick={() => setActive(label)}><Icon size={17} strokeWidth={1.75} /><span>{label}</span>{active === label && <ChevronRight size={15} className="admin-nav-chevron" />}</button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><ShieldCheck size={18} /><div><strong>Role-protected access</strong><span>{roleLabels[user.role]}</span></div></div><a className="sidebar-back-link" href="/"><ArrowLeft size={15} /> View public website</a><div className="sidebar-identity"><span className="identity-avatar">{initials(user.fullName)}</span><span><strong>{user.fullName}</strong><small>{roleLabels[user.role]}</small></span><button className="secure-logout-button" type="button" title="Sign out" aria-label="Sign out" onClick={() => void handleLogout()}><LogOut size={15} /></button></div></div>
    </aside>
    <main className="admin-main secure-admin-main">
      <header className="admin-topbar secure-admin-topbar"><div className="admin-breadcrumb"><span>Administration</span><ChevronRight size={14} /><strong>{active}</strong></div><div className="secure-admin-top-actions"><SecurityPill good>Authenticated</SecurityPill><button className="dashboard-quiet-button" type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={14} /> Refresh</button><span className="admin-top-avatar">{initials(user.fullName)}</span></div></header>
      <div className="admin-content secure-admin-content">
        <div className="admin-heading-row"><div><p className="admin-overline">EVFC SECURE ADMINISTRATION</p><h1>{titles[active]}</h1><p className="admin-subtitle">{descriptions[active]}</p></div><span className="dashboard-role-chip">{roleLabels[user.role]}</span></div>
        {user.mustChangePassword && <ChangePasswordPanel onChanged={() => { onUserChange({ ...user, mustChangePassword: false }); setFlash('Your password was updated. Other sessions have been revoked.'); }} />}
        {globalError && <div className="dashboard-alert dashboard-alert-error" role="alert"><CircleHelp size={17} /><span>{globalError}</span></div>}
        {logoutMessage && <div className="dashboard-alert dashboard-alert-error" role="alert"><CircleHelp size={17} /><span>{logoutMessage}</span></div>}
        {flash && <div className="dashboard-alert dashboard-alert-success" role="status"><Check size={17} /><span>{flash}</span><button type="button" onClick={() => setFlash('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
        {loading ? <div className="dashboard-panel dashboard-panel-loading"><div className="dashboard-spinner" /><p>Loading authorized records…</p></div> : <AdminActivePanel active={active} user={user} data={data} overview={overview} mutate={mutate} setFlash={setFlash} refresh={() => setRefreshKey((value) => value + 1)} />}
        <div className="admin-footer-note"><span>EVFC · SECURE WORKSPACE</span><span>Access is role-checked on every API request.</span></div>
      </div>
    </main>
  </div>;
}

function ChangePasswordPanel({ onChanged }: { onChanged: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await apiRequest('/api/auth/admin/change-password', { method: 'POST', body: jsonBody({ currentPassword: form.get('currentPassword'), newPassword: form.get('newPassword') }) });
      formElement.reset(); onChanged();
    } catch (reason) { setError(errorCopy(reason)); }
    finally { setBusy(false); }
  };
  return <section className="dashboard-panel password-change-panel"><div><p className="dashboard-section-kicker">REQUIRED ACCOUNT SECURITY</p><h2>Set a new private password</h2><p>This account must change its temporary password before continuing. Use at least 14 characters.</p></div><form className="dashboard-form dashboard-password-form" onSubmit={submit}><label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={256} /></label><label>New password<input name="newPassword" type="password" autoComplete="new-password" minLength={14} required maxLength={256} /></label>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<button type="submit" className="dashboard-button dashboard-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'} <ArrowRight size={15} /></button></form></section>;
}

function MfaPanel({ setFlash }: { setFlash: (message: string) => void }) {
  const [state, setState] = useState<{ enabled: boolean; pendingSetup: boolean } | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<{ enabled: boolean; pendingSetup: boolean }>('/api/auth/admin/mfa')
      .then((result) => { if (active) setState(result); })
      .catch(() => { if (active) setState({ enabled: false, pendingSetup: false }); });
    return () => { active = false; };
  }, []);

  const beginSetup = async () => {
    setError(''); setBusy(true);
    try {
      const result = await apiRequest<{ secret: string; qr: string }>('/api/auth/admin/mfa/setup', { method: 'POST' });
      setSetup({ secret: result.secret, qr: result.qr });
    } catch (reason) { setError(errorCopy(reason)); }
    finally { setBusy(false); }
  };

  const submitCode = (path: string, onSuccess: () => void) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setBusy(true);
    const code = String(new FormData(event.currentTarget).get('code') || '');
    try {
      await apiRequest(path, { method: 'POST', body: jsonBody({ code }) });
      onSuccess();
    } catch (reason) { setError(errorCopy(reason)); }
    finally { setBusy(false); }
  };

  const activate = submitCode('/api/auth/admin/mfa/activate', () => {
    setState({ enabled: true, pendingSetup: false }); setSetup(null);
    setFlash('Two-factor authentication is now on for your account.');
  });
  const disable = submitCode('/api/auth/admin/mfa/disable', () => {
    setState({ enabled: false, pendingSetup: false });
    setFlash('Two-factor authentication is now off for your account.');
  });

  if (!state) return null;
  return <section className="dashboard-panel password-change-panel">
    <div>
      <p className="dashboard-section-kicker">ACCOUNT SECURITY</p>
      <h2>{state.enabled ? 'Two-factor authentication is on' : 'Add a second sign-in step'}</h2>
      <p>{state.enabled
        ? 'Signing in to this account requires a 6-digit code from your authenticator app in addition to your password. Keep your authenticator app available; a Super Admin can reset this only from the staff table.'
        : 'Protect your account with an authenticator app (Google Authenticator, Authy, 1Password or similar). After setup, every sign-in needs your password plus a rotating 6-digit code.'}</p>
    </div>
    {state.enabled ? (
      <form className="dashboard-form dashboard-password-form" onSubmit={disable}>
        <label>Turn off two-factor authentication<input name="code" type="text" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required maxLength={6} minLength={6} placeholder="Current 6-digit code" disabled={busy} /></label>
        <small>Enter your current code to prove possession before removing the protection.</small>
        {error && <p className="dashboard-form-error" role="alert">{error}</p>}
        <button type="submit" className="dashboard-button dashboard-button-secondary" disabled={busy}>{busy ? 'Working…' : 'Turn off two-factor'}</button>
      </form>
    ) : setup ? (
      <form className="dashboard-form dashboard-password-form" onSubmit={activate}>
        <div className="dashboard-mfa-setup">
          <img src={setup.qr} width={160} height={160} alt="QR code to scan with your authenticator app" />
          <div>
            <p>Scan this code with your authenticator app, or enter the key manually:</p>
            <code className="dashboard-mfa-secret">{setup.secret}</code>
            <small>Adding the same account to a second device is recommended before you rely on it.</small>
          </div>
        </div>
        <label>Confirmation code<input name="code" type="text" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required maxLength={6} minLength={6} placeholder="000000" disabled={busy} /></label>
        {error && <p className="dashboard-form-error" role="alert">{error}</p>}
        <div className="dashboard-inline-actions">
          <button type="submit" className="dashboard-button dashboard-button-primary" disabled={busy}>{busy ? 'Activating…' : 'Activate two-factor'}</button>
          <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => { setSetup(null); setError(''); }} disabled={busy}>Cancel</button>
        </div>
      </form>
    ) : (
      <div>
        {error && <p className="dashboard-form-error" role="alert">{error}</p>}
        <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void beginSetup()} disabled={busy}>{busy ? 'Preparing…' : 'Begin setup'} <ArrowRight size={15} /></button>
      </div>
    )}
  </section>;
}

function AdminActivePanel({ active, user, data, overview, mutate, setFlash, refresh }: {
  active: AdminView; user: AdminUser; data: Record<string, unknown>; overview: Overview | null;
  mutate: (path: string, body: unknown, method?: string) => Promise<boolean>;
  setFlash: (message: string) => void;
  refresh: () => void;
}) {
  if (active === 'Overview') return <><OverviewPanel overview={overview} />{!user.mustChangePassword && <MfaPanel setFlash={setFlash} />}</>;
  if (active === 'Donations') return <DonationsPanel donations={(data.donations as Donation[] | undefined) || []} role={user.role} mutate={mutate} />;
  if (active === 'Payment gateways') return <GatewaysPanel gateways={(data.gateways as GatewayInfo[] | undefined) || []} events={(data.events as WebhookEventRow[] | undefined) || []} user={user} mutate={mutate} setFlash={setFlash} refresh={refresh} />;
  if (active === 'Newsletter') return <NewsletterPanel subscribers={(data.newsletterSubscribers as NewsletterSubscriberRow[] | undefined) || []} counts={(data.newsletterCounts as Record<string, number> | undefined) || {}} campaigns={(data.newsletterCampaigns as NewsletterCampaignRow[] | undefined) || []} user={user} mutate={mutate} setFlash={setFlash} refresh={refresh} />;
  if (active === 'Campaigns') return <CampaignsPanel campaigns={(data.campaigns as Campaign[] | undefined) || []} user={user} mutate={mutate} />;
  if (active === 'Messages') return <MessagesPanel user={user} setFlash={setFlash} />;
  if (active === 'Volunteers') return <VolunteersPanel applications={(data.applications as Volunteer[] | undefined) || []} mutate={mutate} />;
  if (active === 'Inquiries') return <InquiriesPanel contact={(data.contact as ContactInquiryRow[] | undefined) || []} partnerships={(data.partnerships as PartnershipInquiryRow[] | undefined) || []} reviews={(data.reviews as ReviewRow[] | undefined) || []} mutate={mutate} />;
  if (active === 'Projects') return <ProjectsPanel projects={(data.projects as AdminProjectRow[] | undefined) || []} mutate={mutate} />;
  if (active === 'Currencies') return 'settings' in data
    ? <CurrencyPanel data={data as CurrencyAdminData} mutate={mutate} />
    : <section className="dashboard-panel"><PanelHeading title="Multi-currency management" subtitle="Loading currency settings…" /></section>;
  if (active === 'Impact') return 'stats' in data
    ? <ImpactStatsPanel data={data as ImpactAdminData} user={user} mutate={mutate} refresh={refresh} />
    : <section className="dashboard-panel"><PanelHeading title="Impact statistics" subtitle="Loading verified figures…" /></section>;
  if (active === 'Website Studio') return <WebsiteStudioPanel user={user} data={data} mutate={mutate} refresh={refresh} setFlash={setFlash} />;
  if (active === 'Staff & roles') return <TeamPanel users={(data.users as StaffUser[] | undefined) || []} settings={(data.settings as Record<string, string> | undefined) || {}} definitions={(data.settingDefinitions as Record<string, { description: string }> | undefined) || {}} currentUser={user} mutate={mutate} setFlash={setFlash} />;
  return <AuditPanel events={(data.events as AuditEvent[] | undefined) || []} />;
}

function OverviewPanel({ overview }: { overview: Overview | null }) {
  if (!overview) return <DashboardEmpty title="Overview is unavailable" text="The dashboard could not load permitted summary data." />;
  const counts = overview.counts;
  const cards: { label: string; value: number | null; icon: typeof Wallet; tone: string; detail: string }[] = [];
  if (overview.capabilities.canViewDonations) cards.push({ label: 'Donor profiles', value: counts.donors, icon: UsersRound, tone: 'metric-icon-gold', detail: 'Existing donor records' });
  if (overview.capabilities.canManageCampaigns) cards.push({ label: 'Active campaigns', value: counts.activeCampaigns, icon: Heart, tone: 'metric-icon-clay', detail: `${counts.campaigns ?? '—'} campaign records` });
  if (overview.capabilities.canManageVolunteers) cards.push({ label: 'Applications received', value: counts.pendingVolunteers, icon: HandHeart, tone: 'metric-icon-blue', detail: `${counts.volunteers ?? '—'} volunteer enquiries` });
  if (overview.capabilities.canViewDonations && overview.donationsByCurrency) {
    const confirmed = overview.donationsByCurrency.filter((item) => item.status === 'SUCCEEDED').reduce((sum, item) => sum + item.count, 0);
    cards.push({ label: 'Confirmed gifts', value: confirmed, icon: Wallet, tone: 'metric-icon-green', detail: 'Provider-verified records' });
  }
  return <>
    <div className="dashboard-security-banner"><ShieldCheck size={17} /><span><strong>Authenticated as {overview.user.fullName}.</strong> Summary information is limited to your {roleLabels[overview.user.role]} permissions.</span></div>
    {cards.length ? <div className="admin-metric-grid secure-metric-grid">{cards.map(({ label, value, icon: Icon, tone, detail }) => <article className="admin-metric-card secure-metric-card" key={label}><span className={`metric-icon ${tone}`}><Icon size={19} /></span><span className="metric-label">{label}</span><strong>{value ?? '—'}</strong><span className="metric-foot">{detail}</span></article>)}</div> : <DashboardEmpty title="Your workspace is ready" text="No summary modules are assigned to this role. Use the navigation to view records you are permitted to access." />}
    {overview.capabilities.canViewDonations && overview.donationsByCurrency && <section className="dashboard-panel dashboard-summary-panel"><PanelHeading title="Gift totals by currency and status" subtitle="Amounts come from recorded payment values; only SUCCEEDED rows represent confirmed gifts." /><div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Currency</th><th>Status</th><th>Recorded amount</th><th>Records</th></tr></thead><tbody>{overview.donationsByCurrency.length ? overview.donationsByCurrency.map((row) => <tr key={`${row.currency}-${row.status}`}><td>{row.currency}</td><td><StatusBadge status={row.status} /></td><td>{formatMinor(row.amountMinor, row.currency)}</td><td>{row.count}</td></tr>) : <tr><td colSpan={4} className="dashboard-table-empty">No donation records yet.</td></tr>}</tbody></table></div></section>}
  </>;
}

function NewsletterPanel({ subscribers, counts, campaigns, user, mutate, setFlash, refresh }: {
  subscribers: NewsletterSubscriberRow[];
  counts: Record<string, number>;
  campaigns: NewsletterCampaignRow[];
  user: AdminUser;
  mutate: (path: string, body: unknown, method?: string) => Promise<boolean>;
  setFlash: (message: string) => void;
  refresh: () => void;
}) {
  const [view, setView] = useState<'subscribers' | 'campaigns'>('subscribers');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [busy, setBusy] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const canExport = ['SUPER_ADMIN', 'ADMINISTRATOR'].includes(user.role);

  const filtered = subscribers.filter((subscriber) => {
    if (statusFilter !== 'ALL' && subscriber.status !== statusFilter) return false;
    if (search && !subscriber.email.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const exportCsv = async () => {
    setBusy('export');
    try {
      const response = await fetch('/api/admin/newsletter/subscribers/export', { cache: 'no-store' });
      if (!response.ok) throw new Error('export failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `evfc-newsletter-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      setFlash('Subscriber export downloaded. The export was recorded in the audit log.');
    } catch {
      setFlash('The subscriber export could not be downloaded.');
    } finally {
      setBusy('');
    }
  };

  const removeSubscriber = async (subscriber: NewsletterSubscriberRow) => {
    if (!window.confirm(`Delete ${subscriber.email} and their consent record? This cannot be undone.`)) return;
    setBusy(subscriber.id);
    const ok = await mutate(`/api/admin/newsletter/subscribers/${subscriber.id}`, undefined, 'DELETE');
    setBusy('');
    setFlash(ok ? 'Subscriber record deleted.' : 'The subscriber record could not be deleted.');
    if (ok) refresh();
  };

  const createCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy('create');
    const ok = await mutate('/api/admin/newsletter/campaigns', { subject, body });
    setBusy('');
    if (ok) { setSubject(''); setBody(''); setShowComposer(false); setFlash('Campaign saved as a draft.'); refresh(); }
    else setFlash('The campaign could not be saved. Subject and body must meet the required lengths.');
  };

  const sendCampaign = async (campaign: NewsletterCampaignRow) => {
    if (!window.confirm(`Send “${campaign.subject}” to ${counts.SUBSCRIBED ?? 0} subscribed reader(s)? Unsubscribed and unconfirmed addresses are excluded.`)) return;
    setBusy(campaign.id);
    const ok = await mutate(`/api/admin/newsletter/campaigns/${campaign.id}/send`, {});
    setBusy('');
    setFlash(ok ? 'Campaign send finished. Review the delivered counts below.' : 'The campaign could not be sent. Check the email provider configuration.');
    if (ok) refresh();
  };

  const removeCampaign = async (campaign: NewsletterCampaignRow) => {
    if (!window.confirm(`Delete the campaign “${campaign.subject}”?`)) return;
    setBusy(campaign.id);
    const ok = await mutate(`/api/admin/newsletter/campaigns/${campaign.id}`, undefined, 'DELETE');
    setBusy('');
    setFlash(ok ? 'Campaign deleted.' : 'The campaign could not be deleted.');
    if (ok) refresh();
  };

  const statusChip = (status: string) => <span className={`dashboard-status-badge status-${status.toLowerCase()}`}>{displayStatus(status)}</span>;

  return <div className="dashboard-stack">
    <section className="dashboard-panel">
      <div className="dashboard-panel-heading-row">
        <PanelHeading title="Newsletter" subtitle="Subscribers are stored with consent evidence. Only confirmed, unsubscribed-free addresses can ever receive campaigns." />
        <div className="newsletter-admin-tabs" role="tablist" aria-label="Newsletter views">
          <button type="button" role="tab" aria-selected={view === 'subscribers'} className={view === 'subscribers' ? 'active' : ''} onClick={() => setView('subscribers')}>Subscribers</button>
          <button type="button" role="tab" aria-selected={view === 'campaigns'} className={view === 'campaigns' ? 'active' : ''} onClick={() => setView('campaigns')}>Campaigns</button>
        </div>
      </div>
      <div className="newsletter-count-chips">
        <span><strong>{counts.SUBSCRIBED ?? 0}</strong> subscribed</span>
        <span><strong>{counts.PENDING ?? 0}</strong> pending confirmation</span>
        <span><strong>{counts.UNSUBSCRIBED ?? 0}</strong> unsubscribed</span>
      </div>
      {view === 'subscribers' ? (
        <>
          <div className="newsletter-admin-toolbar">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search subscribers by email…" aria-label="Search subscribers" />
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter by status">
              <option value="ALL">All statuses</option>
              <option value="SUBSCRIBED">Subscribed</option>
              <option value="PENDING">Pending</option>
              <option value="UNSUBSCRIBED">Unsubscribed</option>
            </select>
            {canExport && <button className="dashboard-button dashboard-button-secondary" type="button" disabled={busy === 'export'} onClick={() => void exportCsv()}>{busy === 'export' ? 'Exporting…' : 'Export CSV'}</button>}
          </div>
          <div className="dashboard-table-wrap">
            <table className="dashboard-table">
              <thead><tr><th>Email</th><th>Status</th><th>Source</th><th>Consent given</th><th>Subscribed</th><th>Unsubscribed</th><th></th></tr></thead>
              <tbody>{filtered.length ? filtered.map((subscriber) => <tr key={subscriber.id}>
                <td><strong>{subscriber.email}</strong>{subscriber.consentText && <small className="dashboard-cell-sub" title={subscriber.consentText}>Consent: {subscriber.consentText.slice(0, 46)}…</small>}</td>
                <td>{statusChip(subscriber.status)}</td>
                <td>{displayStatus(subscriber.source)}</td>
                <td>{formatDate(subscriber.consentAt)}</td>
                <td>{formatDate(subscriber.createdAt)}</td>
                <td>{subscriber.unsubscribedAt ? formatDate(subscriber.unsubscribedAt) : '—'}</td>
                <td><button className="dashboard-text-control" type="button" disabled={busy === subscriber.id} onClick={() => void removeSubscriber(subscriber)}>Delete</button></td>
              </tr>) : <tr><td colSpan={7} className="dashboard-table-empty">No subscribers match this view.</td></tr>}</tbody>
            </table>
          </div>
          <p className="dashboard-footnote">Exports include consent evidence and are recorded in the audit log. Deleting a record removes it in line with the privacy policy.</p>
        </>
      ) : (
        <>
          <div className="dashboard-panel-heading-row">
            <p className="dashboard-footnote" style={{ margin: 0 }}>Campaigns send only to confirmed Subscribed addresses and always include an unsubscribe link.</p>
            <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => setShowComposer((value) => !value)}>{showComposer ? 'Close composer' : 'New campaign'}</button>
          </div>
          {showComposer && <form className="dashboard-form dashboard-record-form" onSubmit={createCampaign}>
            <div className="dashboard-form-grid">
              <label className="dashboard-form-wide">Subject<input value={subject} onChange={(event) => setSubject(event.target.value)} required minLength={3} maxLength={200} placeholder="Updates with purpose — December note" /></label>
              <label className="dashboard-form-wide">Body<textarea value={body} onChange={(event) => setBody(event.target.value)} required minLength={10} maxLength={20000} rows={6} placeholder="Write the newsletter body. Paragraph breaks are preserved." /></label>
            </div>
            <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy === 'create'}>{busy === 'create' ? 'Saving…' : 'Save draft'} <ArrowRight size={15} /></button>
          </form>}
          <div className="dashboard-table-wrap">
            <table className="dashboard-table">
              <thead><tr><th>Subject</th><th>Status</th><th>Created</th><th>Delivered</th><th>Failed</th><th>Sent</th><th></th></tr></thead>
              <tbody>{campaigns.length ? campaigns.map((campaign) => <tr key={campaign.id}>
                <td><strong>{campaign.subject}</strong><small className="dashboard-cell-sub">by {campaign.createdByName || 'staff'}</small></td>
                <td>{statusChip(campaign.status)}</td>
                <td>{formatDate(campaign.createdAt)}</td>
                <td>{campaign.sentCount}/{campaign.recipientCount || '—'}</td>
                <td>{campaign.failedCount || '—'}</td>
                <td>{campaign.sentAt ? formatDate(campaign.sentAt) : '—'}</td>
                <td className="newsletter-campaign-actions">
                  {campaign.status === 'DRAFT' && <button className="dashboard-text-control" type="button" disabled={busy === campaign.id} onClick={() => void sendCampaign(campaign)}>{busy === campaign.id ? 'Sending…' : 'Send'}</button>}
                  <button className="dashboard-text-control" type="button" disabled={busy === campaign.id} onClick={() => void removeCampaign(campaign)}>Delete</button>
                </td>
              </tr>) : <tr><td colSpan={7} className="dashboard-table-empty">No campaigns have been created.</td></tr>}</tbody>
            </table>
          </div>
        </>
      )}
    </section>
  </div>;
}

function GatewaysPanel({ gateways, events, user, mutate, setFlash, refresh }: {
  gateways: GatewayInfo[];
  events: WebhookEventRow[];
  user: AdminUser;
  mutate: (path: string, body: unknown, method?: string) => Promise<boolean>;
  setFlash: (message: string) => void;
  refresh: () => void;
}) {
  const [busy, setBusy] = useState('');
  const isSuperAdmin = user.role === 'SUPER_ADMIN';
  const toggleGateway = async (gateway: GatewayInfo) => {
    setBusy(gateway.id);
    const ok = await mutate(`/api/admin/payments/gateways/${gateway.id}`, { isEnabled: !gateway.enabled }, 'PATCH');
    setBusy('');
    if (ok) {
      setFlash(`${gateway.label} ${gateway.enabled ? 'disabled' : 'enabled'} for checkout.`);
      refresh();
    } else {
      setFlash(`The ${gateway.label} setting could not be changed.`);
    }
  };
  const stateLabels: Record<string, string> = { NOT_CONFIGURED: 'NOT CONFIGURED', DISABLED: 'DISABLED', SANDBOX: 'SANDBOX', LIVE: 'LIVE', ERROR: 'ERROR' };
  return <div className="dashboard-stack">
    <section className="dashboard-panel">
      <PanelHeading title="Payment gateways" subtitle="Enable or disable donation providers, review currencies, mode and webhook health. Secrets stay in the server environment and are never displayed here." />
      <div className="gateway-grid">
        {gateways.map((gateway) => (
          <article className="gateway-card" key={gateway.id}>
            <div className="gateway-card-head">
              <span className={`provider-logo provider-logo-${gateway.id.toLowerCase()}`}>{gateway.label}</span>
              <span className={`gateway-state gateway-state-${gateway.state.toLowerCase()}`}>{stateLabels[gateway.state] ?? gateway.state}</span>
            </div>
            <p className="gateway-blurb">{gateway.blurb}</p>
            <dl className="gateway-facts">
              <div><dt>Mode</dt><dd>{gateway.mode ? gateway.mode === 'live' ? 'Live' : 'Test / sandbox' : '—'}</dd></div>
              <div><dt>Currencies</dt><dd>{gateway.currencies.join(', ') || '—'}</dd></div>
              <div><dt>Recurring</dt><dd>{gateway.recurring ? 'Supported' : 'One-time only'}</dd></div>
              <div><dt>Secrets</dt><dd>{gateway.configured ? 'Configured server-side' : 'Not configured'}</dd></div>
              <div className="gateway-fact-wide"><dt>Webhook</dt><dd><code>{gateway.webhookPath}</code></dd></div>
            </dl>
            <div className="gateway-counts">
              <span className="gateway-count-succeeded"><strong>{gateway.counts.succeeded}</strong> succeeded</span>
              <span><strong>{gateway.counts.pending}</strong> pending</span>
              <span><strong>{gateway.counts.failed}</strong> failed</span>
              <span><strong>{gateway.counts.refunded}</strong> refunded</span>
            </div>
            <div className="gateway-actions">
              {isSuperAdmin
                ? <button className={`dashboard-button ${gateway.enabled ? 'dashboard-button-secondary' : 'dashboard-button-primary'}`} type="button" disabled={busy === gateway.id || !gateway.configured} onClick={() => void toggleGateway(gateway)}>{busy === gateway.id ? 'Saving…' : gateway.enabled ? 'Disable gateway' : 'Enable gateway'}</button>
                : <span className="gateway-role-note">A Super Admin can change gateway status.</span>}
              {!gateway.configured && <span className="gateway-hint">Add this provider’s keys to the server environment first.</span>}
            </div>
          </article>
        ))}
        {!gateways.length && <p className="dashboard-table-empty">Gateway settings are unavailable.</p>}
      </div>
      <p className="gateway-policy-note">Provider secrets are write-only environment values. PayPal and Stripe stay disabled until EVFC accounts are approved, and no gateway may be switched to live mode before sandbox end-to-end testing passes.</p>
    </section>
    <section className="dashboard-panel">
      <PanelHeading title="Integration logs" subtitle="Signed webhook events received from the gateways, newest first." />
      <div className="dashboard-table-wrap">
        <table className="dashboard-table">
          <thead><tr><th>Received</th><th>Provider</th><th>Event</th><th>Event ID</th></tr></thead>
          <tbody>{events.length ? events.map((event) => <tr key={`${event.provider}-${event.eventId}`}><td>{formatDate(event.processedAt)}</td><td>{displayStatus(event.provider)}</td><td>{event.eventType}</td><td><code>{event.eventId}</code></td></tr>) : <tr><td colSpan={4} className="dashboard-table-empty">No webhook events have been received.</td></tr>}</tbody>
        </table>
      </div>
    </section>
  </div>;
}

// Mirrors the server-side matrix in donation-controls.ts: confirmed money is only
// reachable through provider verification or the refund flow.
const manualDonationTransitions: Record<string, string[]> = {
  PENDING: ['SUCCEEDED', 'FAILED', 'CANCELLED'],
  FAILED: ['PENDING', 'SUCCEEDED', 'CANCELLED'],
  CANCELLED: ['PENDING', 'SUCCEEDED'],
  SUCCEEDED: [],
  PARTIALLY_REFUNDED: [],
  REFUNDED: [],
};

function DonationsPanel({ donations, role, mutate }: { donations: Donation[]; role: AdminRole; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const canManage = role === 'SUPER_ADMIN' || role === 'FINANCE_OFFICER';
  const changeStatus = async (donation: Donation, status: string) => {
    const reason = window.prompt(`Reason for moving ${donation.reference} to ${status}. This reason is stored in the audit log:`);
    if (reason === null) return;
    await mutate(`/api/admin/donations/${donation.id}/status`, { status, reason }, 'POST');
  };
  const refund = async (donation: Donation) => {
    if (!window.confirm(`Refund ${donation.reference} through ${donation.provider ? displayStatus(donation.provider) : 'the provider'}? The ledger updates only after the provider confirms; this cannot be undone.`)) return;
    await mutate(`/api/admin/donations/${donation.id}/refund`, {}, 'POST');
  };
  const refundable = (donation: Donation) => donation.status === 'SUCCEEDED' || donation.status === 'PARTIALLY_REFUNDED';
  const columns = canManage ? 8 : 7;
  return <section className="dashboard-panel"><PanelHeading title="Donation ledger" subtitle="Amounts are stored as minor currency units. Only provider-verified Successful gifts count toward campaign totals. Finance roles can execute provider-backed refunds and audited manual status corrections directly from this ledger." /><div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Reference</th><th>Date</th><th>Donor</th><th>Method</th><th>Designation</th><th>Amount</th><th>Status</th>{canManage && <th>Controls</th>}</tr></thead><tbody>{donations.length ? donations.map((donation) => <tr key={donation.id}><td><code>{donation.reference}</code>{donation.receiptNumber && <small className="dashboard-cell-sub">Receipt {donation.receiptNumber}</small>}</td><td>{formatDate(donation.createdAt)}</td><td>{donation.anonymous || role === 'AUDITOR' ? 'Private' : donation.donor?.fullName || donation.donor?.email || '—'}</td><td>{donation.provider ? displayStatus(donation.provider) : '—'}</td><td>{displayStatus(donation.designation)}</td><td>{formatMinor(donation.amountMinor, donation.currency)}</td><td><StatusBadge status={donation.status} /></td>{canManage && <td><select aria-label={`Change status for ${donation.reference}`} value="" onChange={(event) => { if (event.target.value) void changeStatus(donation, event.target.value); }}><option value="">Change status…</option>{(manualDonationTransitions[donation.status] ?? []).map((status) => <option key={status}>{status}</option>)}</select>{refundable(donation) && <>{' '}<button className="dashboard-text-control" type="button" onClick={() => void refund(donation)}>Refund</button></>}</td>}</tr>) : <tr><td colSpan={columns} className="dashboard-table-empty">No donation records are available.</td></tr>}</tbody></table></div><p className="dashboard-footnote">No card details are stored or shown. Payment success is determined by server-side provider verification. Manual status changes require a recorded reason and never overwrite confirmed or refunded money.</p></section>;
}

function CampaignsPanel({ campaigns, user, mutate }: { campaigns: Campaign[]; user: AdminUser; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const [showForm, setShowForm] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const canEditCampaigns = user.role === 'SUPER_ADMIN' || ['ADMINISTRATOR', 'CAMPAIGN_MANAGER'].includes(user.role) || user.cmsPermissions?.some((grant) => grant.area === 'CAMPAIGNS' && (grant.canEdit || grant.canPublish)) === true;
  const canPublishCampaigns = user.role === 'SUPER_ADMIN' || user.cmsPermissions?.some((grant) => grant.area === 'CAMPAIGNS' && grant.canPublish) === true;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFormError(''); setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const target = String(form.get('targetAmountMinor') || '').trim();
    const body = { slug: String(form.get('slug') || '').trim(), title: String(form.get('title') || '').trim(), summary: String(form.get('summary') || '').trim(), description: String(form.get('description') || '').trim(), ...(target ? { targetAmountMinor: target } : {}), ...(form.get('targetCurrency') ? { targetCurrency: String(form.get('targetCurrency')) } : {}) };
    const ok = await mutate('/api/admin/campaigns', body);
    if (ok) { formElement.reset(); setShowForm(false); }
    else setFormError('The campaign could not be saved. Review the data and permissions, then try again.');
    setBusy(false);
  };
  const changeStatus = async (campaign: Campaign, status: string) => { await mutate(`/api/admin/campaigns/${campaign.id}`, { status }, 'PATCH'); };
  return <div className="dashboard-stack">
    <section className="dashboard-panel"><div className="dashboard-panel-heading-row"><PanelHeading title="Campaigns" subtitle="Public campaign status changes require a publish grant or Super Admin approval." />{canEditCampaigns && <button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => setShowForm((value) => !value)}>{showForm ? 'Close form' : 'New campaign'} <ChevronDown size={15} /></button>}</div>
      {showForm && <form className="dashboard-form dashboard-record-form" onSubmit={submit}><div className="dashboard-form-grid"><label>Campaign title<input name="title" required maxLength={180} /></label><label>URL slug<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={140} placeholder="community-learning" /></label><label className="dashboard-form-wide">Summary<input name="summary" required maxLength={320} /></label><label className="dashboard-form-wide">Description<textarea name="description" rows={5} required maxLength={20000} /></label><label>Target amount (minor units)<input name="targetAmountMinor" inputMode="numeric" pattern="[0-9]{1,18}" placeholder="Optional" /></label><label>Currency<select name="targetCurrency" defaultValue=""><option value="">Not set</option>{['NGN', 'USD', 'GBP', 'EUR', 'CAD'].map((currency) => <option key={currency}>{currency}</option>)}</select></label></div>{formError && <p className="dashboard-form-error" role="alert">{formError}</p>}<button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save draft'} <ArrowRight size={15} /></button></form>}
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Campaign</th><th>Target</th><th>Donations</th><th>Status</th><th>Updated</th><th>Workflow</th></tr></thead><tbody>{campaigns.length ? campaigns.map((campaign) => <tr key={campaign.id}><td><strong>{campaign.title}</strong><small className="dashboard-cell-sub">/{campaign.slug}</small></td><td>{campaign.targetAmountMinor ? campaign.targetCurrency ? formatMinor(campaign.targetAmountMinor, campaign.targetCurrency) : 'Currency not set' : 'Not set'}</td><td>{campaign.donationCount}</td><td><StatusBadge status={campaign.status} /></td><td>{formatDate(campaign.updatedAt)}</td><td><button className="dashboard-text-control" type="button" onClick={() => setSelectedCampaign(campaign)}>Edit campaign</button><select aria-label={`Change ${campaign.title} status`} value={campaign.status} disabled={!canPublishCampaigns && !['DRAFT', 'IN_REVIEW'].includes(campaign.status)} onChange={(event) => void changeStatus(campaign, event.target.value)}>{campaignStatuses.filter((status) => canPublishCampaigns || ['DRAFT', 'IN_REVIEW'].includes(status) || status === campaign.status).map((status) => <option value={status} key={status}>{displayStatus(status)}</option>)}</select></td></tr>) : <tr><td colSpan={6} className="dashboard-table-empty">No campaigns have been created.</td></tr>}</tbody></table></div>
      {selectedCampaign && <CampaignEditor campaign={selectedCampaign} onCancel={() => setSelectedCampaign(null)} mutate={mutate} />}
    </section>
  </div>;
}

function CampaignEditor({ campaign, onCancel, mutate }: { campaign: Campaign; onCancel: () => void; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    const target = String(form.get('targetAmountMinor') || '').trim();
    const currency = String(form.get('targetCurrency') || '').trim();
    const startsAt = String(form.get('startsAt') || '').trim();
    const endsAt = String(form.get('endsAt') || '').trim();
    const body = {
      slug: String(form.get('slug') || '').trim(), title: String(form.get('title') || '').trim(),
      summary: String(form.get('summary') || '').trim(), description: String(form.get('description') || '').trim(),
      targetAmountMinor: target || null, targetCurrency: currency || null,
      startsAt: startsAt ? new Date(startsAt).toISOString() : null,
      endsAt: endsAt ? new Date(endsAt).toISOString() : null,
    };
    const ok = await mutate(`/api/admin/campaigns/${campaign.id}`, body, 'PATCH');
    setBusy(false); if (ok) onCancel(); else setError('Campaign changes could not be saved. Check the target, dates and URL slug.');
  };
  return <form className="dashboard-form dashboard-record-form" onSubmit={submit}><p className="dashboard-section-kicker">EDIT CAMPAIGN · {campaign.title}</p>{campaign.status === 'ACTIVE' && <div className="dashboard-info-note"><ShieldCheck size={16} /><span>Editing live campaign details as a non-Super Admin moves the campaign to review and removes it from public listings until a Super Admin republishes it.</span></div>}<div className="dashboard-form-grid"><label>Title<input name="title" defaultValue={campaign.title} maxLength={180} required /></label><label>URL slug<input name="slug" defaultValue={campaign.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={140} required /></label><label className="dashboard-form-wide">Summary<input name="summary" defaultValue={campaign.summary} maxLength={320} required /></label><label className="dashboard-form-wide">Description<textarea name="description" defaultValue={campaign.description} rows={5} maxLength={20000} required /></label><label>Target amount (minor units)<input name="targetAmountMinor" defaultValue={campaign.targetAmountMinor || ''} inputMode="numeric" pattern="[0-9]{1,18}" /></label><label>Currency<select name="targetCurrency" defaultValue={campaign.targetCurrency || ''}><option value="">Not set</option>{['NGN', 'USD', 'GBP', 'EUR', 'CAD'].map((currency) => <option key={currency}>{currency}</option>)}</select></label><label>Start date<input name="startsAt" type="datetime-local" defaultValue={toDateTimeLocal(campaign.startsAt)} /></label><label>End date<input name="endsAt" type="datetime-local" defaultValue={toDateTimeLocal(campaign.endsAt)} /></label></div>{error && <p className="dashboard-form-error" role="alert">{error}</p>}<div className="dashboard-inline-actions"><button className="dashboard-button dashboard-button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save campaign'} <Check size={15} /></button><button type="button" className="dashboard-button dashboard-button-secondary" onClick={onCancel}>Cancel</button></div></form>;
}

function toDateTimeLocal(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function VolunteersPanel({ applications, mutate }: { applications: Volunteer[]; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const update = async (application: Volunteer, status: string) => { await mutate(`/api/admin/volunteers/${application.id}/status`, { status }, 'PATCH'); };
  return <section className="dashboard-panel"><PanelHeading title="Volunteer applications" subtitle="Personal details are visible only to roles assigned volunteer review access." /><div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Applicant</th><th>Interest</th><th>Location</th><th>Application details</th><th>Received</th><th>Status</th><th>Update</th></tr></thead><tbody>{applications.length ? applications.map((application) => <tr key={application.id}><td><strong>{application.fullName}</strong><small className="dashboard-cell-sub">{application.email}{application.phone ? ` · ${application.phone}` : ''}</small></td><td>{application.interestArea}</td><td>{[application.location, application.country].filter(Boolean).join(', ') || '—'}</td><td><details><summary>Read application</summary><div className="dashboard-volunteer-detail"><strong>Availability</strong><p>{application.availability || 'Not provided'}</p><strong>Skills</strong><p>{application.skills || 'Not provided'}</p><strong>Experience</strong><p>{application.experience || 'Not provided'}</p><strong>Motivation</strong><p>{application.motivation || 'Not provided'}</p></div></details></td><td>{formatDate(application.createdAt)}</td><td><StatusBadge status={application.status} /></td><td><select aria-label={`Update ${application.fullName} application`} value={application.status} onChange={(event) => void update(application, event.target.value)}>{inquiryStatuses.map((status) => <option key={status}>{status}</option>)}</select></td></tr>) : <tr><td colSpan={7} className="dashboard-table-empty">No volunteer applications are stored.</td></tr>}</tbody></table></div></section>;
}

function InquiriesPanel({ contact, partnerships, reviews, mutate }: { contact: ContactInquiryRow[]; partnerships: PartnershipInquiryRow[]; reviews: ReviewRow[]; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const update = async (kind: 'contact' | 'partnership' | 'review', id: string, status: string) => { await mutate(`/api/admin/inquiries/${kind}/${id}/status`, { status }, 'PATCH'); };
  const messageCell = (message: string) => <span title={message} style={{ display: 'inline-block', maxWidth: 360, overflowWrap: 'anywhere' }}>{message.length > 140 ? `${message.slice(0, 140)}…` : message}</span>;
  return <div className="dashboard-stack">
    <section className="dashboard-panel">
      <PanelHeading title="Contact messages" subtitle="Messages sent through the public contact form. Reply directly by email, then record the outcome in the status column." />
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Sender</th><th>Topic</th><th>Message</th><th>Received</th><th>Status</th><th>Update</th></tr></thead><tbody>{contact.length ? contact.map((item) => <tr key={item.id}><td><strong>{item.fullName}</strong><small className="dashboard-cell-sub">{item.email}</small></td><td>{item.topic}</td><td>{messageCell(item.message)}</td><td>{formatDate(item.createdAt)}</td><td><StatusBadge status={item.status} /></td><td><select aria-label={`Update contact inquiry from ${item.fullName}`} value={item.status} onChange={(event) => void update('contact', item.id, event.target.value)}>{inquiryStatuses.map((status) => <option key={status}>{status}</option>)}</select></td></tr>) : <tr><td colSpan={6} className="dashboard-table-empty">No contact messages have been submitted.</td></tr>}</tbody></table></div>
    </section>
    <section className="dashboard-panel">
      <PanelHeading title="Partnership inquiries" subtitle="Organisations that proposed a collaboration through the partnership form. Publish no partner claim until the relationship is verified." />
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Organisation</th><th>Type</th><th>Message</th><th>Received</th><th>Status</th><th>Update</th></tr></thead><tbody>{partnerships.length ? partnerships.map((item) => <tr key={item.id}><td><strong>{item.organization}</strong><small className="dashboard-cell-sub">{item.contactName} · {item.email}</small></td><td>{item.partnershipType}</td><td>{messageCell(item.message)}</td><td>{formatDate(item.createdAt)}</td><td><StatusBadge status={item.status} /></td><td><select aria-label={`Update partnership inquiry from ${item.organization}`} value={item.status} onChange={(event) => void update('partnership', item.id, event.target.value)}>{inquiryStatuses.map((status) => <option key={status}>{status}</option>)}</select></td></tr>) : <tr><td colSpan={6} className="dashboard-table-empty">No partnership inquiries have been submitted.</td></tr>}</tbody></table></div>
    </section>
    <section className="dashboard-panel">
      <PanelHeading title="Website reviews" subtitle="Submitted through the public /reviews page. Only reviews set to APPROVED appear publicly, using their chosen display name, rating, topic and review text — never the email address. Read each review in full before approving." />
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Reviewer</th><th>Rating</th><th>Topic &amp; review (full text)</th><th>Received</th><th>Status</th><th>Update</th></tr></thead><tbody>{reviews.length ? reviews.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small className="dashboard-cell-sub">{item.email}</small></td><td><span style={{ color: '#a8751a', whiteSpace: 'nowrap' }}>{'★'.repeat(item.rating)}</span><span style={{ color: '#d6d1c4' }}>{'★'.repeat(Math.max(0, 5 - item.rating))}</span><small className="dashboard-cell-sub">{item.rating} / 5</small></td><td><span style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{item.topic}</span><span style={{ display: 'inline-block', maxWidth: 420, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{item.message}</span></td><td>{formatDate(item.createdAt)}</td><td><StatusBadge status={item.status} /></td><td><select aria-label={`Update review from ${item.name}`} value={item.status} onChange={(event) => void update('review', item.id, event.target.value)}>{inquiryStatuses.map((status) => <option key={status}>{status}</option>)}</select></td></tr>) : <tr><td colSpan={6} className="dashboard-table-empty">No website reviews have been submitted.</td></tr>}</tbody></table></div>
    </section>
  </div>;
}

function TeamPanel({ users, settings, definitions, currentUser, mutate, setFlash }: { users: StaffUser[]; settings: Record<string, string>; definitions: Record<string, { description: string }>; currentUser: AdminUser; mutate: (path: string, body: unknown, method?: string) => Promise<boolean>; setFlash: (message: string) => void }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [passwordTarget, setPasswordTarget] = useState<StaffUser | null>(null);
  const [resetError, setResetError] = useState('');
  const [localSettings, setLocalSettings] = useState({ announcement: settings['site.announcement'] || '', contactEmail: settings['site.contactEmail'] || '' });
  useEffect(() => setLocalSettings({ announcement: settings['site.announcement'] || '', contactEmail: settings['site.contactEmail'] || '' }), [settings]);
  const createStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setFormError('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const ok = await mutate('/api/admin/users', { email: form.get('email'), fullName: form.get('fullName'), role: form.get('role'), temporaryPassword: form.get('temporaryPassword') });
    if (ok) { formElement.reset(); setCreateOpen(false); }
    else setFormError('The staff account could not be created. Email addresses must be unique and passwords need 14 or more characters.');
    setBusy(false);
  };
  const resetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setResetError('');
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    const ok = await mutate(`/api/admin/users/${passwordTarget?.id}/reset-password`, { temporaryPassword: form.get('temporaryPassword') }, 'POST');
    if (ok) { formElement.reset(); setPasswordTarget(null); }
    else setResetError('The temporary password could not be applied. It must contain at least 14 characters.');
    setBusy(false);
  };
  const resetMfa = async (staff: StaffUser) => {
    if (!window.confirm(`Reset two-factor authentication for ${staff.fullName}? They will sign in with their password alone until they set up a new authenticator.`)) return;
    const ok = await mutate(`/api/admin/users/${staff.id}/reset-mfa`, {}, 'POST');
    if (ok) setFlash(`Two-factor authentication was reset for ${staff.fullName}.`);
  };
  const saveSetting = async (key: string, value: string) => {
    const ok = await mutate(`/api/admin/settings/${encodeURIComponent(key)}`, { value }, 'PATCH');
    if (ok) setFlash('Public website setting saved.');
  };
  const updateUser = async (staff: StaffUser, patch: { role?: string; disabled?: boolean }) => { await mutate(`/api/admin/users/${staff.id}`, patch, 'PATCH'); };
  return <div className="dashboard-stack">
    <section className="dashboard-panel"><div className="dashboard-panel-heading-row"><PanelHeading title="Staff accounts" subtitle="Staff sign in with individual accounts. Temporary passwords must be shared privately and changed on first sign-in." /><button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => setCreateOpen((value) => !value)}>{createOpen ? 'Close form' : 'Add staff member'} <ChevronDown size={15} /></button></div>
      {createOpen && <form className="dashboard-form dashboard-record-form" onSubmit={createStaff}><div className="dashboard-form-grid"><label>Full name<input name="fullName" maxLength={160} required /></label><label>Email<input name="email" type="email" maxLength={254} required /></label><label>Role<select name="role" defaultValue="ADMINISTRATOR">{allRoles.filter((role) => role !== 'SUPER_ADMIN' || currentUser.role === 'SUPER_ADMIN').map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></label><label>Temporary password<input name="temporaryPassword" type="password" minLength={14} maxLength={256} autoComplete="new-password" required /><small>At least 14 characters. The user must change it on sign-in.</small></label></div>{formError && <p className="dashboard-form-error" role="alert">{formError}</p>}<button className="dashboard-button dashboard-button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create staff account'} <ArrowRight size={15} /></button></form>}
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Staff member</th><th>Role</th><th>Last sign-in</th><th>Account</th><th>Account controls</th></tr></thead><tbody>{users.map((staff) => <tr key={staff.id}><td><strong>{staff.fullName}</strong><small className="dashboard-cell-sub">{staff.email}</small></td><td>{roleLabels[staff.role]}</td><td>{formatDate(staff.lastLoginAt)}</td><td><StatusBadge status={staff.disabledAt ? 'DISABLED' : staff.mfaEnabled ? 'MFA ENABLED' : staff.mustChangePassword ? 'PASSWORD CHANGE REQUIRED' : 'ACTIVE'} /></td><td><select aria-label={`Change role for ${staff.fullName}`} value={staff.role} disabled={staff.id === currentUser.id} onChange={(event) => void updateUser(staff, { role: event.target.value })}>{allRoles.filter((role) => role !== 'SUPER_ADMIN' || currentUser.role === 'SUPER_ADMIN').map((role) => <option value={role} key={role}>{roleLabels[role]}</option>)}</select><button className="dashboard-text-control" type="button" disabled={staff.id === currentUser.id} onClick={() => void updateUser(staff, { disabled: !staff.disabledAt })}>{staff.disabledAt ? 'Re-enable' : 'Disable'}</button><button className="dashboard-text-control" type="button" disabled={staff.id === currentUser.id} onClick={() => { setPasswordTarget(staff); setResetError(''); }}>Reset password</button>{staff.mfaEnabled && <button className="dashboard-text-control" type="button" disabled={staff.id === currentUser.id} onClick={() => void resetMfa(staff)}>Reset 2FA</button>}</td></tr>)}</tbody></table></div>
      {passwordTarget && <form className="dashboard-form dashboard-record-form" onSubmit={resetPassword}><p className="dashboard-section-kicker">RESET STAFF PASSWORD · {passwordTarget.fullName}</p><label>Temporary password<input type="password" name="temporaryPassword" minLength={14} maxLength={256} autoComplete="new-password" required /><small>Share this separately through a private channel. Existing sessions are revoked, and the account must change this password at next sign-in.</small></label>{resetError && <p className="dashboard-form-error" role="alert">{resetError}</p>}<div className="dashboard-inline-actions"><button className="dashboard-button dashboard-button-primary" disabled={busy}>Set temporary password</button><button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => { setPasswordTarget(null); setResetError(''); }}>Cancel</button></div></form>}
      <p className="dashboard-footnote">Role changes and disabling an account revoke that account’s active sessions. At least one enabled Super Admin is always required.</p>
    </section>
    <section className="dashboard-panel"><PanelHeading title="Public website settings" subtitle="These settings are public display values only. Never enter passwords, API keys, payment details or confidential data." /><form className="dashboard-form dashboard-record-form" onSubmit={(event) => { event.preventDefault(); void saveSetting('site.announcement', localSettings.announcement); void saveSetting('site.contactEmail', localSettings.contactEmail); }}><div className="dashboard-form-grid"><label className="dashboard-form-wide">Announcement text<textarea rows={2} maxLength={180} value={localSettings.announcement} onChange={(event) => setLocalSettings((state) => ({ ...state, announcement: event.target.value }))} /><small>{definitions['site.announcement']?.description || 'Optional announcement shown to public visitors.'}</small></label><label className="dashboard-form-wide">Public contact email<input type="email" maxLength={254} value={localSettings.contactEmail} onChange={(event) => setLocalSettings((state) => ({ ...state, contactEmail: event.target.value }))} /><small>{definitions['site.contactEmail']?.description || 'Only publish an address that EVFC has verified.'}</small></label></div><button className="dashboard-button dashboard-button-primary" type="submit">Save public settings <Check size={15} /></button></form></section>
  </div>;
}

function AuditPanel({ events }: { events: AuditEvent[] }) {
  return <section className="dashboard-panel"><PanelHeading title="Administrative activity" subtitle="Recent sign-ins and sensitive changes are recorded with actor, action and time." /><div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Record</th><th>Role</th></tr></thead><tbody>{events.length ? events.map((event) => <tr key={event.id}><td>{formatDate(event.createdAt)}</td><td>{event.actor?.fullName || 'System / donor'}{event.actor?.email ? <small className="dashboard-cell-sub">{event.actor.email}</small> : null}</td><td><code>{event.action}</code></td><td>{event.entityType}{event.entityId ? ` · ${event.entityId}` : ''}</td><td>{event.actor ? roleLabels[event.actor.role] : '—'}</td></tr>) : <tr><td colSpan={5} className="dashboard-table-empty">No audit events have been recorded.</td></tr>}</tbody></table></div></section>;
}

function ProjectsPanel({ projects, mutate }: { projects: AdminProjectRow[]; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<AdminProjectRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFormError(''); setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const text = (name: string) => String(form.get(name) || '').trim();
    const body = {
      slug: text('slug'), title: text('title'), summary: text('summary'), description: text('description'),
      location: text('location') || null, participants: text('participants') || null, timeframe: text('timeframe') || null,
      partners: text('partners') || null, measurement: text('measurement') || null, imageUrl: text('imageUrl') || null,
    };
    const path = editing ? `/api/admin/projects/${editing.id}` : '/api/admin/projects';
    const ok = await mutate(path, body, editing ? 'PATCH' : 'POST');
    if (ok) { formElement.reset(); setEditing(null); setShowForm(false); }
    else setFormError('The project could not be saved. Check that the slug is unique and every required field is complete.');
    setBusy(false);
  };
  const changeStatus = async (project: AdminProjectRow, status: string) => { await mutate(`/api/admin/projects/${project.id}`, { status }, 'PATCH'); };
  const toggleCompleted = async (project: AdminProjectRow) => { await mutate(`/api/admin/projects/${project.id}`, { completed: !project.completedAt }, 'PATCH'); };
  const remove = async (project: AdminProjectRow) => {
    if (!window.confirm(`Delete the project “${project.title}”? This cannot be undone. Published projects must be unpublished first.`)) return;
    const ok = await mutate(`/api/admin/projects/${project.id}`, {}, 'DELETE');
    if (ok && editing?.id === project.id) { setEditing(null); setShowForm(false); }
  };
  const startEdit = (project: AdminProjectRow) => { setEditing(project); setShowForm(true); setFormError(''); };
  return <div className="dashboard-stack">
    <section className="dashboard-panel">
      <div className="dashboard-panel-heading-row">
        <PanelHeading title="Projects" subtitle="New projects start as drafts. Publishing a profile makes it visible on the public projects directory immediately." />
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => { setEditing(null); setFormError(''); setShowForm((value) => !value); }}>{showForm ? 'Close form' : 'New project'}</button>
      </div>
      {showForm && <form key={editing?.id || 'new'} className="dashboard-form dashboard-record-form" onSubmit={submit}>
        <p className="dashboard-section-kicker">{editing ? `EDIT PROJECT · ${editing.title}` : 'NEW PROJECT PROFILE'}</p>
        <div className="dashboard-form-grid">
          <label>Title<input name="title" defaultValue={editing?.title} required maxLength={180} /></label>
          <label>URL slug<input name="slug" defaultValue={editing?.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={140} placeholder="community-learning-hub" /></label>
          <label className="dashboard-form-wide">Summary<input name="summary" defaultValue={editing?.summary} required maxLength={320} placeholder="One sentence shown on the directory card." /></label>
          <label className="dashboard-form-wide">Description<textarea name="description" defaultValue={editing?.description} rows={5} required maxLength={20000} placeholder="Purpose and context of the project." /></label>
          <label>Location<input name="location" defaultValue={editing?.location ?? ''} maxLength={200} placeholder="Abuja" /></label>
          <label>Timeframe<input name="timeframe" defaultValue={editing?.timeframe ?? ''} maxLength={160} placeholder="2026 - 2027" /></label>
          <label>Intended participants<input name="participants" defaultValue={editing?.participants ?? ''} maxLength={400} placeholder="Who the project serves" /></label>
          <label>Partners<input name="partners" defaultValue={editing?.partners ?? ''} maxLength={400} placeholder="Delivery partners, if any" /></label>
          <label className="dashboard-form-wide">How progress will be measured<textarea name="measurement" defaultValue={editing?.measurement ?? ''} rows={3} maxLength={6000} placeholder="The measures that will be reported." /></label>
          <label className="dashboard-form-wide">Image URL (HTTPS)<input name="imageUrl" defaultValue={editing?.imageUrl ?? ''} maxLength={1000} placeholder="https://…" /></label>
        </div>
        {formError && <p className="dashboard-form-error" role="alert">{formError}</p>}
        <div className="dashboard-inline-actions">
          <button className="dashboard-button dashboard-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Create draft'} <ArrowRight size={15} /></button>
          {editing && <button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => { setEditing(null); setShowForm(false); setFormError(''); }}>Cancel</button>}
        </div>
      </form>}
      <div className="dashboard-table-wrap"><table className="dashboard-table">
        <thead><tr><th>Project</th><th>Location</th><th>Status</th><th>Completed</th><th>Updated</th><th>Status control</th><th>Actions</th></tr></thead>
        <tbody>{projects.length ? projects.map((project) => <tr key={project.id}>
          <td><strong>{project.title}</strong><small className="dashboard-cell-sub">/projects/{project.slug}</small></td>
          <td>{project.location || '—'}</td>
          <td><StatusBadge status={project.status} /></td>
          <td>{project.completedAt ? formatDate(project.completedAt) : <span className="dashboard-cell-sub">Not completed</span>}</td>
          <td>{formatDate(project.updatedAt)}</td>
          <td><select aria-label={`Change status for ${project.title}`} value={project.status} onChange={(event) => void changeStatus(project, event.target.value)}>{projectStatuses.map((status) => <option key={status}>{status}</option>)}</select></td>
          <td><button className="dashboard-text-control" type="button" onClick={() => startEdit(project)}>Edit</button>{' '}<button className="dashboard-text-control" type="button" onClick={() => void toggleCompleted(project)}>{project.completedAt ? 'Reopen' : 'Mark complete'}</button>{' '}<button className="dashboard-text-control" type="button" onClick={() => void remove(project)}>Delete</button></td>
        </tr>) : <tr><td colSpan={7} className="dashboard-table-empty">No projects yet. Create the first project profile to start the public directory.</td></tr>}</tbody>
      </table></div>
    </section>
  </div>;
}

type CurrencySettingsDoc = { enabled: string[]; default: string; reporting: string; autoDetect: boolean; geoProvider: string; fallback: string; countryMap: Record<string, string>; regions: Record<string, string[]> };
type CurrencyAdminData = {
  settings: CurrencySettingsDoc;
  supported: { code: string; name: string; symbol: string; country: string; region: string; minorDigits: number }[];
  rates: { base: string; rates: Record<string, number>; fetchedAt: string; providerTime: string | null; stale: boolean } | null;
  providers: { id: string; label: string; state: string; mode: string | null; configured: boolean; enabled: boolean; currencies: string[]; accountCurrencies: string[]; envCurrencies: string[]; recurring: boolean }[];
  totalsByCurrency: { currency: string; status: string; amountMinor: string; count: number }[];
};
type DonationReport = {
  currency: string;
  generatedAt: string;
  totals: { status: string; amountMinor: string; count: number }[];
  reporting: { currency: string; rate: number | null; rateAt: string | null };
  rows: { reference: string; createdAt: string; status: string; amountMinor: string; currency: string; reportingCurrency: string | null; reportingAmountMinor: string | null; exchangeRate: string | null; exchangeRateAt: string | null; provider: string; receiptNumber: string | null }[];
};

function ImpactStatsPanel({ data, user, mutate, refresh }: { data: ImpactAdminData; user: AdminUser; mutate: (path: string, body: unknown, method?: string) => Promise<boolean>; refresh: () => void }) {
  const [form, setForm] = useState(data.settings);
  const [reporting, setReporting] = useState(data.reportingCurrency);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(data.settings); }, [data.settings]);
  useEffect(() => { setReporting(data.reportingCurrency); }, [data.reportingCurrency]);
  const canSave = user.role === 'SUPER_ADMIN';
  const stats = data.stats;
  const previewData: ImpactSectionData = { stats, settings: form, currencyMeta: data.currencyMeta };
  const asOf = new Date(stats.fundsRaised.asOf);
  const asOfLabel = Number.isNaN(asOf.getTime()) ? '—' : asOf.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const chips: { label: string; value: string; detail: string }[] = [
    { label: 'Generous donors', value: stats.donors.toLocaleString(), detail: 'Unique verified givers' },
    { label: 'Funds raised', value: formatMinor(stats.fundsRaised.totalMinor, stats.fundsRaised.currency), detail: `Net of refunds · ${stats.fundsRaised.currency}` },
    { label: 'Donations received', value: stats.donationsCount.toLocaleString(), detail: 'Confirmed successful gifts' },
    { label: 'Projects completed', value: stats.projectsCompleted.toLocaleString(), detail: 'Staff-marked completions' },
  ];

  const save = async () => {
    setSaving(true);
    const ok = await mutate('/api/admin/impact-settings', { settings: form, reporting }, 'PUT');
    setSaving(false);
    if (ok) refresh();
  };

  return (
    <>
      <div className="admin-metric-grid secure-metric-grid">
        {chips.map(({ label, value, detail }) => (
          <article className="admin-metric-card secure-metric-card" key={label}>
            <span className="metric-label">{label}</span>
            <strong>{value}</strong>
            <span className="metric-foot">{detail}</span>
          </article>
        ))}
      </div>

      <section className="dashboard-panel">
        <PanelHeading title="Verified totals by currency" subtitle={`Net of refunds, grouped from the payment ledger · last recalculated ${asOfLabel}. ${stats.fundsRaised.unconverted.length ? `Excluded until rates are available: ${stats.fundsRaised.unconverted.join(', ')}.` : ''}`} />
        <div className="dashboard-table-wrap">
          <table className="dashboard-table">
            <thead><tr><th>Currency</th><th>Net received</th></tr></thead>
            <tbody>
              {stats.fundsRaised.native.length ? stats.fundsRaised.native.map((row) => <tr key={row.currency}><td>{row.currency}</td><td>{formatMinor(row.netMinor, row.currency)}</td></tr>) : <tr><td colSpan={2} className="dashboard-table-empty">No confirmed donations yet.</td></tr>}
              <tr><td><strong>Reporting total</strong></td><td><strong>{formatMinor(stats.fundsRaised.totalMinor, stats.fundsRaised.currency)}</strong></td></tr>
            </tbody>
          </table>
        </div>
        <p className="dashboard-footnote">Totals are computed from the ledger and cannot be edited here. Corrections are made only through audited donation status changes or financial adjustments.</p>
      </section>

      <section className="dashboard-panel">
        <PanelHeading title="Homepage section settings" subtitle="Choose which cards appear, edit the copy and set the centralized reporting currency. Preview updates live." />
        <div className="dashboard-form-grid">
          <label>Kicker<input value={form.kicker} maxLength={60} onChange={(event) => setForm({ ...form, kicker: event.target.value })} /></label>
          <label>Reporting currency<select value={reporting} onChange={(event) => setReporting(event.target.value)}>{data.availableReporting.map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
          <label style={{ gridColumn: '1 / -1' }}>Headline<input value={form.headline} maxLength={140} onChange={(event) => setForm({ ...form, headline: event.target.value })} /></label>
          <label style={{ gridColumn: '1 / -1' }}>Description<textarea rows={3} value={form.description} maxLength={600} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        </div>
        <div className="currency-chip-toggles" role="group" aria-label="Visible cards">
          {([['showDonors', 'Generous Donors'], ['showFunds', 'Funds Raised'], ['showCount', 'Donations Received'], ['showProjects', 'Projects Completed']] as const).map(([key, label]) => (
            <label key={key} className={`currency-toggle${form[key] ? ' is-on' : ''}`}><input type="checkbox" checked={form[key]} onChange={() => setForm({ ...form, [key]: !form[key] })} /> {label}</label>
          ))}
        </div>
        <div className="dashboard-inline-actions">
          <button className="dashboard-button dashboard-button-primary" type="button" disabled={!canSave || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save impact settings'}</button>
          {!canSave && <span className="dashboard-cell-sub">Only a Super Admin can change display settings. Your role has read-only access.</span>}
        </div>
      </section>

      <section className="dashboard-panel">
        <PanelHeading title="Live preview" subtitle="Exactly how the section appears on the public homepage, using the current draft settings." />
        <div className="impact-preview-frame"><ImpactSection data={previewData} /></div>
      </section>
    </>
  );
}

function CurrencyPanel({ data, mutate }: { data: CurrencyAdminData; mutate: (path: string, body: unknown, method?: string) => Promise<boolean> }) {
  const [settings, setSettings] = useState<CurrencySettingsDoc>(data.settings);
  useEffect(() => { setSettings(data.settings); }, [data.settings]);
  const [gatewayChecks, setGatewayChecks] = useState<Record<string, string[]>>(() => Object.fromEntries(data.providers.map((provider) => [provider.id, provider.envCurrencies])));
  useEffect(() => { setGatewayChecks(Object.fromEntries(data.providers.map((provider) => [provider.id, provider.envCurrencies]))); }, [data.providers]);
  const [reportCurrency, setReportCurrency] = useState('NGN');
  const [report, setReport] = useState<DonationReport | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');
  const [detectionStatus, setDetectionStatus] = useState('Checking country-detection headers…');
  useEffect(() => {
    fetch('/api/payments/location', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() as Promise<{ status: string; country: string | null; provider: string }> : Promise.reject())
      .then((status) => setDetectionStatus(status.status === 'available' ? `Country detection ready (${status.provider}${status.country ? ` · ${status.country}` : ''}).` : status.status === 'disabled' ? 'Automatic country detection is disabled.' : `No country header received from ${status.provider}; visitors use the configured fallback.`))
      .catch(() => setDetectionStatus('Detection status is unavailable. Check the hosting proxy country header configuration.'));
  }, []);
  const byCode = Object.fromEntries(data.supported.map((code) => [code.code, code]));
  const rateOf = (code: string) => code === data.rates?.base ? 1 : data.rates?.rates[code] ?? null;

  const toggleEnabled = (code: string) => setSettings((current) => {
    const enabled = current.enabled.includes(code) ? current.enabled.filter((entry) => entry !== code) : [...current.enabled, code];
    if (!enabled.length) return current;
    const countryMap = Object.fromEntries(Object.entries(current.countryMap).filter(([, value]) => enabled.includes(value)));
    const regions = Object.fromEntries(Object.entries(current.regions).map(([name, codes]) => [name, codes.filter((value) => enabled.includes(value))]));
    return { ...current, enabled, countryMap, regions, default: enabled.includes(current.default) ? current.default : enabled[0], fallback: enabled.includes(current.fallback) ? current.fallback : enabled.includes('USD') ? 'USD' : enabled[0] };
  });
  const updateCountry = (oldCode: string, newCode: string, currency: string) => setSettings((current) => {
    const entries = Object.entries(current.countryMap).filter(([key]) => key !== oldCode);
    const upper = newCode.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(upper)) entries.push([upper, currency]);
    return { ...current, countryMap: Object.fromEntries(entries) };
  });
  const addCountry = () => setSettings((current) => {
    for (const first of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      for (const second of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        const code = `${first}${second}`;
        if (!current.countryMap[code]) return { ...current, countryMap: { ...current.countryMap, [code]: settings.enabled[0] ?? 'NGN' } };
      }
    }
    return current;
  });
  const updateRegion = (name: string, patch: { name?: string; codes?: string[] }) => setSettings((current) => {
    const regions: Record<string, string[]> = {};
    for (const [key, codes] of Object.entries(current.regions)) {
      if (key === name) regions[patch.name ?? key] = patch.codes ?? codes;
      else regions[key] = codes;
    }
    return { ...current, regions };
  });
  const removeRegion = (name: string) => setSettings((current) => ({ ...current, regions: Object.fromEntries(Object.entries(current.regions).filter(([key]) => key !== name)) }));
  const addRegion = () => setSettings((current) => {
    let index = Object.keys(current.regions).length + 1;
    let name = `Region ${index}`;
    while (current.regions[name]) { index += 1; name = `Region ${index}`; }
    return { ...current, regions: { ...current.regions, [name]: [] } };
  });
  const toggleRegionCode = (name: string, code: string) => setSettings((current) => {
    const codes = current.regions[name] ?? [];
    return { ...current, regions: { ...current.regions, [name]: codes.includes(code) ? codes.filter((entry) => entry !== code) : [...codes, code] } };
  });
  const saveGateway = async (providerId: string) => {
    const provider = data.providers.find((entry) => entry.id === providerId);
    if (!provider || !provider.accountCurrencies.length) return;
    const checked = gatewayChecks[providerId] ?? [];
    const allChecked = provider.accountCurrencies.every((code) => checked.includes(code));
    await mutate(`/api/admin/payments/gateways/${providerId}`, { allowedCurrencies: allChecked ? null : checked.join(',') }, 'PATCH');
  };
  const refreshRates = async () => { await mutate('/api/admin/currencies/rates/refresh', {}, 'POST'); };
  const generateReport = async () => {
    setReportBusy(true); setReportError('');
    try { setReport(await apiRequest<DonationReport>(`/api/admin/donations/report?currency=${reportCurrency}`)); }
    catch { setReportError('The report could not be generated for this currency.'); }
    setReportBusy(false);
  };
  const downloadCsv = async () => {
    setReportError('');
    try {
      const response = await fetch(`/api/admin/donations/report?currency=${reportCurrency}&format=csv`);
      if (!response.ok) throw new Error('CSV_UNAVAILABLE');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `evfc-donations-${reportCurrency}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setReportError('The CSV download could not be prepared.');
    }
  };
  return <div className="dashboard-stack">
    <section className="dashboard-panel">
      <div className="dashboard-panel-heading-row">
        <PanelHeading title="Enabled currencies & defaults" subtitle="These settings narrow every payment gateway and drive the public currency selector, country suggestion and reporting currency." />
        <button className="dashboard-button dashboard-button-primary" type="button" onClick={() => void mutate('/api/admin/currencies/settings', settings, 'PUT')}>Save currency settings</button>
      </div>
      <div className="currency-chip-grid">{data.supported.map((code) => <label key={code.code} className={`currency-chip${settings.enabled.includes(code.code) ? ' is-enabled' : ''}`}><input type="checkbox" checked={settings.enabled.includes(code.code)} onChange={() => toggleEnabled(code.code)} /><span className="currency-chip-symbol">{code.symbol}</span><span><strong>{code.code}</strong> · {code.name}<small>{code.region}</small></span></label>)}</div>
      <div className="dashboard-form-grid">
        <label>Default donation currency<select value={settings.default} onChange={(event) => setSettings((current) => ({ ...current, default: event.target.value }))}>{settings.enabled.map((code) => <option key={code} value={code}>{code} · {byCode[code]?.name ?? code}</option>)}</select></label>
        <label>Reporting currency<select value={settings.reporting} onChange={(event) => setSettings((current) => ({ ...current, reporting: event.target.value }))}>{data.supported.map((code) => <option key={code.code} value={code.code}>{code.code} · {code.name}</option>)}</select></label>
        <label>Unsupported / undetected country fallback<select value={settings.fallback} onChange={(event) => setSettings((current) => ({ ...current, fallback: event.target.value }))}>{settings.enabled.map((code) => <option key={code} value={code}>{code} · {byCode[code]?.name ?? code}</option>)}</select></label>
        <label className="dashboard-currency-detection-toggle"><input type="checkbox" checked={settings.autoDetect} onChange={(event) => setSettings((current) => ({ ...current, autoDetect: event.target.checked }))} /> Automatically detect donor country</label>
        <label>Geolocation provider<select value={settings.geoProvider} onChange={(event) => setSettings((current) => ({ ...current, geoProvider: event.target.value }))}><option value="AUTO">Auto-detect trusted edge</option><option value="CLOUDFLARE">Cloudflare country header</option><option value="VERCEL">Vercel country header</option><option value="CLOUDFRONT">Amazon CloudFront country header</option></select></label>
      </div>
      <p className="dashboard-help-text">Detection status: {detectionStatus} Country-only headers are read from the trusted hosting proxy; ensure it overwrites incoming values. EVFC does not store precise location or IP data.</p>
    </section>

    <section className="dashboard-panel">
      <PanelHeading title="Country & region mapping" subtitle="Maps a donor country to its local currency for automatic suggestion, and groups currencies by region for reporting." />
      <div className="currency-map-rows">{Object.entries(settings.countryMap).map(([country, code]) => <div key={country} className="currency-map-row"><input aria-label="Country code" value={country} maxLength={2} pattern="[A-Za-z]{2}" onChange={(event) => updateCountry(country, event.target.value, code)} /><select aria-label={`Currency for ${country}`} value={code} onChange={(event) => updateCountry(country, country, event.target.value)}>{settings.enabled.map((option) => <option key={option} value={option}>{option}</option>)}</select><button className="dashboard-text-control" type="button" onClick={() => setSettings((current) => ({ ...current, countryMap: Object.fromEntries(Object.entries(current.countryMap).filter(([key]) => key !== country)) }))}>Remove</button></div>)}</div>
      <div className="dashboard-inline-actions"><button className="dashboard-button dashboard-button-secondary" type="button" onClick={addCountry}>Add country</button></div>
      <div className="currency-map-rows">{Object.entries(settings.regions).map(([name, codes]) => <div key={name} className="currency-map-row"><input aria-label="Region name" value={name} maxLength={40} onChange={(event) => updateRegion(name, { name: event.target.value })} /><div className="currency-chip-toggles">{settings.enabled.map((code) => <label key={code} className={`currency-toggle${codes.includes(code) ? ' is-on' : ''}`}><input type="checkbox" checked={codes.includes(code)} onChange={() => toggleRegionCode(name, code)} /> {code}</label>)}</div><button className="dashboard-text-control" type="button" onClick={() => removeRegion(name)}>Remove</button></div>)}</div>
      <div className="dashboard-inline-actions"><button className="dashboard-button dashboard-button-secondary" type="button" onClick={addRegion}>Add region</button></div>
    </section>

    <section className="dashboard-panel">
      <PanelHeading title="Gateways per currency" subtitle="Which provider accounts may charge each currency. Unchecked currencies are refused at checkout even when the account supports them." />
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Gateway</th><th>State</th><th>Currencies this account may charge</th><th>Action</th></tr></thead><tbody>{data.providers.map((provider) => <tr key={provider.id}><td><strong>{provider.label}</strong><small className="dashboard-cell-sub">{provider.recurring ? 'Recurring capable' : 'One-time gifts'}</small></td><td><span className={`dashboard-status-badge status-${provider.state.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>{provider.state}</span></td><td><div className="currency-chip-toggles">{provider.accountCurrencies.length ? provider.accountCurrencies.map((code) => <label key={code} className={`currency-toggle${(gatewayChecks[provider.id] ?? []).includes(code) ? ' is-on' : ''}`}><input type="checkbox" checked={(gatewayChecks[provider.id] ?? []).includes(code)} onChange={() => setGatewayChecks((current) => { const checked = current[provider.id] ?? []; return { ...current, [provider.id]: checked.includes(code) ? checked.filter((entry) => entry !== code) : [...checked, code] }; })} /> {code}</label>) : <span className="dashboard-cell-sub">No account currencies configured.</span>}</div></td><td><button className="dashboard-text-control" type="button" disabled={!provider.accountCurrencies.length} onClick={() => void saveGateway(provider.id)}>Save gateway</button></td></tr>)}</tbody></table></div>
    </section>

    <section className="dashboard-panel">
      <div className="dashboard-panel-heading-row">
        <PanelHeading title="Exchange rates" subtitle="Rates are retrieved server-side from the configured provider and timestamped. Nothing is hardcoded, and conversions are always calculated on the server." />
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => void refreshRates()}>Refresh rates now</button>
      </div>
      {data.rates ? <>
        <p className="dashboard-footnote">Base {data.rates.base} · retrieved {formatDate(data.rates.fetchedAt)}{data.rates.providerTime ? ` · provider published ${formatDate(data.rates.providerTime)}` : ''}{data.rates.stale ? ' · showing the last cached snapshot because the provider is unreachable' : ''}</p>
        <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Currency</th><th>Symbol</th><th>Rate vs {data.rates.base}</th></tr></thead><tbody>{data.supported.map((code) => { const rate = rateOf(code.code); return <tr key={code.code}><td><strong>{code.code}</strong> · {code.name}</td><td>{code.symbol}</td><td>{rate === null ? 'Rate unavailable' : rate.toLocaleString('en-US', { maximumFractionDigits: rate >= 1 ? 4 : 8 })}</td></tr>; })}</tbody></table></div>
      </> : <p className="dashboard-footnote">No exchange-rate snapshot has been retrieved yet. Check the EXCHANGE_RATE_API_URL configuration and use “Refresh rates now”.</p>}
    </section>

    <section className="dashboard-panel">
      <PanelHeading title="Donation totals by currency" subtitle="Totals are grouped per currency from the ledger. Different currencies are never combined without a recorded exchange rate." />
      <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Currency</th><th>Status</th><th>Total</th><th>Records</th></tr></thead><tbody>{data.totalsByCurrency.length ? data.totalsByCurrency.map((row) => <tr key={`${row.currency}-${row.status}`}><td><strong>{row.currency}</strong></td><td><StatusBadge status={row.status} /></td><td>{formatMinor(row.amountMinor, row.currency)}</td><td>{row.count}</td></tr>) : <tr><td colSpan={4} className="dashboard-table-empty">No donations have been recorded yet.</td></tr>}</tbody></table></div>
    </section>

    <section className="dashboard-panel">
      <PanelHeading title="Currency-specific financial report" subtitle="Totals and record listings for a single currency, with the recorded reporting-conversion context. Downloads as CSV." />
      <div className="dashboard-inline-actions">
        <label className="dashboard-inline-field">Currency<select value={reportCurrency} onChange={(event) => setReportCurrency(event.target.value)}>{data.supported.map((code) => <option key={code.code} value={code.code}>{code.code} · {code.name}</option>)}</select></label>
        <button className="dashboard-button dashboard-button-primary" type="button" disabled={reportBusy} onClick={() => void generateReport()}>{reportBusy ? 'Generating…' : 'Generate report'}</button>
        <button className="dashboard-button dashboard-button-secondary" type="button" onClick={() => void downloadCsv()}>Download CSV</button>
      </div>
      {reportError && <p className="dashboard-form-error" role="alert">{reportError}</p>}
      {report && <>
        <div className="dashboard-footnote">Generated {formatDate(report.generatedAt)} · {report.rows.length} record(s) shown (max 500) · reporting currency {report.reporting.currency}{report.reporting.rate !== null ? ` · 1 ${report.currency} = ${report.reporting.rate.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${report.reporting.currency} (rate from ${report.reporting.rateAt ? formatDate(report.reporting.rateAt) : 'unknown time'})` : ' · no conversion rate recorded for this pair'}</div>
        <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Status</th><th>Total ({report.currency})</th><th>Records</th></tr></thead><tbody>{report.totals.map((row) => <tr key={row.status}><td><StatusBadge status={row.status} /></td><td>{formatMinor(row.amountMinor, report.currency)}</td><td>{row.count}</td></tr>)}</tbody></table></div>
        <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Reference</th><th>Date</th><th>Status</th><th>Amount</th><th>Reporting amount</th><th>Rate used</th></tr></thead><tbody>{report.rows.length ? report.rows.map((row) => <tr key={row.reference}><td><code>{row.reference}</code></td><td>{formatDate(row.createdAt)}</td><td><StatusBadge status={row.status} /></td><td>{formatMinor(row.amountMinor, row.currency)}</td><td>{row.reportingAmountMinor ? formatMinor(row.reportingAmountMinor, row.reportingCurrency) : '—'}</td><td>{row.exchangeRate ? `${row.exchangeRate} (${row.exchangeRateAt ? formatDate(row.exchangeRateAt) : 'no timestamp'})` : '—'}</td></tr>) : <tr><td colSpan={6} className="dashboard-table-empty">No donations in this currency yet.</td></tr>}</tbody></table></div>
      </>}
    </section>
  </div>;
}

function PanelHeading({ title, subtitle }: { title: string; subtitle: string }) { return <div className="dashboard-panel-heading"><h2>{title}</h2><p>{subtitle}</p></div>; }
function DashboardEmpty({ title, text }: { title: string; text: string }) { return <div className="dashboard-empty-state"><span><BookOpen size={20} /></span><h3>{title}</h3><p>{text}</p></div>; }
function StatusBadge({ status }: { status: string }) { return <span className={`dashboard-status-badge status-${status.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>{displayStatus(status)}</span>; }

function DonorPortal() {
  const initialLinkToken = useRef(new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || '');
  const verificationPromise = useRef<Promise<{ donor: Donor }> | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [donor, setDonor] = useState<Donor | null>(null);
  const [summary, setSummary] = useState<DonorSummary | null>(null);
  const [donations, setDonations] = useState<DonorDonation[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<DonorView>('Overview');
  const [requestBusy, setRequestBusy] = useState(false);
  const [linkRequested, setLinkRequested] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  useEffect(() => {
    if (initialLinkToken.current) window.history.replaceState({}, document.title, window.location.pathname);
    let active = true;
    const loadDonorData = async () => {
      const [me, history] = await Promise.all([
        apiRequest<{ donor: Donor; summary: DonorSummary }>('/api/donor/me'),
        apiRequest<{ donations: DonorDonation[] }>('/api/donor/donations'),
      ]);
      if (active) { setDonor(me.donor); setSummary(me.summary); setDonations(history.donations); }
    };
    const run = async () => {
      try {
        const status = await apiRequest<AuthStatus>('/api/auth/status');
        if (active) setAuthStatus(status);
        try { await loadDonorData(); return; }
        catch (error) { if (!(error instanceof DashboardApiError) || error.status !== 401) throw error; }
        if (initialLinkToken.current && status.donorLoginEnabled) {
          verificationPromise.current ??= apiRequest<{ donor: Donor }>('/api/auth/donor/verify-link', { method: 'POST', body: jsonBody({ token: initialLinkToken.current }) });
          await verificationPromise.current;
          initialLinkToken.current = '';
          await loadDonorData();
          return;
        }
        if (active && initialLinkToken.current && !status.donorLoginEnabled) setError('This sign-in link cannot be used because the donor email service is not configured. Request a new link after setup is complete.');
      } catch (reason) {
        if (active) setError(errorCopy(reason));
      } finally { if (active) setChecking(false); }
    };
    void run();
    return () => { active = false; };
  }, []);

  const requestLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setNotice(''); setRequestBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await apiRequest<{ message: string }>('/api/auth/donor/request-link', { method: 'POST', body: jsonBody({ email: form.get('email') }) });
      setNotice(result.message); setLinkRequested(true); formElement.reset();
    } catch (reason) { setError(errorCopy(reason)); }
    finally { setRequestBusy(false); }
  };

  const logout = async () => {
    setLogoutBusy(true); setError('');
    try { await apiRequest<void>('/api/auth/donor/logout', { method: 'POST' }); setDonor(null); setSummary(null); setDonations([]); setView('Overview'); setNotice('You have signed out securely.'); }
    catch (reason) { setError(errorCopy(reason)); }
    finally { setLogoutBusy(false); }
  };

  return <main className="donor-dashboard-page">
    <header className="donor-dashboard-header"><BrandMark /><div><SecurityPill good>Private donor portal</SecurityPill>{donor && <button type="button" className="dashboard-button dashboard-button-secondary" onClick={() => void logout()} disabled={logoutBusy}>{logoutBusy ? 'Signing out…' : 'Sign out'} <LogOut size={15} /></button>}</div></header>
    {checking ? <div className="dashboard-loading donor-loading"><div className="dashboard-spinner" /><p>Checking your private account…</p></div> : donor ? <div className="donor-dashboard-content">
      <div className="donor-welcome-row"><div><p className="dashboard-kicker">YOUR EVFC DONOR ACCOUNT</p><h1>Welcome{donor.fullName ? `, ${donor.fullName.split(/\s+/)[0]}` : ''}.</h1><p>Your giving history is private and tied to your verified sign-in email.</p></div><div className="donor-identity-card"><span className="identity-avatar">{initials(donor.fullName || donor.email)}</span><div><strong>{donor.fullName || 'Donor account'}</strong><small>{donor.email}</small></div></div></div>
      {error && <div className="dashboard-alert dashboard-alert-error" role="alert"><CircleHelp size={17} />{error}</div>}{notice && <div className="dashboard-alert dashboard-alert-success" role="status"><Check size={17} />{notice}</div>}
      <nav className="donor-tabs" aria-label="Donor account"><button type="button" className={view === 'Overview' ? 'active' : ''} onClick={() => setView('Overview')}>Overview</button><button type="button" className={view === 'Giving history' ? 'active' : ''} onClick={() => setView('Giving history')}>Giving history</button></nav>
      {view === 'Overview' ? <DonorOverview summary={summary} donations={donations.slice(0, 5)} onHistory={() => setView('Giving history')} /> : <DonorHistory donations={donations} />}
      <p className="donor-privacy-note"><LockKeyhole size={14} /> You can see only donations attached to this authenticated donor account. Receipts and gift changes are not provided here yet.</p>
    </div> : <DonorSignIn status={authStatus} error={error} notice={notice} busy={requestBusy} linkRequested={linkRequested} onSubmit={requestLink} onRefresh={() => window.location.reload()} />}
  </main>;
}

function DonorSignIn({ status, error, notice, busy, linkRequested, onSubmit, onRefresh }: { status: AuthStatus | null; error: string; notice: string; busy: boolean; linkRequested: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onRefresh: () => void }) {
  const enabled = status?.donorLoginEnabled === true;
  return <div className="donor-signin-wrap"><div className="donor-signin-card"><span className="dashboard-access-icon"><Heart size={23} /></span><p className="dashboard-kicker">YOUR GENEROSITY, THOUGHTFULLY ORGANIZED</p><h1>A home for your <em>giving story.</em></h1><p>Sign in with a one-time email link. We’ll show donation records belonging only to the email address that received the link.</p>
    <div className={`dashboard-setup-notice${enabled ? ' ready' : ''}`}><LockKeyhole size={17} /><span><strong>{enabled ? 'Private sign-in is available.' : 'Donor sign-in is not configured yet.'}</strong><br />{enabled ? 'The link expires after 15 minutes and can only be used once.' : 'Database, application origin and email delivery configuration are required.'}</span></div>
    <form className="dashboard-form dashboard-login-form" onSubmit={onSubmit}><label>Email address<input type="email" name="email" autoComplete="email" inputMode="email" required maxLength={254} disabled={!enabled || busy} /></label>{error && <p className="dashboard-form-error" role="alert">{error}</p>}{notice && <p className="dashboard-form-success" role="status">{notice}</p>}<button className="dashboard-button dashboard-button-primary" type="submit" disabled={!enabled || busy}>{busy ? 'Sending…' : linkRequested ? 'Send another link' : 'Email me a sign-in link'} <Mail size={16} /></button></form>
    {!enabled && <button type="button" className="dashboard-quiet-button" onClick={onRefresh}><RefreshCw size={14} /> Check setup again</button>}
    <div className="dashboard-access-foot"><ShieldCheck size={14} /> If an account exists, we’ll send a link. No account lookup is disclosed.</div></div><a className="dashboard-back-link" href="/">Return to the public website <ArrowLeft size={14} /></a></div>;
}

function DonorOverview({ summary, donations, onHistory }: { summary: DonorSummary | null; donations: DonorDonation[]; onHistory: () => void }) {
  return <div className="dashboard-stack"><div className="donor-metric-grid"><article className="dashboard-metric-tile"><span>GIFT RECORDS</span><strong>{summary?.donationCount ?? '—'}</strong><small>All recorded attempts</small></article><article className="dashboard-metric-tile"><span>CONFIRMED GIFTS</span><strong>{summary?.confirmedCount ?? '—'}</strong><small>Provider-verified successful payments</small></article></div>
    <section className="dashboard-panel"><div className="dashboard-panel-heading-row"><PanelHeading title="Recent giving activity" subtitle="This information is private to your donor account." /><button className="dashboard-button dashboard-button-secondary" type="button" onClick={onHistory}>Full history <ArrowRight size={15} /></button></div><DonorDonationTable donations={donations} /></section>
    <section className="dashboard-panel donor-total-panel"><PanelHeading title="Recorded confirmed amounts" subtitle="Refunded gifts are listed separately and are not presented as net totals." /><div className="donor-currency-totals">{summary?.totalsByCurrency.length ? summary.totalsByCurrency.map((total) => <div key={`${total.currency}-${total.status}`}><span>{total.currency} · {displayStatus(total.status)}</span><strong>{formatMinor(total.amountMinor, total.currency)}</strong></div>) : <p>No confirmed payment amount is recorded yet.</p>}</div></section>
  </div>;
}
function DonorHistory({ donations }: { donations: DonorDonation[] }) { return <section className="dashboard-panel"><PanelHeading title="Your giving history" subtitle="Records are shown only for the donor account associated with your verified email sign-in." /><DonorDonationTable donations={donations} /></section>; }
function DonorDonationTable({ donations }: { donations: DonorDonation[] }) {
  return <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Date</th><th>Reference</th><th>Designation</th><th>Amount</th><th>Status</th></tr></thead><tbody>{donations.length ? donations.map((donation) => <tr key={donation.id}><td>{formatDate(donation.createdAt)}</td><td><code>{donation.reference}</code></td><td>{displayStatus(donation.designation)}</td><td>{formatMinor(donation.amountMinor, donation.currency)}</td><td><StatusBadge status={donation.status} /></td></tr>) : <tr><td colSpan={5} className="dashboard-table-empty">No giving records are attached to this donor account.</td></tr>}</tbody></table></div>;
}

export { AdminDashboard, DonorPortal };
