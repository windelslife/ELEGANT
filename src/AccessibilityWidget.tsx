import { useEffect, useRef, useState } from 'react';
import { Accessibility, RotateCcw, X } from 'lucide-react';

type A11yPrefs = {
  textScale: number;
  highContrast: boolean;
  underlineLinks: boolean;
  readableSpacing: boolean;
  reduceMotion: boolean;
};

const STORAGE_KEY = 'evfc:a11y-prefs';
const SCALE_STEPS = [90, 100, 112, 125];

const DEFAULT_PREFS: A11yPrefs = {
  textScale: 100,
  highContrast: false,
  underlineLinks: false,
  readableSpacing: false,
  reduceMotion: false,
};

function loadPrefs(): A11yPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<A11yPrefs>;
    const textScale = typeof parsed.textScale === 'number' && SCALE_STEPS.includes(parsed.textScale)
      ? parsed.textScale
      : 100;
    return {
      textScale,
      highContrast: parsed.highContrast === true,
      underlineLinks: parsed.underlineLinks === true,
      readableSpacing: parsed.readableSpacing === true,
      reduceMotion: parsed.reduceMotion === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function applyPrefs(prefs: A11yPrefs) {
  const root = document.documentElement;
  root.style.fontSize = prefs.textScale === 100 ? '' : `${prefs.textScale}%`;
  root.dataset.a11yContrast = prefs.highContrast ? 'true' : 'false';
  root.dataset.a11yLinks = prefs.underlineLinks ? 'true' : 'false';
  root.dataset.a11ySpacing = prefs.readableSpacing ? 'true' : 'false';
  root.dataset.a11yReduceMotion = prefs.reduceMotion ? 'true' : 'false';
}

export function AccessibilityWidget() {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<A11yPrefs>(() => (typeof window === 'undefined' ? DEFAULT_PREFS : loadPrefs()));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    applyPrefs(prefs);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors (e.g. private browsing).
    }
  }, [prefs]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const stepIndex = SCALE_STEPS.indexOf(prefs.textScale);
  const hasActive = prefs.textScale !== 100 || prefs.highContrast || prefs.underlineLinks || prefs.readableSpacing || prefs.reduceMotion;

  return (
    <div className="a11y-widget" ref={rootRef}>
      {open && (
        <div className="a11y-panel" role="dialog" aria-label="Accessibility options">
          <div className="a11y-panel-head">
            <strong>Accessibility</strong>
            <button
              type="button"
              className="a11y-icon-btn"
              aria-label="Close accessibility menu"
              onClick={() => { setOpen(false); triggerRef.current?.focus(); }}
            >
              <X size={16} />
            </button>
          </div>

          <div className="a11y-scale-row">
            <span>Text size</span>
            <div className="a11y-scale-controls">
              <button
                type="button"
                aria-label="Decrease text size"
                disabled={stepIndex <= 0}
                onClick={() => setPrefs((p) => ({ ...p, textScale: SCALE_STEPS[Math.max(0, SCALE_STEPS.indexOf(p.textScale) - 1)] }))}
              >
                A−
              </button>
              <output aria-live="polite">{prefs.textScale}%</output>
              <button
                type="button"
                aria-label="Increase text size"
                disabled={stepIndex >= SCALE_STEPS.length - 1}
                onClick={() => setPrefs((p) => ({ ...p, textScale: SCALE_STEPS[Math.min(SCALE_STEPS.length - 1, SCALE_STEPS.indexOf(p.textScale) + 1)] }))}
              >
                A+
              </button>
            </div>
          </div>

          <div className="a11y-toggles">
            <button
              type="button"
              className={prefs.highContrast ? 'is-on' : ''}
              aria-pressed={prefs.highContrast}
              onClick={() => setPrefs((p) => ({ ...p, highContrast: !p.highContrast }))}
            >
              High contrast
            </button>
            <button
              type="button"
              className={prefs.underlineLinks ? 'is-on' : ''}
              aria-pressed={prefs.underlineLinks}
              onClick={() => setPrefs((p) => ({ ...p, underlineLinks: !p.underlineLinks }))}
            >
              Underline links
            </button>
            <button
              type="button"
              className={prefs.readableSpacing ? 'is-on' : ''}
              aria-pressed={prefs.readableSpacing}
              onClick={() => setPrefs((p) => ({ ...p, readableSpacing: !p.readableSpacing }))}
            >
              Extra spacing
            </button>
            <button
              type="button"
              className={prefs.reduceMotion ? 'is-on' : ''}
              aria-pressed={prefs.reduceMotion}
              onClick={() => setPrefs((p) => ({ ...p, reduceMotion: !p.reduceMotion }))}
            >
              Pause motion
            </button>
          </div>

          <button
            type="button"
            className="a11y-reset-btn"
            disabled={!hasActive}
            onClick={() => setPrefs(DEFAULT_PREFS)}
          >
            <RotateCcw size={13} aria-hidden="true" /> Reset settings
          </button>
        </div>
      )}

      <button
        ref={triggerRef}
        type="button"
        className={`a11y-fab${hasActive ? ' has-active' : ''}`}
        aria-label="Accessibility options"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <Accessibility size={22} strokeWidth={2.1} aria-hidden="true" />
      </button>
    </div>
  );
}
