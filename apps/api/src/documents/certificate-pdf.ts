import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { rupeesInWords } from '@school-erp/validation';
import type { CertificateKind } from '@school-erp/validation';
import { drawFooter, drawLetterhead, drawSignature, embedBrand, latin } from './pdf-brand.js';
import type { Brand } from './pdf-brand.js';

/** What a certificate prints, kept on the certificate row so reprints never change. */
export interface CertificateDetails {
  schoolName: string;
  address: string;
  studentName: string;
  gender: 'male' | 'female' | 'other';
  guardianName: string | null;
  guardianRelation: string | null;
  admissionNumber: string;
  admissionDate: string;
  dateOfBirth: string;
  className: string | null;
  yearName: string | null;
  studying: boolean;
  purpose: string;
  conduct: 'excellent' | 'very_good' | 'good' | 'satisfactory';
  fee?: {
    financialYear: string;
    lines: Array<{ head: string; amount: number }>;
    total: number;
  };
}

export interface CertificatePrint {
  kind: CertificateKind;
  serialNo: string;
  issuedOn: string;
  verifyUrl: string;
  cancelled: boolean;
  details: CertificateDetails;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const long = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
};
const rs = (paise: number) =>
  `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const CONDUCT = {
  excellent: 'excellent',
  very_good: 'very good',
  good: 'good',
  satisfactory: 'satisfactory',
};

/** Body text for each kind, in plain English used on Indian school certificates. */
export function certificateText(c: CertificatePrint): string[] {
  const d = c.details;
  const child = d.gender === 'male' ? 'son' : d.gender === 'female' ? 'daughter' : 'child';
  const they = d.gender === 'male' ? 'He' : d.gender === 'female' ? 'She' : 'They';
  const their = d.gender === 'male' ? 'his' : d.gender === 'female' ? 'her' : 'their';
  const of = d.guardianName ? `, ${child} of ${d.guardianName},` : '';
  const cls = d.className
    ? ` in ${d.className}${d.yearName ? ` in the session ${d.yearName}` : ''}`
    : '';
  if (c.kind === 'bonafide') {
    return [
      `This is to certify that ${d.studentName}${of} is a bonafide student of this school${
        d.studying ? `, studying${cls}` : ''
      }. ${their.charAt(0).toUpperCase() + their.slice(1)} admission number is ${d.admissionNumber} and ${their} date of birth as per the school records is ${long(d.dateOfBirth)}.`,
      d.purpose
        ? `This certificate is issued on request for ${d.purpose}.`
        : 'This certificate is issued on request.',
    ];
  }
  if (c.kind === 'character') {
    return [
      `This is to certify that ${d.studentName}${of} ${
        d.studying
          ? `has been a student of this school since ${long(d.admissionDate)} and is studying${cls}`
          : `was a student of this school from ${long(d.admissionDate)}`
      } (admission number ${d.admissionNumber}).`,
      `To the best of our knowledge, ${their} conduct and character ${d.studying ? 'are' : 'were'} ${CONDUCT[d.conduct]}. ${they} ${they === 'They' ? 'bear' : 'bears'} a good moral character.`,
      d.purpose
        ? `This certificate is issued on request for ${d.purpose}.`
        : 'We wish them success.',
    ];
  }
  const f = d.fee!;
  return [
    `This is to certify that the following fees were received for ${d.studentName}${of} admission number ${d.admissionNumber}${d.className ? `, ${d.className}` : ''}, during the financial year ${f.financialYear} (1 April to 31 March).`,
  ];
}

const wrap = (text: string, font: PDFFont, size: number, width: number) => {
  const lines: string[] = [];
  let line = '';
  for (const w of latin(text).split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
};

export async function renderCertificatePdf(c: CertificatePrint, brand: Brand): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(`${c.serialNo} - ${c.details.studentName}`));
  pdf.setProducer('School ERP');
  const page: PDFPage = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const b = await embedBrand(pdf, brand);
  const W = page.getWidth();
  const M = 56;
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.44, 0.5);

  // A thin border in the accent colour.
  page.drawRectangle({
    x: 24,
    y: 24,
    width: W - 48,
    height: 841.89 - 48,
    borderColor: b.accent,
    borderWidth: 1.5,
  });
  let y = drawLetterhead(
    page,
    { regular: sans, bold },
    b,
    { schoolName: c.details.schoolName, address: c.details.address },
    780,
    M,
  );
  y -= 22;
  page.drawText(latin(`No. ${c.serialNo}`), { x: M, y, size: 10, font: sans, color: ink });
  const date = latin(`Date: ${long(c.issuedOn)}`);
  page.drawText(date, {
    x: W - M - sans.widthOfTextAtSize(date, 10),
    y,
    size: 10,
    font: sans,
    color: ink,
  });
  y -= 46;
  const title =
    c.kind === 'bonafide'
      ? 'BONAFIDE CERTIFICATE'
      : c.kind === 'character'
        ? 'CHARACTER CERTIFICATE'
        : 'FEE CERTIFICATE';
  const tw = bold.widthOfTextAtSize(title, 18);
  page.drawText(title, { x: (W - tw) / 2, y, size: 18, font: bold, color: b.accent });
  page.drawLine({
    start: { x: (W - tw) / 2, y: y - 4 },
    end: { x: (W + tw) / 2, y: y - 4 },
    thickness: 0.8,
    color: b.accent,
  });
  y -= 44;

  for (const para of certificateText(c)) {
    for (const line of wrap(para, regular, 13, W - 2 * M)) {
      page.drawText(line, { x: M, y, size: 13, font: regular, color: ink });
      y -= 21;
    }
    y -= 10;
  }

  if (c.kind === 'fee' && c.details.fee) {
    const f = c.details.fee;
    const right = W - M;
    page.drawRectangle({
      x: M,
      y: y - 6,
      width: W - 2 * M,
      height: 20,
      color: rgb(0.95, 0.96, 0.97),
    });
    page.drawText('Fee head', { x: M + 8, y, size: 10, font: sans, color: ink });
    page.drawText('Amount', {
      x: right - 8 - sans.widthOfTextAtSize('Amount', 10),
      y,
      size: 10,
      font: sans,
      color: ink,
    });
    y -= 22;
    for (const l of f.lines) {
      page.drawText(latin(l.head), { x: M + 8, y, size: 11, font: regular, color: ink });
      const a = rs(l.amount);
      page.drawText(a, {
        x: right - 8 - regular.widthOfTextAtSize(a, 11),
        y,
        size: 11,
        font: regular,
        color: ink,
      });
      y -= 18;
    }
    page.drawLine({
      start: { x: M, y: y + 10 },
      end: { x: right, y: y + 10 },
      thickness: 0.6,
      color: muted,
    });
    y -= 4;
    page.drawText('Total', { x: M + 8, y, size: 11, font: bold, color: ink });
    const t = rs(f.total);
    page.drawText(t, {
      x: right - 8 - bold.widthOfTextAtSize(t, 11),
      y,
      size: 11,
      font: bold,
      color: ink,
    });
    y -= 20;
    for (const line of wrap(`(${rupeesInWords(f.total)})`, regular, 11, W - 2 * M)) {
      page.drawText(line, { x: M, y, size: 11, font: regular, color: ink });
      y -= 16;
    }
    y -= 6;
    for (const line of wrap(
      'Amounts are fees received by the school in the financial year, less refunds paid in it.',
      regular,
      10,
      W - 2 * M,
    )) {
      page.drawText(line, { x: M, y, size: 10, font: regular, color: muted });
      y -= 14;
    }
  }

  // Signature block
  const sx = W - M - 170;
  drawSignature(page, sans, b, sx, 150, 170);
  page.drawLine({
    start: { x: sx, y: 146 },
    end: { x: W - M, y: 146 },
    thickness: 0.6,
    color: muted,
  });
  page.drawText('Principal (seal and signature)', {
    x: sx,
    y: 133,
    size: 9,
    font: sans,
    color: muted,
  });

  const v = latin(`Check this certificate: ${c.verifyUrl}`);
  page.drawText(v, { x: M, y: 70, size: 8, font: sans, color: muted });
  drawFooter(page, sans, b, 40);

  if (c.cancelled) {
    const t = 'CANCELLED';
    page.drawText(t, {
      x: (W - bold.widthOfTextAtSize(t, 72)) / 2,
      y: 400,
      size: 72,
      font: bold,
      color: rgb(0.8, 0.1, 0.1),
      opacity: 0.25,
    });
  }
  return pdf.save();
}
