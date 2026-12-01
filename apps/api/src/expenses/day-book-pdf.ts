import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { latin } from '../documents/pdf-brand.js';

interface DayBookData {
  date: string;
  school: string;
  campus: string;
  income: Array<{ ref: string; party: string; mode: string; amount: number }>;
  outgo: Array<{ ref: string; party: string; category: string; mode: string; amount: number }>;
  totals: {
    income: number;
    expense: number;
    net: number;
    cashIn: number;
    cashOut: number;
    deposited: number;
    cashNet: number;
    bankIn: number;
    bankOut: number;
  };
}

const rs = (paise: number) =>
  `${paise < 0 ? '-' : ''}Rs. ${(Math.abs(paise) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
const dmy = (iso: string) => iso.split('-').reverse().join('-');
const MODE: Record<string, string> = {
  cash: 'Cash',
  cheque: 'Cheque',
  dd: 'DD',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  online: 'Online',
};

/** The Day Book on A4: totals first, then each receipt and each payment. */
export async function renderDayBookPdf(d: DayBookData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(`Day book ${d.date}`));
  pdf.setProducer('School ERP');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28;
  const M = 40;
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.44, 0.5);
  let page: PDFPage = pdf.addPage([W, 841.89]);
  let y = 800;
  const text = (s: string, x: number, size = 9, f: PDFFont = font, color = ink) =>
    page.drawText(latin(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 9, f: PDFFont = font) => {
    const t = latin(s);
    page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y, size, font: f, color: ink });
  };
  const fit = (s: string, max: number, f: PDFFont = font, size = 9) => {
    let t = latin(s);
    while (t && f.widthOfTextAtSize(t, size) > max) t = t.slice(0, -2);
    return t === latin(s) ? t : `${t}.`;
  };
  const need = (h: number) => {
    if (y - h < 50) {
      page = pdf.addPage([W, 841.89]);
      y = 800;
    }
  };

  text(d.school, M, 16, bold);
  y -= 16;
  text(`${d.campus}  -  Day book for ${dmy(d.date)}`, M, 10, font, muted);
  y -= 26;
  const t = d.totals;
  const tiles: Array<[string, string]> = [
    ['Received', rs(t.income)],
    ['Paid out', rs(t.expense)],
    [t.net >= 0 ? 'Surplus' : 'Deficit', rs(t.net)],
  ];
  tiles.forEach(([k, v], i) => {
    const x = M + i * ((W - 2 * M) / 3);
    page.drawRectangle({
      x,
      y: y - 26,
      width: (W - 2 * M) / 3 - 8,
      height: 40,
      color: rgb(0.95, 0.96, 0.97),
    });
    page.drawText(latin(k), { x: x + 8, y: y, size: 8, font, color: muted });
    page.drawText(latin(v), { x: x + 8, y: y - 16, size: 12, font: bold, color: ink });
  });
  y -= 46;
  text(
    `Cash: in ${rs(t.cashIn)}, out ${rs(t.cashOut)}, deposited ${rs(t.deposited)}, net ${rs(t.cashNet)}.   Bank: in ${rs(t.bankIn)}, out ${rs(t.bankOut)}.`,
    M,
    8,
    font,
    muted,
  );
  y -= 24;

  const section = (
    title: string,
    rows: Array<{ ref: string; party: string; detail: string; mode: string; amount: number }>,
    total: number,
  ) => {
    need(40);
    text(title, M, 11, bold);
    y -= 16;
    page.drawRectangle({
      x: M,
      y: y - 5,
      width: W - 2 * M,
      height: 17,
      color: rgb(0.95, 0.96, 0.97),
    });
    text('Number', M + 4, 8, bold);
    text('Student / payee', M + 130, 8, bold);
    text('Details', M + 280, 8, bold);
    text('Mode', M + 400, 8, bold);
    right('Amount', W - M - 4, 8, bold);
    y -= 17;
    if (!rows.length) {
      text('None', M + 4, 9, font, muted);
      y -= 14;
    }
    for (const r of rows) {
      need(14);
      text(fit(r.ref, 120), M + 4);
      text(fit(r.party, 145), M + 130);
      text(fit(r.detail, 115), M + 280);
      text(fit(MODE[r.mode] ?? r.mode, 70), M + 400);
      right(rs(r.amount), W - M - 4);
      y -= 13;
    }
    page.drawLine({
      start: { x: M, y: y + 9 },
      end: { x: W - M, y: y + 9 },
      thickness: 0.5,
      color: muted,
    });
    y -= 4;
    text('Total', M + 4, 9, bold);
    right(rs(total), W - M - 4, 9, bold);
    y -= 26;
  };
  section(
    'Received',
    d.income.map((r) => ({ ...r, detail: 'Fee' })),
    t.income,
  );
  section(
    'Paid out',
    d.outgo.map((r) => ({
      ref: r.ref,
      party: r.party,
      detail: r.category,
      mode: r.mode,
      amount: r.amount,
    })),
    t.expense,
  );
  return pdf.save();
}
