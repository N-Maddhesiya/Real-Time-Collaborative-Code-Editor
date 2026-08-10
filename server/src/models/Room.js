const mongoose = require('mongoose');

const roomSchema = new mongoose.Schema(
  {
    roomId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true, default: 'Untitled room' },
    language: { type: String, default: 'javascript' },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    collaborators: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],

    // Authoritative persisted copy of the document. The *live* copy while a
    // room is active lives in Redis (see collab/store.js) for low-latency
    // reads/writes; this Mongo copy is what a fresh server / cold room loads
    // from, and what periodically gets flushed to on edits (debounced).
    content: { type: String, default: '' },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Room', roomSchema);
