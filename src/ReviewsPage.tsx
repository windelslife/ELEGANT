import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  Heart,
  LockKeyhole,
  Mail,
  MessageSquareQuote,
  Quote,
  RefreshCw,
  ShieldCheck,
  Star,
} from 'lucide-react';

export type PublicReviewItem = {
  id: string;
  name: string;
  rating: number;
  topic: string;
  message: string;
  publishedAt: string | null;
};

const reviewTopicOptions = [
  'Website & information',
  'Donations & giving',
  'Events & community activities',
  'General feedback',
] as const;

const reviewDateFormat = new Intl.DateTimeFormat('en-NG', { month: 'short', year: 'numeric' });

function formatReviewDate(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : reviewDateFormat.format(date);
}

function displayInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'EV';
  return parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
}

function ReviewStars({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <span className="review-stars-display" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star key={value} size={size} strokeWidth={1.6} aria-hidden="true" fill={value <= rating ? 'currentColor' : 'none'} className={value <= rating ? 'is-filled' : ''} />
      ))}
    </span>
  );
}

export function ReviewsPage() {
  const [reviews, setReviews] = useState<PublicReviewItem[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = useState(0);
  const [ratingFilter, setRatingFilter] = useState<number | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'lowest'>('newest');

  useEffect(() => {
    let active = true;
    setLoadState('loading');
    fetch('/api/content/reviews', { cache: 'no-store', headers: { Accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('REVIEWS_FETCH_FAILED'))))
      .then((payload: { reviews?: PublicReviewItem[] }) => {
        if (!active) return;
        setReviews(Array.isArray(payload.reviews) ? payload.reviews : []);
        setLoadState('ready');
      })
      .catch(() => { if (active) setLoadState('error'); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    if (ratingFilter !== 'all' && !reviews.some((review) => review.rating === ratingFilter)) {
      setRatingFilter('all');
    }
  }, [reviews, ratingFilter]);

  const summary = useMemo(() => {
    const count = reviews.length;
    const total = reviews.reduce((sum, review) => sum + review.rating, 0);
    const average = count ? total / count : 0;
    const byRating = [5, 4, 3, 2, 1].map((value) => ({
      value,
      count: reviews.filter((review) => review.rating === value).length,
    }));
    return { count, average, byRating };
  }, [reviews]);

  const visibleReviews = useMemo(() => {
    const filtered = reviews.filter((review) => ratingFilter === 'all' || review.rating === ratingFilter);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'highest') return b.rating - a.rating || dateRank(b.publishedAt) - dateRank(a.publishedAt);
      if (sortBy === 'lowest') return a.rating - b.rating || dateRank(b.publishedAt) - dateRank(a.publishedAt);
      return dateRank(b.publishedAt) - dateRank(a.publishedAt);
    });
  }, [reviews, ratingFilter, sortBy]);

  // Form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState<string>('');
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');

  const submitReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (phase === 'sending') return;
    if (rating < 1) { setError('Please choose a star rating from 1 to 5 before sending.'); return; }
    const website = String(new FormData(event.currentTarget).get('website') || '');
    setPhase('sending');
    setError('');
    try {
      const response = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), rating, topic, message: message.trim(), consent, website }),
      });
      if (!response.ok) {
        setError(response.status === 503
          ? 'Review submissions are currently unavailable. Please try again later, or email ngo@elegantcharity.org.'
          : 'We could not send your review just now. Please check your entries and try again.');
        setPhase('idle');
        return;
      }
      setPhase('done');
    } catch {
      setError('We could not reach the server. Please check your connection and try again — your review was not confirmed.');
      setPhase('idle');
    }
  };

  const resetForm = () => {
    setName(''); setEmail(''); setTopic(''); setRating(0); setMessage(''); setConsent(false);
    setError(''); setPhase('idle');
  };

  return (
    <main id="main-content" className="inner-page reviews-page">
      <section className="inner-hero">
        <div className="inner-hero-ornament" aria-hidden="true"><span>EVFC</span></div>
        <div className="page-container inner-hero-content">
          <div className="breadcrumbs"><a href="/">Home</a><ChevronRight size={12} /><span>Reviews</span></div>
          <p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> REVIEWS &amp; FEEDBACK</p>
          <h1>Honest feedback, <em>shared with care.</em></h1>
          <p className="inner-hero-description">Read reviews shared with permission, or tell us about your experience with our website, giving or team.</p>
        </div>
        <div className="inner-hero-bottom"><span>HOPE · DIGNITY · A BETTER TOMORROW</span><span>EVFC / REVIEWS</span></div>
      </section>

      <section className="reviews-standards-strip" aria-label="Our review standards">
        <div className="page-container reviews-standards-grid">
          <div className="review-standard-item"><ShieldCheck size={22} strokeWidth={1.7} aria-hidden="true" /><div><strong>Approved before appearing</strong><span className="review-standard-desc">Our team reviews every submission before it is published.</span></div></div>
          <div className="review-standard-item"><Heart size={22} strokeWidth={1.7} aria-hidden="true" /><div><strong>Shared with permission</strong><span className="review-standard-desc">Nothing appears publicly without your explicit consent.</span></div></div>
          <div className="review-standard-item"><Quote size={22} strokeWidth={1.7} aria-hidden="true" /><div><strong>Your words, unedited</strong><span className="review-standard-desc">Approved reviews show your exact text and chosen rating.</span></div></div>
        </div>
      </section>

      <section className="page-section reviews-main-section" aria-labelledby="published-reviews-heading">
        <div className="page-container reviews-page-layout">
          <div className="reviews-feed-col">
            <div className="reviews-feed-head">
              <p className="proposal-label proposal-label-green">WHAT PEOPLE SAY</p>
              <h2 id="published-reviews-heading">Published reviews</h2>
              <p>Feedback from people engaging with EVFC — published only after consent and staff review.</p>
            </div>

            {loadState === 'loading' && (
              <div className="reviews-state-panel" role="status">
                <span className="reviews-state-icon"><MessageSquareQuote size={24} aria-hidden="true" /></span>
                <p>Loading published reviews…</p>
              </div>
            )}

            {loadState === 'error' && (
              <div className="reviews-state-panel" role="alert">
                <span className="reviews-state-icon"><MessageSquareQuote size={24} aria-hidden="true" /></span>
                <h3>We couldn’t load published reviews right now.</h3>
                <p>You can still submit a review using the form, or try loading this list again.</p>
                <button type="button" className="button button-outline" onClick={() => setReloadKey((key) => key + 1)}>
                  <RefreshCw size={15} aria-hidden="true" /> Try again
                </button>
              </div>
            )}

            {loadState === 'ready' && reviews.length === 0 && (
              <div className="reviews-empty-card">
                <span className="reviews-empty-icon"><MessageSquareQuote size={28} aria-hidden="true" /></span>
                <span className="proposal-label proposal-label-green">AN HONEST START</span>
                <h3>No public reviews have been approved yet.</h3>
                <p>EVFC never fills this space with sample praise or invented testimonials. Reviews appear here only once a real person has shared their feedback, agreed to publication and been approved by our team.</p>
                <p>Have you used our website, explored giving or connected with us? We would value your honest thoughts — positive or critical.</p>
                <div className="reviews-empty-actions">
                  <a className="button button-dark" href="#review-form">Write the first review <ArrowRight size={16} aria-hidden="true" /></a>
                  <a className="text-link reviews-inline-link" href="/about">Learn about EVFC</a>
                </div>
              </div>
            )}

            {loadState === 'ready' && reviews.length > 0 && (
              <>
                <div className="reviews-summary-card" aria-label="Summary of published reviews">
                  <div className="reviews-summary-score">
                    <strong>{summary.average.toFixed(1)}</strong>
                    <ReviewStars rating={Math.round(summary.average)} size={18} />
                    <span>From {summary.count} published {summary.count === 1 ? 'review' : 'reviews'}</span>
                  </div>
                  <div className="reviews-summary-bars">
                    {summary.byRating.map(({ value, count }) => {
                      const percent = summary.count ? Math.round((count / summary.count) * 100) : 0;
                      return (
                        <div className="reviews-bar-row" key={value}>
                          <span>{value} ★</span>
                          <div className="reviews-bar-track" aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
                          <span className="reviews-bar-count">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="reviews-toolbar">
                  <div className="reviews-filter-chips" role="group" aria-label="Filter reviews by star rating">
                    <button type="button" className={ratingFilter === 'all' ? 'is-active' : ''} aria-pressed={ratingFilter === 'all'} onClick={() => setRatingFilter('all')}>All</button>
                    {summary.byRating.filter((item) => item.count > 0).map((item) => (
                      <button type="button" key={item.value} className={ratingFilter === item.value ? 'is-active' : ''} aria-pressed={ratingFilter === item.value} onClick={() => setRatingFilter(item.value)}>
                        {item.value} ★
                      </button>
                    ))}
                  </div>
                  <label className="reviews-sort-label">
                    <span>Sort</span>
                    <select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}>
                      <option value="newest">Newest first</option>
                      <option value="highest">Highest rated</option>
                      <option value="lowest">Lowest rated</option>
                    </select>
                  </label>
                </div>

                <div className="review-cards" aria-live="polite">
                  {visibleReviews.map((review) => (
                    <article className="review-card" key={review.id}>
                      <div className="review-card-top">
                        <ReviewStars rating={review.rating} />
                        <span className="review-topic-tag">{review.topic}</span>
                      </div>
                      <p className="review-card-text">{review.message}</p>
                      <div className="review-card-author">
                        <span className="review-avatar" aria-hidden="true">{displayInitials(review.name)}</span>
                        <div>
                          <strong>{review.name}</strong>
                          {review.publishedAt && formatReviewDate(review.publishedAt) ? <small>Published {formatReviewDate(review.publishedAt)}</small> : null}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>

          <section className="review-form-card" id="review-form" aria-labelledby="review-form-heading">
            <div className="review-form-card-head">
              <p className="proposal-label proposal-label-green">SHARE YOUR REVIEW</p>
              <h2 id="review-form-heading">Tell us about <em>your experience.</em></h2>
              <p>Your honest feedback helps EVFC learn and improves how we communicate and work.</p>
            </div>

            {phase === 'done' ? (
              <div className="review-form-success" role="status">
                <span className="review-success-icon"><Check size={26} aria-hidden="true" /></span>
                <h3>Thank you for sharing your review.</h3>
                <p>Your review has been recorded and sent to the EVFC team for review. Only reviews that are checked and approved appear on this page, so it will not show up immediately.</p>
                <span className="review-success-privacy"><LockKeyhole size={15} aria-hidden="true" /> Your email address is never published with a review.</span>
                <div className="review-success-actions">
                  <button type="button" className="button button-dark" onClick={resetForm}>Write another review</button>
                  <button type="button" className="button button-outline" onClick={() => setReloadKey((key) => key + 1)}>Refresh published reviews</button>
                </div>
              </div>
            ) : (
              <form onSubmit={(event) => void submitReview(event)}>
                <div className="review-form-grid">
                  <label className="review-field-label" htmlFor="review-name">
                    Display name <span className="review-required" aria-hidden="true">*</span>
                    <input id="review-name" type="text" autoComplete="name" placeholder="e.g. Adaeze O. or initials" required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
                  </label>
                  <label className="review-field-label" htmlFor="review-email">
                    Email address <span className="review-required" aria-hidden="true">*</span>
                    <input id="review-email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
                  </label>

                  <span className="review-field-hint review-field-full">Display name is shown with your review if approved — use initials if you prefer. Your email is visible only to authorised staff and is never published.</span>

                  <label className="review-field-label review-field-full" htmlFor="review-topic">
                    What is your review about? <span className="review-required" aria-hidden="true">*</span>
                    <select id="review-topic" required value={topic} onChange={(event) => setTopic(event.target.value)}>
                      <option value="" disabled>Choose a topic</option>
                      {reviewTopicOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  </label>

                  <fieldset className="review-rating-group review-field-full">
                    <legend>Overall rating <span className="review-required" aria-hidden="true">*</span></legend>
                    <div className="review-star-inputs">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <label key={value} className={`review-star-choice${value <= rating ? ' is-lit' : ''}`}>
                          <input type="radio" name="rating" value={value} checked={rating === value} onChange={() => { setRating(value); setError(''); }} required aria-label={`${value} out of 5 stars`} className="sr-only" />
                          <span aria-hidden="true"><Star size={28} strokeWidth={1.6} fill={value <= rating ? 'currentColor' : 'none'} /></span>
                        </label>
                      ))}
                      <span className="review-rating-value">{rating > 0 ? `${rating} out of 5` : 'Choose stars'}</span>
                    </div>
                  </fieldset>

                  <label className="review-field-label review-field-full" htmlFor="review-message">
                    Your review <span className="review-required" aria-hidden="true">*</span>
                    <textarea id="review-message" rows={5} required minLength={20} maxLength={1200} placeholder="What worked well, and what could we do better? Please share at least 20 characters." value={message} onChange={(event) => setMessage(event.target.value)} />
                    <span className="review-char-count">{message.length} / 1200 characters</span>
                  </label>

                  <label className="review-consent-label review-field-full">
                    <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />
                    <span>I agree that EVFC may store and review this feedback and, if approved, publish my review text, display name, star rating and topic on its website. I understand my email address will not be published.</span>
                  </label>

                  <input type="text" name="website" className="interest-honeypot" tabIndex={-1} autoComplete="off" aria-hidden="true" />
                </div>

                {error && <p className="review-form-error" role="alert">{error}</p>}

                <button type="submit" className="button button-dark review-submit-btn" disabled={phase === 'sending'}>
                  {phase === 'sending' ? 'Sending review…' : 'Submit for review'} <ArrowRight size={16} aria-hidden="true" />
                </button>
                <span className="review-form-footnote">Submitting a review does not guarantee publication. Every entry goes through staff review first.</span>
              </form>
            )}

            <div className="review-form-contact-alt">
              <Mail size={16} aria-hidden="true" />
              <span>Prefer to write to us privately? Email <a href="mailto:ngo@elegantcharity.org">ngo@elegantcharity.org</a> or visit <a href="/contact">Contact</a>.</span>
            </div>
          </section>
        </div>
      </section>
    </main>
  );
}

function dateRank(iso: string | null) {
  if (!iso) return 0;
  const time = new Date(iso).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export default ReviewsPage;
