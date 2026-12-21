import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, MapPin } from 'lucide-react';

export const OFFICE_ADDRESS = '4C46+V7X, Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, Federal Capital Territory';
export const MAP_EMBED_URL = `https://www.google.com/maps?q=${encodeURIComponent(OFFICE_ADDRESS)}&z=15&output=embed`;
export const MAP_EXTERNAL_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(OFFICE_ADDRESS)}`;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: () => void;
};

export function ContactMapPanel({
  loadMap = true,
  showFullPageLink = true,
  onNavigate,
}: {
  loadMap?: boolean;
  showFullPageLink?: boolean;
  onNavigate?: () => void;
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [phase, setPhase] = useState<'idle' | 'submitting' | 'done'>('idle');
  const [error, setError] = useState('');

  const resetForm = () => {
    setFullName('');
    setEmail('');
    setTopic('');
    setMessage('');
    setConsent(false);
    setWebsite('');
    setError('');
    setPhase('idle');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === 'submitting') return;
    setError('');

    if (fullName.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!email.trim()) {
      setError('Please enter a valid email address.');
      return;
    }
    if (topic.trim().length < 2) {
      setError('Please enter a subject.');
      return;
    }
    if (message.trim().length < 10) {
      setError('Please enter a message of at least 10 characters.');
      return;
    }
    if (!consent) {
      setError('Please confirm consent so EVFC can respond to your message.');
      return;
    }

    setPhase('submitting');
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          topic: topic.trim(),
          message: message.trim(),
          consent: true,
          website,
        }),
      });
      if (response.ok) {
        setPhase('done');
        return;
      }
      setPhase('idle');
      if (response.status === 429) {
        setError('Too many messages right now. Please wait a few minutes and try again.');
      } else if (response.status === 503) {
        setError('The contact form is temporarily unavailable in this environment.');
      } else {
        setError('Please check your details and try again.');
      }
    } catch {
      setPhase('idle');
      setError('We could not send your message just now. Please try again.');
    }
  };

  return (
    <>
      <div className="contact-dropdown-map">
        {loadMap && (
          <iframe
            src={MAP_EMBED_URL}
            title="EVFC office location map — Tai Solarin Ave, Gwarinpa Estate, Abuja"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
          />
        )}
        <div className="contact-map-card">
          <div className="contact-map-card-head">
            <MapPin size={14} strokeWidth={2} aria-hidden="true" />
            <strong>EVFC · Gwarinpa, Abuja</strong>
          </div>
          <p>{OFFICE_ADDRESS}</p>
          <span className="contact-map-channels">
            <a href="tel:+2349048839038" className="contact-map-channel-link">+234 904 883 9038</a>
            {' · '}
            <a href="mailto:ngo@elegantcharity.org" className="contact-map-channel-link">ngo@elegantcharity.org</a>
          </span>
          <a
            href={MAP_EXTERNAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="contact-map-open-link"
          >
            <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
            Open in Maps
          </a>
        </div>
      </div>

      <div className="contact-dropdown-form-wrap">
        {phase === 'done' ? (
          <div className="contact-dropdown-success" role="status">
            <span className="contact-success-icon"><Check size={18} strokeWidth={2.4} /></span>
            <strong>Message received</strong>
            <p>Thank you for reaching out to EVFC. Our team will review your message and respond when contact operations are active.</p>
            <button type="button" className="contact-dropdown-reset" onClick={resetForm}>Send another message</button>
          </div>
        ) : (
          <form className="contact-dropdown-form" onSubmit={(event) => void handleSubmit(event)}>
            <div className="contact-dropdown-row">
              <label>
                <span className="sr-only">Name</span>
                <input
                  type="text"
                  name="fullName"
                  placeholder="Name"
                  autoComplete="name"
                  minLength={2}
                  maxLength={160}
                  required
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
              </label>
              <label>
                <span className="sr-only">Email</span>
                <input
                  type="email"
                  name="email"
                  placeholder="Email"
                  autoComplete="email"
                  maxLength={254}
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
            </div>
            <label>
              <span className="sr-only">Subject</span>
              <input
                type="text"
                name="topic"
                placeholder="Subject"
                minLength={2}
                maxLength={100}
                required
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Message</span>
              <textarea
                name="message"
                placeholder="Message"
                rows={4}
                minLength={10}
                maxLength={5000}
                required
                value={message}
                onChange={(event) => setMessage(event.target.value)}
              />
            </label>
            <div className="contact-dropdown-honeypot" aria-hidden="true">
              <label>
                Website
                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </label>
            </div>
            <label className="contact-dropdown-consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>I consent to EVFC using these details to respond to my message.</span>
            </label>
            {error && <p className="contact-dropdown-error" role="alert">{error}</p>}
            <div className="contact-dropdown-actions">
              <button
                type="submit"
                className="contact-dropdown-submit"
                disabled={phase === 'submitting'}
              >
                {phase === 'submitting' ? 'SENDING…' : 'SUBMIT'}
              </button>
              {showFullPageLink && (
                <a href="/contact" className="contact-dropdown-full-link" onClick={onNavigate}>
                  Full contact page →
                </a>
              )}
            </div>
          </form>
        )}
      </div>
    </>
  );
}

export function ContactDropdown({ open, onOpenChange, onNavigate }: Props) {
  const [hasOpened, setHasOpened] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const canHover = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    if (!canHover()) return;
    cancelClose();
    onOpenChange(true);
  };

  const handleMouseLeave = () => {
    if (!canHover()) return;
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      onOpenChange(false);
    }, 180);
  };

  return (
    <details
      className="nav-group nav-group-contact"
      open={open}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <summary
        aria-expanded={open}
        onClick={(event) => {
          event.preventDefault();
          cancelClose();
          onOpenChange(!open);
        }}
      >
        Contact <ChevronDown size={13} strokeWidth={2} />
      </summary>

      <div className="contact-dropdown-panel" role="region" aria-label="Quick contact and location map">
        <ContactMapPanel loadMap={hasOpened} onNavigate={onNavigate} />
      </div>
    </details>
  );
}
