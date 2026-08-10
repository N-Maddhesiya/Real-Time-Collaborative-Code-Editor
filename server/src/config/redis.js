// Three separate Redis connections, each with a distinct job:
//   pubClient / subClient -> handed to @socket.io/redis-adapter so Socket.io's
//                             own room broadcasts (io.to(room).emit(...)) reach
//                             sockets connected to *other* server instances.
//                             This is literally Redis Pub/Sub under the hood.
//   dataClient            -> our own reads/writes (current doc text + version,
//                             recent ops log for transforming late edits).
//                             Kept separate because once a client is passed to
//                             the adapter as the "sub" client it enters Redis
//                             subscriber mode and can only run (p)subscribe /
//                             (p)unsubscribe / ping / quit -- not GET/SET.
const { createClient } = require('redis');

async function createRedisClients() {
  const url = process.env.REDIS_URL || 'redis://localhost:6379';

  const pubClient = createClient({ url });
  const subClient = pubClient.duplicate();
  const dataClient = pubClient.duplicate();

  pubClient.on('error', (err) => console.error('[redis:pub] error', err.message));
  subClient.on('error', (err) => console.error('[redis:sub] error', err.message));
  dataClient.on('error', (err) => console.error('[redis:data] error', err.message));

  await Promise.all([pubClient.connect(), subClient.connect(), dataClient.connect()]);
  console.log('[redis] connected (pub/sub/data clients)');

  return { pubClient, subClient, dataClient };
}

module.exports = createRedisClients;
