import { mkdir, open, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Writes a new file first and then swaps it in: a crash leaves the old file or the new one. */
export async function writeSafely(path: string, data: Buffer | string, temp = path + '.tmp'): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const f = await open(temp, 'w');
  try {
    await f.writeFile(data);
    await f.sync();
  } finally {
    await f.close();
  }
  await rename(temp, path);
}
