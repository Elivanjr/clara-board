import {ClaraAPI} from "./api.js";
import {State} from "./state.js";

export function initBoard(app) {
  // Inicializa Canvas, sincronização, histórico e ferramentas da lousa.
  const {showToast, openModal, closeModal, escapeHtml, isAdmin} = app;
  const canvas = document.getElementById("drawingCanvas");
  const ctx = canvas.getContext("2d", {willReadFrequently: true});
  const previewCanvas = document.getElementById("boardPreviewCanvas");
  const previewCtx = previewCanvas.getContext("2d");

  function resizeCanvasPreserve() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const boardChanged = canvas.width !== width || canvas.height !== height;
    const previewChanged = previewCanvas.width !== width || previewCanvas.height !== height;
    if (!boardChanged && !previewChanged) return;
    canvas.width = width;
    canvas.height = height;
    previewCanvas.width = width;
    previewCanvas.height = height;
    if (boardChanged) renderBoardFromHistory();
    else renderBoardPreviews();
  }

  window.addEventListener("resize", () => {
    if (!document.getElementById("view-room").classList.contains("hidden")) {
      resizeCanvasPreserve();
    }
  });

  function getBoardHistoryState() {
    const active = new Map();
    const redoByUser = new Map();
    const operations = [...State.board.operations].sort((a, b) => a.id - b.id);
    for (const entry of operations) {
      const operation = entry.operation;
      if (operation.tool !== "history") {
        active.set(entry.id, true);
        redoByUser.set(entry.usuario_id, []);
        continue;
      }
      const stack = redoByUser.get(entry.usuario_id) || [];
      if (operation.action === "undo") {
        active.set(operation.target_id, false);
        stack.push(operation.target_id);
      } else if (operation.action === "redo") {
        active.set(operation.target_id, true);
        if (stack.at(-1) === operation.target_id) stack.pop();
      }
      redoByUser.set(entry.usuario_id, stack);
    }
    return {active, redoByUser, operations};
  }

  function toCanvasPoint(point) {
    return {x: point.x * canvas.width, y: point.y * canvas.height};
  }

  function applyBoardOperation(operation) {
    if (operation.tool === "brush" || operation.tool === "eraser") {
      if (operation.points.length < 2) return;
      ctx.globalCompositeOperation = operation.tool === "eraser" ? "destination-out" : "source-over";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(1, operation.size * canvas.width) * (operation.tool === "eraser" ? 3.5 : 1);
      ctx.strokeStyle = operation.color;
      ctx.beginPath();
      const first = toCanvasPoint(operation.points[0]);
      ctx.moveTo(first.x, first.y);
      operation.points.slice(1).forEach((point) => {
        const next = toCanvasPoint(point);
        ctx.lineTo(next.x, next.y);
      });
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
    } else if (operation.tool === "shape") {
      const start = toCanvasPoint(operation.start);
      const end = toCanvasPoint(operation.end);
      ctx.lineWidth = Math.max(1, operation.size * canvas.width);
      ctx.strokeStyle = operation.color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      drawShape(operation.shape, start.x, start.y, end.x, end.y);
    } else if (operation.tool === "fill") {
      const point = toCanvasPoint(operation.point);
      floodFill(point.x, point.y, operation.color);
    }
  }

  function renderBoardFromHistory() {
    // Reconstrói o desenho e os flashcards a partir das operações salvas.
    if (!State.room || canvas.width === 0 || canvas.height === 0) return;
    if (State.board.isDrawing) return;
    const {active, redoByUser, operations} = getBoardHistoryState();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const flashcards = new Map();
    operations.forEach((entry) => {
      const operation = entry.operation;
      if (operation.tool === "history" || !active.get(entry.id)) return;
      if (operation.tool !== "flashcard") {
        applyBoardOperation(operation);
        return;
      }
      const point = toCanvasPoint(operation.position);
      if (operation.action === "delete") flashcards.delete(operation.card_id);
      else if (operation.action === "move") {
        const card = flashcards.get(operation.card_id);
        if (card) { card.x = point.x; card.y = point.y; }
      } else {
        flashcards.set(operation.card_id, {
          id: operation.card_id,
          title: operation.title || "",
          content: operation.content || "",
          accent: operation.accent || "#EC4899",
          x: point.x,
          y: point.y
        });
      }
    });
    State.room.flashcards = [...flashcards.values()];
    const myOperations = operations.filter((entry) => entry.usuario_id === State.user.id);
    State.board.undoStack = myOperations.filter((entry) => entry.operation.tool !== "history" && active.get(entry.id)).map((entry) => entry.id);
    State.board.redoStack = redoByUser.get(State.user.id) || [];
    app.renderFlashcards();
    renderBoardPreviews();
    updateHistoryButtons();
  }

  async function refreshRoomData(roomId) {
    if (!State.room || State.room.id !== roomId) return;
    try {
      State.room.participants = await ClaraAPI.listParticipants(roomId);
      if (isAdmin()) State.room.pendingRequests = await ClaraAPI.listJoinRequests(roomId);
      app.renderParticipants();
    } catch (error) {
      if (error.status === 401) {
        ClaraAPI.clearSession();
        State.user = null;
        State.room = null;
        app.switchView("auth");
      }
    }
  }

  function disconnectBoard() {
    clearTimeout(State.board.reconnectTimer);
    clearInterval(State.board.presenceRefreshTimer);
    State.board.reconnectTimer = null;
    State.board.presenceRefreshTimer = null;
    const socket = State.board.socket;
    State.board.socket = null;
    State.board.snapshotReady = false;
    State.board.reconnectAttempt = 0;
    clearBoardPreviews();
    ClaraAPI.socket = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "leaving room view");
  }

  function connectBoard() {
    // Abre a conexão WebSocket e recebe o snapshot inicial da lousa.
    if (!State.room || !State.user) return;
    if (State.board.socket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(State.board.socket.readyState)) return;
    const roomId = State.room.id;
    State.board.snapshotReady = false;
    setConnIndicator("syncing");
    const socket = ClaraAPI.connectBoard(roomId, (event) => {
      if (State.room?.id !== roomId) return;
      if (event.type === "board_snapshot") {
        clearBoardPreviews();
        State.board.operations = event.operations;
        State.board.snapshotReady = true;
        State.board.reconnectAttempt = 0;
        renderBoardFromHistory();
        setConnIndicator("online");
        refreshRoomData(roomId);
        clearInterval(State.board.presenceRefreshTimer);
        State.board.presenceRefreshTimer = setInterval(() => refreshRoomData(roomId), 5000);
      } else if (event.type === "board_preview") {
        receiveBoardPreview(event);
      } else if (event.type === "board_operation") {
        const operation = event.operation;
        removeBoardPreview(operation.usuario_id, operation.client_id);
        if (!State.board.operations.some((saved) => saved.id === operation.id)) {
          State.board.operations.push(operation);
          renderBoardFromHistory();
        }
        setConnIndicator("online");
      } else if (event.type === "presence_changed") {
        refreshRoomData(roomId);
      } else if (event.type === "error") {
        showToast(event.detail || "A operação não foi aplicada.", "error");
        renderBoardFromHistory();
        setConnIndicator("error");
      }
    }, (event, closedSocket) => {
      if (State.board.socket !== closedSocket) return;
      State.board.socket = null;
      clearBoardPreviews();
      if (event.code === 1000) return;
      if (event.code === 4401) {
        ClaraAPI.clearSession();
        State.user = null;
        State.room = null;
        app.switchView("auth");
        showToast("Sua sessão expirou. Entre novamente.", "error");
        return;
      }
      if (event.code === 4403 || event.code === 4404) {
        sessionStorage.removeItem("clara-room");
        State.room = null;
        app.switchView("lobby");
        showToast("O acesso a esta sala foi encerrado.", "error");
        return;
      }
      setConnIndicator("error");
      const delay = Math.min(1000 * (2 ** State.board.reconnectAttempt), 10000);
      State.board.reconnectAttempt += 1;
      State.board.reconnectTimer = setTimeout(() => {
        if (State.room?.id === roomId && !document.getElementById("view-room").classList.contains("hidden")) connectBoard();
      }, delay);
    });
    State.board.socket = socket;
    socket.addEventListener("open", () => setConnIndicator("syncing"));
  }

  function setConnIndicator(mode) {
    const badge = document.getElementById("topbarConnBadge");
    const text = document.getElementById("topbarConnText");
    badge.className = "status-badge";
    if (mode === "syncing") {
      badge.classList.add("syncing");
      text.textContent = "Sincronizando...";
    } else if (mode === "error") {
      badge.classList.add("error");
      text.textContent = "Falha de sincronização";
    } else {
      text.textContent = "Conectado";
    }
  }

  function updateHistoryButtons() {
    document.getElementById("btnUndo").disabled = State.board.undoStack.length === 0;
    document.getElementById("btnRedo").disabled = State.board.redoStack.length === 0;
  }

  function clearBoardCompletely(record = true) {
    void record;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    clearBoardPreviews();
    State.board.operations = [];
    State.board.undoStack = [];
    State.board.redoStack = [];
    if (State.room) {
      State.room.flashcards = [];
      app.renderFlashcards();
    }
    updateHistoryButtons();
  }

  function createClientId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const value = Math.random() * 16 | 0;
      return (char === "x" ? value : (value & 3 | 8)).toString(16);
    });
  }

  function emitBoardOperation(operation, clientId = createClientId()) {
    // Envia uma operação final para persistência e broadcast.
    try {
      if (!State.board.snapshotReady || !State.board.socket || State.board.socket.readyState !== WebSocket.OPEN) {
        throw new Error("A lousa está reconectando. Tente novamente em instantes.");
      }
      State.board.socket.send(JSON.stringify({type: "operation", client_id: clientId, operation}));
      setConnIndicator("syncing");
    } catch (error) {
      showToast(error.message, "error");
      renderBoardFromHistory();
    }
  }

  document.getElementById("btnUndo").addEventListener("click", () => {
    if (!State.board.undoStack.length || !State.user) return;
    emitBoardOperation({tool: "history", action: "undo", target_id: State.board.undoStack.at(-1)});
  });

  document.getElementById("btnRedo").addEventListener("click", () => {
    if (!State.board.redoStack.length || !State.user) return;
    emitBoardOperation({tool: "history", action: "redo", target_id: State.board.redoStack.at(-1)});
  });

  document.querySelectorAll('#tools [data-tool="select"], #tools [data-tool="brush"], #tools [data-tool="eraser"], #tools [data-tool="shapes"], #tools [data-tool="fill"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-tool]").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-pressed", "true");
      State.board.tool = btn.dataset.tool === "shapes" ? "shape" : btn.dataset.tool;
      document.getElementById("shapeTypeSelect").classList.toggle("hidden", State.board.tool !== "shape");
    });
  });

  document.getElementById("shapeTypeSelect").addEventListener("change", (e) => {
    State.board.shapeType = e.target.value;
  });

  document.getElementById("brushSizeSelect").addEventListener("change", (e) => {
    State.board.size = Number(e.target.value);
  });

  document.querySelectorAll("[data-color]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-color]").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-pressed", "true");
      State.board.color = btn.dataset.color;
    });
  });

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width ? canvas.width / rect.width : 1;
    const scaleY = rect.height ? canvas.height / rect.height : 1;
    return {
      x: Math.max(0, Math.min(canvas.width - 1, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(canvas.height - 1, (e.clientY - rect.top) * scaleY))
    };
  }

  function normalizedPoint(x, y) {
    return {
      x: Math.round(x / canvas.width * 100000) / 100000,
      y: Math.round(y / canvas.height * 100000) / 100000
    };
  }

  function floodFill(startX, startY, hex) {
    const x = Math.floor(startX);
    const y = Math.floor(startY);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = img.data;
    const w = canvas.width;
    const h = canvas.height;

    const start = (y * w + x) * 4;
    const tR = data[start], tG = data[start + 1], tB = data[start + 2], tA = data[start + 3];
    const num = parseInt(hex.slice(1), 16);
    const fR = (num >> 16) & 255, fG = (num >> 8) & 255, fB = num & 255;
    const tolerance = 32;
    const transparentTarget = tA <= 24;
    const antialiasLimit = 200;

    if (!transparentTarget && tA === 255 && tR === fR && tG === fG && tB === fB) return;

    const visited = new Uint8Array(w * h);
    const startPos = y * w + x;
    const stack = [startPos];
    visited[startPos] = 1;

    const push = (cx, cy) => {
      if (cx < 0 || cx >= w || cy < 0 || cy >= h) return;
      const pos = cy * w + cx;
      if (visited[pos]) return;
      visited[pos] = 1;
      stack.push(pos);
    };

    while (stack.length) {
      const pos = stack.pop();
      const p = pos * 4;
      const r = data[p], g = data[p + 1], b = data[p + 2], a = data[p + 3];
      const cx = pos % w;
      const cy = (pos - cx) / w;

      if (transparentTarget) {
        if (a <= 24) {
          data[p] = fR;
          data[p + 1] = fG;
          data[p + 2] = fB;
          data[p + 3] = 255;
          push(cx + 1, cy);
          push(cx - 1, cy);
          push(cx, cy + 1);
          push(cx, cy - 1);
        } else if (a < 255) {
          // Compõe o preenchimento por baixo do antialias do traço vizinho.
          const alpha = a / 255;
          data[p] = Math.round(r * alpha + fR * (1 - alpha));
          data[p + 1] = Math.round(g * alpha + fG * (1 - alpha));
          data[p + 2] = Math.round(b * alpha + fB * (1 - alpha));
          data[p + 3] = 255;
          if (a < antialiasLimit) {
            push(cx + 1, cy);
            push(cx - 1, cy);
            push(cx, cy + 1);
            push(cx, cy - 1);
          }
        }
      } else if (
        Math.abs(r - tR) <= tolerance &&
        Math.abs(g - tG) <= tolerance &&
        Math.abs(b - tB) <= tolerance &&
        Math.abs(a - tA) <= tolerance
      ) {
        data[p] = fR;
        data[p + 1] = fG;
        data[p + 2] = fB;
        data[p + 3] = 255;
        push(cx + 1, cy);
        push(cx - 1, cy);
        push(cx, cy + 1);
        push(cx, cy - 1);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function drawShape(type, x1, y1, x2, y2, targetContext = ctx) {
    targetContext.beginPath();
    if (type === "rect") {
      targetContext.strokeRect(x1, y1, x2 - x1, y2 - y1);
    } else if (type === "circle") {
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      targetContext.ellipse(Math.min(x1, x2) + rx, Math.min(y1, y2) + ry, rx, ry, 0, 0, Math.PI * 2);
      targetContext.stroke();
    } else if (type === "line") {
      targetContext.moveTo(x1, y1);
      targetContext.lineTo(x2, y2);
      targetContext.stroke();
    } else if (type === "arrow") {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const len = 15;
      targetContext.moveTo(x1, y1);
      targetContext.lineTo(x2, y2);
      targetContext.lineTo(x2 - len * Math.cos(angle - Math.PI / 6), y2 - len * Math.sin(angle - Math.PI / 6));
      targetContext.moveTo(x2, y2);
      targetContext.lineTo(x2 - len * Math.cos(angle + Math.PI / 6), y2 - len * Math.sin(angle + Math.PI / 6));
      targetContext.stroke();
    }
  }

  function sendBoardPreview(operation) {
    const socket = State.board.socket;
    if (!State.board.activeStrokeId || !State.board.snapshotReady || !socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({
      type: "board_preview",
      client_id: State.board.activeStrokeId,
      sequence: State.board.previewSequence++,
      operation
    }));
    State.board.lastPreviewAt = performance.now();
  }

  function flushBrushPreview(force = false) {
    if (!State.board.previewPendingPoints.length) return;
    if (!force && performance.now() - State.board.lastPreviewAt < 40) return;
    const points = State.board.previewPendingPoints.splice(0, 256);
    sendBoardPreview({
      tool: State.board.tool,
      points,
      color: State.board.color,
      size: State.board.size / canvas.width
    });
  }

  function clearBoardPreviews() {
    for (const preview of State.board.previews.values()) clearTimeout(preview.timeoutId);
    State.board.previews.clear();
    previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
  }

  function removeBoardPreview(userId, clientId) {
    const key = `${userId}:${clientId}`;
    const preview = State.board.previews.get(key);
    if (!preview) return;
    clearTimeout(preview.timeoutId);
    State.board.previews.delete(key);
    renderBoardPreviews();
  }

  function receiveBoardPreview(event) {
    const key = `${event.usuario_id}:${event.client_id}`;
    let preview = State.board.previews.get(key);
    if (!preview) {
      preview = {
        usuario_id: event.usuario_id,
        client_id: event.client_id,
        sequence: -1,
        operation: null,
        points: [],
        timeoutId: null
      };
      State.board.previews.set(key, preview);
    }
    if (event.sequence <= preview.sequence) return;
    preview.sequence = event.sequence;
    if (event.operation.tool === "brush" || event.operation.tool === "eraser") {
      preview.operation = {...event.operation};
      preview.points.push(...event.operation.points);
      preview.operation.points = preview.points;
    } else {
      preview.operation = event.operation;
    }
    clearTimeout(preview.timeoutId);
    preview.timeoutId = setTimeout(() => removeBoardPreview(event.usuario_id, event.client_id), 5000);
    renderBoardPreviews();
  }

  function renderBoardPreviews() {
    if (!previewCtx || previewCanvas.width === 0 || previewCanvas.height === 0) return;
    previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
    for (const preview of State.board.previews.values()) {
      if (preview.usuario_id === State.user?.id && preview.client_id === State.board.activeStrokeId) continue;
      const operation = preview.operation;
      if (!operation) continue;
      previewCtx.save();
      previewCtx.globalCompositeOperation = "source-over";
      previewCtx.globalAlpha = 0.8;
      previewCtx.lineCap = "round";
      previewCtx.lineJoin = "round";
      previewCtx.lineWidth = Math.max(1, operation.size * previewCanvas.width) * (operation.tool === "eraser" ? 3.5 : 1);
      previewCtx.strokeStyle = operation.tool === "eraser" ? "#F43F5E" : operation.color;
      if (operation.tool === "eraser") previewCtx.setLineDash([8, 6]);
      if (operation.tool === "brush" || operation.tool === "eraser") {
        const points = preview.points.map(toCanvasPoint);
        if (points.length === 1) {
          previewCtx.beginPath();
          previewCtx.arc(points[0].x, points[0].y, Math.max(1, previewCtx.lineWidth / 2), 0, Math.PI * 2);
          previewCtx.fillStyle = previewCtx.strokeStyle;
          previewCtx.fill();
        } else if (points.length > 1) {
          previewCtx.beginPath();
          previewCtx.moveTo(points[0].x, points[0].y);
          points.slice(1).forEach((point) => previewCtx.lineTo(point.x, point.y));
          previewCtx.stroke();
        }
      } else if (operation.tool === "shape") {
        const start = toCanvasPoint(operation.start);
        const end = toCanvasPoint(operation.end);
        drawShape(operation.shape, start.x, start.y, end.x, end.y, previewCtx);
      }
      previewCtx.restore();
    }
  }

  const viewport = document.getElementById("boardViewport");
  const activePointers = new Map();
  let gestureState = { scale: 1, panX: 0, panY: 0, lastDist: 0, lastMid: null };

  function applyViewportTransform() {
    if (!viewport) return;
    viewport.style.transform = `translate(${gestureState.panX}px, ${gestureState.panY}px) scale(${gestureState.scale})`;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!State.room) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      e.preventDefault();
      if (State.board.isDrawing) {
        State.board.isDrawing = false;
        State.board.activeStrokeId = null;
        State.board.previewPendingPoints = [];
        renderBoardFromHistory();
      }
      const pts = [...activePointers.values()];
      gestureState.lastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      gestureState.lastMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      return;
    }
    if (activePointers.size > 2) return;
    if (!State.board.snapshotReady || !State.board.socket || State.board.socket.readyState !== WebSocket.OPEN) {
      showToast("Aguarde a conexão com a lousa antes de desenhar.", "error");
      return;
    }
    const {x, y} = getPos(e);
    const tool = State.board.tool;

    if (tool === "fill") {
      floodFill(x, y, State.board.color);
      emitBoardOperation({
        tool: "fill",
        point: normalizedPoint(x, y),
        color: State.board.color
      });
      return;
    }

    e.preventDefault();
    State.board.isDrawing = true;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    State.board.startX = x;
    State.board.startY = y;
    State.board.lastPoint = {x, y};
    State.board.pendingPoints = [normalizedPoint(x, y)];
    State.board.activeStrokeId = createClientId();
    State.board.previewSequence = 0;
    State.board.previewPendingPoints = [];
    State.board.lastPreviewAt = 0;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = tool === "eraser" ? State.board.size * 3.5 : State.board.size;
    ctx.strokeStyle = State.board.color;
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";

    if (tool === "brush" || tool === "eraser") {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.1, y + 0.1);
      ctx.stroke();
      State.board.previewPendingPoints.push(normalizedPoint(x, y));
      flushBrushPreview(true);
    } else if (tool === "shape") {
      State.board.snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
      sendBoardPreview({
        tool: "shape",
        shape: State.board.shapeType,
        start: normalizedPoint(x, y),
        end: normalizedPoint(x, y),
        color: State.board.color,
        size: State.board.size / canvas.width
      });
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.size === 2) {
      e.preventDefault();
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      if (gestureState.lastDist > 0 && gestureState.lastMid) {
        const nextScale = Math.max(0.5, Math.min(3, gestureState.scale * (dist / gestureState.lastDist)));
        gestureState.scale = nextScale;
        gestureState.panX += mid.x - gestureState.lastMid.x;
        gestureState.panY += mid.y - gestureState.lastMid.y;
        applyViewportTransform();
      }
      gestureState.lastDist = dist;
      gestureState.lastMid = mid;
      return;
    }
    if (!State.board.isDrawing) return;
    const {x, y} = getPos(e);
    const tool = State.board.tool;

    if (tool === "brush" || tool === "eraser") {
      ctx.lineTo(x, y);
      ctx.stroke();
      const last = State.board.lastPoint;
      if (State.board.pendingPoints.length < 4096 && Math.hypot(x - last.x, y - last.y) >= 1.5) {
        State.board.pendingPoints.push(normalizedPoint(x, y));
        State.board.lastPoint = {x, y};
        State.board.previewPendingPoints.push(normalizedPoint(x, y));
        flushBrushPreview();
      }
    } else if (tool === "shape" && State.board.snapshot) {
      ctx.putImageData(State.board.snapshot, 0, 0);
      drawShape(State.board.shapeType, State.board.startX, State.board.startY, x, y);
      State.board.lastPoint = {x, y};
      if (performance.now() - State.board.lastPreviewAt >= 40) {
        sendBoardPreview({
          tool: "shape",
          shape: State.board.shapeType,
          start: normalizedPoint(State.board.startX, State.board.startY),
          end: normalizedPoint(x, y),
          color: State.board.color,
          size: State.board.size / canvas.width
        });
      }
    }
  });

  function endStroke(event) {
    if (event) activePointers.delete(event.pointerId);
    if (activePointers.size < 2) {
      gestureState.lastDist = 0;
      gestureState.lastMid = null;
    }
    if (!State.board.isDrawing) return;
    const point = event ? getPos(event) : State.board.lastPoint;
    const tool = State.board.tool;
    State.board.isDrawing = false;
    ctx.globalCompositeOperation = "source-over";
    State.board.snapshot = null;
    if (event.type === "pointercancel") {
      State.board.activeStrokeId = null;
      State.board.previewPendingPoints = [];
      renderBoardFromHistory();
      return;
    }
    const clientId = State.board.activeStrokeId || createClientId();
    if (tool === "shape") {
      emitBoardOperation({
        tool: "shape",
        shape: State.board.shapeType,
        start: normalizedPoint(State.board.startX, State.board.startY),
        end: normalizedPoint(point.x, point.y),
        color: State.board.color,
        size: State.board.size / canvas.width
      }, clientId);
    } else {
      if (point && Math.hypot(point.x - State.board.lastPoint.x, point.y - State.board.lastPoint.y) >= 1.5 && State.board.pendingPoints.length < 4096) {
        State.board.pendingPoints.push(normalizedPoint(point.x, point.y));
        State.board.previewPendingPoints.push(normalizedPoint(point.x, point.y));
      }
      while (State.board.previewPendingPoints.length) flushBrushPreview(true);
      const points = State.board.pendingPoints;
      if (points.length < 2) points.push({...points[0]});
      emitBoardOperation({
        tool,
        points,
        color: State.board.color,
        size: State.board.size / canvas.width
      }, clientId);
    }
    State.board.pendingPoints = [];
    State.board.previewPendingPoints = [];
    State.board.activeStrokeId = null;
  }

  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);

  return {resizeCanvasPreserve, connectBoard, disconnectBoard, clearBoardCompletely, renderBoardFromHistory, canvas, ctx, emitBoardOperation, normalizedPoint, createClientId};
}
