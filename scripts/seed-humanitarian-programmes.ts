import 'dotenv/config';
import { ContentStatus } from '@prisma/client';
import { disconnectPrisma, getPrisma } from '../server/db.js';

/** Creates editable CMS drafts for the eight public programme routes. Never publishes or overwrites editorial work. */
const programmes = [
  { slug: 'education', title: 'Education for Every Child', intro: 'A commitment to expand access to learning and opportunity for children and young people facing barriers.', purpose: 'Educational assistance, school supplies, scholarships, learning materials, educational infrastructure and digital learning opportunities.', beneficiaries: 'Children and young people who experience barriers to education; eligibility and geographic scope will be defined for each approved project.', activities: 'Potential activities include learning resources, education support and digital learning. Specific activities will be confirmed before recruitment or delivery.', image: '/media/priority-education.jpg' },
  { slug: 'food-for-humanity', title: 'Food for Humanity', intro: 'A commitment to dignified food assistance and community nutrition.', purpose: 'Food distribution, hunger relief, emergency food assistance, support for vulnerable households and community nutrition initiatives.', beneficiaries: 'Households facing food insecurity, identified through a responsible and transparent process for each approved project.', activities: 'Potential activities include food assistance and nutrition initiatives. No current distribution or location is claimed here.', image: '/media/priority-social-support.jpg' },
  { slug: 'health', title: 'Healthcare and Human Wellbeing', intro: 'A commitment to community wellbeing, health education and appropriate access to care.', purpose: 'Community health outreach, medical assistance, health education, essential healthcare access and preventive health initiatives.', beneficiaries: 'Communities and people facing barriers to appropriate healthcare; any clinical service would require qualified providers and confirmed referral arrangements.', activities: 'Potential activities include health education and outreach. No medical service is represented as currently available.', image: '/media/priority-health.jpg' },
  { slug: 'women-youth-empowerment', title: 'Women and Girls Empowerment', intro: 'A commitment to equal opportunity, participation and leadership for women and girls.', purpose: 'Economic empowerment, skills development, girls’ education, leadership opportunities, entrepreneurship and gender equality.', beneficiaries: 'Women and girls whose priorities and safety inform the design of each approved activity.', activities: 'Potential activities include skills development and leadership opportunities. Specific programmes and eligibility will be published when approved.', image: '/media/priority-women-youth.jpg' },
  { slug: 'youth-empowerment', title: 'Youth Empowerment and Opportunity', intro: 'A commitment to help young people develop skills, agency and pathways to opportunity.', purpose: 'Vocational training, entrepreneurship, mentorship, digital skills, employment readiness and youth leadership.', beneficiaries: 'Young people, with age range, access criteria and location to be specified by each approved project.', activities: 'Potential activities include training, mentorship and digital skills. No active training cohort is claimed.', image: '/media/priority-women-youth.jpg' },
  { slug: 'emergency-relief', title: 'Emergency Relief and Humanitarian Response', intro: 'A commitment to thoughtful, accountable support for people affected by crisis.', purpose: 'Disaster relief, emergency assistance, displacement support, crisis response, essential supplies and community recovery.', beneficiaries: 'People affected by crises, subject to confirmed operational capacity, safeguarding and appropriate coordination.', activities: 'Any response will be announced only when capacity, locations, partners and safe delivery arrangements are confirmed. This page is not an emergency service.', image: '/media/priority-social-support.jpg' },
  { slug: 'clean-water-community-development', title: 'Clean Water and Community Development', intro: 'A commitment to community wellbeing through safe water, sanitation and sustainable development.', purpose: 'Safe drinking water, water infrastructure, sanitation, community development and environmental sustainability.', beneficiaries: 'Communities with identified needs, through consultation and technical assessment for each approved project.', activities: 'Potential activities include water and sanitation initiatives. No infrastructure or operational location is claimed here.', image: '/media/priority-education.jpg' },
  { slug: 'social-support', title: 'Dignity and Care for Vulnerable People', intro: 'A commitment to inclusion, protection and practical support that respects every person’s dignity.', purpose: 'Support for older people, persons with disabilities and marginalized communities, including social inclusion and essential assistance.', beneficiaries: 'People and communities facing barriers to inclusion or essential support, with needs and eligibility determined transparently for each project.', activities: 'Potential activities include accessible community support. No casework, active service or guaranteed assistance is claimed.', image: '/media/priority-social-support.jpg' },
];

async function main() {
  const db = getPrisma();
  if (!db) throw new Error('DATABASE_URL is required to create humanitarian programme drafts.');
  let created = 0;
  for (const item of programmes) {
    const slug = `causes-${item.slug}`;
    const exists = await db.contentPage.findUnique({ where: { slug }, select: { id: true } });
    if (exists) continue;
    const content = {
      introduction: item.intro,
      sections: [
        { type: 'text', heading: 'Objectives', body: item.purpose },
        { type: 'text', heading: 'Who this programme aims to serve', body: item.beneficiaries },
        { type: 'text', heading: 'Activities', body: item.activities },
        { type: 'image', heading: item.title, body: 'Programme imagery is illustrative unless a caption explicitly identifies a verified activity.', imageUrl: item.image, imageAlt: `Illustrative image representing ${item.title.toLowerCase()}` },
        { type: 'text', heading: 'Current projects and progress', body: 'No current project, campaign, progress figure or expenditure is published for this programme yet. Verified project information will be added when approved.' },
        { type: 'cta', heading: 'Support EVFC', body: 'Explore current donation options. A contribution is not restricted to this programme unless checkout explicitly confirms a designation.', linkLabel: 'Explore donating', href: '/donate' },
      ],
    };
    await db.contentPage.create({ data: { slug, title: item.title, content, status: ContentStatus.DRAFT, metaTitle: `${item.title} | EVFC`, metaDescription: item.intro } });
    created += 1;
  }
  const accountabilitySlug = 'accountability';
  if (!await db.contentPage.findUnique({ where: { slug: accountabilitySlug }, select: { id: true } })) {
    await db.contentPage.create({ data: {
      slug: accountabilitySlug, title: 'Our Commitment to Accountability', status: ContentStatus.DRAFT,
      metaTitle: 'Our Commitment to Accountability | EVFC',
      metaDescription: 'Public accountability commitments and publication status for EVFC governance, financial reporting and policies.',
      content: {
        introduction: 'EVFC is committed to openness about what is confirmed and what is still being prepared. This page must be reviewed and approved before publication. Do not treat pending policy titles as adopted policies or legal advice.',
        sections: [
          { type: 'text', heading: 'Governance and registration', body: 'Publish only verified legal registration details, governance structure and authorized leadership information. No registration number, certification or accreditation is asserted by this draft.' },
          { type: 'text', heading: 'Financial reporting', body: 'Publish only statements reviewed and approved by authorized finance staff. Distinguish money received, committed, spent, remaining and refunded; do not insert manually estimated or unverified totals.' },
          { type: 'columns', heading: 'Policy publication checklist', items: [
            { heading: 'Privacy and data protection', body: 'Pending approval. Publish the current, legally reviewed privacy notice and contact route.' },
            { heading: 'Donation terms', body: 'Pending approval. Clarify payment processing, refunds, designations and recurring-gift cancellation.' },
            { heading: 'Safeguarding and child protection', body: 'Pending approval. Publish verified reporting channels and response responsibilities.' },
            { heading: 'Anti-fraud and conflicts of interest', body: 'Pending approval. Publish the authorized reporting and disclosure processes.' },
          ] },
          { type: 'text', heading: 'Complaints and whistleblowing', body: 'Formal complaint and whistleblowing procedures are not represented as operational in this draft. Add only verified channels that are monitored and assigned to responsible staff.' },
          { type: 'cta', heading: 'Questions about accountability', body: 'Contact EVFC with questions about published information. This form does not replace an emergency or safeguarding response channel.', linkLabel: 'Contact EVFC', href: '/contact' },
        ],
      },
    } });
    created += 1;
  }
  console.log(`Created ${created} CMS drafts (programmes and accountability); existing pages were left unchanged.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => { await disconnectPrisma(); });
