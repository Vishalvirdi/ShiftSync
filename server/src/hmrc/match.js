// Match HMRC employer names to your jobs: "Cafe Rosa Ltd" is your "Café Rosa".
const SUFFIXES = /\b(ltd|limited|plc|llp|inc|uk|group|stores?|the|co)\b/g;
export const normaliseEmployer = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// jobs: [{ id, employer }]. Returns the job id, or null when none (or more than one) fits.
export function matchJob(employerName, jobs) {
  const name = normaliseEmployer(employerName);
  if (!name) return null;
  const hits = jobs.filter((j) => {
    const job = normaliseEmployer(j.employer);
    return job && (job === name || name.startsWith(`${job} `) || job.startsWith(`${name} `));
  });
  return hits.length === 1 ? hits[0].id : null;
}
