export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

export function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let message = err.message || String(err);
  if (err.code === 11000) {
    status = 409;
    message = `already exists: ${JSON.stringify(err.keyValue || {})} (a deleted item may hold the name: see the Trash)`;
  } else if (err.name === 'CastError') {
    status = 400;
    message = `invalid id: ${err.value}`;
  } else if (err.name === 'ValidationError') {
    status = 400;
  }
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message, details: err.details });
}

export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const listParam = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((s) => s.trim()).filter(Boolean);
