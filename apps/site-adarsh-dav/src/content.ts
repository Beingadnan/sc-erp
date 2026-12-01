/**
 * Everything the site says about the school. Taken from adarshdav.com and its CBSE mandatory
 * public disclosure (December 2026). Nothing here is invented: where the old site had template
 * filler (course counts, reviews, awards), it was left out. Photos were copied from the old site
 * into /public/photos; the CBSE documents are still linked from it.
 */

const OLD = 'https://www.adarshdav.com';

/** A photo in /public/photos, saved at the widths listed (webp). */
export interface Photo {
  src: string;
  widths: number[];
  w: number;
  h: number;
  alt: string;
}

const photo = (name: string, widths: number[], w: number, h: number, alt: string): Photo => ({
  src: `/photos/${name}`,
  widths,
  w,
  h,
  alt,
});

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
  /** The sun-and-book emblem from the school's logo. */
  emblem: '/emblem.png',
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
    photo: photo('principal', [304], 304, 340, 'Mr. Digvijay Narayan, Principal'),
    message: [
      'Education is not about buildings. It is about awakening the power and beauty that already lives inside every child.',
      'It is the building of character, the enriching of minds and experiences that last a lifetime. Our aim is all-round capability: creativity, observation and knowledge growing together.',
    ],
  },
  secretary: {
    name: 'Krishna Rana',
    role: 'Secretary',
    qual: '',
    phone: '+91 62049 14307',
    photo: photo('secretary', [304], 304, 340, 'Krishna Rana, Secretary'),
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
      photo: photo('aradhana', [384], 384, 446, 'Aradhana Kumari speaking at a school function'),
    },
    {
      name: 'Anikesh Kumar',
      role: 'Teacher',
      qual: 'M.Sc., B.Ed.',
      photo: photo('anikesh', [384], 384, 446, 'Anikesh Kumar'),
    },
    { name: 'Binod Kumar Sinha', role: 'Special educator', qual: '', photo: null },
  ],
  staff: { total: 24, tgt: 14, prt: 10 },
};

export const VISION =
  'A strong young generation with a healthy body, a trained mind, good habits and an integrated personality, capable of a full, purposeful and noble life.';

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
  note: 'Monday to Saturday, Classes I to VIII.',
};

export const PHOTOS = {
  // Supplied by the school's website owner (December 2026).
  campusAssembly: photo(
    'campus-assembly',
    [1672, 900],
    1672,
    941,
    'Students in brown and white uniform standing in rows for the morning prayer in front of the school building',
  ),
  campusSeated: photo(
    'campus-seated',
    [1448, 900],
    1448,
    1086,
    'Students seated on the ground in rows while a teacher leads the morning assembly',
  ),
  campusCourtyard: photo(
    'campus-courtyard',
    [1537, 900],
    1537,
    1023,
    'The two-storey school building and its open playground under a blue sky',
  ),
  campusEntrance: photo(
    'campus-entrance',
    [1672, 900],
    1672,
    941,
    'The school gate with the national flag, under the school name board',
  ),
  campusMorning: photo(
    'campus-morning',
    [1672, 900],
    1672,
    941,
    'Students with school bags lined up for assembly in front of the teachers',
  ),
  assembly: photo(
    'campus-assembly',
    [1672, 900],
    1672,
    941,
    'Students in brown and white uniform standing in rows for the morning prayer in front of the school building',
  ),
  assembly2: photo(
    'campus-seated',
    [1448, 900],
    1448,
    1086,
    'Students seated on the ground in rows while a teacher leads the morning assembly',
  ),
  building: photo(
    'campus-courtyard',
    [1537, 900],
    1537,
    1023,
    'The two-storey school building and its open playground under a blue sky',
  ),
  gate: photo(
    'campus-entrance',
    [1672, 900],
    1672,
    941,
    'The school gate with the national flag, under the school name board',
  ),
  library: photo(
    'library',
    [1280, 800],
    1280,
    853,
    'The library, with book shelves and long reading tables',
  ),
  computerLab: photo('computer-lab', [1280, 800], 1280, 853, 'The computer laboratory'),
  scienceLab: photo(
    'science-lab',
    [1280, 800],
    1280,
    853,
    'The science laboratory, with a skeleton model and specimens',
  ),
  staff: photo(
    'staff',
    [1066, 800],
    1066,
    480,
    'Teachers and staff of the school together on the ground',
  ),
};

/** Pre-primary to secondary. */
export const STAGES = [
  {
    name: 'Pre-primary',
    classes: 'LKG and UKG',
    text: 'Play, stories, rhymes and first letters and numbers.',
  },
  {
    name: 'Primary',
    classes: 'Classes I to V',
    text: 'Reading, writing, numbers and curiosity about the world.',
  },
  {
    name: 'Middle',
    classes: 'Classes VI to VIII',
    text: 'Subjects in depth, laboratories, computers and projects.',
  },
  {
    name: 'Secondary',
    classes: 'Classes IX and X',
    text: 'Preparation for the CBSE Class X board examination.',
  },
];

export const FACILITIES = [
  {
    name: 'Library',
    text: 'Shelves of books and long tables for quiet reading.',
    photo: PHOTOS.library,
  },
  {
    name: 'Computer laboratory',
    text: 'Computers with internet for hands-on lessons.',
    photo: PHOTOS.computerLab,
  },
  {
    name: 'Science laboratory',
    text: 'Models, specimens and benches for practical work.',
    photo: PHOTOS.scienceLab,
  },
  {
    name: 'Playground',
    text: 'A big ground for assembly and games, with play equipment.',
    photo: PHOTOS.assembly2,
  },
];

/** Classes a new student can join (Class X is not open for admission). */
export const ADMISSION_CLASSES = [
  'LKG',
  'UKG',
  'Class I',
  'Class II',
  'Class III',
  'Class IV',
  'Class V',
  'Class VI',
  'Class VII',
  'Class VIII',
  'Class IX',
];

export const ADMISSION_STEPS = [
  ['Send an enquiry', 'Fill in the form or call the office. We call you back.'],
  ['Collect the form', 'Get the prospectus and admission form from the school office.'],
  ['Submit within two days', 'Return the filled form with the required documents.'],
] as const;

export const NAV = [
  { href: '/about', label: 'About' },
  { href: '/academics', label: 'Academics' },
  { href: '/campus', label: 'Campus' },
  { href: '/admissions', label: 'Admissions' },
  { href: '/contact', label: 'Contact' },
];

/** ERP sign-in for parents and staff; the link is shown only when this is set. */
export const ERP_LOGIN_URL = process.env.NEXT_PUBLIC_ERP_URL ?? '';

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
    ['Parent Teacher Association', `${PD}/1779202541_PTA.pdf`],
    ['Board results (last 3 years)', `${PD}/1779202593_3%20year%20result.pdf`],
  ] as Array<[string, string]>,
};
