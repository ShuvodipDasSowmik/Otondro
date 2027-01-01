// npm run train-shadow: trains the shadow model on officer reviews and stores it. Writes one model row at most.
import { pool } from '../src/db.js';
import { trainShadowModel } from '../src/services/pipeline/shadow.js';
import { MINIMUM } from '../src/services/pipeline/shadowModel.js';

try {
  const result = await trainShadowModel();
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'insufficient_data') {
    console.log(`No model stored: at least ${MINIMUM.total} reviewed decisions with ${MINIMUM.wrong} marked wrong are needed.`);
  }
  if (result.status === 'migration_pending') console.log(`No model stored: apply migration ${result.migration} first.`);
} catch (err) {
  console.error('training failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
