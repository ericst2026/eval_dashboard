// Socket.IO hub. Only signed-in users connect (session cookie). Every socket joins `users` and
// `user:<id>`. Evaluation events go to everyone for public evaluations and only to the owner for
// private ones; `eval:<id>` rooms (live log of one evaluation) are joined only with view access.
import { Server } from 'socket.io';
import { Evaluation } from './models/index.js';
import { canSeeEvaluation } from './services/access.js';
import { parseCookies, SESSION_COOKIE, userFromToken } from './services/auth.js';

let io = null;

export function initSocket(httpServer) {
  io = new Server(httpServer);
  io.use(async (socket, next) => {
    try {
      const user = await userFromToken(parseCookies(socket.handshake.headers.cookie)[SESSION_COOKIE]);
      if (!user) return next(new Error('sign in required'));
      socket.data.user = user;
      return next();
    } catch (err) {
      return next(err);
    }
  });
  io.on('connection', (socket) => {
    const { user } = socket.data;
    socket.join('users');
    socket.join(`user:${user._id}`);
    if (user.role === 'admin') socket.join('admins'); // registration requests (services/registration.js)
    socket.on('eval:join', async (id) => {
      if (!id) return;
      try {
        const ev = await Evaluation.findById(id, { visibility: 1, owner: 1 }).lean();
        if (canSeeEvaluation(ev, user)) socket.join(`eval:${id}`);
      } catch { /* bad id */ }
    });
    socket.on('eval:leave', (id) => id && socket.leave(`eval:${id}`));
  });
  return io;
}

/** Events that are not about one evaluation (dataset sync, ...) go to every signed-in user. */
export function broadcast(event, payload) {
  io?.to('users').emit(event, payload);
}

export function toRoom(room, event, payload) {
  io?.to(room).emit(event, payload);
}

/** Sign out: close that user's sockets. */
export function disconnectUser(userId) {
  io?.in(`user:${userId}`).disconnectSockets(true);
}

// Who may receive events of an evaluation. One promise per id keeps the events in order.
const access = new Map();

function accessOf(id) {
  const key = String(id);
  if (!access.has(key)) {
    access.set(key, Evaluation.findById(key, { visibility: 1, owner: 1 }).lean()
      .then((ev) => (ev ? { visibility: ev.visibility || 'public', owner: ev.owner ? String(ev.owner) : null } : null))
      .catch(() => null));
    if (access.size > 5000) access.delete(access.keys().next().value);
  }
  return access.get(key);
}

/** Forget cached access (after a visibility / owner change or a delete). */
export function evaluationAccessChanged(id) {
  access.delete(String(id));
}

/** Emit an event about evaluation `id` to the users allowed to see it. */
export function emitEvaluation(id, event, payload) {
  if (!io || !id) return;
  accessOf(id).then((a) => {
    if (!a && event !== 'evaluation:deleted') return;
    const room = a && a.visibility === 'private' ? (a.owner ? `user:${a.owner}` : null) : 'users';
    if (room) io.to(room).emit(event, payload);
  });
}

/** Forget all cached access (after a model's visibility changed). */
export function evaluationAccessReset() {
  access.clear();
}
