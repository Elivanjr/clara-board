function readStoredAccessToken() {
  try {
    return sessionStorage.getItem("clara-access-token");
  } catch {
    return null;
  }
}

export const ClaraAPI = {
  accessToken: readStoredAccessToken(),
  socket: null,

  async request(path, options = {}) {
    // Executa uma chamada HTTP usando o token atual da sessão.
    const headers = new Headers(options.headers || {});
    if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
    if (options.body) headers.set("Content-Type", "application/json");
    const response = await fetch(path, {...options, headers});
    if (response.status === 204) return null;
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        "invalid email or password": "E-mail ou senha inválidos.",
        "email already registered": "Este e-mail já possui cadastro.",
        "room not found": "Sala inexistente ou indisponível.",
        "room is full": "Esta sala já atingiu o limite de participantes definido pelo administrador.",
        "user already owns or participates in a room": "Você já participa de uma sala ativa.",
        "a request already exists for this room": "Você já solicitou entrada nesta sala.",
        "user was removed from this room": "Você foi removido(a) desta sala pelo administrador.",
        "join request was rejected for this room": "Sua solicitação de entrada nesta sala foi recusada pelo administrador."
      };
      const error = new Error(messages[body.detail] || body.detail || "Falha ao comunicar com o servidor.");
      error.status = response.status;
      throw error;
    }
    return body;
  },

  setAccessToken(token) {
    this.accessToken = token;
    try {
      if (token) sessionStorage.setItem("clara-access-token", token);
      else sessionStorage.removeItem("clara-access-token");
    } catch {
    }
  },

  clearSession() {
    this.setAccessToken(null);
  },

  async getCurrentUser() {
    return this.mapUser(await this.request("/auth/me"));
  },

  async login(email, password) {
    const token = await this.request("/auth/login", {
      method: "POST",
      body: JSON.stringify({email, senha: password})
    });
    this.setAccessToken(token.access_token);
    try {
      return {user: await this.getCurrentUser()};
    } catch (error) {
      this.clearSession();
      throw error;
    }
  },

  async register(name, email, password) {
    await this.request("/auth/register", {
      method: "POST",
      body: JSON.stringify({nome: name.trim(), email: email.trim(), senha: password})
    });
    return this.login(email, password);
  },

  mapUser(user) {
    return {id: user.id, name: user.nome, email: user.email};
  },

  mapRoom(room, user, adminId = user.id) {
    return {
      id: room.id,
      code: room.codigo || room.code,
      name: room.nome || room.name,
      max: room.max_participantes ?? room.max ?? 4,
      adminId,
      participants: [],
      pendingRequests: [],
      messages: [],
      flashcards: [],
      shapes: []
    };
  },

  async createRoom(roomName, maxParticipantes, user) {
    const room = await this.request("/rooms", {
      method: "POST",
      body: JSON.stringify({nome: roomName.trim(), max_participantes: maxParticipantes})
    });
    return this.mapRoom(room, user);
  },

  async getMyActiveRoom() {
    return this.request("/rooms/me/active");
  },

  async lookupRoom(code) {
    const room = await this.request(`/rooms/${encodeURIComponent(code.trim().toUpperCase())}`);
    return {id: room.id, code: room.codigo, name: room.nome, max: room.max_participantes};
  },

  async requestJoin(code) {
    return this.request(`/rooms/${encodeURIComponent(code)}/requests`, {method: "POST"});
  },

  async getMyJoinRequest(roomId) {
    return this.request(`/rooms/${roomId}/requests/me`);
  },

  async listJoinRequests(roomId) {
    const requests = await this.request(`/rooms/${roomId}/requests`);
    return requests.map((request) => ({
      id: request.id,
      userId: request.usuario_id,
      name: request.nome || `Participante ${request.usuario_id}`
    }));
  },

  async decideJoinRequest(roomId, requestId, approve) {
    return this.request(`/rooms/${roomId}/requests/${requestId}/decision?approve=${approve}`, {method: "POST"});
  },

  async listParticipants(roomId) {
    const participants = await this.request(`/rooms/${roomId}/participants`);
    return participants.map((person) => ({
      id: person.usuario_id,
      name: person.nome,
      isAdmin: person.papel === "administrador",
      color: person.papel === "administrador" ? "#3B82F6" : "#10B981"
    }));
  },

  async updateRoom(roomId, name) {
    return this.request(`/rooms/${roomId}`, {
      method: "PATCH",
      body: JSON.stringify({nome: name})
    });
  },

  async removeParticipant(roomId, participantId) {
    return this.request(`/rooms/${roomId}/participants/${participantId}`, {method: "DELETE"});
  },

  async leaveRoom(roomId) {
    return this.request(`/rooms/${roomId}/leave`, {method: "POST"});
  },

  connectChat(roomId, onEvent, onClose) {
    // Abre o WebSocket responsável pelo chat da sala.
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${scheme}//${location.host}/rooms/${roomId}/chat?token=${encodeURIComponent(this.accessToken)}`);
    socket.addEventListener("message", (event) => {
      try { onEvent(JSON.parse(event.data)); }
      catch { onEvent({type: "error", detail: "A resposta do chat não pôde ser lida."}); }
    });
    socket.addEventListener("close", (event) => onClose(event, socket));
    socket.addEventListener("error", () => {});
    return socket;
  },

  connectBoard(roomId, onEvent, onClose) {
    // Abre o WebSocket responsável pela lousa compartilhada.
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${scheme}//${location.host}/rooms/${roomId}/board?token=${encodeURIComponent(this.accessToken)}`);
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      try {
        onEvent(JSON.parse(event.data));
      } catch {
        onEvent({type: "error", detail: "A resposta do servidor não pôde ser lida."});
      }
    });
    socket.addEventListener("close", (event) => onClose(event, socket));
    socket.addEventListener("error", () => {});
    return socket;
  },

  sendBoardOperation(operation) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error("A lousa está reconectando. Tente novamente em instantes.");
    }
    const clientId = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    this.socket.send(JSON.stringify({type: "operation", client_id: clientId, operation}));
    return clientId;
  },

  _now() {
    return new Date().toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"});
  }
};

