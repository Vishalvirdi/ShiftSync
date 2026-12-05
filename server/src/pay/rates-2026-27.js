// UK rates for the 2026/27 tax year (6 Apr 2026 – 5 Apr 2027), England, Wales and NI.
// Checked 3 Dec 2026 against GOV.UK and LITRG. Update every April: copy this file to
// rates-YYYY-YY.js and change the numbers. All money in pence.

export const TAX_YEAR = '2026/27';

// Income tax (annual). Scottish bands are not supported yet.
export const PERSONAL_ALLOWANCE = 1_257_000; // £12,570
export const BASIC_RATE_BAND = 3_770_000; // 20% on the next £37,700
export const HIGHER_RATE_LIMIT = 11_257_000; // 40% on income up to £112,570 above the allowance (£125,140 total)
export const RATES_BP = { basic: 2000, higher: 4000, additional: 4500 };

// Employee National Insurance (Class 1, category A), per pay period.
// 8% between the primary threshold and the upper earnings limit, 2% above.
export const NI_BP = { main: 800, upper: 200 };
export const NI_THRESHOLDS = {
  WEEKLY: { primary: 24_200, upper: 96_700 },
  FORTNIGHTLY: { primary: 48_400, upper: 193_400 },
  FOUR_WEEKLY: { primary: 96_700, upper: 386_700 },
  MONTHLY: { primary: 104_800, upper: 418_900 },
};

// Auto-enrolment qualifying earnings band, per pay period (annual £6,240 – £50,270).
export const PENSION_BAND = {
  WEEKLY: { lower: 12_000, upper: 96_700 },
  FORTNIGHTLY: { lower: 24_000, upper: 193_400 },
  FOUR_WEEKLY: { lower: 48_000, upper: 386_700 },
  MONTHLY: { lower: 52_000, upper: 418_900 },
};
export const RELIEF_AT_SOURCE_BP = 2000; // the provider claims 20% basic-rate relief

export const PERIODS_PER_YEAR = { WEEKLY: 52, FORTNIGHTLY: 26, FOUR_WEEKLY: 13, MONTHLY: 12 };

// National Minimum Wage / National Living Wage, per hour, from each 1 April.
// Bands: 21 and over, 18–20, under 18 (also the apprentice rate).
export const MINIMUM_WAGE = [
  { from: '2025-04-01', bands: [{ minAge: 21, pence: 1221 }, { minAge: 18, pence: 1000 }, { minAge: 0, pence: 755 }] },
  { from: '2026-04-01', bands: [{ minAge: 21, pence: 1271 }, { minAge: 18, pence: 1085 }, { minAge: 0, pence: 800 }] },
];
