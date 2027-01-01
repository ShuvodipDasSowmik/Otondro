// Tests use an in-memory Postgres instead of DATABASE_URL, and a fake city on this computer.
import { registerHooks } from 'node:module';

// Test files run side by side, each in its own process with its own fake city.
const port = 20_000 + (process.pid % 20_000);

Object.assign(process.env, {
  DATABASE_URL: 'postgresql://not-used.invalid/test',
  ACCESS_TOKEN_SECRET: 'test-only-access-secret',
  REFRESH_TOKEN_SECRET: 'test-only-refresh-secret',
  CITY_URL: `http://127.0.0.1:${port}`,
  CITY_KEY: 'test-only-key',
  CITY_SOURCE: 'test_runner',
  NODE_ENV: 'test',
});

const testDb = new URL('./testDb.js', import.meta.url).href;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith('/db.js') ? { url: testDb, shortCircuit: true } : next(specifier, context),
});
