import {ClaraAPI} from "./api.js";
import {State} from "./state.js";

export function initChat(app) {
  // Inicializa histórico, validação e comunicação do chat.
  const {containsEmoji, escapeHtml, getInitials} = app;
  const chatInput = document.getElementById("chatInput");
  const chatCounter = document.getElementById("chatCharCounter");
  const chatErr = document.getElementById("chatErrorMsg");
  const workspace = document.querySelector(".workspace");
  const toggleChatButton = document.getElementById("btnToggleChat");
  let socket = null;
  let activeRoomId = null;
  let reconnectTimer = null;

  function mapMessage(message) {
    return {
      id: message.id,
      author: message.autor,
      text: message.texto,
      timestamp: new Date(message.criado_em).toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"}),
      isOwn: message.usuario_id === State.user?.id,
      avatarColor: message.usuario_id === State.user?.id ? "#7C3AED" : "#3B82F6"
    };
  }

  function disconnectChat() {
    activeRoomId = null;
    clearTimeout(reconnectTimer);
    const current = socket;
    socket = null;
    if (current && current.readyState < WebSocket.CLOSING) current.close(1000, "leaving room view");
  }

  function connectChat(roomId) {
    if (socket && activeRoomId === roomId && [WebSocket.OPEN, WebSocket.CONNECTING].includes(socket.readyState)) return;
    disconnectChat();
    activeRoomId = roomId;
    socket = ClaraAPI.connectChat(roomId, (event) => {
      if (activeRoomId !== roomId || !State.room) return;
      if (event.type === "chat_history") {
        State.room.messages = event.messages.map(mapMessage);
        renderChat();
      } else if (event.type === "chat_message") {
        State.room.messages.push(mapMessage(event.message));
        renderChat();
        const mtabChat = document.getElementById("mtabChat");
        const badge = document.getElementById("mtabChatBadge");
        if (badge && mtabChat && window.innerWidth <= 960 && mtabChat.getAttribute("aria-selected") !== "true") {
          badge.classList.remove("hidden");
        }
      } else if (event.type === "error") {
        chatErr.textContent = event.detail || "A mensagem não foi enviada.";
        chatErr.classList.remove("hidden");
      }
    }, (event, closedSocket) => {
      if (socket !== closedSocket || event.code === 1000) return;
      socket = null;
      if (activeRoomId === roomId) {
        chatErr.textContent = "Reconectando ao chat...";
        chatErr.classList.remove("hidden");
        reconnectTimer = setTimeout(() => {
          if (activeRoomId === roomId && State.room) connectChat(roomId);
        }, 1500);
      }
    });
  }

  function renderChat() {
    // Desenha as mensagens atuais no painel do chat.
    const box = document.getElementById("chatMessages");
    box.innerHTML = "";
    if (!State.room) return;

    State.room.messages.forEach((m) => {
      const row = document.createElement("div");
      row.className = "msg-row" + (m.isOwn ? " own" : "");
      row.innerHTML = `
        <div class="msg-avatar" style="background:${m.avatarColor || "#3B82F6"}">${getInitials(m.author)}</div>
        <div class="msg-content">
          <div class="msg-meta">
            <span class="msg-author">${escapeHtml(m.author)}</span>
            <span class="msg-time">${escapeHtml(m.timestamp)}</span>
          </div>
          <div class="msg-bubble">${escapeHtml(m.text)}</div>
        </div>
      `;
      box.appendChild(row);
    });

    box.scrollTop = box.scrollHeight;
  }

  toggleChatButton.addEventListener("click", () => {
    const collapsed = workspace.classList.toggle("sidebar-collapsed");
    toggleChatButton.setAttribute("aria-expanded", String(!collapsed));
    toggleChatButton.title = collapsed ? "Mostrar participantes e chat" : "Esconder participantes e chat";
    toggleChatButton.setAttribute("aria-label", collapsed ? "Mostrar participantes e chat" : "Esconder participantes e chat");
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  });

  chatInput.addEventListener("input", () => {
    const len = chatInput.value.length;
    chatCounter.textContent = `${len}/255`;
    chatCounter.classList.toggle("near", len >= 220 && len <= 255);
    chatCounter.classList.toggle("over", len > 255);

    if (containsEmoji(chatInput.value)) {
      chatErr.textContent = "Emojis não são permitidos no chat.";
      chatErr.classList.remove("hidden");
      chatInput.setAttribute("aria-invalid", "true");
    } else if (len > 255) {
      chatErr.textContent = "Limite máximo de 255 caracteres excedido.";
      chatErr.classList.remove("hidden");
      chatInput.setAttribute("aria-invalid", "true");
    } else {
      chatErr.classList.add("hidden");
      chatInput.removeAttribute("aria-invalid");
    }
  });

  document.getElementById("chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!State.room || !State.user) return;

    const raw = chatInput.value;
    const trimmed = raw.trim();

    if (!trimmed) {
      chatErr.textContent = "Digite uma mensagem antes de enviar.";
      chatErr.classList.remove("hidden");
      return;
    }
    if (raw.length > 255) {
      chatErr.textContent = "A mensagem não pode ultrapassar 255 caracteres.";
      chatErr.classList.remove("hidden");
      return;
    }
    if (containsEmoji(raw)) {
      chatErr.textContent = "Emojis não são permitidos. Use apenas texto.";
      chatErr.classList.remove("hidden");
      return;
    }

    const btn = document.getElementById("btnChatSend");
    btn.disabled = true;
    try {
      if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("chat disconnected");
      socket.send(JSON.stringify({type: "chat_message", texto: trimmed}));
      chatInput.value = "";
      chatCounter.textContent = "0/255";
      chatCounter.classList.remove("near", "over");
      chatErr.classList.add("hidden");
      renderChat();
    } catch {
      chatErr.textContent = "Falha de rede: a mensagem não foi enviada.";
      chatErr.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      chatInput.focus();
    }
  });

  return {renderChat, connectChat, disconnectChat};
}
