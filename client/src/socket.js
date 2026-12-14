import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

// Connected only while signed in (the server authenticates the socket with the session cookie).
export const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], autoConnect: false });

export function connectSocket() {
  if (socket.connected) socket.disconnect(); // reconnect with the current cookie
  socket.connect();
}

export function disconnectSocket() {
  socket.disconnect();
}

/** Subscribe to a Socket.IO event for the lifetime of the component. */
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = (payload) => ref.current(payload);
    socket.on(event, fn);
    return () => socket.off(event, fn);
  }, [event]);
}

/** Join the room of one evaluation (live log lines). */
export function useEvaluationRoom(id) {
  useEffect(() => {
    if (!id) return undefined;
    const join = () => socket.emit('eval:join', id);
    join();
    socket.on('connect', join);
    return () => {
      socket.emit('eval:leave', id);
      socket.off('connect', join);
    };
  }, [id]);
}
