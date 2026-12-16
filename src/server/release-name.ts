import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

// Frees a name whose owner lost their browser data. Position and items stay.
const name = process.argv[2] ?? '';
if (!/^[A-Za-z0-9_-]{3,16}$/.test(name)) {
  console.error('Use: release-name <player name>');
  process.exit(1);
}
appendFileSync(join(process.env.BURROW_DATA ?? 'data', 'release.txt'), name + '\n');
console.log(`Asked the server to release ${name}. See its log for the result.`);
