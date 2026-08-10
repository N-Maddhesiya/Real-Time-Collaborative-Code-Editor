import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('javascript');
  const [error, setError] = useState('');

  async function loadRooms() {
    try {
      const { data } = await api.get('/rooms');
      setRooms(data.rooms);
    } catch (err) {
      setError('Failed to load rooms');
    }
  }

  useEffect(() => {
    loadRooms();
  }, []);

  async function createRoom(e) {
    e.preventDefault();
    try {
      const { data } = await api.post('/rooms', { title: title || 'Untitled room', language });
      navigate(`/room/${data.room.roomId}`);
    } catch (err) {
      setError('Failed to create room');
    }
  }

  return (
    <div>
      <div className="topbar">
        <div className="brand">CodeTogether</div>
        <div>
          <span className="muted" style={{ marginRight: 12 }}>
            {user?.name}
          </span>
          <button className="btn secondary" onClick={logout}>
            Log out
          </button>
        </div>
      </div>

      <div className="dashboard">
        <h2>New room</h2>
        {error && <div className="error">{error}</div>}
        <form className="create-room-form" onSubmit={createRoom}>
          <div className="field" style={{ flex: 1 }}>
            <label>Room title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Interview prep" />
          </div>
          <div className="field">
            <label>Language</label>
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="html">HTML</option>
              <option value="cpp">C++</option>
            </select>
          </div>
          <button className="btn" type="submit">
            Create & join
          </button>
        </form>

        <h2 style={{ marginTop: 40 }}>Your rooms</h2>
        <div className="room-list">
          {rooms.length === 0 && <p className="muted">No rooms yet — create one above.</p>}
          {rooms.map((room) => (
            <div className="room-card" key={room.roomId}>
              <div>
                <div>{room.title}</div>
                <div className="meta">
                  {room.language} · owner: {room.owner?.name} · {room.collaborators.length} collaborator(s)
                  · room ID: {room.roomId}
                </div>
              </div>
              <button className="btn" onClick={() => navigate(`/room/${room.roomId}`)}>
                Open
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
