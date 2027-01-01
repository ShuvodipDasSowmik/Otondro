// City time for each run. The clock never waits, so deadlines are worked out from the last known time.
import { getRun } from './cityClient.js';

const CITY_OFFSET_MS = 6 * 60 * 60_000; // city times end in +06:00
const clocks = new Map(); // runPk -> { cityMs, realMs, secondsPerMinute }

export function setClock(runPk, { at, secondsPerMinute }, realMs = Date.now()) {
  clocks.set(runPk, { cityMs: Date.parse(at), realMs, secondsPerMinute });
}

// Asks the city what time it is: right even when we learn about the run late (after a restart).
export async function syncClock(run) {
  const { at } = await getRun(run.run_id);
  setClock(run.id, { at, secondsPerMinute: run.seconds_per_minute });
}

const toCityTime = (ms) => `${new Date(ms + CITY_OFFSET_MS).toISOString().slice(0, 19)}+06:00`;

export const addMinutes = (cityTime, minutes) => toCityTime(Date.parse(cityTime) + minutes * 60_000);

const cityMsNow = (clock) => clock.cityMs + ((Date.now() - clock.realMs) * 60) / clock.secondsPerMinute;

export function cityNow(runPk) {
  const clock = clocks.get(runPk);
  return clock ? toCityTime(cityMsNow(clock)) : null;
}

// Real milliseconds until a city time. Negative when it has passed, null when the clock isn't known.
export function realMsUntil(runPk, cityTime) {
  const clock = clocks.get(runPk);
  if (!clock || !cityTime) return null;
  return ((Date.parse(cityTime) - cityMsNow(clock)) * clock.secondsPerMinute) / 60;
}
