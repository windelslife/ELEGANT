import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  HandHeart,
  Heart,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  UsersRound,
  X,
} from 'lucide-react';
import { faqCategories, faqItems, type FaqCategoryId } from './faqData';

type TopicFilter = 'all' | FaqCategoryId;

const categoryIcons: Record<FaqCategoryId, typeof Heart> = {
  about: Heart,
  work: BookOpen,
  giving: HandHeart,
  involved: UsersRound,
  contact: ShieldCheck,
};

export function FaqPage() {
  const [activeTopic, setActiveTopic] = useState<TopicFilter>('all');
  const [query, setQuery] = useState('');
  const [openIds, setOpenIds] = useState<string[]>(() => [faqItems[0].id]);

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (item: (typeof faqItems)[number]) => {
      if (activeTopic !== 'all' && item.category !== activeTopic) return false;
      if (!needle) return true;
      return `${item.question} ${item.answer}`.toLowerCase().includes(needle);
    };
    return faqCategories
      .map((category) => ({
        category,
        items: faqItems.filter((item) => item.category === category.id && matches(item)),
      }))
      .filter((group) => group.items.length > 0);
  }, [activeTopic, query]);

  const visibleItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const isFiltered = activeTopic !== 'all' || query.trim().length > 0;
  const allVisibleOpen = visibleItems.length > 0 && visibleItems.every((item) => openIds.includes(item.id));

  const countForCategory = (categoryId: FaqCategoryId) =>
    faqItems.filter((item) => item.category === categoryId).length;

  const toggleItem = (id: string) => {
    setOpenIds((current) => (current.includes(id) ? current.filter((openId) => openId !== id) : [...current, id]));
  };

  const toggleAllVisible = () => {
    const visibleIds = new Set(visibleItems.map((item) => item.id));
    if (allVisibleOpen) {
      setOpenIds((current) => current.filter((id) => !visibleIds.has(id)));
    } else {
      setOpenIds((current) => Array.from(new Set([...current, ...visibleIds])));
    }
  };

  const selectTopic = (topic: TopicFilter) => {
    setActiveTopic(topic);
    if (topic !== 'all') {
      const firstInTopic = faqItems.find((item) => item.category === topic);
      if (firstInTopic) setOpenIds((current) => (current.includes(firstInTopic.id) ? current : [...current, firstInTopic.id]));
    }
  };

  const resetFilters = () => {
    setActiveTopic('all');
    setQuery('');
  };

  return (
    <main id="main-content" className="inner-page faq-page">
      <section className="inner-hero">
        <div className="inner-hero-ornament" aria-hidden="true"><span>EVFC</span></div>
        <div className="page-container inner-hero-content">
          <div className="breadcrumbs"><a href="/">Home</a><ChevronRight size={12} /><span>FAQ</span></div>
          <p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> FREQUENTLY ASKED QUESTIONS</p>
          <h1>Clear answers, <em>honest context.</em></h1>
          <p className="inner-hero-description">Straightforward answers about EVFC — our mission, priorities, giving, volunteering and how to reach our team in Abuja.</p>
        </div>
        <div className="inner-hero-bottom"><span>HOPE · DIGNITY · A BETTER TOMORROW</span><span>EVFC / FAQ</span></div>
      </section>

      <section className="page-section faq-main-section" aria-labelledby="faq-explore-heading">
        <div className="page-container">
          <div className="faq-search-block">
            <div className="faq-search-intro">
              <p className="proposal-label proposal-label-green">EXPLORE THE FAQ</p>
              <h2 className="faq-section-heading" id="faq-explore-heading">How can we help <em>today?</em></h2>
            </div>
            <div className="faq-search-field">
              <Search size={20} aria-hidden="true" />
              <label htmlFor="faq-search-input" className="sr-only">Search frequently asked questions</label>
              <input
                id="faq-search-input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search volunteering, receipts, partners…"
                autoComplete="off"
              />
              {query && (
                <button type="button" className="faq-search-clear" onClick={() => setQuery('')} aria-label="Clear FAQ search">
                  <X size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="faq-layout">
            <aside className="faq-sidebar" aria-label="FAQ categories and contact shortcuts">
              <div className="faq-topic-card">
                <span className="faq-topic-card-label">Browse by topic</span>
                <div className="faq-topic-list" role="group" aria-label="Filter questions by topic">
                  <button
                    type="button"
                    className={`faq-topic-btn${activeTopic === 'all' ? ' is-active' : ''}`}
                    aria-pressed={activeTopic === 'all'}
                    onClick={() => selectTopic('all')}
                  >
                    <span className="faq-topic-btn-name">All questions</span>
                    <span className="faq-topic-count">{faqItems.length}</span>
                  </button>
                  {faqCategories.map((category) => {
                    const Icon = categoryIcons[category.id];
                    const selected = activeTopic === category.id;
                    return (
                      <button
                        type="button"
                        key={category.id}
                        className={`faq-topic-btn${selected ? ' is-active' : ''}`}
                        aria-pressed={selected}
                        onClick={() => selectTopic(category.id)}
                      >
                        <span className="faq-topic-btn-name"><Icon size={17} strokeWidth={1.8} aria-hidden="true" /> {category.label}</span>
                        <span className="faq-topic-count">{countForCategory(category.id)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="faq-sidebar-help">
                <span className="faq-help-kicker">DIRECT HELP</span>
                <h3>Prefer to ask us directly?</h3>
                <p>Our team can point you to the right information.</p>
                <ul>
                  <li><a href="mailto:ngo@elegantcharity.org"><Mail size={16} aria-hidden="true" /> ngo@elegantcharity.org</a></li>
                  <li><a href="tel:+2349048839038"><Phone size={16} aria-hidden="true" /> +234 904 883 9038</a></li>
                </ul>
              </div>
            </aside>

            <div className="faq-results">
              <div className="faq-results-bar">
                <p className="faq-results-count" aria-live="polite">
                  {visibleItems.length === 0
                    ? 'No matching answers'
                    : activeTopic !== 'all'
                      ? `${isFiltered && query.trim() ? `${visibleItems.length} of ${countForCategory(activeTopic)}` : `All ${visibleItems.length}`} answers in ${faqCategories.find((category) => category.id === activeTopic)?.label ?? 'this topic'}${query.trim() ? ` for “${query.trim()}”` : ''}`
                      : query.trim()
                        ? `${visibleItems.length} ${visibleItems.length === 1 ? 'answer' : 'answers'} for “${query.trim()}”`
                        : `All ${visibleItems.length} frequently asked questions`}
                </p>
                {visibleItems.length > 0 && (
                  <button type="button" className="faq-toggle-all" onClick={toggleAllVisible}>
                    {allVisibleOpen ? 'Close all' : 'Open all'}
                  </button>
                )}
              </div>

              {groups.map(({ category, items }) => (
                <section className="faq-group" key={category.id} aria-label={category.label}>
                  {!isFiltered && (
                    <div className="faq-group-head">
                      <h2>{category.label}</h2>
                      <p>{category.summary}</p>
                    </div>
                  )}
                  <div className="faq-list">
                    {items.map((item) => {
                      const isOpen = openIds.includes(item.id);
                      return (
                        <div className={`faq-item${isOpen ? ' is-open' : ''}`} key={item.id}>
                          <h3 className="faq-item-heading">
                            <button
                              type="button"
                              className="faq-question"
                              aria-expanded={isOpen}
                              aria-controls={`faq-panel-${item.id}`}
                              id={`faq-trigger-${item.id}`}
                              onClick={() => toggleItem(item.id)}
                            >
                              <span className="faq-question-text">{item.question}</span>
                              <span className="faq-question-icon" aria-hidden="true">
                                {isOpen ? <Minus size={18} /> : <Plus size={18} />}
                              </span>
                            </button>
                          </h3>
                          <div
                            id={`faq-panel-${item.id}`}
                            role="region"
                            aria-labelledby={`faq-trigger-${item.id}`}
                            className="faq-answer"
                            hidden={!isOpen}
                          >
                            <p>{item.answer}</p>
                            {item.links.length > 0 && (
                              <div className="faq-related-links">
                                <span className="faq-related-label">Related pages:</span>
                                {item.links.map((link) => (
                                  <a key={`${item.id}-${link.href}`} href={link.href}>
                                    {link.label} <ArrowUpRight size={14} aria-hidden="true" />
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

              {visibleItems.length === 0 && (
                <div className="faq-empty-state" role="status">
                  <span className="faq-empty-icon"><Search size={22} aria-hidden="true" /></span>
                  <h2>No answers matched “{query.trim()}”</h2>
                  <p>Try a broader word such as “giving”, “volunteer”, “partner” or “office”, or reset the filters to browse every topic.</p>
                  <div className="faq-empty-actions">
                    <button type="button" className="button button-dark" onClick={resetFilters}>Show all questions</button>
                    <a className="text-link faq-empty-link" href="/contact">Contact EVFC <ArrowRight size={15} aria-hidden="true" /></a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="faq-contact-section" aria-labelledby="faq-contact-heading">
        <div className="page-container faq-contact-inner">
          <div className="faq-contact-copy">
            <p className="eyebrow eyebrow-light"><span className="eyebrow-line" /> OFFICIAL CONTACT CHANNELS</p>
            <h2 id="faq-contact-heading">Didn’t find what you <em>were looking for?</em></h2>
            <p>Reach the Elegant Vision Foundation &amp; Charity team directly using our published phone number, email address or office location in Gwarinpa Estate, Abuja.</p>
          </div>
          <div className="faq-contact-cards">
            <div className="faq-contact-card">
              <span className="faq-contact-icon" aria-hidden="true"><Mail size={20} /></span>
              <span className="faq-contact-card-kicker">EMAIL US</span>
              <a className="faq-contact-value" href="mailto:ngo@elegantcharity.org">ngo@elegantcharity.org</a>
              <span className="faq-contact-note">Send your question or message in writing</span>
            </div>
            <div className="faq-contact-card">
              <span className="faq-contact-icon" aria-hidden="true"><Phone size={20} /></span>
              <span className="faq-contact-card-kicker">CALL US</span>
              <a className="faq-contact-value" href="tel:+2349048839038">+234 904 883 9038</a>
              <span className="faq-contact-note">Speak with our team by phone</span>
            </div>
            <div className="faq-contact-card">
              <span className="faq-contact-icon" aria-hidden="true"><MapPin size={20} /></span>
              <span className="faq-contact-card-kicker">VISIT OR MESSAGE US</span>
              <a className="faq-contact-value" href="/contact">View office &amp; map</a>
              <span className="faq-contact-note">Tai Solarin Ave, Gwarinpa Estate, Abuja</span>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

export default FaqPage;
