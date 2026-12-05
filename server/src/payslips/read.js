import sharp from 'sharp';
import { extractText } from 'unpdf';
import { HttpError } from '../lib/errors.js';
import { readPayslip, ReadError } from '../ai/gemini.js';
import { redact } from './redact.js';
import { sniffFileType, isImage } from './fileType.js';
import { parseDate, parseHours, parseMoney } from './parse.js';

const MAX_IMAGE_SIDE = 2000;

// Photos: turned the right way up, shrunk, and re-saved without metadata (EXIF, location).
export async function prepareFile(buf) {
  const kind = sniffFileType(buf);
  if (!kind) throw new HttpError(415, 'Upload a PDF, JPEG or PNG');
  if (!isImage(kind.type)) return { buffer: buf, type: kind.type, ext: kind.ext };
  try {
    const img = sharp(buf, { limitInputPixels: 50_000_000 }).rotate().resize(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE, { fit: 'inside', withoutEnlargement: true });
    const buffer = kind.type === 'image/png' ? await img.png({ compressionLevel: 9 }).toBuffer() : await img.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
    return { buffer, type: kind.type, ext: kind.ext };
  } catch {
    throw new HttpError(400, "That image couldn't be opened");
  }
}

export async function pdfText(buf) {
  try {
    const { text } = await extractText(new Uint8Array(buf), { mergePages: true });
    return text.trim();
  } catch {
    throw new HttpError(400, "That PDF couldn't be opened (is it password protected?)");
  }
}

const money = (r, k) => parseMoney(r[k]?.value);
const sum = (values, parse) => {
  const parsed = values.map(parse);
  return parsed.length && parsed.every((v) => v != null) ? parsed.reduce((a, b) => a + b, 0) : null;
};

// Reader text -> figures in pence/minutes/ISO dates, plus quotes (blanked again, in case).
export function toFigures(r) {
  const figures = {
    payDate: parseDate(r.payDate?.value),
    periodStart: parseDate(r.periodStart?.value),
    periodEnd: parseDate(r.periodEnd?.value),
    paidMinutes: r.hours?.values?.length ? sum(r.hours.values, parseHours) : null,
    grossPence: money(r, 'grossPay'),
    taxPence: money(r, 'tax'),
    niPence: money(r, 'nationalInsurance'),
    pensionPence: money(r, 'pension'),
    employerPensionPence: money(r, 'employerPension'),
    otherDeductionsPence: r.otherDeductions?.values?.length ? sum(r.otherDeductions.values, parseMoney) : null,
    netPence: money(r, 'netPay'),
    ytdGrossPence: money(r, 'ytdGross'),
    ytdTaxPence: money(r, 'ytdTax'),
    ytdNiPence: money(r, 'ytdNi'),
  };
  const Q = {
    payDate: 'payDate', periodStart: 'periodStart', periodEnd: 'periodEnd', paidMinutes: 'hours', grossPence: 'grossPay',
    taxPence: 'tax', niPence: 'nationalInsurance', pensionPence: 'pension', employerPensionPence: 'employerPension',
    otherDeductionsPence: 'otherDeductions', netPence: 'netPay', ytdGrossPence: 'ytdGross', ytdTaxPence: 'ytdTax', ytdNiPence: 'ytdNi',
  };
  const quotes = {};
  for (const [field, key] of Object.entries(Q)) if (r[key]?.quote) quotes[field] = redact(r[key].quote).slice(0, 200);
  return { figures, quotes };
}

// Read figures from an uploaded (already prepared) file. Failing to read is not an error:
// you get an empty form to fill in, with the reason.
export async function readFigures({ buffer, type }) {
  const text = type === 'application/pdf' ? redact(await pdfText(buffer)) : '';
  try {
    const { readBy, reading } = await readPayslip(text ? { text } : { file: buffer, mimeType: type });
    return { readBy, readError: null, ...toFigures(reading) };
  } catch (err) {
    if (!(err instanceof ReadError)) throw err;
    return { readBy: 'none', readError: err.message, figures: {}, quotes: {} };
  }
}
