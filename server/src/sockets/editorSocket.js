// Single Socket.io server that handles everything real-time: document edits
// (via the OT pipeline), cursor position broadcasts, room presence, and chat.
// Horizontal scaling comes from io.adapter(createAdapter(pubClient, subClient))
// below -- without it, io.to(room).emit(...) would only reach sockets that
// happen to be connected to *this* process.

const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { verifyToken } = require('../utils/jwt');
const makeStore = require('../collab/store');
const { applyOp, transformAgainstHistory } = require('../collab/ot');

// roomId -> Map<socketId, { userId, name, cursor: {line, col} | null }>
const presenceByRoom = new Map();

function attachEditorServer(httpServer, { pubClient, subClient, dataClient }, clientOrigin) {
  const io = new Server(httpServer, {
    cors: { origin: clientOrigin, credentials: true },
  });

  io.adapter(createAdapter(pubClient, subClient));

  const store = makeStore(dataClient);

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    try {
      const payload = verifyToken(token);
      socket.user = { id: payload.sub, name: payload.name, email: payload.email };
      next();
    } catch (err) {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    let currentRoom = null;

    function broadcastPresence(roomId) {
      const roomMap = presenceByRoom.get(roomId);
      const online = roomMap ? Array.from(roomMap.values()) : [];
      io.to(roomId).emit('room:presence', online);
    }

    socket.on('room:join', async (roomId, cb) => {
      try {
        currentRoom = roomId;
        socket.join(roomId);

        if (!presenceByRoom.has(roomId)) presenceByRoom.set(roomId, new Map());
        presenceByRoom.get(roomId).set(socket.id, {
          userId: socket.user.id,
          name: socket.user.name,
          cursor: null,
        });

        const doc = await store.getDoc(roomId);
        if (typeof cb === 'function') cb({ text: doc.text, version: doc.version });

        broadcastPresence(roomId);
        socket.to(roomId).emit('room:system', `${socket.user.name} joined the room`);
      } catch (err) {
        console.error('[socket room:join]', err);
        if (typeof cb === 'function') cb({ error: 'Failed to join room' });
      }
    });

    // op: { pos, delLen, text }, baseVersion: the version this client last saw
    socket.on('doc:op', async ({ roomId, op, baseVersion }, cb) => {
      try {
        const doc = await store.getDoc(roomId);
        const missedOps = await store.getOpsSince(roomId, baseVersion);

        const transformedOp = transformAgainstHistory(op, missedOps.map((m) => m.op));
        const newText = applyOp(doc.text, transformedOp);
        const newVersion = doc.version + 1;

        await store.setDoc(roomId, { text: newText, version: newVersion });
        await store.appendOp(roomId, newVersion, transformedOp);

        if (typeof cb === 'function') cb({ version: newVersion });
        socket.to(roomId).emit('doc:op', {
          op: transformedOp,
          version: newVersion,
          authorId: socket.user.id,
        });
      } catch (err) {
        console.error('[socket doc:op]', err);
        if (typeof cb === 'function') cb({ error: 'Failed to apply edit' });
      }
    });

    socket.on('cursor:update', ({ roomId, line, col }) => {
      const roomMap = presenceByRoom.get(roomId);
      if (!roomMap || !roomMap.has(socket.id)) return;
      roomMap.get(socket.id).cursor = { line, col };
      broadcastPresence(roomId);
    });

    socket.on('chat:message', ({ roomId, text }) => {
      if (!roomId || !text || !text.trim()) return;
      io.to(roomId).emit('chat:message', {
        author: socket.user.name,
        text: text.trim(),
        at: new Date().toISOString(),
      });
    });

    socket.on('disconnect', () => {
      if (!currentRoom) return;
      const roomMap = presenceByRoom.get(currentRoom);
      if (!roomMap) return;

      roomMap.delete(socket.id);
      if (roomMap.size === 0) {
        presenceByRoom.delete(currentRoom);
      } else {
        broadcastPresence(currentRoom);
      }
      socket.to(currentRoom).emit('room:system', `${socket.user.name} left the room`);
    });
  });

  return io;
}

module.exports = attachEditorServer;
