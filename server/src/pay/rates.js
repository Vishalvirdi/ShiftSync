// The pay rate in force on a date: the newest rate whose effectiveFrom is on or before it.
// rates: [{ ratePence, effectiveFrom: 'YYYY-MM-DD' }]. null if the date is before every rate.
export function rateOn(rates, date) {
  let best = null;
  for (const r of rates) {
    if (r.effectiveFrom <= date && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  }
  return best ? best.ratePence : null;
}
