import { faqItems } from './faqData';

const SITE_NAME = 'Elegant Vision Foundation & Charity';
const DEFAULT_DESCRIPTION = 'Elegant Vision Foundation & Charity (EVFC) works to advance dignity, wellbeing and meaningful opportunity for children, families and communities, with a Nigeria-focused commitment.';

const privateOrTransientPaths = new Set([
  '/admin', '/donor', '/newsletter/confirm', '/newsletter/unsubscribe',
  '/donation/thank-you', '/donation/cancelled',
]);

function upsertMeta(selector: string, attributes: Record<string, string>, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement('meta');
    Object.entries(attributes).forEach(([key, value]) => element!.setAttribute(key, value));
    document.head.append(element);
  }
  element.content = content;
}

function upsertLink(rel: string, href: string) {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.append(link);
  }
  link.href = href;
}

/** Route-aware technical SEO and entity signals for the client-rendered site. */
export function applyPageSeo({ title, description, pathname, image }: { title: string; description: string; pathname: string; image?: string }) {
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  const canonical = new URL(cleanPath, window.location.origin).href;
  const noindex = privateOrTransientPaths.has(cleanPath) || title === 'Page not found — EVFC';
  document.title = title;
  upsertMeta('meta[name="description"]', { name: 'description' }, description || DEFAULT_DESCRIPTION);
  upsertMeta('meta[name="robots"]', { name: 'robots' }, noindex ? 'noindex, nofollow, noarchive' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  upsertMeta('meta[property="og:type"]', { property: 'og:type' }, 'website');
  upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, SITE_NAME);
  upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonical);
  upsertMeta('meta[property="og:title"]', { property: 'og:title' }, title);
  upsertMeta('meta[property="og:description"]', { property: 'og:description' }, description || DEFAULT_DESCRIPTION);
  upsertMeta('meta[property="og:image"]', { property: 'og:image' }, new URL(image || '/media/evfc-volunteers-outreach.jpg', window.location.origin).href);
  upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image');
  upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, new URL(image || '/media/evfc-volunteers-outreach.jpg', window.location.origin).href);
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, title);
  upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, description || DEFAULT_DESCRIPTION);
  upsertLink('canonical', canonical);

  let structuredData = document.getElementById('evfc-structured-data');
  if (!structuredData) {
    structuredData = document.createElement('script');
    structuredData.id = 'evfc-structured-data';
    structuredData.setAttribute('type', 'application/ld+json');
    document.head.append(structuredData);
  }
  const organizationId = `${window.location.origin}/#organization`;
  const graph: Record<string, unknown>[] = [
      {
        '@type': 'NGO',
        '@id': organizationId,
        name: SITE_NAME,
        alternateName: 'EVFC',
        url: `${window.location.origin}/`,
        description: DEFAULT_DESCRIPTION,
        address: {
          '@type': 'PostalAddress',
          streetAddress: '4C46+V7X, Tai Solarin Ave, Gwarinpa Estate',
          addressLocality: 'Abuja',
          postalCode: '900108',
          addressRegion: 'Federal Capital Territory',
          addressCountry: 'NG',
        },
        areaServed: { '@type': 'Country', name: 'Nigeria' },
      },
      {
        '@type': 'WebSite',
        '@id': `${window.location.origin}/#website`,
        name: SITE_NAME,
        url: `${window.location.origin}/`,
        inLanguage: 'en',
        publisher: { '@id': organizationId },
      },
      {
        '@type': 'WebPage',
        name: title,
        description: description || DEFAULT_DESCRIPTION,
        url: canonical,
        isPartOf: { '@id': `${window.location.origin}/#website` },
        about: { '@id': organizationId },
        inLanguage: 'en',
      },
  ];
  if (cleanPath.startsWith('/voices-for-humanity/')) {
    graph.push({
      '@type': 'Article',
      headline: title,
      description: description || DEFAULT_DESCRIPTION,
      image: new URL(image || '/media/evfc-volunteers-outreach.jpg', window.location.origin).href,
      mainEntityOfPage: canonical,
      publisher: { '@id': organizationId },
      inLanguage: 'en',
    });
  }
  // Only publish FAQPage markup for the maintained /faq page, matching the visible FAQ entries.
  if (cleanPath === '/faq') {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${canonical}#faq`,
      name: title,
      url: canonical,
      isPartOf: { '@id': `${window.location.origin}/#website` },
      about: { '@id': organizationId },
      inLanguage: 'en',
      mainEntity: faqItems.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    });
  }
  const schema = { '@context': 'https://schema.org', '@graph': graph };
  structuredData.textContent = JSON.stringify(schema);
}
