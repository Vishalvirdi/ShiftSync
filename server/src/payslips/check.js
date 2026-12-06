// Checks done in code, never by the AI.

export const DEDUCTION_FIELDS = ['taxPence', 'niPence', 'pensionPence', 'otherDeductionsPence'];
export const DIFFERENCE_LIMIT_PENCE = 100; // flag shifts-vs-payslip differences over £1

// Gross minus deductions must equal net pay, to the penny.
export function checkAddsUp(f) {
  if (f.grossPence == null || f.netPence == null) return { status: 'MISSING', deductionsPence: null, differencePence: null };
  const deductionsPence = DEDUCTION_FIELDS.reduce((t, k) => t + (f[k] ?? 0), 0);
  const differencePence = f.grossPence - deductionsPence - f.netPence;
  return { status: differencePence === 0 ? 'OK' : 'MISMATCH', deductionsPence, differencePence };
}

// Logged shifts vs what the payslip paid. Positive difference = paid less than you logged.
export function compareWithShifts(logged, paid) {
  const minutesDiff = paid.minutes == null ? null : logged.minutes - paid.minutes;
  const grossDiff = paid.grossPence == null ? null : logged.grossPence - paid.grossPence;
  return {
    logged,
    paid,
    differenceMinutes: minutesDiff,
    differencePence: grossDiff,
    flagged: grossDiff != null && Math.abs(grossDiff) > DIFFERENCE_LIMIT_PENCE,
  };
}
