import { app } from './app.js';
import { config } from './config.js';
import { pool, query } from './db.js';
import { startWorker, stopWorker } from './services/eventWorker.js';

// The case pipeline registers its AI handlers before the worker starts.
if (config.PIPELINE === 'on') (await import('./services/pipeline/index.js')).registerPipeline();

if (!config.CITY_KEY) {
  console.warn('WARNING: CITY_KEY is empty. POST /events rejects every request with 401.');
}

const server = app.listen(config.PORT, '0.0.0.0', (err) => {
  if (err) {
    console.error('could not start:', err.message);
    process.exit(1);
  }
  console.log(`server listening on port ${config.PORT}`);
  query('SELECT 1').catch((e) => console.error('database not reachable:', e.message)); // warm one connection
  startWhenReady();
  // Synthetic reviews and the shadow model are prepared once at start, so the sample page answers at once.
  import('./services/mlDemo.js')
    .then(({ runDemo }) => runDemo())
    .then(({ stored }) => console.log(`shadow model ready (${stored.source}, ${stored.modelId})`))
    .catch((e) => console.error('shadow model not prepared:', e.message));
});

// The worker needs the database. Until that answers, events get no 200 and the city sends them again.
function startWhenReady() {
  startWorker().catch((e) => {
    console.error('event worker could not start, trying again:', e.message);
    setTimeout(startWhenReady, 3000);
  });
}

async function shutDown() {
  server.close();
  await stopWorker();
  await pool.end();
  process.exit(0);
}
process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
