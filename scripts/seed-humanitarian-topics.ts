import 'dotenv/config';
import { ContentStatus } from '@prisma/client';
import { disconnectPrisma, getPrisma } from '../server/db.js';

const topics = [
  {
    slug: 'a-voice-for-the-voiceless', title: 'A Voice for the Voiceless',
    excerpt: 'Stand beside people whose voices are unheard and help make dignity, safety and opportunity visible.',
    mission: 'To stand beside those whose voices are unheard, defend their dignity, and champion a world where every individual has the opportunity to be seen, heard, and valued.',
    body: 'A voice for the voiceless begins with listening. People facing exclusion, poverty, disability, displacement or discrimination are too often spoken about without being heard. Their experiences, priorities and choices must shape the decisions that affect their lives.\n\nEVFC believes advocacy should protect dignity rather than take agency away. We aim to create space for people to express their concerns, connect with appropriate support and participate in conversations about their communities.\n\nOur objectives are to encourage respectful listening, promote equal access to opportunity, challenge stigma and support community-led solutions. We will share programmes and outcomes only when they are confirmed and approved for publication.',
    imageUrl: '/media/evfc-volunteers-outreach.jpg', imageAlt: 'Illustrative EVFC community outreach photograph showing volunteers and community members',
  },
  {
    slug: 'dignity-is-every-humans-right', title: 'Dignity Is Every Human’s Right',
    excerpt: 'A commitment to respect, equality and the fundamental worth of every person.',
    mission: 'Every human being deserves respect, dignity, and the opportunity to live a meaningful life, regardless of background, circumstances, or status.',
    body: 'Dignity is not something a person has to earn. It belongs to every human being, regardless of income, identity, age, ability, background or circumstance. Respectful services and fair institutions recognise people as individuals with rights, agency and potential.\n\nEVFC’s work is guided by the belief that compassion and fairness must be reflected in how people are treated. We seek to listen without judgement, communicate clearly and support opportunities that help people participate in decisions about their futures.\n\nOur objectives include encouraging equal treatment, promoting accessible and respectful support, and strengthening awareness of human rights. These are commitments and aspirations, not claims of legal representation or guaranteed outcomes.',
    imageUrl: '/images/justice-abuja-high-court.jpg', imageAlt: 'Federal High Court Complex in Abuja, Nigeria, an illustrative image for fairness and dignity',
  },
  {
    slug: 'when-humanity-rises', title: 'When Humanity Rises',
    excerpt: 'Collective care can turn shared concern into thoughtful, practical action.',
    mission: 'When compassion becomes action, communities rise, lives are transformed, and hope becomes a powerful force for change.',
    body: 'Humanitarian action is strongest when people work together with humility and purpose. Neighbours, community organisations, volunteers and institutions each bring knowledge and capacity that can help address shared challenges.\n\nEVFC believes lasting progress depends on listening to local priorities, respecting people’s choices and building partnerships around practical needs. Collective action should strengthen community leadership, not replace it.\n\nWe aim to encourage collaboration, widen access to support and share verified information about opportunities to take part. Any programme details or results will be published only after they are confirmed.',
    imageUrl: '/media/evfc-volunteers-outreach.jpg', imageAlt: 'Illustrative photograph of EVFC volunteers working with community members',
  },
  {
    slug: 'the-right-to-dream', title: 'The Right to Dream',
    excerpt: 'Every child and young person deserves room to learn, grow and imagine a future.',
    mission: 'Every child and young person deserves the opportunity to dream, learn, grow, and build a future filled with possibilities.',
    body: 'A young person’s hopes should not be limited by barriers to education, safety, health or opportunity. Children and youth deserve environments where they can learn, ask questions, develop skills and take part in shaping their futures.\n\nEVFC’s Nigeria-focused priorities include education and child development, alongside the wellbeing of families and communities. We believe young people should be heard in decisions that affect them and supported in ways that respect their rights and potential.\n\nOur objectives are to champion access to learning, encourage safe and supportive environments and promote opportunities for young people to develop. No unverified programme or achievement is implied by this statement.',
    imageUrl: '/media/priority-education.jpg', imageAlt: 'Illustrative image representing education and opportunity for young people',
  },
  {
    slug: 'hope-has-no-borders', title: 'Hope Has No Borders',
    excerpt: 'Human solidarity connects us across geography, culture and circumstance.',
    mission: 'Humanity knows no borders. Compassion, assistance, and hope should reach people wherever they are in need.',
    body: 'People may live in different places, speak different languages and follow different traditions, yet share the need for safety, belonging and a chance to build a meaningful life. Solidarity begins when we recognise that shared humanity.\n\nEVFC is based in Nigeria and believes that compassion can connect people across borders. International solidarity must be respectful, locally informed and responsive to the priorities of the people and communities concerned.\n\nOur objectives are to encourage cooperation, share learning responsibly and support inclusive approaches to humanitarian action. This page describes our values; it does not claim an international operating network or active programmes outside confirmed EVFC work.',
    imageUrl: '/media/world-map-dots.svg', imageAlt: 'Illustrative dotted world map representing connection across borders',
  },
  {
    slug: 'a-light-in-the-darkness', title: 'A Light in the Darkness',
    excerpt: 'In difficult moments, compassionate support can help people feel seen and less alone.',
    mission: 'Even in the most difficult moments, a helping hand and a compassionate heart can restore hope and remind people that they are not alone.',
    body: 'Hardship can leave people feeling isolated and uncertain about what comes next. A respectful conversation, practical assistance or a connection to appropriate services can help restore a sense of possibility.\n\nEVFC believes support should meet people with compassion while respecting their agency, privacy and circumstances. Helping well means listening first and being honest about what assistance is available.\n\nOur objectives include promoting awareness of community support, encouraging compassionate responses and helping people find appropriate information. We do not promise emergency response or specialist services through this editorial page.',
    imageUrl: '/media/priority-health.jpg', imageAlt: 'Illustrative image representing care and wellbeing',
  },
  {
    slug: 'the-power-of-compassion', title: 'The Power of Compassion',
    excerpt: 'Compassion moves beyond feeling: it listens, responds and follows through with care.',
    mission: 'Compassion is more than a feeling. It is the decision to care, the courage to act, and the commitment to make another person’s life better.',
    body: 'Compassion asks us to notice what another person may be experiencing and respond with respect. It is expressed through small acts of kindness as well as through the choices, services and systems that shape people’s lives.\n\nAt EVFC, compassion belongs alongside accountability. Listening carefully, protecting privacy and communicating honestly are part of treating people with dignity.\n\nOur objectives are to foster empathy, encourage practical service and support approaches that uphold people’s choices. We aim to report responsibly and will not use personal stories without appropriate consent.',
    imageUrl: '/media/evfc-volunteers-outreach.jpg', imageAlt: 'Illustrative community outreach image representing compassionate service',
  },
  {
    slug: 'her-voice-her-future', title: 'Her Voice, Her Future',
    excerpt: 'Women and girls deserve equal opportunities to lead, participate and shape their futures.',
    mission: 'Empowering women and girls to have their voices heard, their rights respected, and their opportunities expanded.',
    body: 'Women and girls should be able to participate fully in decisions that affect their lives and communities. Their leadership, knowledge and aspirations are essential to inclusive and sustainable progress.\n\nEVFC identifies women and youth empowerment as a strategic priority. We believe efforts in this area should be shaped with women and girls, respect their safety and agency, and respond to the barriers they identify.\n\nOur objectives are to champion equal opportunity, encourage leadership and participation, and support access to learning and resources. Specific programmes and results will be published only when verified.',
    imageUrl: '/media/priority-women-youth.jpg', imageAlt: 'Illustrative image representing women’s and youth empowerment',
  },
  {
    slug: 'rebuilding-lives-restoring-hope', title: 'Rebuilding Lives, Restoring Hope',
    excerpt: 'Recovery is strongest when people and communities lead the work of rebuilding.',
    mission: 'Supporting individuals and communities through hardship, helping rebuild lives, restore dignity, and create stronger futures.',
    body: 'Recovery after hardship is not a single moment. It can involve safety, relationships, access to essential services, livelihoods and the confidence to plan again. People closest to the challenge should help define what meaningful recovery looks like.\n\nEVFC believes support should be practical, respectful and connected to community priorities. Sustainable progress depends on partnership, clear accountability and attention to the strengths people already bring.\n\nOur objectives are to encourage community resilience, connect people with appropriate support and promote long-term opportunity. This editorial statement does not claim a particular recovery programme or outcome.',
    imageUrl: '/media/priority-social-support.jpg', imageAlt: 'Illustrative image representing community support and recovery',
  },
  {
    slug: 'one-humanity-one-heart', title: 'One Humanity, One Heart',
    excerpt: 'Our differences need not divide us; shared dignity can bring people together.',
    mission: 'Despite our differences, we share one humanity. Together, we can build a more compassionate, peaceful, and inclusive world.',
    body: 'Unity does not require uniformity. People can honour distinct cultures, identities and beliefs while standing together for dignity, fairness and peace. Respectful connection makes room for difference rather than erasing it.\n\nEVFC believes communities grow stronger when people listen across boundaries and work together on shared concerns. Inclusion means ensuring that people who are often overlooked can participate and be heard.\n\nOur objectives are to promote mutual respect, encourage peaceful cooperation and support inclusive community action. We do not claim that divisions are simple to resolve; meaningful solidarity takes patience and commitment.',
    imageUrl: '/images/courage-nigeria-community.jpg', imageAlt: 'Children in a Nigerian community sharing a joyful moment, an illustrative image of connection',
  },
  {
    slug: 'breaking-the-chains-of-poverty', title: 'Breaking the Chains of Poverty',
    excerpt: 'Opportunity, support and fair access can help people pursue futures beyond hardship.',
    mission: 'Working toward a future where poverty does not define a person’s opportunities, dignity, or potential.',
    body: 'Poverty is shaped by many connected barriers, including unequal access to education, health, safe work and social support. No person should be reduced to their financial circumstances or denied the chance to contribute and thrive.\n\nEVFC’s priorities bring together education, health, social support and the empowerment of women and young people. We believe responses should be designed with communities and should strengthen people’s agency rather than make promises on their behalf.\n\nOur objectives are to promote opportunity, encourage practical and responsible support, and draw attention to barriers that communities identify. We do not publish unverified poverty figures or claim outcomes that have not been confirmed.',
    imageUrl: '/media/priority-social-support.jpg', imageAlt: 'Illustrative image representing social support and opportunity',
  },
  {
    slug: 'no-child-left-behind', title: 'No Child Left Behind',
    excerpt: 'Every child deserves protection, care, learning and the chance to thrive.',
    mission: 'Every child deserves protection, care, education, and the opportunity to thrive. No child should be forgotten.',
    body: 'Children deserve to grow up safe, supported and able to learn. Protecting children means listening to them in age-appropriate ways, respecting their rights and making their wellbeing a priority in every decision.\n\nEVFC is committed to dignity and opportunity for children, families and communities in Nigeria. We believe education, care and protection work best when families and communities can access appropriate support.\n\nOur objectives are to champion child wellbeing, promote access to learning and encourage inclusive opportunities. This page makes no claim of a specific child-protection service; urgent concerns should be directed to appropriate local authorities and qualified support organisations.',
    imageUrl: '/media/priority-education.jpg', imageAlt: 'Illustrative image representing education and opportunity for children',
  },
];

async function main() {
  const database = getPrisma();
  if (!database) throw new Error('DATABASE_URL is required to seed the humanitarian topics.');
  const category = await database.postCategory.upsert({ where: { slug: 'our-voices-for-humanity' }, create: { slug: 'our-voices-for-humanity', name: 'Our Voices for Humanity' }, update: { name: 'Our Voices for Humanity' } });
  let createdCount = 0;
  const now = Date.now();
  for (const [index, topic] of topics.entries()) {
    const existing = await database.cmsPost.findUnique({ where: { slug: topic.slug }, select: { id: true } });
    if (existing) continue; // Never overwrite an editor’s work when rerun.
    const publishedAt = new Date(now - index * 1000);
    const metaTitle = `${topic.title} — Our Voices for Humanity | EVFC`;
    const metaDescription = topic.excerpt;
    const body = `${topic.mission}\n\n${topic.body}`;
    const { mission: _mission, ...fields } = topic;
    const post = await database.cmsPost.create({ data: {
      ...fields, body, videoUrl: null, sortOrder: index * 10, showOnHomepage: index < 4, categoryId: category.id, status: ContentStatus.PUBLISHED, publishedAt, publishedSlug: topic.slug, metaTitle, metaDescription,
    } });
    const snapshot = {
      slug: post.slug, title: post.title, excerpt: post.excerpt, body: post.body,
      imageUrl: post.imageUrl, imageAlt: post.imageAlt, videoUrl: post.videoUrl, sortOrder: post.sortOrder, showOnHomepage: post.showOnHomepage, categoryId: post.categoryId,
      categoryName: category.name, metaTitle: post.metaTitle, metaDescription: post.metaDescription,
    };
    await database.cmsPost.update({ where: { id: post.id }, data: { publishedSnapshot: snapshot } });
    await database.contentRevision.create({ data: { entityType: 'POST', entityId: post.id, version: 1, snapshot: { ...snapshot, status: 'PUBLISHED', scheduledAt: null, wasPublished: true } } });
    await database.auditLog.create({ data: { action: 'website.post.seeded_humanitarian_topic', entityType: 'CmsPost', entityId: post.id, requestId: `voices-seed-${topic.slug}`, details: { slug: topic.slug, category: category.name } } });
    createdCount += 1;
  }
  console.log(`Our Voices for Humanity seed complete: ${createdCount} new topics published; existing CMS edits were preserved.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => void disconnectPrisma());
