import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CodeMirror from '@uiw/react-codemirror';
import { io } from 'socket.io-client';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { cpp } from '@codemirror/lang-cpp';

import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import PresenceBar from '../components/PresenceBar';
import ChatPanel from '../components/ChatPanel';

const LANGUAGE_EXTENSIONS = {
  javascript: javascript({ jsx: true }),
  python: python(),
  html: html(),
  cpp: cpp(),
};

export default function Editor() {
  const { roomId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState([]);
  const [initialText, setInitialText] = useState(null); // null until the server hands us the doc
  const [socket, setSocket] = useState(null);

  const viewRef = useRef(null);
  const versionRef = useRef(0);
  const applyingRemoteRef = useRef(false);
  const cursorThrottleRef = useRef(null);

  // 1. Load room metadata (title, language, access check) over REST.
  useEffect(() => {
    let cancelled = false;
    api
      .get(`/rooms/${roomId}`)
      .then(({ data }) => {
        if (!cancelled) setRoom(data.room);
      })
      .catch(() => {
        if (!cancelled) setLoadError('Room not found, or you do not have access to it.');
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // 2. Once we know the room exists, open the Socket.io connection, join the
  //    room, and receive the current authoritative doc text + version.
  useEffect(() => {
    if (!room) return;

    const token = localStorage.getItem('token');
    const newSocket = io(import.meta.env.VITE_SOCKET_URL, { auth: { token } });

    newSocket.on('connect', () => {
      setConnected(true);
      newSocket.emit('room:join', roomId, (res) => {
        if (res?.error) {
          setLoadError(res.error);
          return;
        }
        versionRef.current = res.version;
        setInitialText(res.text);
      });
    });

    newSocket.on('disconnect', () => setConnected(false));
    newSocket.on('room:presence', setPresence);

    // A remote peer's edit, already transformed & applied server-side --
    // apply it directly to the local CodeMirror view.
    newSocket.on('doc:op', ({ op, version, authorId }) => {
      if (authorId === user.id) return; // our own op comes back via the ack, not this event
      if (!viewRef.current) return;

      applyingRemoteRef.current = true;
      viewRef.current.dispatch({
        changes: { from: op.pos, to: op.pos + op.delLen, insert: op.text },
      });
      applyingRemoteRef.current = false;
      versionRef.current = version;
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
      setSocket(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, roomId]);

  function sendOp(op) {
    if (!socket) return;
    socket.emit('doc:op', { roomId, op, baseVersion: versionRef.current }, (ack) => {
      if (ack?.error) {
        console.error('doc:op failed:', ack.error);
        return;
      }
      versionRef.current = ack.version;
    });
  }

  function handleUpdate(viewUpdate) {
    if (viewUpdate.docChanged && !applyingRemoteRef.current) {
      viewUpdate.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        sendOp({ pos: fromA, delLen: toA - fromA, text: inserted.toString() });
      });
    }

    if (viewUpdate.selectionSet && socket) {
      clearTimeout(cursorThrottleRef.current);
      cursorThrottleRef.current = setTimeout(() => {
        const pos = viewUpdate.state.selection.main.head;
        const line = viewUpdate.state.doc.lineAt(pos);
        socket.emit('cursor:update', {
          roomId,
          line: line.number,
          col: pos - line.from + 1,
        });
      }, 120);
    }
  }

  const extensions = useMemo(() => {
    if (!room) return [];
    return [LANGUAGE_EXTENSIONS[room.language] || LANGUAGE_EXTENSIONS.javascript];
  }, [room]);

  if (loadError) {
    return (
      <div className="container">
        <h1>Can't open this room</h1>
        <p className="error">{loadError}</p>
        <button className="btn" onClick={() => navigate('/dashboard')}>
          Back to dashboard
        </button>
      </div>
    );
  }

  if (!room || initialText === null) {
    return (
      <div className="container">
        <p className="muted">Loading room…</p>
      </div>
    );
  }

  return (
    <div>
      <div className="topbar">
        <div className="brand">CodeTogether</div>
        <div className="muted">
          {room.title} · {connected ? 'connected' : 'connecting…'}
        </div>
        <button className="btn secondary" onClick={() => navigate('/dashboard')}>
          Leave room
        </button>
      </div>

      <div className="editor-layout">
        <div className="editor-main">
          <div className="editor-header">
            <span className="muted">Room ID: {roomId} (share this URL to invite people)</span>
          </div>
          <CodeMirror
            height="calc(100vh - 90px)"
            theme="dark"
            value={initialText}
            basicSetup={{ lineNumbers: true, foldGutter: true }}
            extensions={extensions}
            onCreateEditor={(view) => {
              viewRef.current = view;
            }}
            onUpdate={handleUpdate}
          />
        </div>

        <div className="sidebar">
          <PresenceBar users={presence} />
          <ChatPanel socket={socket} roomId={roomId} />
        </div>
      </div>
    </div>
  );
}
