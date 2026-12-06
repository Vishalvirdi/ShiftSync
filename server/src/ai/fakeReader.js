// AI_MODE=fake: a predictable stand-in for Gemini, used by tests. It reads "Label: value"
// lines from payslip text and answers in exactly the shape Gemini does.
const LABELS = {
  payDate: /^pay date/i,
  grossPay: /^gross pay/i,
  tax: /^(paye )?tax\b/i,
  nationalInsurance: /^(national insurance|ni)\s*:/i,
  pension: /^pension\b|^employee pension/i,
  employerPension: /^employer pension/i,
  netPay: /^net pay/i,
  ytdGross: /^gross to date|^ytd gross/i,
  ytdTax: /^tax to date|^ytd tax/i,
  ytdNi: /^ni to date|^ytd ni/i,
};
const LISTS = { hours: /^hours\b|^overtime hours/i, otherDeductions: /^student loan|^union|^other deduction/i };

export function fakeReadPayslip({ text }) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const valueOf = (line) => line.split(/:\s*/).slice(1).join(':').trim() || null;
  const out = {};
  for (const [key, re] of Object.entries(LABELS)) {
    const line = lines.find((l) => re.test(l));
    out[key] = { value: line ? valueOf(line) : null, quote: line ?? null };
  }
  for (const [key, re] of Object.entries(LISTS)) {
    const found = lines.filter((l) => re.test(l));
    out[key] = { values: found.map(valueOf).filter(Boolean), quote: found.join('; ') || null };
  }
  const period = lines.find((l) => /^(pay )?period\b/i.test(l));
  const [from, to] = period ? valueOf(period).split(/\s+(?:-|–|to)\s+/) : [];
  out.periodStart = { value: from ?? null, quote: period ?? null };
  out.periodEnd = { value: to ?? null, quote: period ?? null };
  return out;
}
