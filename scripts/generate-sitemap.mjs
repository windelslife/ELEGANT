import { mkdir, writeFile } from 'node:fs/promises';

const raw = process.env.SITE_URL || process.env.VITE_SITE_URL;
if (!raw) {
  console.warn('SITE_URL is not set; skipping sitemap generation. Set SITE_URL to the public HTTPS origin before building for deployment.');
  process.exit(0);
}

let origin;
try {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('SITE_URL must use HTTPS outside local development');
  origin = parsed.origin;
} catch (error) {
  console.error(`Invalid SITE_URL: ${error.message}`);
  process.exit(1);
}

const routes = [
  '/', '/about', '/mission', '/what-we-do', '/donate', '/impact', '/standing-for-justice',
  '/projects', '/campaigns', '/stories', '/a-call-for-courage', '/volunteer', '/partners',
  '/leadership', '/fundraise', '/events', '/news', '/voices-for-humanity', '/voices-for-humanity/a-voice-for-the-voiceless',
  '/voices-for-humanity/dignity-is-every-humans-right', '/voices-for-humanity/when-humanity-rises', '/voices-for-humanity/the-right-to-dream',
  '/voices-for-humanity/hope-has-no-borders', '/voices-for-humanity/a-light-in-the-darkness', '/voices-for-humanity/the-power-of-compassion',
  '/voices-for-humanity/her-voice-her-future', '/voices-for-humanity/rebuilding-lives-restoring-hope', '/voices-for-humanity/one-humanity-one-heart',
  '/voices-for-humanity/breaking-the-chains-of-poverty', '/voices-for-humanity/no-child-left-behind', '/gallery', '/faq', '/reviews', '/contact', '/privacy',
  '/safeguarding', '/donation-policy',
];
const urls = routes.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
await mkdir('dist', { recursive: true });
await writeFile('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
await writeFile('dist/robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /donor\nDisallow: /newsletter/confirm\nDisallow: /newsletter/unsubscribe\nDisallow: /donation/thank-you\nDisallow: /donation/cancelled\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
console.log(`Generated sitemap.xml for ${origin}`);
