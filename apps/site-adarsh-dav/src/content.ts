/**
 * Everything the site says about the school. Taken from adarshdav.com and its CBSE mandatory
 * public disclosure (December 2026). Nothing here is invented: where the old site had template
 * filler (course counts, reviews, awards), it was left out.
 */

const OLD = 'https://www.adarshdav.com';

export const SCHOOL = {
  name: 'Adarsh D.A.V. Public School',
  shortName: 'Adarsh D.A.V.',
  place: 'Chedra, Bishnugarh',
  district: 'Hazaribag, Jharkhand',
  address: 'Block Road, Chedra, Bishnugarh, Hazaribag, Jharkhand 825312',
  board: 'CBSE',
  affiliationNo: '3430627',
  schoolCode: '66762',
  classes: 'LKG to Class X',
  motto: 'Love, Truth & Joy',
  phones: ['+91 98359 09127', '+91 72507 83437'],
  officePhone: '+91 85214 58967',
  emails: ['info@adarshdav.com', 'adarshdavpublicschool.hzb@gmail.com'],
  hours: 'Monday to Saturday, 8:00 am to 2:00 pm',
  mapUrl:
    'https://www.google.com/maps/search/?api=1&query=Adarsh+DAV+Public+School+Chedra+Bishnugarh+Hazaribag',
  logo: `${OLD}/frontend/assets/img/logos/logo_4.png`,
  /** ERP school address (slug) that receives admission enquiries. */
  erpSlug: process.env.NEXT_PUBLIC_ERP_SCHOOL ?? 'adarsh-dav',
};

export const STATS = [
  { value: '12,342', unit: 'm²', label: 'Campus area' },
  { value: '25', unit: '', label: 'Classrooms' },
  { value: '24', unit: '', label: 'Teachers' },
  { value: '3', unit: '', label: 'Laboratories' },
];

export const PEOPLE = {
  principal: {
    name: 'Mr. Digvijay Narayan',
    role: 'Principal',
    qual: 'M.A., B.Ed.',
    phone: '+91 98359 09127',
    photo: `${OLD}/uploads/teacher/client_1721652804_principle.jpg`,
    message: [
      'Education is not about buildings. It is about awakening the power and beauty that already lives inside every child.',
      'It is the building of character, the enriching of minds and experiences that last a lifetime. Our aim is all-round capability — creativity, observation and knowledge growing together.',
    ],
  },
  secretary: {
    name: 'Krishna Rana',
    role: 'Secretary',
    qual: '',
    phone: '+91 62049 14307',
    photo: `${OLD}/uploads/teacher/client_1721652882_secretary.jpg`,
    message: [
      'Adarsh D.A.V. spreads value-based education rooted in our ancient Vedic heritage, while keeping pace with modern learning.',
      'By balancing the wisdom of tradition with the needs of today, we hold ourselves to a high standard of education for every child of Bishnugarh.',
    ],
  },
  faculty: [
    {
      name: 'Aradhana Kumari',
      role: 'English · Counsellor and wellness teacher',
      qual: 'M.A., B.Ed. · 5 years of teaching',
      photo: `${OLD}/uploads/teacher/teacher_1721651585_teacher_1641477789_DSC_5708.jpg`,
    },
    {
      name: 'Anikesh Kumar',
      role: 'Teacher',
      qual: 'M.Sc., B.Ed.',
      photo: `${OLD}/uploads/teacher/teacher_1634916515_IMG_20161025_135341.jpg`,
    },
    { name: 'Binod Kumar Sinha', role: 'Special educator', qual: '', photo: null },
  ],
  staff: { total: 24, tgt: 14, prt: 10 },
};

export const VISION =
  'A strong young generation with a healthy body, a trained mind, good habits and an integrated personality — capable of a full, purposeful and noble life.';

export const MISSION =
  'To shape problem solvers, skilled users of technology, effective communicators and lifelong learners, through challenging experiences in a safe, caring, supportive and cooperative setting that prepares them for a competitive world.';

export const RULES = [
  'Carry the classroom diary every day.',
  'Students coming on their own reach school before the morning assembly.',
  'Move between classes and to the assembly in order and in silence.',
  'Do not leave the classroom between periods.',
  'Come clean and in full uniform on school days and at functions.',
  'Boys keep their hair short; girls tie their hair with a green or black band.',
  'Mobile phones, iPods and cameras are not allowed: ₹600 fine and a parents’ meeting with the Principal within a week; more for a repeat.',
  'Monitors and office-bearers wear their badges (₹50 fine without).',
];

export const UNIFORM = {
  girls:
    'White checked skirt, white shirt, black shoes, white hair band, brown socks (leggings in winter), belt and ID card.',
  boys: 'White shirt, brown checked full pants, black shoes, grey socks, belt and ID card.',
  winter: 'Brown sweater; scarves for girls and caps for boys.',
  note: 'Monday to Saturday, Classes I–VIII.',
};

export const GALLERY = [
  'client_1637323414_1.jpg',
  'client_1637323429_2.jpg',
  'client_1637323440_3.jpg',
  'client_1637323451_4.jpg',
  'client_1637323680_5.jpg',
  'client_1643291405_IMG-20211204-WA0056.jpg',
  'client_1643291449_IMG-20211204-WA0078.jpg',
  'client_1643291491_IMG-20211204-WA0062.jpg',
].map((f) => `${OLD}/uploads/gallery/${f}`);

const PD = `${OLD}/uploads/pd`;
export const DISCLOSURE = {
  facts: [
    ['School', 'Adarsh D.A.V. Public School, Chedra Bishnugarh'],
    ['Affiliation no.', '3430627'],
    ['School code', '66762'],
    ['Principal', 'Digvijay Narayan (M.A., B.Ed.)'],
    ['Campus area', '12,342 m²'],
    ['Classrooms', '25'],
    ['Laboratories (incl. computer)', '3'],
    ['Internet', 'Yes'],
    ['Toilets', '9 for girls · 12 for boys'],
    ['Teachers', '24 (14 TGT · 10 PRT)'],
    ['Special educator', 'Binod Kumar Sinha'],
    ['Counsellor and wellness teacher', 'Aradhana Kumari'],
  ] as Array<[string, string]>,
  documents: [
    ['Affiliation / extension letter', `${PD}/1779119997_EXTENSION%20GRANT%20LETTER.pdf`],
    ['Trust / society registration', `${PD}/1691169245_trust%20certificate%20.pdf`],
    ['RTE recognition certificate', `${PD}/1691169789_RTE.pdf`],
    ['Building safety certificate', `${PD}/1691169867_Building%20safety%20.pdf`],
    ['Fire safety certificate', `${PD}/1779119957_fire%20pdf.pdf`],
    ['Water, health and sanitation', `${PD}/1691170857_Drinking%20safety%20.pdf`],
    ['NOC', `${PD}/1691229943_NOC.pdf`],
    ['DEO / self certificate', `${PD}/1691230137_NOC.pdf`],
    [
      'Mandatory disclosure (SARAS)',
      `${PD}/1779205965_Mandatory%20Disclosure%20Details%20_%20SARAS%207.0.pdf`,
    ],
    ['Lightning conductor', `${PD}/1779120079_lighting%20conductor.pdf`],
    ['Fee structure', `${PD}/1779202515_Fee%20structure.pdf`],
    ['Annual academic calendar', `${PD}/1779203598_annual%20calendar.pdf`],
    ['School Management Committee', `${PD}/1691168795_SMC.pdf`],
    ['Parent–Teacher Association', `${PD}/1779202541_PTA.pdf`],
    ['Board results (last 3 years)', `${PD}/1779202593_3%20year%20result.pdf`],
  ] as Array<[string, string]>,
};

export type Category = 'About' | 'People' | 'Learning' | 'Visit';
export const CATEGORIES: Category[] = ['About', 'People', 'Learning', 'Visit'];

/** The twelve books that orbit the headline: one chapter of the school each. */
export interface Chapter {
  id: string;
  title: string;
  by: string;
  cat: Category;
  meta: Array<[string, string]>;
  note: string;
  /** Section of the page with the full chapter. */
  section: string;
  cover: { bg: string; spine: string; end: string; ink: string; photo?: string; pattern?: 'check' };
  /** Big line on the cover. */
  mark: string;
}

export const CHAPTERS: Chapter[] = [
  {
    id: 'school',
    title: 'Our School',
    by: 'Chedra, Bishnugarh',
    cat: 'About',
    meta: [
      ['Board', 'CBSE'],
      ['Classes', 'LKG–X'],
      ['Affiliation', '3430627'],
    ],
    note: 'Value-based education rooted in our Vedic heritage, in step with modern learning — for the children of Bishnugarh and Hazaribag.',
    section: 'about',
    cover: { bg: '#7a1f1f', spine: '#5c1616', end: '#f4e3c3', ink: '#f6ead2', photo: SCHOOL.logo },
    mark: 'Adarsh D.A.V.',
  },
  {
    id: 'motto',
    title: 'Love, Truth & Joy',
    by: 'Our motto',
    cat: 'About',
    meta: [
      ['Love', 'for all'],
      ['Truth', 'always'],
      ['Joy', 'in learning'],
    ],
    note: 'Three words every student and teacher carries into the day, striving for excellence in everything we do.',
    section: 'about',
    cover: { bg: '#e8742a', spine: '#c25a18', end: '#141414', ink: '#141414' },
    mark: 'Love · Truth · Joy',
  },
  {
    id: 'vision',
    title: 'Vision & Mission',
    by: 'Why we teach',
    cat: 'About',
    meta: [
      ['Body', 'healthy'],
      ['Mind', 'trained'],
      ['Life', 'purposeful'],
    ],
    note: VISION,
    section: 'about',
    cover: { bg: '#efe6d4', spine: '#1d3f8a', end: '#e8742a', ink: '#1d3f8a' },
    mark: 'Vision',
  },
  {
    id: 'principal',
    title: 'Principal’s Message',
    by: 'Mr. Digvijay Narayan',
    cat: 'People',
    meta: [
      ['Role', 'Principal'],
      ['Degrees', 'M.A., B.Ed.'],
      ['Call', '98359 09127'],
    ],
    note: PEOPLE.principal.message[0]!,
    section: 'leaders',
    cover: {
      bg: '#1f4a3a',
      spine: '#163629',
      end: '#efe6d4',
      ink: '#f4f1ea',
      photo: PEOPLE.principal.photo,
    },
    mark: 'Principal',
  },
  {
    id: 'secretary',
    title: 'Secretary’s Message',
    by: 'Krishna Rana',
    cat: 'People',
    meta: [
      ['Role', 'Secretary'],
      ['Roots', 'Vedic'],
      ['Outlook', 'Modern'],
    ],
    note: PEOPLE.secretary.message[0]!,
    section: 'leaders',
    cover: {
      bg: '#6b4a2f',
      spine: '#4f3622',
      end: '#e9b949',
      ink: '#f4f1ea',
      photo: PEOPLE.secretary.photo,
    },
    mark: 'Secretary',
  },
  {
    id: 'teachers',
    title: 'Our Teachers',
    by: '24 teachers',
    cat: 'People',
    meta: [
      ['TGT', '14'],
      ['PRT', '10'],
      ['Counsellor', '1'],
    ],
    note: 'Trained graduate and primary teachers, a special educator and a counsellor and wellness teacher, for every child’s mind and wellbeing.',
    section: 'leaders',
    cover: { bg: '#e9b949', spine: '#c99a2e', end: '#141414', ink: '#141414' },
    mark: '24',
  },
  {
    id: 'academics',
    title: 'Academics',
    by: 'LKG to Class X',
    cat: 'Learning',
    meta: [
      ['Board', 'CBSE'],
      ['From', 'LKG'],
      ['To', 'Class X'],
    ],
    note: 'From the first day of LKG to the Class X board exam, a CBSE curriculum taught with creativity, observation and knowledge in balance.',
    section: 'academics',
    cover: { bg: '#1d3f8a', spine: '#152f68', end: '#f4f1ea', ink: '#f4f1ea' },
    mark: 'LKG → X',
  },
  {
    id: 'rules',
    title: 'School Rules',
    by: 'Discipline with care',
    cat: 'Learning',
    meta: [
      ['Diary', 'daily'],
      ['Phones', 'not allowed'],
      ['Assembly', 'on time'],
    ],
    note: 'Order, silence in movement, clean uniform and no mobile phones — simple rules that keep every day calm and safe.',
    section: 'rules',
    cover: { bg: '#ecebe6', spine: '#cfccc4', end: '#7a1f1f', ink: '#7a1f1f' },
    mark: 'Rules',
  },
  {
    id: 'uniform',
    title: 'Uniform',
    by: 'White & brown check',
    cat: 'Learning',
    meta: [
      ['Shirt', 'white'],
      ['Check', 'brown'],
      ['Winter', 'brown sweater'],
    ],
    note: `${UNIFORM.boys} ${UNIFORM.girls}`,
    section: 'rules',
    cover: { bg: '#8a5a3b', spine: '#6b4429', end: '#f4f1ea', ink: '#f4f1ea', pattern: 'check' },
    mark: 'Uniform',
  },
  {
    id: 'campus',
    title: 'The Campus',
    by: '12,342 m² on Block Road',
    cat: 'Visit',
    meta: [
      ['Area', '12,342 m²'],
      ['Rooms', '25'],
      ['Labs', '3'],
    ],
    note: 'A large, secure campus with 25 classrooms, three laboratories including computers, internet, and a big playground with play equipment.',
    section: 'campus',
    cover: { bg: '#2f5d50', spine: '#234539', end: '#e9b949', ink: '#f4f1ea', photo: GALLERY[0] },
    mark: 'Campus',
  },
  {
    id: 'gallery',
    title: 'Life at School',
    by: 'Gallery',
    cat: 'Visit',
    meta: [
      ['Photos', '8'],
      ['Events', 'all year'],
      ['Joy', 'daily'],
    ],
    note: 'Assemblies, functions, games and friendships — a few moments from life at Adarsh D.A.V.',
    section: 'gallery',
    cover: { bg: '#c2410c', spine: '#9a330a', end: '#f4e3c3', ink: '#f4f1ea', photo: GALLERY[5] },
    mark: 'Gallery',
  },
  {
    id: 'admissions',
    title: 'Admissions Open',
    by: 'LKG to Class IX',
    cat: 'Visit',
    meta: [
      ['Classes', 'LKG–IX'],
      ['Forms', 'at the office'],
      ['Enquire', 'online'],
    ],
    note: 'Send an enquiry here or visit the office for the prospectus and form; submit it with the documents within two days.',
    section: 'admissions',
    cover: { bg: '#141414', spine: '#000000', end: '#e9b949', ink: '#e9b949' },
    mark: 'Admissions',
  },
];
