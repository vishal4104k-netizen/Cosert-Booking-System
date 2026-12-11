const { Server } = require('socket.io');
const env = require('../config/env');

let io = null;

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl,
      methods: ['GET', 'POST'],
      credentials: true
    },
    transports: ['websocket', 'polling']
  });

  io.on('connection', (socket) => {
    socket.on('concert:join', (concertId) => {
      if (concertId && typeof concertId === 'string') {
        socket.join(`concert:${concertId}`);
      }
    });

    socket.on('concert:leave', (concertId) => {
      if (concertId && typeof concertId === 'string') {
        socket.leave(`concert:${concertId}`);
      }
    });
  });

  return io;
}

function getIO() {
  return io;
}

function emitSeatUpdates(concertId, seatsPayload) {
  if (!io || !concertId || !Array.isArray(seatsPayload) || seatsPayload.length === 0) {
    return;
  }
  io.to(`concert:${concertId}`).emit('seats:updated', {
    concertId: String(concertId),
    seats: seatsPayload,
    timestamp: new Date().toISOString()
  });
}

module.exports = {
  initSocket,
  getIO,
  emitSeatUpdates
};
