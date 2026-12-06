// Blank out the National Insurance number and the employer's PAYE references before any
// payslip text is sent to the AI or saved. Matches HMRC's formats.

// NI number: two letters, six digits, one letter A–D (spaces allowed), e.g. QQ 12 34 56 C.
// Any two letters: better to blank a look-alike than miss a real (or made-up "QQ") number.
const NI = /\b[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/gi;
// Employer PAYE reference: 3-digit tax office, slash, up to 10 letters/digits, e.g. 123/AB45678.
const PAYE_REF = /\b\d{3} ?\/ ?[A-Z0-9]{1,10}\b/gi;
// Accounts Office reference: 123PA00012345 (13 characters, last may be X).
const ACCOUNTS_OFFICE_REF = /\b\d{3}P[A-Z]\d{7}[0-9X]\b/gi;

export const NI_MASK = '[NI number]';
export const REF_MASK = '[employer ref]';

export function redact(text) {
  if (text == null) return text;
  return String(text)
    .replace(ACCOUNTS_OFFICE_REF, REF_MASK)
    .replace(NI, NI_MASK)
    .replace(PAYE_REF, REF_MASK);
}
