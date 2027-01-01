import { z } from 'zod';

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const send = (res, status, message, code) =>
  res.status(status).json({ error: { message, ...(code && { code }) } });

export const notFound = (req, res) => send(res, 404, 'Not found', 'NOT_FOUND');

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) return send(res, err.status, err.message, err.code);
  if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    const field = issue.path.join('.');
    return send(res, 400, field ? `${field}: ${issue.message}` : issue.message, 'VALIDATION');
  }
  // body-parser errors (bad JSON, body too large)
  if (err.type && err.status >= 400 && err.status < 500) {
    return send(res, err.status, 'Invalid request body', 'VALIDATION');
  }
  console.error(err.stack || err.message);
  return send(res, 500, 'Something went wrong');
}
