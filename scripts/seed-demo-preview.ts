import 'dotenv/config';
import { ContentStatus } from '@prisma/client';
import { disconnectPrisma, getPrisma } from '../server/db.js';
import { partnerPublicContent, showcasePublicContent, type PartnerContent } from '../server/partner-rules.js';
import { leadershipShowcasePublicContent, teamMemberPublicContent, type TeamMemberContent } from '../server/team-rules.js';

/**
 * DEMO PREVIEW DATA ONLY — never run this in production.
 *
 * Publishes clearly-labelled demo Partners, Team (leadership) profiles,
 * Events (one in each countdown status) and News posts so the homepage
 * showcases (including "News with purpose."), the /leadership directory
 * and the /events countdowns can be previewed locally.
 * Re-running is safe: demo records are upserted by slug/name, and the
 * temporary verification events from development are removed.
 */
if (process.env.NODE_ENV === 'production') {
  throw new Error('seed-demo-preview refuses to run in production. Demo content must never be published on the live site.');
}

const HOUR = 3600_000;
const now = Date.now();
const at = (offsetMs: number) => new Date(now + offsetMs);
const publishedAt = new Date();

const partnerShowcase = {
  eyebrow: 'PARTNERS IN PURPOSE',
  headline: 'Together, We Create a Greater Impact.',
  description: 'EVFC works alongside organizations, institutions, businesses, and individuals who share our commitment to transforming lives, empowering communities, and building a brighter future.',
  direction: 'LEFT',
  speedSeconds: 32,
  layout: 'CAROUSEL',
};

const logoUrl = (name: string, background: string, color: string) =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=${background}&color=${color}&size=256&bold=true`;

const demoPartners: PartnerContent[] = [
  { name: 'WINDELS GROUP & COMPANY', description: 'Partner organisation supporting EVFC’s charitable programmes and community work.', websiteUrl: null, logoUrl: '/images/windels-group-company-logo.png', sortOrder: 0, isEnabled: true, showOnHomepage: true },
  { name: 'Kano Health Alliance', description: 'Community health outreach and preventive care education.', websiteUrl: null, logoUrl: logoUrl('Kano Health Alliance', '123C2E', 'D6B56D'), sortOrder: 10, isEnabled: true, showOnHomepage: true },
  { name: 'Bright Futures Education Trust', description: 'Learning materials and scholarships for children.', websiteUrl: null, logoUrl: logoUrl('Bright Futures Education Trust', '1D5741', 'F8F5EE'), sortOrder: 20, isEnabled: true, showOnHomepage: true },
  { name: 'Safe Water Initiative Nigeria', description: 'Safe water, sanitation and hygiene promotion.', websiteUrl: null, logoUrl: logoUrl('Safe Water Initiative Nigeria', '2563EB', 'FFFFFF'), sortOrder: 30, isEnabled: true, showOnHomepage: true },
  { name: 'Women Empowerment Collective', description: 'Skills, savings groups and leadership for women and girls.', websiteUrl: null, logoUrl: logoUrl('Women Empowerment Collective', '93305A', 'F8F5EE'), sortOrder: 40, isEnabled: true, showOnHomepage: true },
  { name: 'Youth Skills Academy', description: 'Vocational training, mentorship and digital skills for young people.', websiteUrl: null, logoUrl: logoUrl('Youth Skills Academy', 'B45309', 'FFFFFF'), sortOrder: 50, isEnabled: true, showOnHomepage: true },
  { name: 'Community Relief Foundation', description: 'Dignified relief and social support for vulnerable households.', websiteUrl: null, logoUrl: logoUrl('Community Relief Foundation', '49614D', 'F8F5EE'), sortOrder: 60, isEnabled: true, showOnHomepage: true },
];

const demoCategories = [
  { slug: 'founders-executive', name: 'Founder & Executive Leadership', description: 'Founders and appointed executive leaders.', sortOrder: 0 },
  { slug: 'board-trustees', name: 'Board of Trustees / Directors', description: 'Governance and board appointments.', sortOrder: 10 },
  { slug: 'executive-management', name: 'Executive Management', description: 'Appointed executive and senior management.', sortOrder: 30 },
  { slug: 'department-heads', name: 'Department Heads', description: 'Leaders of approved departments.', sortOrder: 40 },
  { slug: 'programme-leadership', name: 'Programme Leadership', description: 'Appointed programme leaders.', sortOrder: 60 },
  { slug: 'volunteers', name: 'Volunteers', description: 'Verified volunteer roles and profiles.', sortOrder: 70 },
  { slug: 'team-members', name: 'Our Dedicated Team', description: 'Staff and other team members.', sortOrder: 80 },
];

const categoryMeta = (slug: string) => {
  const category = demoCategories.find((entry) => entry.slug === slug);
  if (!category) throw new Error(`Unknown demo category: ${slug}`);
  return category;
};

const portrait = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=640&q=80`;

type DemoMember = Omit<TeamMemberContent, 'category' | 'categoryName' | 'categoryOrder'> & { category: string };
const demoMembers: DemoMember[] = [
  {
    slug: 'bright-w-agho', fullName: 'Mr. Bright W Agho', title: 'Founder & CEO', category: 'founders-executive',
    department: 'Executive Office', summary: 'Founder and Chief Executive Officer of EVFC, leading the foundation’s vision, strategy and charitable work.',
    biography: 'Mr. Bright W Agho is the Founder and Chief Executive Officer of the Elegant Vision Foundation & Charity (EVFC). He provides strategic leadership for the foundation’s programmes and community outreach, working to advance dignity, hope and practical support for communities.',
    portraitUrl: '/images/bright-w-agho-founder-ceo.jpg',
    qualifications: '',
    experience: '',
    responsibilities: 'Provides strategic direction for EVFC, oversees executive leadership, and represents the foundation to partners and communities.',
    expertise: 'Executive leadership, organisational strategy and community-focused charitable programming.',
    achievements: '',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: true,
  },
  {
    slug: 'amina-bello', fullName: 'Dr. Amina Bello', title: 'Executive Director', category: 'founders-executive',
    department: 'Executive Office', summary: 'Leads EVFC’s strategy, partnerships and programmes with a focus on dignity and measurable community impact.',
    biography: 'Dr. Amina Bello is a fictional demo profile created to preview the EVFC leadership directory. In this demonstration she leads the foundation’s strategy and partnerships, working with trustees, staff and community partners so that every programme is planned responsibly and reported honestly.',
    portraitUrl: portrait('photo-1573496359142-b8d87734a5a2'),
    qualifications: 'Demo profile: postgraduate qualification in public policy and programme management.',
    experience: 'Demo profile: many years leading community development and charitable programmes in northern Nigeria.',
    responsibilities: 'Sets strategy with the board, oversees programmes and partnerships, and represents EVFC publicly.',
    expertise: 'Programme leadership, partnerships, governance and community development.',
    achievements: 'Demo profile: led the design of EVFC’s community health outreach model.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 1, isEnabled: true, featuredOnHomepage: true,
  },
  {
    slug: 'ibrahim-musa', fullName: 'Mr. Ibrahim Musa', title: 'Deputy Director, Programmes', category: 'executive-management',
    department: 'Programmes', summary: 'Coordinates EVFC’s programme portfolio, delivery timelines and partner reporting.',
    biography: 'Mr. Ibrahim Musa is a fictional demo profile created to preview this directory. In this demonstration he coordinates programme delivery across health, education and social support, making sure activities are properly planned, safely delivered and accurately reported.',
    portraitUrl: portrait('photo-1560250097-0b93528c311a'),
    qualifications: 'Demo profile: degree in project management with specialist training in monitoring and evaluation.',
    experience: 'Demo profile: extensive experience managing multi-site community programmes and donor reporting.',
    responsibilities: 'Oversees programme planning, delivery quality, budgets and partner reports.',
    expertise: 'Programme management, monitoring and evaluation, partner coordination.',
    achievements: 'Demo profile: introduced EVFC’s programme quality and safeguarding checklists.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: true,
  },
  {
    slug: 'funke-adeyemi', fullName: 'Mrs. Funke Adeyemi', title: 'Head of Finance & Administration', category: 'department-heads',
    department: 'Finance & Administration', summary: 'Safeguards EVFC’s finances, compliance and administrative systems.',
    biography: 'Mrs. Funke Adeyemi is a fictional demo profile created to preview this directory. In this demonstration she leads finance and administration, keeping budgets, records and compliance transparent so every donation is accounted for.',
    portraitUrl: portrait('photo-1580489944761-15a19d654956'),
    qualifications: 'Demo profile: professional accounting qualification and a degree in finance.',
    experience: 'Demo profile: long experience in charity finance, audits and administrative systems.',
    responsibilities: 'Financial reporting, budgeting, procurement oversight and administrative compliance.',
    expertise: 'Charity finance, budgeting, audit preparation and internal controls.',
    achievements: 'Demo profile: built EVFC’s transparent donation reporting framework.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: true,
  },
  {
    slug: 'chinedu-okafor', fullName: 'Mr. Chinedu Okafor', title: 'Volunteer Coordinator', category: 'volunteers',
    department: 'Volunteering', summary: 'Recruits, trains and supports the volunteers who make EVFC events and outreach possible.',
    biography: 'Mr. Chinedu Okafor is a fictional demo profile created to preview this directory. In this demonstration he coordinates volunteer recruitment and training, matches people to roles, and supports teams during events and community outreach.',
    portraitUrl: portrait('photo-1506794778202-cad84cf45f1d'),
    qualifications: 'Demo profile: degree in sociology with training in volunteer management.',
    experience: 'Demo profile: years of experience mobilising and supporting community volunteers.',
    responsibilities: 'Volunteer recruitment, induction, scheduling and welfare during activities.',
    expertise: 'Volunteer management, community mobilisation and event coordination.',
    achievements: 'Demo profile: grew a reliable volunteer pool supporting regular outreach days.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: true,
  },
  {
    slug: 'maryam-sani', fullName: 'Hajiya Maryam Sani', title: 'Board Chairperson', category: 'board-trustees',
    department: 'Board of Trustees', summary: 'Chairs the board and safeguards EVFC’s governance, mission and accountability.',
    biography: 'Hajiya Maryam Sani is a fictional demo profile created to preview this directory. In this demonstration she chairs the board of trustees, leading governance oversight and upholding EVFC’s commitment to integrity and faithful stewardship.',
    portraitUrl: portrait('photo-1438761681033-6461ffad8d80'),
    qualifications: 'Demo profile: postgraduate qualification in nonprofit governance.',
    experience: 'Demo profile: distinguished experience in education leadership and board governance.',
    responsibilities: 'Chairs board meetings, leads governance reviews and safeguards the foundation’s mission.',
    expertise: 'Governance, education leadership and public accountability.',
    achievements: 'Demo profile: chaired the board policy and safeguarding framework review.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: false,
  },
  {
    slug: 'tunde-balogun', fullName: 'Dr. Tunde Balogun', title: 'Health Programme Advisor', category: 'programme-leadership',
    department: 'Health', summary: 'Advises EVFC’s health outreach so activities are safe, evidence-informed and respectful.',
    biography: 'Dr. Tunde Balogun is a fictional demo profile created to preview this directory. In this demonstration he advises the health programme, helping EVFC design community health outreach that is clinically sound and delivered with qualified partners.',
    portraitUrl: portrait('photo-1472099645785-5658abf4ff4e'),
    qualifications: 'Demo profile: medical degree with a master’s in public health.',
    experience: 'Demo profile: extensive experience in community health and preventive care programmes.',
    responsibilities: 'Advises on health programme design, clinical partnerships and safety standards.',
    expertise: 'Public health, preventive care and community health education.',
    achievements: 'Demo profile: shaped EVFC’s health screening and referral guidance.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: false,
  },
  {
    slug: 'blessing-eze', fullName: 'Miss Blessing Eze', title: 'Community Engagement Officer', category: 'team-members',
    department: 'Community Engagement', summary: 'Builds relationships with communities, listens first, and keeps participation inclusive.',
    biography: 'Miss Blessing Eze is a fictional demo profile created to preview this directory. In this demonstration she leads community engagement, visiting neighbourhoods to listen, invite feedback and make sure EVFC activities welcome everyone.',
    portraitUrl: portrait('photo-1544005313-94ddf0286df2'),
    qualifications: 'Demo profile: degree in mass communication and community development.',
    experience: 'Demo profile: experienced in grassroots mobilisation and participatory community work.',
    responsibilities: 'Community visits, feedback collection and inclusive event participation.',
    expertise: 'Community engagement, communications and participatory planning.',
    achievements: 'Demo profile: set up EVFC’s community feedback listening sessions.',
    linkedinUrl: null, publicEmail: null, socialLinks: [], sortOrder: 0, isEnabled: true, featuredOnHomepage: false,
  },
];

const leadershipShowcase = {
  eyebrow: 'MEET THE PEOPLE BEHIND THE VISION',
  headline: 'Leadership Driven by Purpose. People United by Impact.',
  description: 'Behind every meaningful change is a team of passionate individuals committed to making a difference. Meet the leadership and dedicated people driving the mission of Elegant Vision Foundation & Charity.',
  direction: 'LEFT',
  speedSeconds: 32,
};

// Demo links must actually work when clicked: registrations route to the
// site's own contact page, and online joins open a real Jitsi meeting room for that event (no account needed;
// the generic meet.google.com homepage only shows a sign-in/marketing page).
const demoEvents = [
  {
    slug: 'community-health-outreach-day', title: 'Community Health Outreach Day',
    summary: 'Free health screening, wellness education and practical guidance for families in Kano.',
    description: 'Join EVFC clinicians and volunteers for a day of free checks and practical health guidance. All ages are welcome — please arrive early to register at the welcome desk.',
    location: 'EVFC Community Hall', address: '12 Independence Road, Kano',
    startsAt: at(2 * 24 * HOUR + 3 * HOUR), endsAt: at(2 * 24 * HOUR + 6 * HOUR), timezone: 'Africa/Lagos',
    meetingUrl: null, registrationUrl: '/contact',
    imageUrl: 'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80',
    featuredOnHomepage: true,
  },
  {
    slug: 'family-support-home-visits', title: 'Family Support Home Visits',
    summary: 'Trained volunteers visit registered families to offer companionship and practical support.',
    description: 'Our family support volunteers make scheduled home visits to registered families, offering companionship, practical help and a listening ear. New volunteers are welcome — training is provided before your first visit.',
    location: 'Kano (home visits)', address: 'Visit addresses are shared with registered families after confirmation',
    startsAt: at(6 * 24 * HOUR + 2 * HOUR), endsAt: at(6 * 24 * HOUR + 5 * HOUR), timezone: 'Africa/Lagos',
    meetingUrl: null, registrationUrl: '/contact',
    imageUrl: 'https://images.unsplash.com/photo-1593113598332-cd288d649433?auto=format&fit=crop&w=1200&q=80',
    featuredOnHomepage: false,
  },
  {
    slug: 'youth-mentorship-circle', title: 'Youth Mentorship Circle',
    summary: 'An online mentoring session for young people, starting soon.',
    description: 'A supportive online session on goal-setting, study habits and building confidence. The meeting link opens shortly before we begin.',
    location: 'Online', address: null,
    startsAt: at(5 * HOUR), endsAt: at(7 * HOUR), timezone: 'Africa/Lagos',
    meetingUrl: 'https://meet.jit.si/EVFCYouthMentorshipCircle', registrationUrl: null,
    imageUrl: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80',
    featuredOnHomepage: false,
  },
  {
    slug: 'volunteer-briefing-live', title: 'Volunteer Briefing Session',
    summary: 'A live online briefing for EVFC volunteers — happening now.',
    description: 'Volunteer coordination briefing for upcoming outreach activities. Please join a few minutes early and keep your microphone muted until the questions segment.',
    location: 'Online', address: null,
    startsAt: at(-1 * HOUR), endsAt: at(2 * HOUR), timezone: 'Africa/Lagos',
    meetingUrl: 'https://meet.jit.si/EVFCVolunteerBriefing', registrationUrl: null,
    imageUrl: 'https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=1200&q=80',
    featuredOnHomepage: false,
  },
  {
    slug: 'community-clean-up-volunteer-day', title: 'Community Clean-Up Volunteer Day',
    summary: 'Volunteers came together to keep our neighbourhood clean and welcoming.',
    description: 'Thank you to every volunteer who joined the community clean-up day. Photos and impact figures will be shared in our news section once verified.',
    location: 'Kano Community Grounds', address: 'Independence Road, Kano',
    startsAt: at(-2 * 24 * HOUR), endsAt: at(-2 * 24 * HOUR + 3 * HOUR), timezone: 'Africa/Lagos',
    meetingUrl: null, registrationUrl: null,
    imageUrl: '/media/evfc-volunteers-outreach.jpg',
    featuredOnHomepage: false,
  },
];

// Demo news posts for the homepage "News with purpose." section and /news.
const demoPosts = [
  {
    slug: 'evfc-volunteers-community-clean-up-kano', title: 'EVFC volunteers lead community clean-up drive in Kano',
    excerpt: 'Volunteers joined residents for a community clean-up day, clearing shared spaces and encouraging pride in our neighbourhoods.',
    body: 'EVFC volunteers joined residents of the community for a clean-up drive, clearing shared spaces and talking with neighbours about keeping the area clean and welcoming.\n\nThank you to every volunteer who gave their time. Verified details and photos from the activity will be shared here once confirmed.',
    imageUrl: '/media/evfc-volunteers-outreach.jpg', imageAlt: 'EVFC volunteers during a community outreach activity',
    videoUrl: null, sortOrder: 0, showOnHomepage: true, categoryName: 'Community Outreach',
    metaTitle: null, metaDescription: null, publishedAt: at(-2 * 24 * HOUR),
  },
  {
    slug: 'youth-mentorship-circle-new-sessions', title: 'Youth Mentorship Circle opens new sessions for young people',
    excerpt: 'Our Youth Mentorship Circle has opened new sessions, pairing young people with mentors for guidance, confidence and practical skills.',
    body: 'The EVFC Youth Mentorship Circle has opened new sessions for young people, pairing participants with mentors for guidance, confidence-building and practical life skills.\n\nSessions are friendly and supportive, and young people are encouraged to bring their questions, ideas and goals.',
    imageUrl: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80', imageAlt: 'Young people together at a mentorship session',
    videoUrl: null, sortOrder: 10, showOnHomepage: true, categoryName: 'Youth Development',
    metaTitle: null, metaDescription: null, publishedAt: at(-5 * 24 * HOUR),
  },
  {
    slug: 'family-support-home-visits-kano', title: 'Family support home visits reach more households',
    excerpt: 'Through regular home visits, our family support team listens to households and connects them with practical help and encouragement.',
    body: 'Our family support team has continued regular home visits in Kano, listening to households, understanding their needs and connecting families with practical help and encouragement.\n\nWe are grateful to the families who welcome us into their homes, and to the volunteers whose kindness makes these visits possible.',
    imageUrl: 'https://images.unsplash.com/photo-1593113598332-cd288d649433?auto=format&fit=crop&w=1200&q=80', imageAlt: 'Volunteers offering support to a family',
    videoUrl: null, sortOrder: 20, showOnHomepage: true, categoryName: 'Social Support',
    metaTitle: null, metaDescription: null, publishedAt: at(-9 * 24 * HOUR),
  },
];

async function main() {
  const db = getPrisma();
  if (!db) throw new Error('DATABASE_URL is required to seed demo preview content.');

  // Partners: published showcase + published partner records with snapshots.
  await db.cmsPartnerShowcase.upsert({
    where: { id: 'homepage' },
    create: { id: 'homepage', ...partnerShowcase, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: showcasePublicContent(partnerShowcase) },
    update: { ...partnerShowcase, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: showcasePublicContent(partnerShowcase) },
  });
  await db.cmsPartner.deleteMany({ where: { name: { in: demoPartners.map((partner) => partner.name) } } });
  for (const partner of demoPartners) {
    await db.cmsPartner.create({
      data: { ...partner, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: partnerPublicContent(partner) },
    });
  }

  // Leadership & team: categories, published showcase, published profiles.
  for (const category of demoCategories) {
    await db.cmsLeadershipCategory.upsert({
      where: { slug: category.slug },
      create: category,
      update: { name: category.name, description: category.description, sortOrder: category.sortOrder },
    });
  }
  await db.cmsLeadershipShowcase.upsert({
    where: { id: 'homepage' },
    create: { id: 'homepage', ...leadershipShowcase, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: leadershipShowcasePublicContent(leadershipShowcase) },
    update: { ...leadershipShowcase, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: leadershipShowcasePublicContent(leadershipShowcase) },
  });
  for (const member of demoMembers) {
    const category = categoryMeta(member.category);
    const content: TeamMemberContent = teamMemberPublicContent({
      ...member,
      category: category.slug,
      categoryName: category.name,
      categoryOrder: category.sortOrder,
    });
    await db.cmsTeamMember.upsert({
      where: { slug: content.slug },
      create: { ...content, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: content },
      update: { ...content, status: ContentStatus.PUBLISHED, publishedAt, publishedSnapshot: content },
    });
  }

  // Events: refresh the four demo events; drop older temporary verification rows.
  await db.event.deleteMany({ where: { slug: { startsWith: 'tmp-countdown-check-' } } });
  for (const event of demoEvents) {
    await db.event.upsert({
      where: { slug: event.slug },
      create: { ...event, status: ContentStatus.PUBLISHED, publishedAt },
      update: { ...event, status: ContentStatus.PUBLISHED, publishedAt },
    });
  }

  // News posts: published demo articles for the homepage "News with purpose." section.
  for (const post of demoPosts) {
    const { publishedAt: postPublishedAt, categoryName, ...content } = post;
    const snapshot = { ...content, categoryName };
    await db.cmsPost.upsert({
      where: { slug: post.slug },
      create: { ...content, status: ContentStatus.PUBLISHED, publishedSlug: post.slug, publishedAt: postPublishedAt, publishedSnapshot: snapshot },
      update: { ...content, status: ContentStatus.PUBLISHED, publishedSlug: post.slug, publishedAt: postPublishedAt, publishedSnapshot: snapshot },
    });
  }

  console.log(`Demo preview seeded: ${demoPartners.length} partners, ${demoMembers.length} team profiles, ${demoEvents.length} events, ${demoPosts.length} news posts.`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await disconnectPrisma(); });
