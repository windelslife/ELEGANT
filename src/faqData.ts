export type FaqCategoryId = 'about' | 'work' | 'giving' | 'involved' | 'contact';

export type FaqCategory = {
  id: FaqCategoryId;
  label: string;
  kicker: string;
  summary: string;
};

export type FaqItem = {
  id: string;
  category: FaqCategoryId;
  question: string;
  answer: string;
  links: { label: string; href: string }[];
};

/**
 * Maintained, accuracy-first FAQ entries.
 * The visible /faq page and the FAQPage JSON-LD both read from this list so answers stay in sync.
 * Keep every answer aligned with what the live site publishes (see README.md “Accuracy-first voice”).
 */
export const faqCategories: FaqCategory[] = [
  {
    id: 'about',
    label: 'About EVFC',
    kicker: 'ABOUT EVFC',
    summary: 'Who we are, our mission and vision, and where we are based.',
  },
  {
    id: 'work',
    label: 'Our work & impact',
    kicker: 'OUR WORK & IMPACT',
    summary: 'Our four priorities, programme status, impact reporting and stories.',
  },
  {
    id: 'giving',
    label: 'Donating to EVFC',
    kicker: 'DONATING TO EVFC',
    summary: 'Online giving availability, payment security, receipts and refunds.',
  },
  {
    id: 'involved',
    label: 'Getting involved',
    kicker: 'GETTING INVOLVED',
    summary: 'Volunteering, partnerships, fundraising and email updates.',
  },
  {
    id: 'contact',
    label: 'Contact & policies',
    kicker: 'CONTACT & POLICIES',
    summary: 'Reaching our team, visiting our office, privacy, safeguarding and policy status.',
  },
];

export const faqItems: FaqItem[] = [
  // About EVFC
  {
    id: 'what-is-evfc',
    category: 'about',
    question: 'What is Elegant Vision Foundation & Charity (EVFC)?',
    answer:
      'Elegant Vision Foundation & Charity (EVFC) is a Nigeria-focused foundation and charity working to strengthen wellbeing and widen opportunity for children, families and communities. We are guided by the conviction that dignity, access and opportunity should not depend on where a person is born, their income or their circumstances.',
    links: [
      { label: 'About EVFC', href: '/about' },
      { label: 'Our priorities', href: '/what-we-do' },
    ],
  },
  {
    id: 'mission-and-vision',
    category: 'about',
    question: 'What are EVFC’s mission and vision?',
    answer:
      'Our mission is to widen access to education, health and practical social support, helping children, families and underserved communities build safer, healthier futures with dignity. Our vision is a society where every person can live with dignity, contribute meaningfully and access the opportunities needed to thrive.',
    links: [
      { label: 'Read our mission & vision', href: '/mission' },
    ],
  },
  {
    id: 'where-based-and-focus',
    category: 'about',
    question: 'Where is EVFC based, and who do your priorities focus on?',
    answer:
      'EVFC is rooted in Nigeria and based in Gwarinpa Estate, Abuja, in the Federal Capital Territory. Our priorities centre children and families, with particular attention to women, young people, older adults, people with disabilities and communities facing barriers to essential services.',
    links: [
      { label: 'Who we serve', href: '/what-we-do' },
      { label: 'Find our office', href: '/contact' },
    ],
  },
  {
    id: 'leadership-and-team',
    category: 'about',
    question: 'Where can I see EVFC’s leadership and team members?',
    answer:
      'Approved leadership and team profiles appear on our Leadership & team page. EVFC publishes a profile only after an appointment and the profile details have been confirmed and approved for publication, so categories or individuals appear there once verified rather than being filled in advance.',
    links: [
      { label: 'Leadership & team', href: '/leadership' },
    ],
  },

  // Our work & impact
  {
    id: 'main-priorities',
    category: 'work',
    question: 'What are EVFC’s four main areas of work?',
    answer:
      'Our four strategic priorities are Education & child development, Health awareness & access, Women & youth empowerment, and Social support & community wellbeing. They are connected: learning, health, economic agency and reliable social support all contribute to individual and community wellbeing.',
    links: [
      { label: 'Education', href: '/causes/education' },
      { label: 'Health', href: '/causes/health' },
      { label: 'Women & youth', href: '/causes/women-youth-empowerment' },
      { label: 'All priorities', href: '/what-we-do' },
    ],
  },
  {
    id: 'programmes-open-for-enrolment',
    category: 'work',
    question: 'Are EVFC programmes currently open for enrolment or applications?',
    answer:
      'Our priorities guide EVFC’s direction; they are not a list of services currently open for enrolment. We publish programme scope, locations, eligibility and referral information once a specific activity is confirmed and approved. Each priority page explains what is confirmed today and how delivery details will be shared.',
    links: [
      { label: 'What we do', href: '/what-we-do' },
      { label: 'Contact the team', href: '/contact' },
    ],
  },
  {
    id: 'emergency-medical-legal-help',
    category: 'work',
    question: 'Can this website help me get emergency aid, medical treatment or legal representation?',
    answer:
      'No. This website does not provide emergency relief, clinical services, current casework, distributions or legal representation. Our Standing for Justice page is an advocacy statement on fairness, human dignity and due process — not a legal service. If someone is in immediate danger, contact local emergency services or an appropriate local safeguarding authority straight away.',
    links: [
      { label: 'Standing for Justice', href: '/standing-for-justice' },
      { label: 'Safeguarding notice', href: '/safeguarding' },
    ],
  },
  {
    id: 'impact-figures-and-reports',
    category: 'work',
    question: 'How many people has EVFC reached? Where are your impact figures and reports?',
    answer:
      'We publish impact figures and reports on our Impact & accountability page when they are supported by verified source records and approved for publication. We do not fill gaps with estimates — where verified totals for people supported, projects completed, communities reached or active volunteers have not been published, that means the supporting records are not yet ready.',
    links: [
      { label: 'Impact & accountability', href: '/impact' },
      { label: 'Projects directory', href: '/projects' },
    ],
  },
  {
    id: 'stories-and-photography',
    category: 'work',
    question: 'Why are some photos described as stock imagery, and when are beneficiary stories published?',
    answer:
      'Where photography is stock imagery — including on What we do and in the Gallery when EVFC photographs have not yet been published — we label it clearly because it does not depict EVFC programmes, participants or partner communities. Beneficiary stories are shared only when facts have been checked, consent is informed and each person’s privacy and dignity are protected.',
    links: [
      { label: 'Stories of hope', href: '/stories' },
      { label: 'Reviews', href: '/reviews' },
      { label: 'A Call for Courage', href: '/a-call-for-courage' },
      { label: 'News & articles', href: '/news' },
    ],
  },

  // Donating to EVFC
  {
    id: 'can-i-donate-online-now',
    category: 'giving',
    question: 'Can I donate online to EVFC right now?',
    answer:
      'Online giving works only when secure payment processing has been enabled for the site and for your chosen currency. The giving form checks live availability before checkout — and if online giving is unavailable, the form tells you so and submits no payment or contact information. Use the Donate button on this site to see the live status today.',
    links: [
      { label: 'Open giving form', href: '/donate' },
      { label: 'Donation policy status', href: '/donation-policy' },
    ],
  },
  {
    id: 'card-security-and-verification',
    category: 'giving',
    question: 'Are my card details safe when donating? How do I know a payment succeeded?',
    answer:
      'When online giving is enabled, you confirm your gift on hosted checkout with the payment provider available for your currency, such as Paystack, Flutterwave, Stripe or PayPal where configured. Card details are entered only on the payment provider’s checkout — never on EVFC’s website. A gift is shown as confirmed only after server-side verification with the payment provider.',
    links: [
      { label: 'Donation policy status', href: '/donation-policy' },
      { label: 'Impact & accountability', href: '/impact' },
    ],
  },
  {
    id: 'monthly-gifts-and-currencies',
    category: 'giving',
    question: 'Can I give monthly, and which currencies and payment methods can I use?',
    answer:
      'When online giving is enabled, the giving form lists the currencies and payment methods supported by EVFC’s enabled payment accounts. One-time gifts are offered through supported providers, while monthly giving is offered only when a recurring-capable provider is configured — it is never simulated on providers that do not support recurring charges.',
    links: [
      { label: 'Check giving options', href: '/donate' },
    ],
  },
  {
    id: 'choose-priority-for-gift',
    category: 'giving',
    question: 'Can I choose which priority area my gift supports?',
    answer:
      'Yes — the giving form lets you select the area that interests you most, such as Education & opportunity, Health & wellbeing, Women & youth empowerment or Community & social support. Your selection records an area of interest; it does not restrict your gift to a specific programme or project. Gifts through the main giving form support EVFC’s broader work, and you should review any published campaign terms before giving.',
    links: [
      { label: 'Giving form', href: '/donate' },
      { label: 'Campaigns', href: '/campaigns' },
    ],
  },
  {
    id: 'anonymous-giving-and-receipts',
    category: 'giving',
    question: 'Can I donate anonymously, and will I get a receipt?',
    answer:
      'When online giving is available, the giving form includes a “Keep my gift anonymous” option. Choosing it omits your name from the donor details sent when setting up the gift, while still allowing EVFC to record the transaction. Confirmed gifts receive a receipt number, and email receipts are sent when email delivery is configured.',
    links: [
      { label: 'Giving form', href: '/donate' },
    ],
  },
  {
    id: 'refunds-and-unconfirmed-payments',
    category: 'giving',
    question: 'How are refunds, pending or failed payments handled?',
    answer:
      'Refunds are performed in the payment provider’s dashboard and synced to this site after server-side verification. If a payment fails or checkout is cancelled, no successful payment is recorded. While a payment is still pending, please do not submit another payment until processing finishes. For help with a specific transaction, contact us using the details on our Contact page.',
    links: [
      { label: 'Contact EVFC', href: '/contact' },
      { label: 'Donation policy status', href: '/donation-policy' },
    ],
  },

  // Getting involved
  {
    id: 'volunteer-recruitment',
    category: 'involved',
    question: 'Is EVFC recruiting volunteers right now? How can I put myself forward?',
    answer:
      'Formal volunteer recruitment is not open yet. You can register your interest on our Volunteer page by sharing your details for the EVFC team to review before confirmed roles are published. Registering your interest is not an application. When recruitment opens, roles will be published with clear descriptions, time commitments, safeguarding requirements and named supervision.',
    links: [
      { label: 'Volunteer page', href: '/volunteer' },
    ],
  },
  {
    id: 'partner-with-evfc',
    category: 'involved',
    question: 'How can my organisation explore a partnership with EVFC?',
    answer:
      'EVFC has no open partnership call on our Partners page at present, but you can send a partnership enquiry using the form on that page or email ngo@elegantcharity.org. Collaboration areas we list include community collaboration, institutional partnership, corporate social impact and campaign sponsorship. Enquiries are reviewed by our team and create no affiliation, endorsement or agreement.',
    links: [
      { label: 'Partnerships', href: '/partners' },
      { label: 'Email EVFC', href: 'mailto:ngo@elegantcharity.org' },
    ],
  },
  {
    id: 'fundraise-for-evfc',
    category: 'involved',
    question: 'Can I start a fundraiser or run a campaign in EVFC’s name?',
    answer:
      'Please do not create or circulate an EVFC fundraising page without written authorisation from EVFC. Fundraising pages, matching gifts and peer-to-peer campaigns are not currently open through this website. Any authorised fundraiser must connect to a confirmed EVFC purpose, use approved materials and explain how contributions are handled. Contact the team at ngo@elegantcharity.org to discuss authorisation.',
    links: [
      { label: 'Fundraise for EVFC', href: '/fundraise' },
      { label: 'Contact the team', href: '/contact' },
    ],
  },
  {
    id: 'what-happens-after-form',
    category: 'involved',
    question: 'What happens after I submit a contact message or an interest form?',
    answer:
      'Submissions are sent to rate-limited server endpoints and stored for the EVFC team to review in their staff workspace rather than being published on the site. The team reviews messages, volunteer interest details and partnership enquiries and responds using the details you provide, with consent captured through the form’s consent checkbox.',
    links: [
      { label: 'Contact EVFC', href: '/contact' },
      { label: 'Privacy notice status', href: '/privacy' },
    ],
  },
  {
    id: 'email-updates',
    category: 'involved',
    question: 'How do I receive EVFC email updates, and how can I unsubscribe?',
    answer:
      'Use the newsletter sign-up at the bottom of every page on this website. It asks you to enter your email address and tick a consent box confirming you agree to receive updates from EVFC. You can unsubscribe at any time using the unsubscribe link in every email.',
    links: [
      { label: 'News & articles', href: '/news' },
      { label: 'Events', href: '/events' },
    ],
  },

  // Contact & policies
  {
    id: 'how-to-contact-evfc',
    category: 'contact',
    question: 'How can I contact EVFC?',
    answer:
      'You can email us at ngo@elegantcharity.org or call +234 904 883 9038. You can also send a message using the form on our Contact page or from the Contact menu in the site header, which let you include your name, subject and message so the EVFC team can review and respond.',
    links: [
      { label: 'Contact page', href: '/contact' },
      { label: 'Email EVFC', href: 'mailto:ngo@elegantcharity.org' },
      { label: 'Call +234 904 883 9038', href: 'tel:+2349048839038' },
    ],
  },
  {
    id: 'office-address-and-visits',
    category: 'contact',
    question: 'Where is EVFC’s office, and what are your opening hours?',
    answer:
      'Our office address is 4C46+V7X, Tai Solarin Ave, Gwarinpa Estate, Abuja 900108, Federal Capital Territory. An interactive map and a link to open directions in Google Maps are on our Contact page. Specific opening hours are not published on this website, so please call +234 904 883 9038 or email ngo@elegantcharity.org to confirm arrangements before visiting.',
    links: [
      { label: 'Map & contact details', href: '/contact' },
    ],
  },
  {
    id: 'personal-information',
    category: 'contact',
    question: 'How is the personal information I share used?',
    answer:
      'Messages are stored securely and read by the EVFC team to respond to you. Volunteer interest and partnership details are stored so the team can review them — volunteering details are never published or sold, and interest forms do not publish your information. Newsletter sign-up requires your consent, and when giving is enabled your gift details go to the payment provider needed to process checkout.',
    links: [
      { label: 'Privacy notice status', href: '/privacy' },
    ],
  },
  {
    id: 'policies-published-in-full',
    category: 'contact',
    question: 'Are EVFC’s privacy, safeguarding and donation policies published in full?',
    answer:
      'Not yet. Those three pages on this website currently explain policy publication status and what applies today — EVFC’s official full privacy notice, safeguarding policy and donation terms have not yet been approved for publication. Each status notice explains what the approved policy will cover, and we publish the final policy after it has been reviewed and approved.',
    links: [
      { label: 'Privacy policy status', href: '/privacy' },
      { label: 'Safeguarding status', href: '/safeguarding' },
      { label: 'Donation policy status', href: '/donation-policy' },
    ],
  },
  {
    id: 'safeguarding-concern',
    category: 'contact',
    question: 'What should I do if I am worried about someone’s safety?',
    answer:
      'If someone is in immediate danger, contact local emergency services or an appropriate local safeguarding authority straight away. No dedicated safeguarding reporting form or safeguarding contact is published on this website yet. Our Safeguarding page sets out our commitment that safety, respect and protection from harm must guide every interaction.',
    links: [
      { label: 'Safeguarding notice', href: '/safeguarding' },
      { label: 'Contact EVFC', href: '/contact' },
    ],
  },
];
