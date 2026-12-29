// Fails when a dependency has a licence that was not reviewed. Reads the lockfile, needs no packages.
import { readFileSync } from 'node:fs';

const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'BlueOak-1.0.0', 'Python-2.0', 'CC0-1.0']);
// Build tools only, never shipped to users.
const ALLOWED_DEV_ONLY = new Set(['MPL-2.0', 'Unlicense']);

const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const problems = Object.entries(packages)
  .filter(([path]) => path !== '')
  .filter(([, p]) => !ALLOWED.has(p.license) && !(p.dev && ALLOWED_DEV_ONLY.has(p.license)))
  .map(([path, p]) => `${path}: ${p.license ?? 'no licence field'}`);

if (problems.length > 0) {
  console.error(`Licences to review:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`${Object.keys(packages).length - 1} packages, all licences allowed.`);
