import { useEffect, useRef, useState } from 'react';

export default function ChatPanel({ socket, roomId }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    if (!socket) return;

    function onMessage(msg) {
      setMessages((prev) => [...prev, { type: 'msg', ...msg }]);
    }
    function onSystem(text) {
      setMessages((prev) => [...prev, { type: 'sys', text, at: new Date().toISOString() }]);
    }

    socket.on('chat:message', onMessage);
    socket.on('room:system', onSystem);
    return () => {
      socket.off('chat:message', onMessage);
      socket.off('room:system', onSystem);
    };
  }, [socket]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function send(e) {
    e.preventDefault();
    if (!text.trim() || !socket) return;
    socket.emit('chat:message', { roomId, text });
    setText('');
  }

  return (
    <div className="chat-panel">
      <div className="chat-messages">
        {messages.map((m, i) =>
          m.type === 'sys' ? (
            <div className="msg sys" key={i}>
              {m.text}
            </div>
          ) : (
            <div className="msg" key={i}>
              <span className="author">{m.author}: </span>
              <span>{m.text}</span>
            </div>
          )
        )}
        <div ref={bottomRef} />
      </div>
      <form className="chat-input" onSubmit={send}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message the room…"
        />
        <button className="btn" type="submit">
          Send
        </button>
      </form>
    </div>
  );
}
