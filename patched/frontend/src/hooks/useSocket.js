import { useEffect } from 'react';
import { getSocket } from '../services/socket';

export function useSocket(event, handler) {
  useEffect(() => {
    const socket = getSocket();
    socket.on(event, handler);
    return () => socket.off(event, handler);
  }, [event, handler]);
}

export function useSocketModule(module) {
  useEffect(() => {
    const socket = getSocket();
    socket.emit('join:module', module);
  }, [module]);
}
