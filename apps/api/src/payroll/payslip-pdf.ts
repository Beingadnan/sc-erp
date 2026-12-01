import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { schema } from '@school-erp/db';
import { rupeesInWords } from '@school-erp/validation';
import {
  drawFooter,
  drawLetterhead,
  drawSignature,
  embedBrand,
  latin,
} from '../documents/pdf-brand.js';
import type { Brand } from '../documents/pdf-brand.js';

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
const rs = (p: number) =>
  (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface PayslipPrint {
  school: string;
  address: string;
  month: string;
  draft: boolean;
  detail: schema.PayslipDetail;
  workingDays: number;
  lopDays: number;
  gross: number;
  deductions: number;
  net: number;
  bank: string | null;
  pan: string | null;
}

/** A one-page salary slip: earnings beside deductions, then net pay in figures and words. */
export async function renderPayslipPdf(s: PayslipPrint, brand: Brand): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const [y4, m2] = s.month.split('-').map(Number);
  const monthName = `${MONTHS[(m2 ?? 1) - 1]} ${y4}`;
  pdf.setTitle(latin(`Payslip ${monthName} - ${s.detail.name}`));
  pdf.setProducer('School ERP');
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const b = await embedBrand(pdf, brand);
  const W = page.getWidth();
  const M = 40;
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.44, 0.5);
  const text = (t: string, x: number, y: number, size = 10, f = font, color = ink) =>
    page.drawText(latin(t) || '-', { x, y, size, font: f, color });
  const right = (t: string, xr: number, y: number, size = 10, f = font) => {
    const v = latin(t);
    page.drawText(v, { x: xr - f.widthOfTextAtSize(v, size), y, size, font: f, color: ink });
  };

  let y = drawLetterhead(
    page,
    { regular: font, bold },
    b,
    { schoolName: s.school, address: s.address },
    800,
    M,
  );
  y -= 22;
  const title = `SALARY SLIP - ${monthName.toUpperCase()}`;
  text(title, (W - bold.widthOfTextAtSize(title, 13)) / 2, y, 13, bold, b.accent);
  if (s.draft) {
    y -= 14;
    const d = 'DRAFT - not yet approved';
    text(d, (W - bold.widthOfTextAtSize(d, 9)) / 2, y, 9, bold, rgb(0.75, 0.1, 0.1));
  }
  y -= 26;
  const info: Array<[string, string]> = [
    ['Name', s.detail.name],
    ['Designation', s.detail.designation],
    ['Employee code', s.detail.employeeCode ?? '-'],
    ['PAN', s.pan ?? '-'],
    ['Days paid on', `${s.workingDays}${s.lopDays ? `, loss of pay ${s.lopDays}` : ''}`],
    ['Bank', s.bank ?? '-'],
  ];
  for (let i = 0; i < info.length; i += 2) {
    for (const [j, [k, v]] of info.slice(i, i + 2).entries()) {
      const x = j === 0 ? M : W / 2 + 10;
      text(k, x, y, 9, font, muted);
      text(v, x + 85, y, 10, i === 0 && j === 0 ? bold : font);
    }
    y -= 16;
  }
  y -= 8;
  const colW = (W - 2 * M - 16) / 2;
  const L = M;
  const R = M + colW + 16;
  page.drawRectangle({ x: L, y: y - 6, width: colW, height: 20, color: rgb(0.95, 0.96, 0.97) });
  page.drawRectangle({ x: R, y: y - 6, width: colW, height: 20, color: rgb(0.95, 0.96, 0.97) });
  text('Earnings', L + 6, y, 9, bold);
  right('Rs.', L + colW - 6, y, 9, bold);
  text('Deductions', R + 6, y, 9, bold);
  right('Rs.', R + colW - 6, y, 9, bold);
  y -= 20;
  const rows = Math.max(s.detail.earnings.length, s.detail.deductions.length);
  for (let i = 0; i < rows; i++) {
    const e = s.detail.earnings[i];
    const d = s.detail.deductions[i];
    if (e) {
      text(e.label, L + 6, y);
      right(rs(e.amount), L + colW - 6, y);
    }
    if (d) {
      text(d.label, R + 6, y);
      right(rs(d.amount), R + colW - 6, y);
    }
    y -= 16;
  }
  page.drawLine({
    start: { x: M, y: y + 10 },
    end: { x: W - M, y: y + 10 },
    thickness: 0.6,
    color: muted,
  });
  y -= 4;
  text('Gross pay', L + 6, y, 10, bold);
  right(rs(s.gross), L + colW - 6, y, 10, bold);
  text('Total deductions', R + 6, y, 10, bold);
  right(rs(s.deductions), R + colW - 6, y, 10, bold);
  y -= 32;
  page.drawRectangle({
    x: M,
    y: y - 10,
    width: W - 2 * M,
    height: 30,
    borderColor: b.accent,
    borderWidth: 1,
  });
  text('Net pay', M + 10, y, 12, bold);
  right(`Rs. ${rs(s.net)}`, W - M - 10, y, 12, bold);
  y -= 28;
  text(rupeesInWords(s.net), M, y, 9, font, muted);
  if (s.detail.employer.length) {
    y -= 22;
    text(
      `Paid by the school in addition: ${s.detail.employer.map((e) => `${e.label} Rs. ${rs(e.amount)}`).join(', ')}`,
      M,
      y,
      8,
      font,
      muted,
    );
  }
  for (const n of s.detail.notes) {
    y -= 14;
    text(n, M, y, 8, font, muted);
  }
  drawSignature(page, font, b, W - M - 170, 110, 170);
  page.drawLine({
    start: { x: W - M - 170, y: 106 },
    end: { x: W - M, y: 106 },
    thickness: 0.6,
    color: muted,
  });
  text('Authorised signatory', W - M - 170, 94, 8, font, muted);
  text('This is a computer-generated salary slip.', M, 94, 8, font, muted);
  drawFooter(page, font, b, 36);
  return pdf.save();
}
