import { useEffect, useState } from 'react';
import {
  countdownAnnouncement,
  EVENT_STATUS_LABELS,
  eventTimeZone,
  formatEventTime,
  getEventCountdownParts,
  getEventDisplayStatus,
  padUnit,
  type EventDisplayStatus,
  type EventTimeFields,
} from './eventCountdown';

/**
 * Ticks once per second, aligned to wall-clock second boundaries, and
 * re-syncs immediately when the tab becomes visible again. Countdowns are
 * always recomputed from the stored event instant, never decremented, so
 * they stay accurate across refreshes and background-tab throttling.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let interval: number | undefined;
    const sync = () => setNow(Date.now());
    const timeout = window.setTimeout(() => {
      sync();
      interval = window.setInterval(sync, 1000);
    }, 1000 - (Date.now() % 1000));
    const onVisible = () => { if (document.visibilityState === 'visible') sync(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', sync);
    return () => {
      window.clearTimeout(timeout);
      if (interval !== undefined) window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', sync);
    };
  }, []);
  return now;
}

export function EventStatusBadge({ status }: { status: EventDisplayStatus }) {
  return (
    <span className={`event-status-badge event-status-${status.toLowerCase()}`}>
      <span className="event-status-dot" aria-hidden="true" />
      {EVENT_STATUS_LABELS[status]}
    </span>
  );
}

const countdownUnits = [
  { key: 'days', label: 'Days' },
  { key: 'hours', label: 'Hours' },
  { key: 'minutes', label: 'Minutes' },
  { key: 'seconds', label: 'Seconds' },
] as const;

/**
 * Live countdown panel for one event. Shows DAYS : HOURS : MINUTES : SECONDS
 * while the event is upcoming or starting soon, and switches to Live Now /
 * Event Ended once the start (and any scheduled end) is reached — the
 * numeric countdown never continues past the start.
 */
export function EventCountdown({ event, now, variant = 'card' }: { event: EventTimeFields; now: number; variant?: 'card' | 'detail' }) {
  const status = getEventDisplayStatus(event, now);
  const timeZone = eventTimeZone(event);

  if (status === 'LIVE_NOW') {
    return (
      <div className={`event-countdown event-countdown-live event-countdown-${variant}`} role="status">
        <span className="event-countdown-live-dot" aria-hidden="true" />
        <span className="event-countdown-live-text">
          <strong>Live Now</strong>
          <span>{event.endsAt ? `This event is in progress until ${formatEventTime(event.endsAt, timeZone)}.` : 'This event is in progress.'}</span>
        </span>
      </div>
    );
  }

  if (status === 'ENDED') {
    return (
      <div className={`event-countdown event-countdown-ended event-countdown-${variant}`} role="status">
        <span className="event-countdown-live-text"><strong>Event Ended</strong><span>This event has already taken place.</span></span>
      </div>
    );
  }

  const parts = getEventCountdownParts(event, now);
  const announcement = countdownAnnouncement(event, now);
  return (
    <div className={`event-countdown event-countdown-${status.toLowerCase()} event-countdown-${variant}`}>
      <span className="event-countdown-caption" aria-hidden="true">
        {status === 'STARTING_SOON' ? 'Starting soon — countdown to the event' : 'Countdown to the event'}
      </span>
      <span className="sr-only">{announcement}</span>
      <span className="event-countdown-units" aria-hidden="true">
        {countdownUnits.map(({ key, label }, index) => (
          <span className="event-countdown-unit-group" key={key}>
            {index > 0 && <span className="event-countdown-separator">:</span>}
            <span className="event-countdown-unit">
              <strong>{padUnit(parts[key])}</strong>
              <span>{label}</span>
            </span>
          </span>
        ))}
      </span>
    </div>
  );
}
