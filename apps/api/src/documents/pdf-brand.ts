import { rgb } from 'pdf-lib';
import type { PDFDocument, PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';

/** The school's look on printed documents (see document_themes). */
export interface Brand {
  accent: string;
  headerLine: string;
  footerText: string;
  principalName: string;
  logo: { bytes: Buffer; type: string } | null;
  signature: { bytes: Buffer; type: string } | null;
}

export const PLAIN_BRAND: Brand = {
  accent: '#1f3a8a',
  headerLine: '',
  footerText: '',
  principalName: '',
  logo: null,
  signature: null,
};

export interface EmbeddedBrand {
  brand: Brand;
  accent: RGB;
  logo: PDFImage | null;
  signature: PDFImage | null;
}

export const hexToRgb = (hex: string): RGB => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return rgb(0.12, 0.23, 0.54);
  return rgb(parseInt(m[1]!, 16) / 255, parseInt(m[2]!, 16) / 255, parseInt(m[3]!, 16) / 255);
};

const embedImage = async (pdf: PDFDocument, img: Brand['logo']): Promise<PDFImage | null> => {
  if (!img) return null;
  try {
    return img.type === 'image/png' ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
  } catch {
    // A damaged image must not stop the document from printing.
    return null;
  }
};

export async function embedBrand(pdf: PDFDocument, brand: Brand = PLAIN_BRAND) {
  return {
    brand,
    accent: hexToRgb(brand.accent),
    logo: await embedImage(pdf, brand.logo),
    signature: await embedImage(pdf, brand.signature),
  } satisfies EmbeddedBrand;
}

/** Draws an image inside a box, keeping its shape; `top` is the box's top edge. */
export function drawFitted(
  page: PDFPage,
  img: PDFImage,
  x: number,
  top: number,
  maxW: number,
  maxH: number,
  align: 'left' | 'center' | 'right' = 'left',
) {
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const dx = align === 'center' ? (maxW - w) / 2 : align === 'right' ? maxW - w : 0;
  page.drawImage(img, { x: x + dx, y: top - h, width: w, height: h });
  return { width: w, height: h };
}

/** Standard PDF fonts only cover Latin text; anything else is replaced. */
export const latin = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[‒-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .trim();

/** The footer line, centred at the bottom of the page. */
export function drawFooter(page: PDFPage, font: PDFFont, b: EmbeddedBrand, y = 22) {
  const t = latin(b.brand.footerText);
  if (!t) return;
  const size = 8;
  const w = font.widthOfTextAtSize(t, size);
  page.drawText(t, {
    x: (page.getWidth() - w) / 2,
    y,
    size,
    font,
    color: rgb(0.4, 0.44, 0.5),
  });
}

/**
 * The principal's signature image and name above a signature label at (x, y). Returns nothing;
 * the caller draws its own label line.
 */
export function drawSignature(
  page: PDFPage,
  font: PDFFont,
  b: EmbeddedBrand,
  x: number,
  y: number,
  width = 140,
) {
  if (b.signature) drawFitted(page, b.signature, x, y + 38, width, 24, 'left');
  const name = latin(b.brand.principalName);
  if (name) page.drawText(name, { x, y: y + 2, size: 8, font, color: rgb(0.1, 0.12, 0.16) });
}

/**
 * A letterhead: logo on the left, school name and address centred, the theme's header line,
 * and an accent rule. Returns the y below it.
 */
export function drawLetterhead(
  page: PDFPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  b: EmbeddedBrand,
  head: { schoolName: string; address: string },
  top = 800,
  margin = 40,
) {
  const W = page.getWidth();
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.44, 0.5);
  const centre = (s: string, y: number, size: number, f: PDFFont, color = ink) => {
    const t = latin(s);
    if (!t) return;
    page.drawText(t, { x: (W - f.widthOfTextAtSize(t, size)) / 2, y, size, font: f, color });
  };
  if (b.logo) drawFitted(page, b.logo, margin, top + 14, 64, 56);
  let y = top - 4;
  centre(head.schoolName, y, 18, fonts.bold, b.accent);
  y -= 15;
  centre(head.address, y, 9, fonts.regular, muted);
  if (b.brand.headerLine) {
    y -= 12;
    centre(b.brand.headerLine, y, 9, fonts.regular, muted);
  }
  y = Math.min(y - 12, top - 48);
  page.drawLine({
    start: { x: margin, y },
    end: { x: W - margin, y },
    thickness: 1.2,
    color: b.accent,
  });
  return y;
}
