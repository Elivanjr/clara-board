import {State} from "./state.js";

export function initBoardCursors() {
  const layer = document.getElementById("boardCursorsLayer");
  const viewport = document.getElementById("boardViewport");

  function send(position, visible = true) {
    const socket = State.board.socket;
    if (!State.board.snapshotReady || !socket || socket.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (visible && now - State.board.cursorLastSentAt < 50) return;
    State.board.cursorLastSentAt = now;
    socket.send(JSON.stringify({type: "board_cursor", position, visible}));
  }

  function receive(event) {
    if (event.usuario_id === State.user?.id) return;
    if (!event.visible || !event.position) State.board.cursors.delete(event.usuario_id);
    else State.board.cursors.set(event.usuario_id, event);
    render();
  }

  function render() {
    if (!layer) return;
    layer.innerHTML = "";
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    for (const cursor of State.board.cursors.values()) {
      const marker = document.createElement("div");
      marker.className = "board-remote-cursor";
      marker.style.left = `${cursor.position.x * 100}%`;
      marker.style.top = `${cursor.position.y * 100}%`;
      marker.innerHTML = '<span class="board-remote-cursor-icon" aria-hidden="true"></span>';
      const label = document.createElement("span");
      label.className = "board-remote-cursor-label";
      label.textContent = cursor.usuario_nome || "Participante";
      marker.append(label);
      layer.append(marker);
    }
  }

  function clear() {
    State.board.cursors.clear();
    render();
  }

  return {send, receive, render, clear};
}
