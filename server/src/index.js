import { app } from './app.js';
import { config } from './config.js';
import { query } from './db.js';

if (!config.CITY_KEY) {
  console.warn('WARNING: CITY_KEY is empty. POST /events rejects every request with 401.');
}

app.listen(config.PORT, '0.0.0.0', (err) => {
  if (err) {
    console.error('could not start:', err.message);
    process.exit(1);
  }
  console.log(`server listening on port ${config.PORT}`);
  query('SELECT 1').catch((e) => console.error('database not reachable:', e.message)); // warm one connection
});
