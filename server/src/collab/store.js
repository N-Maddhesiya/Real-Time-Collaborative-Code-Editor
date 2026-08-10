// Live authoritative state for each room's document lives in Redis, not just
// in process memory -- that's what makes it safe to run more than one Node
// instance behind a load balancer: whichever instance handles a given edit
// reads/writes the same shared state, and @socket.io/redis-adapter (see
// sockets/editorSocket.js) makes sure the resulting broadcast reaches clients
// connected to *other* instances too.
//
// Two pieces of state per room, both in Redis:
//   room:<id>:doc  -> JSON string {text, version}          (current content)
//   room:<id>:ops  -> a capped list of {version, op}        (recent history,
//                     used to transform an op that arrives based on a version
//                     older than the current one -- see ot.js)

const Room = require('../models/Room');

const OPS_LOG_CAP = parseInt(process.env.OPS_LOG_CAP || '500', 10);
const PERSIST_DEBOUNCE_MS = parseInt(process.env.PERSIST_DEBOUNCE_MS || '3000', 10);

const debounceTimers = new Map();

function docKey(roomId) {
  return `room:${roomId}:doc`;
}
function opsKey(roomId) {
  return `room:${roomId}:ops`;
}

function makeStore(dataClient) {
  async function getDoc(roomId) {
    const raw = await dataClient.get(docKey(roomId));
    if (raw) return JSON.parse(raw);

    // Cold room / cache miss -> fall back to the last Mongo snapshot, then
    // seed Redis so subsequent reads are fast.
    const room = await Room.findOne({ roomId }).select('content version');
    const doc = { text: room?.content || '', version: room?.version || 0 };
    await dataClient.set(docKey(roomId), JSON.stringify(doc));
    return doc;
  }

  async function setDoc(roomId, doc) {
    await dataClient.set(docKey(roomId), JSON.stringify(doc));
    schedulePersist(roomId, doc);
  }

  async function getOpsSince(roomId, sinceVersion) {
    const raw = await dataClient.lRange(opsKey(roomId), 0, -1);
    return raw.map((r) => JSON.parse(r)).filter((entry) => entry.version > sinceVersion);
  }

  async function appendOp(roomId, version, op) {
    await dataClient.rPush(opsKey(roomId), JSON.stringify({ version, op }));
    // Keep only the most recent OPS_LOG_CAP entries so the list can't grow
    // unbounded in a long-lived, busy room.
    await dataClient.lTrim(opsKey(roomId), -OPS_LOG_CAP, -1);
  }

  function schedulePersist(roomId, doc) {
    clearTimeout(debounceTimers.get(roomId));
    const timer = setTimeout(() => {
      Room.updateOne({ roomId }, { content: doc.text, version: doc.version }).catch((err) =>
        console.error(`[store] failed to persist room "${roomId}" to Mongo:`, err.message)
      );
    }, PERSIST_DEBOUNCE_MS);
    debounceTimers.set(roomId, timer);
  }

  return { getDoc, setDoc, getOpsSince, appendOp };
}

module.exports = makeStore;
