import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { isProduction } from './config.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { healthLimit } from './middleware/rateLimit.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import bankDocumentRoutes from './routes/bankDocuments.js';
import bankPortalRoutes from './routes/bankPortal.js';
import bankRoutes from './routes/banks.js';
import eventRoutes from './routes/events.js';
import mlDemoRoutes from './routes/mlDemo.js';

const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));

export const app = express();

if (isProduction) app.set('trust proxy', 1); // Render's proxy: rate limit by real client IP

app.use(helmet({ contentSecurityPolicy: false })); // the SPA loads Google Fonts

app.use((req, res, next) => {
  const start = performance.now();
  const path = req.originalUrl.split('?')[0];
  res.on('finish', () => {
    console.log(`${req.method} ${path} ${res.statusCode} ${Math.round(performance.now() - start)}ms`);
  });
  next();
});

app.get('/health', healthLimit, (req, res) => res.json({ status: 'ok' }));

app.use('/events', eventRoutes); // parses its own body, after the key check

app.use('/api', express.json({ limit: '1mb' }), cookieParser());
app.use('/api/auth', authRoutes);
app.use('/api/banks', bankRoutes);
app.use('/api/bank/documents', bankDocumentRoutes);
app.use('/api/bank', bankPortalRoutes);
app.use('/api/admin/ml-demo', mlDemoRoutes); // synthetic illustration, never writes
app.use('/api/admin', adminRoutes);
app.use('/api', notFound);

if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/events')) return next();
    res.sendFile('index.html', { root: clientDist });
  });
}

app.use(notFound);
app.use(errorHandler);
