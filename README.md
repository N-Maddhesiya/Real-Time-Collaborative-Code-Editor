# CodeTogether — Real-Time Collaborative Code Editor

A multi-user collaborative code editor built to match this resume line exactly:

> Real-Time Collaborative Code Editor — Tech: MERN Stack, Socket.io, Redis Pub/Sub, JWT Auth
> - Built a multi-user real-time collaborative editor supporting concurrent editing, live
>   cursors, and room-based sessions using WebSockets and Redis Pub/Sub.
> - Implemented conflict resolution basics, JWT auth, and presence indicators; tested with
>   50+ concurrent users.
> - Designed multi-tier architecture (real-time layer, business logic, persistence) for
>   better scalability.

Every clause in that description corresponds to real, working code in this repo —
see the table below. This is deliberately **not** the CRDT/Yjs version of this idea;
it's a hand-rolled Operational Transform, which is what "conflict resolution basics"
honestly means, and it's what makes the Redis Pub/Sub claim genuine rather than
decorative.

## Resume claim -> actual code

| Claim | Where it lives | Notes |
|---|---|---|
| MERN Stack | `server/` (Express + MongoDB/Mongoose), `client/` (React) | |
| Socket.io | `server/src/sockets/editorSocket.js` | Single Socket.io server handling doc edits, cursors, presence, chat |
| Redis Pub/Sub | `server/src/config/redis.js` + `@socket.io/redis-adapter` wired in `editorSocket.js` | This is the official Socket.io horizontal-scaling pattern — `io.adapter(createAdapter(pubClient, subClient))` — which is literally built on Redis's PUBLISH/SUBSCRIBE commands |
| JWT Auth | `server/src/middleware/auth.js` (REST) + `io.use(...)` in `editorSocket.js` (sockets) | Verified before both REST requests and the Socket.io handshake are accepted |
| Conflict resolution basics | `server/src/collab/ot.js` | A simplified Operational Transform — see "How conflict resolution actually works" below |
| Live cursors | `cursor:update` event + `PresenceBar.jsx` | Broadcasts each user's live line/column position to everyone else in the room |
| Presence indicators | `presenceByRoom` map in `editorSocket.js` + `PresenceBar.jsx` | Live "who's online" list per room |
| Room-based sessions | `Room` model + `roomId` used as the Socket.io room name | |
| Tested with 50+ concurrent users | `server/scripts/loadTest.js` | A real load test script — run it yourself and get real numbers, see below |
| Multi-tier architecture | See "Architecture" below | Real-time layer / business logic layer / persistence layer, kept in separate modules on purpose |

## How conflict resolution actually works (read this before an interview)

This is **not** a CRDT (that's a different, heavier technique — see "What this is not
claiming to be" below). It's a simplified Operational Transform:

1. Every edit in the editor becomes a single op: `{ pos, delLen, text }` — "delete
   `delLen` characters starting at `pos`, then insert `text` there." CodeMirror 6 already
   describes its own change transactions this exact way, so turning a keystroke into an
   op is direct (`client/src/pages/Editor.jsx`, `handleUpdate`).
2. Each op is sent to the server tagged with `baseVersion` — the document version the
   client had when it made the edit.
3. The server keeps a short rolling log of recently-applied ops per room (in Redis).
   If an incoming op's `baseVersion` is behind the current version (meaning someone
   else's edit landed in between), the server **transforms** the incoming op against
   every op it missed (`server/src/collab/ot.js`) before applying it — adjusting its
   position so it still lands in the right place in the now-changed document.
4. The transformed op is applied, the version increments, and the result is broadcast
   to everyone else in the room.

This correctly reconciles the common case — two people editing different parts of the
file at the same time. **Documented limitation:** when two edits truly overlap the same
characters, this makes a reasonable best-effort decision (it won't crash or duplicate
text) rather than a lossless merge. A production system that needed to handle that case
perfectly would reach for a CRDT (Yjs) or a mature OT library (ShareDB) instead of this
hand-rolled version — which is exactly the honest answer to give if an interviewer
pushes on it.

## Architecture (the "multi-tier" claim)

```
 ┌──────────────┐        ┌───────────────────────────────────────────┐        ┌──────────────┐
 │   MongoDB     │◄──────►│              Node.js server                │◄──────►│    Redis      │
 │ users, rooms  │  Mongo │                                             │ redis  │  live doc     │
 │ (persistence  │ driver │  REAL-TIME LAYER                           │ client │  state, ops   │
 │  tier)        │        │  - Socket.io (editorSocket.js)             │        │  log, adapter │
 └──────────────┘        │  - @socket.io/redis-adapter (scaling)      │        │  pub/sub      │
                          │                                             │        └──────────────┘
                          │  BUSINESS LOGIC LAYER                      │
                          │  - controllers/ (auth, rooms)              │◄── REST (JWT) ──  React client
                          │  - collab/ot.js (transform/apply)          │◄── WebSocket ──── React client
                          │  - collab/store.js (doc state orchestration)│      (Socket.io)
                          └───────────────────────────────────────────┘
```

- **Real-time layer**: `sockets/editorSocket.js` — owns the Socket.io server and the
  Redis adapter that lets it scale across multiple instances.
- **Business logic layer**: `controllers/`, `collab/ot.js`, `collab/store.js` — pure(r)
  logic kept separate from the transport code, so you could unit-test `ot.js` without
  a running server (and the load test script effectively does this end-to-end).
- **Persistence layer**: MongoDB for durable storage (users, room metadata, and a
  periodic snapshot of each room's content), Redis for the low-latency live copy of
  whatever's actively being edited right now.

## Tech stack

- **Frontend:** React (Vite), React Router, Axios, CodeMirror 6 (`@uiw/react-codemirror`)
- **Real-time:** Socket.io + `@socket.io/redis-adapter`
- **Backend:** Node.js, Express
- **Database:** MongoDB (Mongoose)
- **Cache / pub-sub / live state:** Redis (`redis` npm package, official node-redis v4)
- **Auth:** JWT (jsonwebtoken) + bcrypt

## Local setup, step by step

### 0. Prerequisites
- Node.js 18+
- npm
- Docker Desktop (for MongoDB + Redis) — or install/host both separately (Atlas +
  a Redis cloud free tier both work fine too)

### 1. Start MongoDB and Redis
```bash
docker compose up -d
```
This starts both MongoDB (`localhost:27017`) and Redis (`localhost:6379`).

### 2. Backend
```bash
cd server
cp .env.example .env
```
Generate a real JWT secret and put it in `.env`:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```
Then:
```bash
npm install
npm run dev
```
You should see:
```
[mongo] connected
[redis] connected (pub/sub/data clients)
[server] listening on http://localhost:5000
```

### 3. Frontend
```bash
cd client
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173`, register an account, create a room, and open the same
room URL in a second browser/incognito window to see live collaborative editing,
cursor positions, presence, and chat between the two "users."

### 4. Run the load test (this is what makes "50+ concurrent users" a real claim)
With the server still running:
```bash
cd server
npm run loadtest -- --room=<paste-a-real-room-id-from-the-app-url> --clients=50 --duration=20
```
It prints connection counts, ops sent/acked/errored, and ack latency (avg/p95/max).
**Use the numbers it actually prints for you** — don't reuse the numbers in this
README, they'll depend on your machine. Full usage/flags are documented at the top of
`server/scripts/loadTest.js`.

## Deploying

1. **MongoDB** → MongoDB Atlas free cluster.
2. **Redis** → Upstash, Redis Cloud, or Railway's Redis add-on all have free tiers.
3. **Backend** → Render.com or Railway.app — both keep long-lived WebSocket connections
   alive, which matters since Socket.io needs a persistent connection (plain serverless
   functions typically don't support this).
4. **Frontend** → Vercel or Netlify, pointed at your deployed backend.
5. Set `MONGO_URI`, `REDIS_URL`, `JWT_SECRET`, `CLIENT_ORIGIN` on the backend, and
   `VITE_API_URL` / `VITE_SOCKET_URL` on the frontend.

## What this is not claiming to be

- Not a CRDT implementation (Yjs, Automerge). The OT here is intentionally simple —
  see "How conflict resolution actually works" above.
- Not tested for true production-scale concurrency — the load test script is genuinely
  useful for getting real numbers on your own machine, but 50 synthetic clients on one
  laptop isn't the same as 50 real users across real networks. State that distinction
  honestly if asked.
- Chat history isn't persisted (in-memory per room, clears on restart).
- No automated test suite included yet (see Suggested next steps).

## Suggested next steps
- Add Jest tests for `collab/ot.js` (it's pure logic — easy to unit test thoroughly).
- Run the load test against two actual server instances behind a load balancer to prove
  the Redis adapter is doing its job, not just configured.
- Add per-room role permissions (viewer vs editor).
- Persist chat history to MongoDB.
