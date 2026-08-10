// A deliberately simple Operational Transform implementation -- this is the
// "conflict resolution basics" referenced on the resume: it correctly
// reconciles the common case (two people editing different parts of the
// document at the same time) and makes a reasonable best-effort decision when
// two edits genuinely overlap the same character range, rather than the naive
// alternative of just letting the last write silently clobber the first.
//
// An op is a single range-replace: "delete `delLen` characters starting at
// `pos`, then insert `text` there". This one shape covers typing, backspacing,
// and pasting -- CodeMirror's own ChangeSet works the same way, which is what
// makes it easy to turn an editor transaction directly into an op (see
// client/src/pages/Editor.jsx).
//
// LIMITATION (documented on purpose, not hidden): when two ops truly overlap
// the exact same characters, this favors whichever op the server already
// applied and shrinks the incoming op to not double-delete. That's a
// reasonable "basics" behavior, not a lossless merge -- a production system
// handling that case well would reach for a CRDT (e.g. Yjs) or a full OT
// library (e.g. ShareDB) instead of hand-rolled position math.

function applyOp(text, op) {
  const { pos, delLen, text: insertText } = op;
  return text.slice(0, pos) + insertText + text.slice(pos + delLen);
}

// Adjusts `op` (not yet applied) so it still makes sense on top of a document
// that already has `prior` applied to it.
function transformOp(op, prior) {
  const opEnd = op.pos + op.delLen;
  const priorEnd = prior.pos + prior.delLen;
  const priorDelta = prior.text.length - prior.delLen;

  // prior entirely before op's range -> just shift op's start position
  if (priorEnd <= op.pos) {
    return { ...op, pos: op.pos + priorDelta };
  }

  // prior entirely after op's range -> no adjustment needed
  if (prior.pos >= opEnd) {
    return { ...op };
  }

  // Ranges overlap. Clamp op so it doesn't re-delete characters `prior`
  // already removed, and anchor it to a position that still exists in the
  // post-`prior` document.
  const overlapStart = Math.max(op.pos, prior.pos);
  const overlapEnd = Math.min(opEnd, priorEnd);
  const overlapAmount = Math.max(0, overlapEnd - overlapStart);

  const newDelLen = Math.max(0, op.delLen - overlapAmount);
  const newPos = op.pos <= prior.pos ? op.pos : prior.pos + prior.text.length;

  return { ...op, pos: newPos, delLen: newDelLen };
}

// Transforms `op` against every op in `history` (already-applied, in order).
function transformAgainstHistory(op, history) {
  return history.reduce((acc, prior) => transformOp(acc, prior), op);
}

module.exports = { applyOp, transformOp, transformAgainstHistory };
