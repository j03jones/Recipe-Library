// A photo of a purveyor's invoice (Sysco, SGC, Ben E. Keith, US Foods...) for the supplier price import. Some
// kitchens only have the paper invoice from the truck, so the phone's camera stands in for a CSV or PDF.
// Tesseract.js (open source) reads the text on the device: the photo never leaves it, and there is no charge
// per photo. The reader (about 3 MB, the same one "Scan a printed recipe" uses) is fetched from jsDelivr the
// first time, then the browser keeps it. The text is tidied of the usual misreads (S for $, O for 0, a comma
// for the decimal point) and then read line by line exactly like a PDF invoice (invoice.js). Nothing is
// saved from a photo until the person has checked every line in the import panel.
import { invoiceRows } from './invoice.js';

export const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';
const MAX_SIDE = 2400;                 // big enough for small invoice print, small enough for a phone's memory
const MAX_PHOTOS = 10;

/** True for the bytes of a photo (JPEG, PNG, WebP, HEIC/HEIF, GIF, BMP). */
export function isPhoto(bytes, type = '') {
  const b = bytes || [];
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;                                   // JPEG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true;                  // PNG
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return true;   // RIFF....WEBP
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true;                                   // GIF
  if (b[0] === 0x42 && b[1] === 0x4d) return true;                                                    // BMP
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return true;                  // ftyp: HEIC/HEIF from iPhones
  return /^image\//i.test(type);
}

// letters a scan often reads in place of digits, inside something that is otherwise a number
const AS_DIGIT = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', i: '1', '|': '1', '!': '1', S: '5', s: '5', B: '8', Z: '2', z: '2' };

/**
 * One token tidied when it is plainly money or a quantity with misread characters: "S12.5O" -> "12.50",
 * "$1,234,56" -> "1234.56", "12,50" -> "12.50", "1O.OO" -> "10.00". Words ("SOLID", "OIL") are left alone.
 */
export function fixNumber(tok) {
  let t = String(tok);
  // a leading S or $ before a price ("S12.50", "$12.50"); S5.00 keeps its digits
  const m = t.match(/^[S$§]+(?=[\dOoIl][\dOoIlSBZ.,]*[.,][\dOoIlSBZ]{2}$)/);
  if (m) t = t.slice(m[0].length);
  // only digits, a few look-alike letters and separators, ending in two decimals: a price
  const D = '[\\dOoDQlIi|!SsBZz]';
  if (!new RegExp(`^${D}+(?:[.,]${D}{3})*(?:\\.${D}{2,3}|,${D}{2})$`).test(t)) return tok;   // "1,000" is a thousand, left alone
  if ((t.match(/\d/g) || []).length < Math.ceil(t.replace(/[.,]/g, '').length / 2)) return tok;   // mostly letters: a word
  t = t.replace(/[OoDQlIi|!SsBZz]/g, (c) => AS_DIGIT[c] ?? c);
  // the last separator before two (or three) digits is the decimal point; any others group thousands
  const at = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  return `${t.slice(0, at).replace(/[.,]/g, '')}.${t.slice(at + 1)}`;
}

/**
 * The text of an invoice photo tidied for invoice.js: stray bars and rules gone, prices mended ("12 . 50"
 * and "12. 50" joined, "S12,5O" -> "12.50"), and lines of only symbols dropped. Pure, tested in Node.
 */
export function cleanInvoiceText(text) {
  return String(text || '').replace(/\r/g, '').split('\n').map((raw) => {
    let line = raw.replace(/[|¦‖]+(?=\s|$)|(?<=\s|^)[|¦‖]+/g, ' ')        // table rules read as bars
      .replace(/[—–_~=]{2,}/g, ' ')                                        // ruled lines
      .replace(/[“”"'`‘’]/g, (c, i, s) => (/\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '') ? '.' : ''))   // 12'50: a speck read as a quote
      .replace(/(\d)\s*([.,])\s+(\d{2})(?!\d)/g, '$1$2$3')                // "12. 50", "12 . 50"
      .replace(/(\d)\s+([.,])(\d{2})(?!\d)/g, '$1$2$3')                    // "12 .50"
      .replace(/\$\s+(?=\d)/g, '$');                                       // "$ 12.50"
    line = line.split(/(\s+)/).map((tok) => (/\s/.test(tok) ? tok : fixNumber(tok))).join('');
    return /[A-Za-z0-9]/.test(line) ? line.replace(/\s+$/, '') : '';
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The product lines read from the text of one or more invoice photos, as rows for supplier.js (marked as a photo). */
export function photoRows(text) {
  const rows = invoiceRows(cleanInvoiceText(text));
  rows.photo = true;
  return rows;
}

// A photo made smaller (phones take 12 MP or more) and grey, upright as taken, for a faster, steadier read.
async function prepare(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    throw new Error(/hei[cf]/i.test(`${file.type} ${file.name}`)
      ? 'This browser can’t open HEIC photos. On an iPhone, choose the photo from the app (it is sent as a JPEG), or set the camera to “Most Compatible”.'
      : 'That photo could not be opened. Try taking it again, or use a JPEG or PNG.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), hgt = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = hgt;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = 'grayscale(1) contrast(1.25)';
  ctx.drawImage(bmp, 0, 0, w, hgt);
  bmp.close?.();
  return canvas;
}

/**
 * The text of invoice photos (several pages of one invoice, in order), read on the device. onProgress gets
 * 0..1 across all of them. Throws with a message to show.
 */
export async function readInvoicePhotos(files, onProgress) {
  const list = [...files].slice(0, MAX_PHOTOS);
  let mod;
  try { mod = await import(TESSERACT); } catch { throw new Error('The photo reader could not be loaded. Check your connection and try again.'); }
  const createWorker = mod.createWorker || mod.default?.createWorker;
  let page = 0;
  const worker = await createWorker('eng', 1, {
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.((page + m.progress) / list.length); },
  });
  try {
    // a block of text lines, keeping the gaps between columns: invoices are tables, not paragraphs
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const texts = [];
    for (; page < list.length; page++) {
      const { data } = await worker.recognize(await prepare(list[page]));
      texts.push(data.text || '');
    }
    return texts.join('\n\n');
  } finally {
    await worker.terminate();
  }
}

/** Invoice photos as rows for the supplier import. */
export async function readInvoicePhotoRows(files, onProgress) {
  const text = await readInvoicePhotos(files, onProgress);
  if (!text.replace(/\s/g, '')) throw new Error('No writing was found in that photo. Take it again in good light, flat and filling the frame.');
  return photoRows(text);
}
