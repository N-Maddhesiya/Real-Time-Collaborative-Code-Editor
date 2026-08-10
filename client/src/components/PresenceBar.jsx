export default function PresenceBar({ users }) {
  return (
    <div className="presence-list">
      <div className="muted" style={{ marginBottom: 6 }}>
        Online ({users.length})
      </div>
      <div>
        {users.map((u, i) => (
          <span className="presence-pill" key={`${u.userId}-${i}`}>
            {u.name}
            {u.cursor && (
              <span className="cursor-pos">
                line {u.cursor.line}, col {u.cursor.col}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
