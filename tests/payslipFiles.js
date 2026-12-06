import { PDFDocument, StandardFonts } from 'pdf-lib';

// A made-up payslip as a real PDF with text, one "Label: value" per line.
export async function payslipPdf(lines) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 790 - i * 18, size: 11, font }));
  return Buffer.from(await doc.save());
}

// Café Rosa, week 2–8 Nov 2026, paid Fri 13 Nov (a week in arrears): 30 h at £12.71.
export const ROSA_PAYSLIP = [
  'Cafe Rosa Ltd - Payslip',
  'Employee: Alex Example',
  'NI number: QQ 12 34 56 C',
  'Employer PAYE ref: 123/AB45678',
  'Pay date: 13/11/2026',
  'Period: 02/11/2026 - 08/11/2026',
  'Hours: 30.00',
  'Gross pay: £381.30',
  'Tax: £0.00',
  'National Insurance: £0.00',
  'Pension: £11.44',
  'Employer pension: £6.86',
  'Net pay: £369.86',
  'Gross to date: £5,212.40',
];

export const pdfUpload = (buffer, name = 'payslip.pdf') => ({ name, mimeType: 'application/pdf', buffer });
