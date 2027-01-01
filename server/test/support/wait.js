import { setTimeout as sleep } from 'node:timers/promises';

export async function until(check, what) {
  for (let i = 0; i < 400; i++) {
    const value = await check();
    if (value) return value;
    await sleep(25);
  }
  throw new Error(`waited too long for: ${what}`);
}
