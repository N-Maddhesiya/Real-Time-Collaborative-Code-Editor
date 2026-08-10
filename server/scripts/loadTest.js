#!/usr/bin/env node
/**
 * Real load test for the collaborative editor's real-time layer.
 *
 * This is what turns "tested with 50+ concurrent users" from a resume claim
 * into something you actually ran and can show numbers for. It spins up N
 * real Socket.io client connections against your running server, has them
 * all join the same room, and has each one fire off small random edits on an
 * interval -- then reports how many ops were sent, how many were acked, how
 * many errored, and round-trip latency stats.
 *
 * It mints JWTs directly (using the same JWT_SECRET your server uses) instead
 * of hitting the register/login API per client, so the test measures the
 * real-time layer under load rather than bcrypt hashing cost -- which is the
 * part the resume line is actually about.
 *
 * USAGE
 *   1. Start the server normally (npm run dev) and create a room from the UI
 *      once -- copy its room ID from the URL, e.g. http://localhost:5173/room/AbCdEf1234
 *   2. From the server/ directory:
 *        npm run loadtest -- --room=AbCdEf1234
 *      Optional flags:
 *        --clients=100        (default 50)
 *        --duration=20        (seconds, default 20)
 *        --url=http://localhost:5000
 */

require('dotenv').config();
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');

function parseArgs() {
  const args = { clients: 50, duration: 20, url: 'http://localhost:5000', room: null };
  for (const raw of process.argv.slice(2)) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    if (key === 'clients') args.clients = parseInt(value, 10);
    if (key === 'duration') args.duration = parseInt(value, 10);
    if (key === 'url') args.url = value;
    if (key === 'room') args.room = value;
  }
  return args;
}

function mintToken(i) {
  return jwt.sign(
    { sub: `loadtest-${i}`, email: `loadtest${i}@example.com`, name: `LoadUser${i}` },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

const SAMPLE_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789 \n';
function randomChar() {
  return SAMPLE_CHARS[Math.floor(Math.random() * SAMPLE_CHARS.length)];
}

async function main() {
  const { clients, duration, url, room } = parseArgs();

  if (!room) {
    console.error(
      '\nMissing --room=<roomId>. Create a room in the app first and pass its ID.\n' +
        'Example: npm run loadtest -- --room=AbCdEf1234 --clients=50 --duration=20\n'
    );
    process.exit(1);
  }
  if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is not set -- copy server/.env.example to server/.env first.');
    process.exit(1);
  }

  console.log(`Starting load test: ${clients} clients, ${duration}s, room "${room}", server ${url}`);

  const stats = {
    connected: 0,
    connectErrors: 0,
    opsSent: 0,
    opsAcked: 0,
    opsErrored: 0,
    ackLatenciesMs: [],
  };

  const sockets = [];

  function spawnClient(i) {
    return new Promise((resolve) => {
      const socket = io(url, { auth: { token: mintToken(i) }, reconnection: false });
      sockets.push(socket);
      let localVersion = 0;
      let editTimer = null;

      socket.on('connect', () => {
        stats.connected++;
        socket.emit('room:join', room, (res) => {
          if (res?.error) {
            console.error(`client ${i} join error:`, res.error);
            return resolve();
          }
          localVersion = res.version;

          // Fire a small edit every 300-800ms for the duration of the test.
          editTimer = setInterval(() => {
            const pos = Math.floor(Math.random() * 50);
            const op = { pos, delLen: 0, text: randomChar() };
            const sentAt = Date.now();
            stats.opsSent++;

            socket.emit('doc:op', { roomId: room, op, baseVersion: localVersion }, (ack) => {
              if (ack?.error) {
                stats.opsErrored++;
                return;
              }
              stats.opsAcked++;
              stats.ackLatenciesMs.push(Date.now() - sentAt);
              localVersion = ack.version;
            });
          }, 300 + Math.random() * 500);

          resolve();
        });
      });

      socket.on('doc:op', (payload) => {
        // Keep this client's version marker current so its own next op's
        // baseVersion stays close to reality, same as the real client would.
        if (payload.version > localVersion) localVersion = payload.version;
      });

      socket.on('connect_error', (err) => {
        stats.connectErrors++;
        console.error(`client ${i} connect_error:`, err.message);
        resolve();
      });

      socket._editTimerRef = () => editTimer;
    });
  }

  const spawnPromises = [];
  for (let i = 0; i < clients; i++) {
    spawnPromises.push(spawnClient(i));
    // Stagger connections slightly so it looks like real traffic ramping up,
    // not a synchronized thundering herd that only stresses the accept queue.
    await new Promise((r) => setTimeout(r, 15));
  }
  await Promise.all(spawnPromises);

  console.log(`All clients attempted. Connected: ${stats.connected}/${clients}. Running for ${duration}s...`);

  await new Promise((r) => setTimeout(r, duration * 1000));

  sockets.forEach((s) => s.disconnect());

  const lat = stats.ackLatenciesMs.sort((a, b) => a - b);
  const avg = lat.length ? (lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(1) : 'n/a';
  const p95 = lat.length ? lat[Math.floor(lat.length * 0.95)] : 'n/a';
  const max = lat.length ? lat[lat.length - 1] : 'n/a';

  console.log('\n===== Load test results =====');
  console.log(`Clients requested:     ${clients}`);
  console.log(`Clients connected:     ${stats.connected}`);
  console.log(`Connection errors:     ${stats.connectErrors}`);
  console.log(`Ops sent:              ${stats.opsSent}`);
  console.log(`Ops acked:             ${stats.opsAcked}`);
  console.log(`Ops errored:           ${stats.opsErrored}`);
  console.log(`Ack latency avg/p95/max (ms): ${avg} / ${p95} / ${max}`);
  console.log('==============================\n');
  console.log('These are the numbers to actually cite if you mention load testing on your resume.');

  process.exit(0);
}

main();
