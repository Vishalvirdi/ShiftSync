import { HttpError } from '../lib/errors.js';

// Parse with a Zod schema or throw a 400 listing what was wrong.
export function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new HttpError(400, 'Invalid request', details);
  }
  return result.data;
}
