import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { PLAIN_BRAND, drawFitted, drawSignature, embedBrand } from '../documents/pdf-brand.js';
import type { Brand } from '../documents/pdf-brand.js';

export interface AdmitCardSheet {
  schoolName: string;
  campusName: string;
  campusAddress: string | null;
  examName: string;
  yearName: string;
  className: string;
  papers: Array<{ subjectName: string; examDate: string | null; startsAt: string | null }>;
  students: Array<{
    name: string;
    admissionNumber: string;
    rollNumber: number | null;
    fatherName: string | null;
    dateOfBirth: string | null;
  }>;
}

const latin = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[‒-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .trim();
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dmy = (iso: string | null, withDay = false) => {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  if (!d || !m || !y) return iso;
  const day = DAYS[new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay()];
  return withDay ? `${d}-${m}-${y} (${day})` : `${d}-${m}-${y}`;
};
/** "09:30" → "9:30 am" */
const clock = (t: string | null) => {
  if (!t) return '-';
  const [h, m] = t.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h)) return t;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.4, 0.44, 0.5);
const LINE = rgb(0.8, 0.82, 0.86);
const BAND = rgb(0.94, 0.95, 0.97);

/** Admit cards for a class: two to an A4 page, each with the class's date sheet. */
export async function renderAdmitCardsPdf(
  sheet: AdmitCardSheet,
  brand: Brand = PLAIN_BRAND,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(`Admit cards - ${sheet.className} - ${sheet.examName}`));
  pdf.setProducer('School ERP');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const b = await embedBrand(pdf, brand);
  const W = 595.28;
  const H = 841.89;
  const M = 36;

  const card = (page: PDFPage, top: number, st: AdmitCardSheet['students'][number]) => {
    const text = (s: string, x: number, y: number, size = 10, f: PDFFont = font, color = INK) =>
      page.drawText(latin(s) || '-', { x, y, size, font: f, color });
    const centre = (s: string, y: number, size: number, f: PDFFont = font, color = INK) => {
      const t = latin(s);
      text(t, (W - f.widthOfTextAtSize(t, size)) / 2, y, size, f, color);
    };
    const bottom = top - H / 2 + 24;
    page.drawRectangle({
      x: M - 8,
      y: bottom,
      width: W - 2 * M + 16,
      height: top - bottom,
      borderColor: b.accent,
      borderWidth: 0.8,
    });
    if (b.logo) drawFitted(page, b.logo, M, top - 10, 46, 40);
    let y = top - 24;
    centre(sheet.schoolName, y, 15, bold, b.accent);
    y -= 14;
    centre([sheet.campusName, sheet.campusAddress].filter(Boolean).join(', '), y, 8, font, MUTED);
    y -= 18;
    centre(`ADMIT CARD  -  ${sheet.examName.toUpperCase()}`, y, 11, bold, b.accent);
    y -= 12;
    centre(`Academic year ${sheet.yearName}`, y, 8, font, MUTED);
    y -= 20;
    const details: Array<[string, string]> = [
      ['Student', st.name],
      ['Class', sheet.className],
      ['Admission no.', st.admissionNumber],
      ['Roll no.', st.rollNumber ? String(st.rollNumber) : '-'],
      ["Father's name", st.fatherName ?? '-'],
      ['Date of birth', dmy(st.dateOfBirth)],
    ];
    for (let i = 0; i < details.length; i += 2) {
      for (const [j, [k, v]] of details.slice(i, i + 2).entries()) {
        const x = j === 0 ? M : W / 2 + 10;
        text(k, x, y, 8, font, MUTED);
        text(v, x + 78, y, 10, i === 0 && j === 0 ? bold : font);
      }
      y -= 15;
    }
    y -= 4;
    page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: 17, color: BAND });
    text('Subject', M + 6, y, 8, bold);
    text('Date', 300, y, 8, bold);
    text('Time', 450, y, 8, bold);
    y -= 17;
    // Fit the date sheet into the card; very long date sheets use a smaller line height.
    const room = y - (bottom + 58);
    const step = Math.max(9, Math.min(14, room / Math.max(sheet.papers.length, 1)));
    const size = step < 12 ? 8 : 9;
    for (const p of sheet.papers) {
      text(p.subjectName, M + 6, y, size);
      text(dmy(p.examDate, true), 300, y, size);
      text(clock(p.startsAt), 450, y, size);
      y -= step;
    }
    for (const [i, label] of ['Class teacher', 'Principal'].entries()) {
      const x = i === 0 ? M : W - M - 150;
      if (i === 1) drawSignature(page, font, b, x, bottom + 12, 150);
      page.drawLine({
        start: { x, y: bottom + 24 },
        end: { x: x + 150, y: bottom + 24 },
        thickness: 0.6,
        color: LINE,
      });
      text(label, x, bottom + 12, 8, font, MUTED);
    }
  };

  for (let i = 0; i < sheet.students.length; i += 2) {
    const page = pdf.addPage([W, H]);
    card(page, H - 24, sheet.students[i]!);
    const next = sheet.students[i + 1];
    if (next) card(page, H / 2 - 4, next);
  }
  if (!sheet.students.length) pdf.addPage([W, H]);
  return pdf.save();
}
