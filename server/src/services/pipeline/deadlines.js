// PART A (intake + investigation): every wait has a deadline. Called by the worker's 10 s sweep for each active run.

/** @param {{id: string, run_id: string, seconds_per_minute: number|null}} run calls advanceCase for passed deadlines. */
export async function checkDeadlines(run) {}
