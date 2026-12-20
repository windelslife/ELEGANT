import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ChevronDown, LockKeyhole, X } from 'lucide-react';

export type DonateModalCurrency = 'NGN' | 'KES' | 'GHS' | 'ZAR' | 'USD' | 'GBP' | 'EUR' | 'CAD';
export type DonateModalFrequency = 'once' | 'monthly';

export type DonateModalProviderOption = {
  id: string;
  label: string;
  blurb: string;
  state: string;
  mode: string | null;
  currencies: string[];
  recurring: boolean;
  checkoutHosts: string[];
};

export type DonateModalPaymentConfig = {
  paymentsEnabled: boolean;
  supportedCurrencies: DonateModalCurrency[];
  recurringEnabled: boolean;
  providers?: DonateModalProviderOption[];
  defaultCurrency?: DonateModalCurrency;
  countryMap?: Record<string, string>;
  exchangeRate?: { base: string; rates: Record<string, number>; fetchedAt: string } | null;
};

const currencyMeta: Record<DonateModalCurrency, { symbol: string; locale: string; label: string; presets: number[] }> = {
  NGN: { symbol: '₦', locale: 'en-NG', label: 'NGN · Nigerian naira', presets: [2500, 5000, 10000, 25000, 50000] },
  KES: { symbol: 'KSh', locale: 'en-KE', label: 'KES · Kenyan shilling', presets: [500, 1000, 2500, 5000, 10000] },
  GHS: { symbol: 'GH₵', locale: 'en-GH', label: 'GHS · Ghanaian cedi', presets: [50, 100, 250, 500, 1000] },
  ZAR: { symbol: 'R', locale: 'en-ZA', label: 'ZAR · South African rand', presets: [100, 250, 500, 1000, 2500] },
  USD: { symbol: '$', locale: 'en-US', label: 'USD · US dollar', presets: [10, 25, 50, 100, 250] },
  GBP: { symbol: '£', locale: 'en-GB', label: 'GBP · British pound', presets: [10, 25, 50, 100, 250] },
  EUR: { symbol: '€', locale: 'en-IE', label: 'EUR · Euro', presets: [10, 25, 50, 100, 250] },
  CAD: { symbol: 'C$', locale: 'en-CA', label: 'CAD · Canadian dollar', presets: [15, 35, 75, 150, 300] },
};

const currencyOrder: DonateModalCurrency[] = ['NGN', 'KES', 'GHS', 'ZAR', 'USD', 'GBP', 'EUR', 'CAD'];

const providerPriority: Record<DonateModalCurrency, string[]> = {
  NGN: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  KES: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  GHS: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  ZAR: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  USD: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  GBP: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  EUR: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  CAD: ['STRIPE', 'PAYPAL', 'PAYSTACK', 'FLUTTERWAVE'],
};

function formatMoney(amount: number, currency: DonateModalCurrency) {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 0;
  return new Intl.NumberFormat(currencyMeta[currency].locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'NGN' ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(safe);
}

function detectCurrency(config: DonateModalPaymentConfig): DonateModalCurrency | null {
  const tzCountry: Record<string, string> = {
    'Africa/Lagos': 'NG', 'Africa/Nairobi': 'KE', 'Africa/Accra': 'GH', 'Africa/Johannesburg': 'ZA',
    'Europe/London': 'GB', 'America/Toronto': 'CA', 'America/New_York': 'US', 'America/Chicago': 'US',
    'America/Denver': 'US', 'America/Los_Angeles': 'US',
  };
  let timezone: string | undefined;
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timezone = undefined; }
  const region = /[-_]([A-Za-z]{2})$/.exec(navigator.language ?? '')?.[1]?.toUpperCase();
  for (const country of [timezone ? tzCountry[timezone] : undefined, region]) {
    if (!country) continue;
    const mapped = config.countryMap?.[country];
    if (mapped && (config.supportedCurrencies as string[]).includes(mapped)) {
      return mapped as DonateModalCurrency;
    }
  }
  return null;
}

function pickProvider(available: string[], currency: DonateModalCurrency): string {
  const priority = providerPriority[currency] ?? providerPriority.USD;
  for (const id of priority) {
    if (available.includes(id)) return id;
  }
  return available[0] ?? '';
}

export function DonateCard({
  radioNamePrefix = 'modal',
  onNavigateOut,
  headingId,
  active = true,
  initialAmount,
}: {
  radioNamePrefix?: string;
  onNavigateOut?: () => void;
  headingId?: string;
  active?: boolean;
  initialAmount?: number | 'other';
}) {
  const [frequency, setFrequency] = useState<DonateModalFrequency>('once');
  const [currency, setCurrency] = useState<DonateModalCurrency>('USD');
  const [amountInput, setAmountInput] = useState(typeof initialAmount === 'number' ? String(initialAmount) : '100');
  const [selectedPreset, setSelectedPreset] = useState<number | 'other'>(initialAmount ?? 100);
  const [cause, setCause] = useState('General support');
  const [selectedProvider, setSelectedProvider] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState<DonateModalPaymentConfig | null>(null);

  const currencyTouchedRef = useRef(false);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!active || initialAmount === undefined) return;
    currencyTouchedRef.current = true;
    setCurrency('USD');
    if (initialAmount === 'other') {
      setSelectedPreset('other');
      window.setTimeout(() => {
        amountInputRef.current?.focus();
        amountInputRef.current?.select();
      }, 60);
    } else {
      setSelectedPreset(initialAmount);
      setAmountInput(String(initialAmount));
    }
  }, [active, initialAmount]);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    setNotice('');
    fetch('/api/payments/config', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('PAYMENT_STATUS_UNAVAILABLE');
        return await response.json() as DonateModalPaymentConfig;
      })
      .then((config) => {
        if (!mounted) return;
        setPaymentConfig(config);
        if (!currencyTouchedRef.current && config.paymentsEnabled) {
          const suggested = detectCurrency(config)
            ?? (config.defaultCurrency && config.supportedCurrencies.includes(config.defaultCurrency) ? config.defaultCurrency : null);
          if (suggested && config.supportedCurrencies.includes(suggested)) {
            const preset = currencyMeta[suggested].presets[3] ?? currencyMeta[suggested].presets[1];
            setCurrency(suggested);
            setSelectedPreset(preset);
            setAmountInput(String(preset));
          }
        }
      })
      .catch(() => {
        if (mounted) setPaymentConfig({ paymentsEnabled: false, supportedCurrencies: [], recurringEnabled: false, providers: [] });
      });
    return () => { mounted = false; };
  }, [active]);

  const meta = currencyMeta[currency];
  const numericAmount = Number(amountInput);
  const amountIsValid = Number.isFinite(numericAmount) && numericAmount > 0;
  const paymentReadyForCurrency = paymentConfig?.paymentsEnabled === true && paymentConfig.supportedCurrencies.includes(currency);
  const availableProviders = (paymentConfig?.providers ?? []).filter((provider) =>
    (provider.state === 'SANDBOX' || provider.state === 'LIVE')
    && provider.currencies.includes(currency)
    && (frequency === 'once' || provider.recurring));
  const effectiveProvider = availableProviders.some((provider) => provider.id === selectedProvider)
    ? selectedProvider
    : pickProvider(availableProviders.map((provider) => provider.id), currency);
  const providerOption = availableProviders.find((provider) => provider.id === effectiveProvider) ?? null;

  const selectableCurrencies = currencyOrder.filter(
    (code) => paymentConfig?.paymentsEnabled !== true || paymentConfig.supportedCurrencies.includes(code),
  );

  const changeCurrency = (next: DonateModalCurrency) => {
    currencyTouchedRef.current = true;
    setCurrency(next);
    const preset = currencyMeta[next].presets[3] ?? currencyMeta[next].presets[1];
    setSelectedPreset(preset);
    setAmountInput(String(preset));
    setNotice('');
  };

  const selectPreset = (value: number) => {
    setSelectedPreset(value);
    setAmountInput(String(value));
    setNotice('');
  };

  const selectOther = () => {
    setSelectedPreset('other');
    setNotice('');
    window.setTimeout(() => {
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
    }, 0);
  };

  const handleAmountChange = (value: string) => {
    setAmountInput(value);
    const parsed = Number(value);
    const match = meta.presets.find((preset) => preset === parsed);
    setSelectedPreset(match ?? 'other');
    setNotice('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!amountIsValid) {
      setNotice('Please select or enter a valid donation amount.');
      return;
    }
    if (!agreedTerms) {
      setNotice('Please agree to the donation terms before continuing.');
      return;
    }
    if (!paymentReadyForCurrency || !providerOption) {
      setNotice('Online giving is currently unavailable for this currency. No payment or personal details have been submitted.');
      return;
    }
    if (frequency === 'monthly' && !paymentConfig?.recurringEnabled) {
      setNotice('Monthly giving is not currently available. No payment has been submitted.');
      return;
    }
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');
    if (!anonymous && !fullName) {
      setNotice('Please enter your name or choose to give anonymously.');
      return;
    }

    setIsSubmitting(true);
    setNotice('');
    let requestStarted = false;
    try {
      const configResponse = await fetch('/api/payments/config', { cache: 'no-store' });
      if (!configResponse.ok) {
        setNotice('We could not verify online giving availability. No payment was submitted.');
        return;
      }
      const config = await configResponse.json() as DonateModalPaymentConfig;
      setPaymentConfig(config);
      if (!config.paymentsEnabled || !config.supportedCurrencies.includes(currency)) {
        setNotice('Online giving is currently unavailable for this currency. No payment was submitted.');
        return;
      }
      const currentProvider = config.providers?.find((item) => item.id === effectiveProvider);
      if (!currentProvider || !['SANDBOX', 'LIVE'].includes(currentProvider.state)) {
        setNotice('The selected payment method is currently unavailable. No payment was submitted.');
        return;
      }
      const designation = cause.startsWith('Education')
        ? 'education'
        : cause.startsWith('Health')
          ? 'health'
          : cause.startsWith('Community') || cause.startsWith('Women')
            ? 'community'
            : 'general';
      requestStarted = true;
      const response = await fetch('/api/donations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: numericAmount,
          currency,
          frequency,
          designation,
          provider: currentProvider.id,
          donor: {
            email: email.trim(),
            name: anonymous ? undefined : fullName,
            anonymous,
          },
        }),
      });
      const payload = await response.json() as { checkoutUrl?: string; message?: string };
      if (response.ok && payload.checkoutUrl) {
        const checkout = new URL(payload.checkoutUrl);
        const hostAllowed = currentProvider.checkoutHosts.some((host) => checkout.hostname === host || checkout.hostname.endsWith(`.${host}`));
        if (checkout.protocol === 'https:' && hostAllowed) {
          window.location.assign(checkout.toString());
          return;
        }
        setNotice('The payment provider returned an unexpected checkout address. No redirect was made.');
        return;
      }
      setNotice(payload.message || 'Checkout could not be started. No payment has been confirmed.');
    } catch {
      setNotice(requestStarted
        ? 'We could not confirm the checkout response. Please check your payment account before trying again.'
        : 'We could not reach the giving service. No payment or personal details were submitted.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canSubmit = paymentReadyForCurrency && Boolean(providerOption) && amountIsValid && agreedTerms && !isSubmitting;

  return (
    <div className="donate-modal-card">
      {headingId && <h2 id={headingId} className="sr-only">Make a donation to EVFC</h2>}

      <form className="donate-modal-form" onSubmit={(event) => void handleSubmit(event)}>
            <div className="donate-modal-amount-bar">
              <span className="donate-modal-symbol" aria-hidden="true">{meta.symbol}</span>
              <input
                ref={amountInputRef}
                type="number"
                min="1"
                step={currency === 'NGN' ? '1' : '0.01'}
                inputMode="decimal"
                aria-label={`Donation amount in ${currency}`}
                value={amountInput}
                onChange={(event) => handleAmountChange(event.target.value)}
              />
              <label className="donate-modal-currency-picker">
                <span className="sr-only">Currency</span>
                <select value={currency} onChange={(event) => changeCurrency(event.target.value as DonateModalCurrency)}>
                  {selectableCurrencies.map((code) => (
                    <option key={code} value={code}>{code}</option>
                  ))}
                </select>
                <ChevronDown size={13} aria-hidden="true" />
              </label>
            </div>

            <div className="donate-modal-presets" role="group" aria-label="Preset donation amounts">
              {meta.presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`donate-modal-preset${selectedPreset === preset ? ' is-selected' : ''}`}
                  aria-pressed={selectedPreset === preset}
                  onClick={() => selectPreset(preset)}
                >
                  {formatMoney(preset, currency)}
                </button>
              ))}
              <button
                type="button"
                className={`donate-modal-preset${selectedPreset === 'other' ? ' is-selected' : ''}`}
                aria-pressed={selectedPreset === 'other'}
                onClick={selectOther}
              >
                Other
              </button>
            </div>

            <div className="donate-modal-frequency" role="group" aria-label="Gift frequency">
              <button
                type="button"
                className={frequency === 'once' ? 'is-selected' : ''}
                aria-pressed={frequency === 'once'}
                onClick={() => setFrequency('once')}
              >
                One-time gift
              </button>
              <button
                type="button"
                className={frequency === 'monthly' ? 'is-selected' : ''}
                aria-pressed={frequency === 'monthly'}
                disabled={!paymentConfig?.recurringEnabled}
                onClick={() => setFrequency('monthly')}
              >
                Monthly {paymentConfig?.recurringEnabled ? '' : '· unavailable'}
              </button>
            </div>

            <div className="donate-modal-section">
              <div className="donate-modal-section-head">
                <h3>Select Payment Method</h3>
                {paymentConfig === null && <span className="donate-modal-spinner" aria-label="Checking available payment methods" />}
              </div>

              {paymentConfig === null ? (
                <p className="donate-modal-status-note">Checking available secure payment methods…</p>
              ) : paymentReadyForCurrency && availableProviders.length > 0 ? (
                <>
                  <div className="donate-modal-radios" role="radiogroup" aria-label="Payment method">
                    {availableProviders.map((provider) => (
                      <label key={provider.id} className="donate-modal-radio">
                        <input
                          type="radio"
                          name={`${radioNamePrefix}-payment-provider`}
                          value={provider.id}
                          checked={effectiveProvider === provider.id}
                          onChange={() => { setSelectedProvider(provider.id); setNotice(''); }}
                        />
                        <span>{provider.label}{provider.mode === 'sandbox' ? ' (Test)' : ''}</span>
                      </label>
                    ))}
                  </div>
                  <p className="donate-modal-secure-line">
                    <LockKeyhole size={13} aria-hidden="true" />
                    Card details are entered securely on {providerOption?.label ?? 'the payment provider'}’s hosted checkout — never on EVFC’s website.
                  </p>
                </>
              ) : (
                <p className="donate-modal-status-note" role="status">
                  {!paymentConfig.paymentsEnabled
                    ? 'Online giving is not active yet in this environment. No payment or personal information will be submitted.'
                    : `${currency} is not enabled for the active payment account. Try another currency above.`}
                </p>
              )}
            </div>

            <div className="donate-modal-section">
              <div className="donate-modal-section-head">
                <h3>Personal Info</h3>
              </div>

              <div className="donate-modal-grid">
                <label className="donate-modal-field">
                  <span>First Name {!anonymous && <em>*</em>}</span>
                  <input
                    type="text"
                    autoComplete="given-name"
                    placeholder="First Name"
                    required={!anonymous}
                    disabled={anonymous}
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                  />
                </label>
                <label className="donate-modal-field">
                  <span>Last Name</span>
                  <input
                    type="text"
                    autoComplete="family-name"
                    placeholder="Last Name"
                    disabled={anonymous}
                    value={lastName}
                    onChange={(event) => setLastName(event.target.value)}
                  />
                </label>
              </div>

              <label className="donate-modal-field">
                <span>Email Address <em>*</em></span>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email Address"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>

              <div className="donate-modal-meta-row">
                <label className="donate-modal-field donate-modal-field-compact">
                  <span>Priority Area</span>
                  <div className="donate-modal-select-wrap">
                    <select value={cause} onChange={(event) => setCause(event.target.value)}>
                      <option>General support</option>
                      <option>Education &amp; opportunity</option>
                      <option>Health &amp; wellbeing</option>
                      <option>Women &amp; youth empowerment</option>
                      <option>Community &amp; social support</option>
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </div>
                </label>
                <label className="donate-modal-check donate-modal-anon">
                  <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
                  <span>Keep my gift anonymous</span>
                </label>
              </div>
            </div>

            <div className="donate-modal-terms-row">
              <label className="donate-modal-check">
                <input type="checkbox" checked={agreedTerms} onChange={(event) => { setAgreedTerms(event.target.checked); setNotice(''); }} />
                <span>Agree to Terms?</span>
              </label>
              <button
                type="button"
                className="donate-modal-terms-toggle"
                aria-expanded={showTerms}
                onClick={() => setShowTerms((current) => !current)}
              >
                {showTerms ? 'Hide Terms' : 'Show Terms'}
              </button>
            </div>

            {showTerms && (
              <div className="donate-modal-terms-box">
                <p>
                  Gifts are processed only through EVFC’s verified hosted payment providers. EVFC never stores card numbers or CVV codes. Your priority selection indicates an area of interest rather than a restricted programme commitment.{' '}
                  <a href="/donation-policy" data-donate-page="true" onClick={onNavigateOut}>Read our donation policy</a>.
                </p>
              </div>
            )}

            <div className="donate-modal-total">
              <span className="donate-modal-total-label">Donation Total:</span>
              <strong className="donate-modal-total-value">{formatMoney(amountIsValid ? numericAmount : 0, currency)}</strong>
            </div>

            {notice && <p className="donate-modal-notice" role="status">{notice}</p>}

            <button className="donate-modal-submit" type="submit" disabled={!canSubmit}>
              {isSubmitting
                ? 'STARTING SECURE CHECKOUT…'
                : paymentConfig === null
                  ? 'CHECKING PAYMENT STATUS…'
                  : !paymentConfig.paymentsEnabled
                    ? 'ONLINE GIVING UNAVAILABLE'
                    : 'DONATE NOW'}
            </button>

            <div className="donate-modal-footer">
              <span><LockKeyhole size={12} aria-hidden="true" /> Encrypted hosted checkout</span>
              <a href="/donate" data-donate-page="true" onClick={onNavigateOut}>Open full donation page →</a>
            </div>
          </form>
        </div>
  );
}

export function DonateModal({
  open,
  onClose,
  initialAmount,
}: {
  open: boolean;
  onClose: () => void;
  initialAmount?: number | 'other';
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      if (initialAmount !== 'other') closeButtonRef.current?.focus();
    }, 30);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      restoreFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="donate-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="donate-modal-shell"
        role="dialog"
        aria-modal="true"
        aria-labelledby="donate-modal-heading"
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="donate-modal-close"
          aria-label="Close donation popup"
          onClick={onClose}
        >
          <X size={18} strokeWidth={2.4} />
        </button>

        <DonateCard
          radioNamePrefix="modal"
          headingId="donate-modal-heading"
          onNavigateOut={onClose}
          active={open}
          initialAmount={initialAmount}
        />
      </div>
    </div>
  );
}
