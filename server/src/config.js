import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

// Local dev reads the repo-root .env; in production the variables come from the host.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  ACCESS_TOKEN_SECRET: z.string().min(16),
  REFRESH_TOKEN_SECRET: z.string().min(16),
  CITY_URL: z.url().transform((u) => u.replace(/\/+$/, '')),
  CITY_KEY: z.string().default(''),
  CITY_SOURCE: z.enum(['test_runner', 'evaluator']).default('test_runner'),
  ML_SERVER_URL: z.url().default('http://127.0.0.1:8000').transform((u) => u.replace(/\/+$/, '')),
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().default('Admin'),
  // Gemini: optional so the server still boots without them; llm.js fails clearly when one is missing.
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_API_KEY_BACKUP: z.string().default(''),
  GEMINI_MODEL_LIGHT: z.string().default(''),
  GEMINI_MODEL_MEDIUM: z.string().default(''),
  GEMINI_MODEL_HEAVY: z.string().default(''),
  GEMINI_PRICES_JSON: z.string().default(''), // {"<model id>": {"in": 0.1, "out": 0.4}}, USD per 1M tokens
  PIPELINE: z.enum(['on', 'off']).default('off'), // case pipeline AI handlers
  SHADOW_MODEL: z.enum(['on', 'off']).default('off'), // O3: a model that only watches decisions
  REVIEW_TARGET_REVIEWED: z.coerce.number().int().positive().default(738), // O3 planning estimates
  REVIEW_TARGET_WRONG: z.coerce.number().int().positive().default(185),
});

// Empty values count as unset so defaults apply.
const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''));
const parsed = schema.safeParse(env);

if (!parsed.success) {
  // Names and messages only, never values.
  const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  console.error(`Invalid environment configuration:\n${problems.join('\n')}`);
  process.exit(1);
}

export const config = parsed.data;
export const isProduction = config.NODE_ENV === 'production';
