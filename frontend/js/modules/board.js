import {ClaraAPI} from "./api.js";
import {State} from "./state.js";
import {initBoardCursors} from "./board-cursors.js";

export function initBoard(app) {
  // Inicializa Canvas, sincronização, histórico e ferramentas da lousa.
  const BOARD_WIDTH = 1024;
  const BOARD_HEIGHT = 576;
  const {showToast, isAdmin} = app;
  const canvas = document.getElementById("drawingCanvas");
  const ctx = canvas.getContext("2d", {willReadFrequently: true});
  const previewCanvas = document.getElementById("boardPreviewCanvas");
  const previewCtx = previewCanvas.getContext("2d");
  const shapeOverlayLayer = document.getElementById("shapeOverlayLayer");
  const viewport = document.getElementById("boardViewport");
  const cursors = initBoardCursors();
  const HIT_ZONE = 11;

  function roundNorm(value) {
    return Math.round(Math.max(0, Math.min(1, value)) * 100000) / 100000;
  }

  function primaryColor() {
    return State.board.colorA || State.board.color || "#1E1E24";
  }

  function isGradientBrush() {
    return State.board.tool === "brush" && State.board.brushVariant === "gradient";
  }

  function isFreehand(tool) {
    return tool === "brush" || tool === "pen" || tool === "eraser";
  }

  function serializeBrushTool(tool = State.board.tool) {
    return tool === "eraser" ? "eraser" : "brush";
  }

  function resizeCanvasPreserve() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const boardChanged = canvas.width !== BOARD_WIDTH || canvas.height !== BOARD_HEIGHT;
    const previewChanged = previewCanvas.width !== BOARD_WIDTH || previewCanvas.height !== BOARD_HEIGHT;
    if (!boardChanged && !previewChanged) return;
    canvas.width = BOARD_WIDTH;
    canvas.height = BOARD_HEIGHT;
    previewCanvas.width = BOARD_WIDTH;
    previewCanvas.height = BOARD_HEIGHT;
    if (boardChanged) renderBoardFromHistory();
    else renderBoardPreviews();
  }

  window.addEventListener("resize", () => {
    if (!document.getElementById("view-room").classList.contains("hidden")) {
      resizeCanvasPreserve();
    }
  });
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => {
      if (!document.getElementById("view-room").classList.contains("hidden") && State.room) {
        resizeCanvasPreserve();
      }
    }).observe(canvas.parentElement);
  }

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

  function toCanvasPoint(point, targetCanvas = canvas) {
    return {x: point.x * targetCanvas.width, y: point.y * targetCanvas.height};
  }

  function operationLineWidth(operation, targetCanvas = canvas) {
    return Math.max(1, operation.screen_size ? operation.size : operation.size * targetCanvas.width);
  }

  function drawBrushStroke(operation, targetCtx = ctx, targetCanvas = canvas) {
    const points = operation.points.map((point) => toCanvasPoint(point, targetCanvas));
    if (!points.length) return;
    const eraser = operation.tool === "eraser";
    const gradient = !eraser && Boolean(operation.gradient && operation.color_b);
    targetCtx.save();
    targetCtx.globalCompositeOperation = eraser ? "destination-out" : "source-over";
    targetCtx.lineCap = "round";
    targetCtx.lineJoin = "round";
    targetCtx.lineWidth = operationLineWidth(operation, targetCanvas) * (eraser ? 3.5 : 1);

    let strokeStyle = operation.color;
    if (gradient) {
      const first = points[0];
      const last = points[points.length - 1];
      if (Math.hypot(last.x - first.x, last.y - first.y) > 0.5) {
        const gradientStyle = targetCtx.createLinearGradient(first.x, first.y, last.x, last.y);
        gradientStyle.addColorStop(0, operation.color);
        gradientStyle.addColorStop(1, operation.color_b);
        strokeStyle = gradientStyle;
      }
    }
    targetCtx.strokeStyle = strokeStyle;
    targetCtx.fillStyle = strokeStyle;

    if (points.length === 1) {
      targetCtx.beginPath();
      targetCtx.arc(points[0].x, points[0].y, Math.max(1, targetCtx.lineWidth / 2), 0, Math.PI * 2);
      targetCtx.fill();
    } else {
      targetCtx.beginPath();
      targetCtx.moveTo(points[0].x, points[0].y);
      points.slice(1).forEach((point) => targetCtx.lineTo(point.x, point.y));
      targetCtx.stroke();
    }
    targetCtx.restore();
  }

  function applyBoardOperation(operation) {
    if (operation.tool === "brush" || operation.tool === "eraser") {
      if (operation.points.length < 2) return;
      drawBrushStroke(operation, ctx, canvas);
    } else if (operation.tool === "shape") {
      const start = toCanvasPoint(operation.start);
      const end = toCanvasPoint(operation.end);
      ctx.save();
      ctx.lineWidth = operationLineWidth(operation, canvas);
      ctx.strokeStyle = operation.color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      drawShape(operation.shape, start.x, start.y, end.x, end.y);
      ctx.restore();
    } else if (operation.tool === "fill") {
      const point = toCanvasPoint(operation.point);
      floodFill(point.x, point.y, operation.color);
    }
  }

  function renderBoardFromHistory(options = {}) {
    // Reconstrói o desenho, as formas e os flashcards a partir das operações salvas.
    if (!State.room || canvas.width === 0 || canvas.height === 0) return;
    if (State.board.isDrawing) return;
    const updateCards = options.cards !== false;
    const {active, redoByUser, operations} = getBoardHistoryState();
    const shapeUpdates = new Map();
    operations.forEach((entry) => {
      const operation = entry.operation;
      if (operation.tool === "shape_update" && active.get(entry.id)) {
        shapeUpdates.set(operation.target_id, {start: operation.start, end: operation.end});
      }
    });

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const flashcards = new Map();
    const shapes = new Map();
    operations.forEach((entry) => {
      const operation = entry.operation;
      if (operation.tool === "history" || !active.get(entry.id)) return;
      if (operation.tool === "shape_update") return;
      if (operation.tool === "flashcard") {
        if (!updateCards) return;
        const point = toCanvasPoint(operation.position);
        if (operation.action === "delete") flashcards.delete(operation.card_id);
        else if (operation.action === "move") {
          const card = flashcards.get(operation.card_id);
          if (card) { card.x = point.x; card.y = point.y; }
        } else if (operation.action === "update") {
          const card = flashcards.get(operation.card_id);
          if (card) {
            if (operation.kind) card.kind = operation.kind;
            if (operation.title !== undefined && operation.title !== null) card.title = operation.title;
            if (operation.content !== undefined && operation.content !== null) card.content = operation.content;
            if (operation.text !== undefined && operation.text !== null) card.text = operation.text;
            if (operation.font_size !== undefined && operation.font_size !== null) card.font_size = operation.font_size;
            if (operation.accent) card.accent = operation.accent;
            if (operation.width !== undefined && operation.width !== null) card.width = operation.width;
            if (operation.height !== undefined && operation.height !== null) card.height = operation.height;
            card.x = point.x;
            card.y = point.y;
          }
        } else {
          flashcards.set(operation.card_id, {
            id: operation.card_id,
            kind: operation.kind || "card",
            title: operation.title || "",
            content: operation.content || "",
            text: operation.text || "",
            font_size: operation.font_size ?? null,
            accent: operation.accent || "#EC4899",
            width: operation.width ?? null,
            height: operation.height ?? null,
            x: point.x,
            y: point.y
          });
        }
        return;
      }
      if (operation.tool === "shape") {
        const update = shapeUpdates.get(entry.id);
        let start = update ? update.start : operation.start;
        let end = update ? update.end : operation.end;
        const draft = State.board.shapeDraft;
        if (draft && draft.targetId === entry.id) {
          start = draft.start;
          end = draft.end;
        }
        applyBoardOperation({...operation, start, end});
        shapes.set(entry.id, {
          id: entry.id,
          shape: operation.shape,
          start: {...start},
          end: {...end},
          color: operation.color,
          size: operation.size
        });
        return;
      }
      applyBoardOperation(operation);
    });

    if (updateCards) State.room.flashcards = [...flashcards.values()];
    State.room.shapes = [...shapes.values()];
    if (State.board.selectedShapeId && !shapes.has(State.board.selectedShapeId)) {
      State.board.selectedShapeId = null;
    }
    if (State.board.hoverShapeId && !shapes.has(State.board.hoverShapeId)) {
      State.board.hoverShapeId = null;
    }
    const myOperations = operations.filter((entry) => entry.usuario_id === State.user.id);
    State.board.undoStack = myOperations.filter((entry) => entry.operation.tool !== "history" && active.get(entry.id)).map((entry) => entry.id);
    State.board.redoStack = redoByUser.get(State.user.id) || [];
    updateHistoryButtons();
    if (updateCards) app.renderFlashcards();
    renderShapeOverlay();
    renderBoardPreviews();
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
    State.board.shapeDraft = null;
    State.board.liveStroke = null;
    clearBoardPreviews();
    cursors.clear();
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
        State.board.shapeDraft = null;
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
      } else if (event.type === "board_cursor") {
        cursors.receive(event);
      } else if (event.type === "board_operation") {
        const entry = event.operation;
        const incoming = entry.operation || {};
        removeBoardPreview(entry.usuario_id, entry.client_id);
        if (!State.board.operations.some((saved) => saved.id === entry.id)) {
          State.board.operations.push(entry);
          if (incoming.tool === "shape_update" && State.board.shapeDraft?.targetId === incoming.target_id) {
            State.board.shapeDraft = null;
          }
          renderBoardFromHistory();
        }
        setConnIndicator("online");
      } else if (event.type === "presence_changed") {
        refreshRoomData(roomId);
      } else if (event.type === "error") {
        showToast(event.detail || "A operação não foi aplicada.", "error");
        State.board.shapeDraft = null;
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

  function sendBoardCursor(position, visible = true) {
    cursors.send(position, visible);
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
    State.board.selectedShapeId = null;
    State.board.hoverShapeId = null;
    State.board.shapeDraft = null;
    State.board.liveStroke = null;
    if (State.room) {
      State.room.flashcards = [];
      State.room.shapes = [];
      app.renderFlashcards();
    }
    renderShapeOverlay();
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
      State.board.shapeDraft = null;
      showToast(error.message, "error");
      renderBoardFromHistory();
    }
  }

  function triggerUndo() {
    if (!State.board.undoStack.length || !State.user || !State.board.snapshotReady) return;
    emitBoardOperation({tool: "history", action: "undo", target_id: State.board.undoStack.at(-1)});
  }

  function triggerRedo() {
    if (!State.board.redoStack.length || !State.user || !State.board.snapshotReady) return;
    emitBoardOperation({tool: "history", action: "redo", target_id: State.board.redoStack.at(-1)});
  }

  document.getElementById("btnUndo").addEventListener("click", triggerUndo);
  document.getElementById("btnRedo").addEventListener("click", triggerRedo);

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
      x: roundNorm(x / canvas.width),
      y: roundNorm(y / canvas.height)
    };
  }

  function normalizedFromClient(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return {x: 0, y: 0};
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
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

  function previewBrushOperation(points) {
    const op = {
      tool: serializeBrushTool(),
      points,
      color: primaryColor(),
      size: State.board.size,
      screen_size: true
    };
    if (isGradientBrush()) {
      op.gradient = true;
      op.color_b = State.board.colorB;
    }
    return op;
  }

  function flushBrushPreview(force = false) {
    if (!State.board.previewPendingPoints.length) return;
    if (!force && performance.now() - State.board.lastPreviewAt < 40) return;
    const points = State.board.previewPendingPoints.splice(0, 256);
    sendBoardPreview(previewBrushOperation(points));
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
      previewCtx.globalAlpha = 0.82;
      previewCtx.lineCap = "round";
      previewCtx.lineJoin = "round";
      if (operation.tool === "brush") {
        const previewOp = {...operation, points: preview.points.map((point) => point)};
        drawBrushStroke(previewOp, previewCtx, previewCanvas);
      } else if (operation.tool === "eraser") {
        previewCtx.strokeStyle = "#F43F5E";
        previewCtx.lineWidth = operationLineWidth(operation, previewCanvas) * 3.5;
        previewCtx.setLineDash([8, 6]);
        const points = preview.points.map((point) => toCanvasPoint(point, previewCanvas));
        if (points.length === 1) {
          previewCtx.beginPath();
          previewCtx.arc(points[0].x, points[0].y, Math.max(1, previewCtx.lineWidth / 2), 0, Math.PI * 2);
          previewCtx.stroke();
        } else if (points.length > 1) {
          previewCtx.beginPath();
          previewCtx.moveTo(points[0].x, points[0].y);
          points.slice(1).forEach((point) => previewCtx.lineTo(point.x, point.y));
          previewCtx.stroke();
        }
      } else if (operation.tool === "shape") {
        const start = toCanvasPoint(operation.start, previewCanvas);
        const end = toCanvasPoint(operation.end, previewCanvas);
        previewCtx.lineWidth = operationLineWidth(operation, previewCanvas);
        previewCtx.strokeStyle = operation.color;
        drawShape(operation.shape, start.x, start.y, end.x, end.y, previewCtx);
      }
      previewCtx.restore();
    }
    if (State.board.liveStroke) {
      previewCtx.save();
      previewCtx.globalAlpha = 1;
      drawBrushStroke(State.board.liveStroke, previewCtx, previewCanvas);
      previewCtx.restore();
    }
  }

  // ---------- Seleção e redimensionamento de formas ----------
  function shapePixelBox(shape) {
    const rect = viewport.getBoundingClientRect();
    const x1 = shape.start.x * rect.width;
    const y1 = shape.start.y * rect.height;
    const x2 = shape.end.x * rect.width;
    const y2 = shape.end.y * rect.height;
    return {
      minX: Math.min(x1, x2),
      maxX: Math.max(x1, x2),
      minY: Math.min(y1, y2),
      maxY: Math.max(y1, y2)
    };
  }

  function hitShapeAt(clientX, clientY) {
    if (!State.room) return null;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const shapes = [...(State.room.shapes || [])].reverse();
    for (const shape of shapes) {
      const box = shapePixelBox(shape);
      const nearL = Math.abs(x - box.minX) <= HIT_ZONE;
      const nearR = Math.abs(x - box.maxX) <= HIT_ZONE;
      const nearT = Math.abs(y - box.minY) <= HIT_ZONE;
      const nearB = Math.abs(y - box.maxY) <= HIT_ZONE;
      const withinX = x >= box.minX - HIT_ZONE && x <= box.maxX + HIT_ZONE;
      const withinY = y >= box.minY - HIT_ZONE && y <= box.maxY + HIT_ZONE;
      if (!withinX || !withinY) continue;
      let zone = "inside";
      if (nearL && nearT) zone = "nw";
      else if (nearR && nearT) zone = "ne";
      else if (nearR && nearB) zone = "se";
      else if (nearL && nearB) zone = "sw";
      else if (nearL) zone = "w";
      else if (nearR) zone = "e";
      else if (nearT) zone = "n";
      else if (nearB) zone = "s";
      return {shape, zone};
    }
    return null;
  }

  function cursorForZone(zone) {
    if (zone === "nw" || zone === "se") return "nwse-resize";
    if (zone === "ne" || zone === "sw") return "nesw-resize";
    if (zone === "w" || zone === "e") return "ew-resize";
    if (zone === "n" || zone === "s") return "ns-resize";
    if (zone === "inside") return "move";
    return "default";
  }

  function renderShapeOverlay() {
    if (!shapeOverlayLayer) return;
    shapeOverlayLayer.innerHTML = "";
    if (!State.room || State.board.tool !== "select") return;
    const shapes = State.room.shapes || [];
    const visible = shapes.filter((shape) => shape.id === State.board.selectedShapeId || shape.id === State.board.hoverShapeId);
    if (!visible.length) return;
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    visible.forEach((shape) => {
      const x1 = shape.start.x * rect.width;
      const y1 = shape.start.y * rect.height;
      const x2 = shape.end.x * rect.width;
      const y2 = shape.end.y * rect.height;
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);
      const boxWidth = Math.max(maxX - minX, 14);
      const boxHeight = Math.max(maxY - minY, 14);
      const left = minX - (boxWidth - (maxX - minX)) / 2;
      const top = minY - (boxHeight - (maxY - minY)) / 2;
      const box = document.createElement("div");
      box.className = "shape-selection-box" + (shape.id === State.board.selectedShapeId ? " selected" : "");
      box.dataset.shapeId = String(shape.id);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${boxWidth}px`;
      box.style.height = `${boxHeight}px`;
      ["nw", "n", "ne", "e", "se", "s", "sw", "w"].forEach((dir) => {
        const handle = document.createElement("span");
        handle.className = `resize-handle shape-resize-handle handle-${dir}`;
        handle.dataset.shapeHandle = dir;
        handle.dataset.shapeId = String(shape.id);
        box.appendChild(handle);
      });
      shapeOverlayLayer.appendChild(box);
    });
  }

  let draftRaf = null;
  function scheduleShapeDraftRender() {
    if (draftRaf) return;
    draftRaf = requestAnimationFrame(() => {
      draftRaf = null;
      renderBoardFromHistory({cards: false});
    });
  }

  function startShapeTransform(shape, zone) {
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const originStart = {...shape.start};
    const originEnd = {...shape.end};
    const originMinX = Math.min(originStart.x, originEnd.x);
    const originMaxX = Math.max(originStart.x, originEnd.x);
    const originMinY = Math.min(originStart.y, originEnd.y);
    const originMaxY = Math.max(originStart.y, originEnd.y);
    const originW = originMaxX - originMinX;
    const originH = originMaxY - originMinY;
    const minSizeX = Math.max(0.02, 12 / rect.width);
    const minSizeY = Math.max(0.02, 12 / rect.height);
    let startPointer = null;
    let nextStart = originStart;
    let nextEnd = originEnd;
    let moved = false;

    function updateFromEvent(event) {
      const point = normalizedFromClient(event.clientX, event.clientY);
      if (zone === "inside") {
        if (!startPointer) return originStart;
        const maxDx = Math.max(0, 1 - originMaxX);
        const minDx = -originMinX;
        const maxDy = Math.max(0, 1 - originMaxY);
        const minDy = -originMinY;
        const dx = Math.max(minDx, Math.min(maxDx, point.x - startPointer.x));
        const dy = Math.max(minDy, Math.min(maxDy, point.y - startPointer.y));
        nextStart = {x: roundNorm(originStart.x + dx), y: roundNorm(originStart.y + dy)};
        nextEnd = {x: roundNorm(originEnd.x + dx), y: roundNorm(originEnd.y + dy)};
        return point;
      }
      let minX = originMinX;
      let maxX = originMaxX;
      let minY = originMinY;
      let maxY = originMaxY;
      if (zone.includes("w")) {
        const upper = Math.max(0, maxX - minSizeX);
        minX = Math.max(0, Math.min(point.x, upper));
      }
      if (zone.includes("e")) {
        const lower = Math.min(1, minX + minSizeX);
        maxX = Math.min(1, Math.max(point.x, lower));
      }
      if (zone.includes("n")) {
        const upper = Math.max(0, maxY - minSizeY);
        minY = Math.max(0, Math.min(point.y, upper));
      }
      if (zone.includes("s")) {
        const lower = Math.min(1, minY + minSizeY);
        maxY = Math.min(1, Math.max(point.y, lower));
      }
      const newW = Math.max(minSizeX, maxX - minX);
      const newH = Math.max(minSizeY, maxY - minY);
      const mapPoint = (p) => {
        const fx = originW > 0.00001 ? (p.x - originMinX) / originW : 0.5;
        const fy = originH > 0.00001 ? (p.y - originMinY) / originH : 0.5;
        return {
          x: roundNorm(minX + fx * newW),
          y: roundNorm(minY + fy * newH)
        };
      };
      nextStart = mapPoint(originStart);
      nextEnd = mapPoint(originEnd);
      return point;
    }

    function onMove(event) {
      if (zone === "inside" && !startPointer) {
        startPointer = normalizedFromClient(event.clientX, event.clientY);
      }
      updateFromEvent(event);
      if (Math.abs(nextStart.x - originStart.x) > 0.00001 || Math.abs(nextStart.y - originStart.y) > 0.00001 ||
          Math.abs(nextEnd.x - originEnd.x) > 0.00001 || Math.abs(nextEnd.y - originEnd.y) > 0.00001) {
        moved = true;
      }
      State.board.shapeDraft = {targetId: shape.id, start: nextStart, end: nextEnd};
      scheduleShapeDraftRender();
    }

    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (draftRaf) {
        cancelAnimationFrame(draftRaf);
        draftRaf = null;
      }
      if (!moved) {
        State.board.shapeDraft = null;
        renderBoardFromHistory({cards: false});
        return;
      }
      State.board.shapeDraft = {targetId: shape.id, start: nextStart, end: nextEnd};
      renderBoardFromHistory({cards: false});
      emitBoardOperation({
        tool: "shape_update",
        target_id: shape.id,
        start: {x: roundNorm(nextStart.x), y: roundNorm(nextStart.y)},
        end: {x: roundNorm(nextEnd.x), y: roundNorm(nextEnd.y)}
      });
    }

    if (zone === "inside") {
      startPointer = normalizedFromClient(stateLastPointer?.x ?? 0, stateLastPointer?.y ?? 0);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  let stateLastPointer = null;

  function handleSelectPointerDown(event) {
    const hit = hitShapeAt(event.clientX, event.clientY);
    if (!hit) {
      State.board.selectedShapeId = null;
      State.board.hoverShapeId = null;
      app.clearFlashcardSelection?.();
      canvas.style.cursor = "default";
      renderShapeOverlay();
      return;
    }
    event.preventDefault();
    State.board.selectedShapeId = hit.shape.id;
    State.board.hoverShapeId = hit.shape.id;
    app.clearFlashcardSelection?.();
    canvas.style.cursor = cursorForZone(hit.zone);
    renderShapeOverlay();
    startShapeTransform(hit.shape, hit.zone);
  }

  function updateShapeHover(event) {
    if (State.board.tool !== "select") return;
    const hit = hitShapeAt(event.clientX, event.clientY);
    const nextHover = hit ? hit.shape.id : null;
    canvas.style.cursor = hit ? cursorForZone(hit.zone) : "default";
    if (nextHover !== State.board.hoverShapeId) {
      State.board.hoverShapeId = nextHover;
      renderShapeOverlay();
    }
  }

  if (shapeOverlayLayer) {
    shapeOverlayLayer.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest("[data-shape-handle]");
      if (!handle) return;
      event.preventDefault();
      event.stopPropagation();
      const shapeId = Number(handle.dataset.shapeId);
      const shape = (State.room?.shapes || []).find((item) => item.id === shapeId);
      if (!shape) return;
      State.board.selectedShapeId = shapeId;
      State.board.hoverShapeId = shapeId;
      app.clearFlashcardSelection?.();
      renderShapeOverlay();
      startShapeTransform(shape, handle.dataset.shapeHandle);
    });
  }

  // ---------- Ferramentas, paleta e atalhos ----------
  const toolKeyByState = {select: "select", pen: "pen", brush: "brush", eraser: "eraser", shape: "shapes", fill: "fill"};

  function setActiveToolButton(toolKey) {
    document.querySelectorAll("#tools [data-tool]").forEach((button) => {
      const active = button.dataset.tool === toolKey;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function updateToolUI() {
    const key = toolKeyByState[State.board.tool] || State.board.tool;
    setActiveToolButton(key);
    const shapeSelect = document.getElementById("shapeTypeSelect");
    if (shapeSelect) shapeSelect.classList.toggle("hidden", State.board.tool !== "shape");
    if (State.board.tool !== "select") {
      State.board.hoverShapeId = null;
      renderShapeOverlay();
      canvas.style.cursor = "";
    } else {
      canvas.style.cursor = "default";
      renderShapeOverlay();
    }
  }

  function setTool(tool, options = {}) {
    if (!["select", "pen", "brush", "eraser", "shape", "fill"].includes(tool)) return;
    State.board.tool = tool;
    if (tool === "brush" && !options.keepVariant) {
      State.board.brushVariant = "normal";
      State.board.activeColorSlot = 1;
    }
    if (tool === "pen" || tool === "eraser") {
      State.board.brushVariant = "normal";
      State.board.activeColorSlot = 1;
    }
    State.board.color = State.board.colorA;
    updateToolUI();
    updateBrushVariantUI();
    updateColorUI();
  }

  function hexToRgb(hex) {
    const clean = String(hex || "").trim();
    const match = /^#?([0-9a-fA-F]{6})$/.exec(clean);
    if (!match) return null;
    const num = parseInt(match[1], 16);
    return {r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255};
  }

  function rgbToHex(r, g, b) {
    const toHex = (value) => Math.max(0, Math.min(255, Math.round(Number(value) || 0))).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  }

  function applyChosenColor(hex) {
    const normalized = String(hex || "").toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(normalized)) return;
    if (State.board.brushVariant === "gradient") {
      if (State.board.activeColorSlot === 2) State.board.colorB = normalized;
      else State.board.colorA = normalized;
    } else {
      State.board.colorA = normalized;
      State.board.activeColorSlot = 1;
    }
    State.board.color = State.board.colorA;
    updateColorUI();
  }

  function updateColorUI() {
    const colorA = State.board.colorA;
    const colorB = State.board.colorB;
    const gradientMode = State.board.brushVariant === "gradient";
    const activeSlot = gradientMode ? State.board.activeColorSlot : 1;
    const activeColor = activeSlot === 2 ? colorB : colorA;
    State.board.color = colorA;

    document.querySelectorAll(".palette-swatches [data-color]").forEach((button) => {
      const isActive = (button.dataset.color || "").toUpperCase() === activeColor.toUpperCase();
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    });

    document.querySelectorAll("[data-color-slot]").forEach((button) => {
      const slot = Number(button.dataset.colorSlot);
      const active = gradientMode && activeSlot === slot;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      const swatch = button.querySelector(".slot-swatch");
      if (swatch) swatch.style.background = slot === 2 ? colorB : colorA;
    });

    const swatch1 = document.getElementById("slotSwatch1");
    const swatch2 = document.getElementById("slotSwatch2");
    if (swatch1) swatch1.style.background = colorA;
    if (swatch2) swatch2.style.background = colorB;
    const bar = document.getElementById("gradientPreviewBar");
    if (bar) bar.style.background = `linear-gradient(90deg, ${colorA} 0%, ${colorB} 100%)`;
    const label = document.getElementById("gradientPreviewLabel");
    if (label) {
      label.textContent = "Cor 1 → Cor 2";
      label.title = `Cor 1 ${colorA} → Cor 2 ${colorB}`;
    }
    const preview = document.getElementById("gradientPreview");
    if (preview) preview.title = `Cor 1 ${colorA} → Cor 2 ${colorB}`;
    const toggleBtn = document.getElementById("btnBrushVariant");
    const brushBtn = document.querySelector('#tools [data-tool="brush"]');
    if (toggleBtn) {
      toggleBtn.style.setProperty("--swatch-a", colorA);
      toggleBtn.style.setProperty("--swatch-b", colorB);
    }
    if (brushBtn) {
      brushBtn.style.setProperty("--swatch-a", colorA);
      brushBtn.style.setProperty("--swatch-b", colorB);
    }
  }

  function updateBrushVariantUI() {
    const gradientMode = State.board.brushVariant === "gradient";
    const toggleBtn = document.getElementById("btnBrushVariant");
    const label = document.getElementById("brushVariantLabel");
    const badge = document.getElementById("brushShortcutBadge");
    const brushBtn = document.querySelector('#tools [data-tool="brush"]');
    const gradientUI = document.getElementById("gradientPaletteUI");
    if (label) label.textContent = gradientMode ? "Degradê 2 cores" : "Pincel Normal";
    if (toggleBtn) {
      toggleBtn.classList.toggle("active", gradientMode);
      toggleBtn.setAttribute("aria-pressed", String(gradientMode));
    }
    if (badge) badge.textContent = gradientMode ? "P · 2x" : "P";
    if (brushBtn) brushBtn.dataset.variant = gradientMode ? "gradient" : "normal";
    if (gradientUI) gradientUI.classList.toggle("hidden", !gradientMode);
    updateColorUI();
  }

  function setBrushVariant(variant) {
    State.board.brushVariant = variant === "gradient" ? "gradient" : "normal";
    if (State.board.brushVariant === "normal") State.board.activeColorSlot = 1;
    updateBrushVariantUI();
  }

  document.getElementById("tools").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool]");
    if (!button || button.id === "btnAddFlashcard") return;
    const key = button.dataset.tool;
    const placementActive = Boolean(document.getElementById("btnAddFlashcard")?.classList.contains("active"));
    if (key === "brush" && State.board.tool === "brush" && !placementActive) {
      setBrushVariant(State.board.brushVariant === "gradient" ? "normal" : "gradient");
      return;
    }
    app.cancelFlashcardPlacement?.(false);
    if (key === "select") setTool("select");
    else if (key === "pen") setTool("pen");
    else if (key === "brush") setTool("brush");
    else if (key === "eraser") setTool("eraser");
    else if (key === "shapes") setTool("shape");
    else if (key === "fill") setTool("fill");
  });

  document.getElementById("shapeTypeSelect").addEventListener("change", (e) => {
    State.board.shapeType = e.target.value;
  });

  document.getElementById("brushSizeSelect").addEventListener("change", (e) => {
    State.board.size = Number(e.target.value);
  });

  document.querySelectorAll(".palette-swatches [data-color]").forEach((button) => {
    button.addEventListener("click", () => applyChosenColor(button.dataset.color));
  });

  document.querySelectorAll("[data-color-slot]").forEach((button) => {
    button.addEventListener("click", () => {
      State.board.activeColorSlot = Number(button.dataset.colorSlot) === 2 ? 2 : 1;
      updateColorUI();
      if (!document.getElementById("rgbPopover")?.classList.contains("hidden")) syncRgbFields();
    });
  });

  const btnBrushVariant = document.getElementById("btnBrushVariant");
  if (btnBrushVariant) {
    btnBrushVariant.addEventListener("click", () => {
      const placementActive = Boolean(document.getElementById("btnAddFlashcard")?.classList.contains("active"));
      app.cancelFlashcardPlacement?.(false);
      if (State.board.tool !== "brush") {
        State.board.tool = "brush";
        State.board.brushVariant = "normal";
        State.board.activeColorSlot = 1;
        updateToolUI();
      } else if (placementActive) {
        State.board.brushVariant = "normal";
      }
      setBrushVariant(State.board.brushVariant === "gradient" ? "normal" : "gradient");
    });
  }

  // Seletor RGB personalizado (popover)
  const rgbPopover = document.getElementById("rgbPopover");
  const btnRgbColor = document.getElementById("btnRgbColor");
  const btnCloseRgb = document.getElementById("btnCloseRgb");
  const btnApplyRgb = document.getElementById("btnApplyRgb");
  const rgbR = document.getElementById("rgbR");
  const rgbG = document.getElementById("rgbG");
  const rgbB = document.getElementById("rgbB");
  const rgbHex = document.getElementById("rgbHex");
  const rgbPreview = document.getElementById("rgbPreview");

  function currentRgbTargetColor() {
    if (State.board.brushVariant === "gradient" && State.board.activeColorSlot === 2) return State.board.colorB;
    return State.board.colorA;
  }

  function syncRgbFields() {
    const color = currentRgbTargetColor();
    const rgb = hexToRgb(color) || {r: 30, g: 30, b: 36};
    if (rgbR) rgbR.value = rgb.r;
    if (rgbG) rgbG.value = rgb.g;
    if (rgbB) rgbB.value = rgb.b;
    const rVal = document.getElementById("rgbRVal");
    const gVal = document.getElementById("rgbGVal");
    const bVal = document.getElementById("rgbBVal");
    if (rVal) rVal.textContent = String(rgb.r);
    if (gVal) gVal.textContent = String(rgb.g);
    if (bVal) bVal.textContent = String(rgb.b);
    if (rgbHex) rgbHex.value = color.toUpperCase();
    if (rgbPreview) rgbPreview.style.background = color;
    const title = document.getElementById("rgbPopoverTitle");
    if (title) {
      if (State.board.brushVariant === "gradient") {
        title.textContent = `RGB · Cor ${State.board.activeColorSlot === 2 ? 2 : 1}`;
      } else {
        title.textContent = "RGB personalizado";
      }
    }
  }

  function openRgbPicker() {
    if (!rgbPopover) return;
    syncRgbFields();
    rgbPopover.classList.remove("hidden");
    btnRgbColor?.setAttribute("aria-expanded", "true");
  }

  function closeRgbPicker() {
    if (!rgbPopover) return;
    rgbPopover.classList.add("hidden");
    btnRgbColor?.setAttribute("aria-expanded", "false");
  }

  function updateRgbFromSliders() {
    const hex = rgbToHex(rgbR?.value ?? 0, rgbG?.value ?? 0, rgbB?.value ?? 0);
    if (rgbHex) rgbHex.value = hex;
    if (rgbPreview) rgbPreview.style.background = hex;
    if (document.getElementById("rgbRVal")) document.getElementById("rgbRVal").textContent = rgbR?.value ?? "0";
    if (document.getElementById("rgbGVal")) document.getElementById("rgbGVal").textContent = rgbG?.value ?? "0";
    if (document.getElementById("rgbBVal")) document.getElementById("rgbBVal").textContent = rgbB?.value ?? "0";
  }

  btnRgbColor?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (rgbPopover?.classList.contains("hidden")) openRgbPicker();
    else closeRgbPicker();
  });
  btnCloseRgb?.addEventListener("click", closeRgbPicker);
  btnApplyRgb?.addEventListener("click", () => {
    const candidate = rgbHex?.value || rgbToHex(rgbR?.value ?? 0, rgbG?.value ?? 0, rgbB?.value ?? 0);
    const rgb = hexToRgb(candidate);
    if (!rgb) {
      showToast("Informe uma cor HEX válida, como #1E1E24.", "error");
      return;
    }
    applyChosenColor(rgbToHex(rgb.r, rgb.g, rgb.b));
    closeRgbPicker();
  });
  [rgbR, rgbG, rgbB].forEach((input) => input?.addEventListener("input", updateRgbFromSliders));
  rgbHex?.addEventListener("input", () => {
    const rgb = hexToRgb(rgbHex.value);
    if (!rgb) return;
    if (rgbR) rgbR.value = rgb.r;
    if (rgbG) rgbG.value = rgb.g;
    if (rgbB) rgbB.value = rgb.b;
    if (document.getElementById("rgbRVal")) document.getElementById("rgbRVal").textContent = String(rgb.r);
    if (document.getElementById("rgbGVal")) document.getElementById("rgbGVal").textContent = String(rgb.g);
    if (document.getElementById("rgbBVal")) document.getElementById("rgbBVal").textContent = String(rgb.b);
    if (rgbPreview) rgbPreview.style.background = rgbHex.value.toUpperCase();
  });
  document.addEventListener("click", (event) => {
    if (!rgbPopover || rgbPopover.classList.contains("hidden")) return;
    if (rgbPopover.contains(event.target) || btnRgbColor?.contains(event.target)) return;
    closeRgbPicker();
  });

  function isEditableElement(element) {
    if (!element) return false;
    return element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.tagName === "SELECT" || element.isContentEditable;
  }

  document.addEventListener("keydown", (event) => {
    if (document.getElementById("view-room").classList.contains("hidden")) return;
    if (!document.getElementById("modalBackdrop").classList.contains("hidden")) return;
    if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    if (mod) {
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) triggerRedo(); else triggerUndo();
      } else if (key === "y") {
        event.preventDefault();
        triggerRedo();
      }
      return;
    }
    if (event.altKey) return;
    if (key === "escape") {
      closeRgbPicker();
      return;
    }
    const placementActive = Boolean(document.getElementById("btnAddFlashcard")?.classList.contains("active"));
    if (key === "m") {
      event.preventDefault();
      app.cancelFlashcardPlacement?.(false);
      setTool("select");
    } else if (key === "p") {
      event.preventDefault();
      app.cancelFlashcardPlacement?.(false);
      if (placementActive) {
        State.board.tool = "brush";
        State.board.brushVariant = "normal";
        State.board.activeColorSlot = 1;
        updateToolUI();
        updateBrushVariantUI();
        updateColorUI();
      } else if (State.board.tool === "brush") {
        setBrushVariant(State.board.brushVariant === "gradient" ? "normal" : "gradient");
      } else {
        setTool("brush");
      }
    } else if (key === "l") {
      event.preventDefault();
      app.cancelFlashcardPlacement?.(false);
      setTool("pen");
    } else if (key === "e") {
      event.preventDefault();
      app.cancelFlashcardPlacement?.(false);
      setTool("eraser");
    } else if (key === "s") {
      event.preventDefault();
      app.cancelFlashcardPlacement?.(false);
      setTool("shape");
    } else if (key === "f") {
      event.preventDefault();
      app.toggleFlashcardPlacement?.();
    }
  });

  // ---------- Interação de desenho no canvas ----------
  const activePointers = new Map();
  let gestureState = {scale: 1, panX: 0, panY: 0, lastDist: 0, lastMid: null};

  function applyViewportTransform() {
    if (!viewport) return;
    viewport.style.transform = `translate(${gestureState.panX}px, ${gestureState.panY}px) scale(${gestureState.scale})`;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!State.room) return;
    activePointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (activePointers.size === 2) {
      e.preventDefault();
      if (State.board.isDrawing) {
        State.board.isDrawing = false;
        State.board.activeStrokeId = null;
        State.board.previewPendingPoints = [];
        State.board.liveStroke = null;
        renderBoardFromHistory();
      }
      const pts = [...activePointers.values()];
      gestureState.lastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      gestureState.lastMid = {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2};
      return;
    }
    if (activePointers.size > 2) return;
    if (State.board.tool === "select") {
      stateLastPointer = {x: e.clientX, y: e.clientY};
      handleSelectPointerDown(e);
      return;
    }
    if (!State.board.snapshotReady || !State.board.socket || State.board.socket.readyState !== WebSocket.OPEN) {
      showToast("Aguarde a conexão com a lousa antes de desenhar.", "error");
      return;
    }
    const {x, y} = getPos(e);
    const tool = State.board.tool;

    if (tool === "fill") {
      const color = primaryColor();
      floodFill(x, y, color);
      emitBoardOperation({
        tool: "fill",
        point: normalizedPoint(x, y),
        color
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
    State.board.liveStroke = null;

    const useGradient = isGradientBrush();

    if (useGradient) {
      State.board.liveStroke = {
        tool: "brush",
        points: [normalizedPoint(x, y)],
        color: primaryColor(),
        color_b: State.board.colorB,
        gradient: true,
        size: State.board.size,
        screen_size: true
      };
      State.board.previewPendingPoints.push(normalizedPoint(x, y));
      flushBrushPreview(true);
      renderBoardPreviews();
      return;
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = tool === "eraser" ? State.board.size * 3.5 : State.board.size;
    ctx.strokeStyle = primaryColor();
    ctx.globalCompositeOperation = tool === "eraser" ? "destination-out" : "source-over";

    if (isFreehand(tool)) {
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
        color: primaryColor(),
        size: State.board.size,
        screen_size: true
      });
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (State.board.snapshotReady) {
      const cursorPoint = getPos(e);
      const rect = viewport.getBoundingClientRect();
      if (rect.width && rect.height) {
        sendBoardCursor(normalizedPoint(cursorPoint.x, cursorPoint.y));
      }
    }
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
    }
    if (activePointers.size === 2) {
      e.preventDefault();
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = {x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2};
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
    if (State.board.tool === "select" && !State.board.isDrawing) {
      updateShapeHover(e);
      return;
    }
    if (!State.board.isDrawing) return;
    const {x, y} = getPos(e);
    const tool = State.board.tool;

    if (State.board.liveStroke) {
      const live = State.board.liveStroke;
      if (live.points.length < 4096) {
        const norm = normalizedPoint(x, y);
        live.points.push(norm);
      }
      const last = State.board.lastPoint;
      if (State.board.pendingPoints.length < 4096 && Math.hypot(x - last.x, y - last.y) >= 1.5) {
        State.board.pendingPoints.push(normalizedPoint(x, y));
        State.board.lastPoint = {x, y};
        State.board.previewPendingPoints.push(normalizedPoint(x, y));
        flushBrushPreview();
      }
      renderBoardPreviews();
      return;
    }

    if (isFreehand(tool)) {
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
          color: primaryColor(),
          size: State.board.size,
          screen_size: true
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
    const clientId = State.board.activeStrokeId || createClientId();
    const gradientStrokeActive = Boolean(State.board.liveStroke);
    State.board.isDrawing = false;
    if (!gradientStrokeActive) ctx.restore();
    State.board.snapshot = null;
    if (event.type === "pointercancel") {
      State.board.activeStrokeId = null;
      State.board.previewPendingPoints = [];
      State.board.liveStroke = null;
      renderBoardFromHistory();
      return;
    }

    if (State.board.liveStroke) {
      const live = State.board.liveStroke;
      if (point && Math.hypot(point.x - State.board.lastPoint.x, point.y - State.board.lastPoint.y) >= 1.5 && State.board.pendingPoints.length < 4096) {
        State.board.pendingPoints.push(normalizedPoint(point.x, point.y));
        State.board.previewPendingPoints.push(normalizedPoint(point.x, point.y));
      }
      while (State.board.previewPendingPoints.length) flushBrushPreview(true);
      const points = State.board.pendingPoints;
      if (points.length < 2) points.push({...points[0]});
      const operation = {
        tool: "brush",
        points,
        color: live.color,
        size: live.size,
        gradient: true,
        color_b: live.color_b
      };
      drawBrushStroke(operation, ctx, canvas);
      State.board.pendingPoints = [];
      State.board.previewPendingPoints = [];
      State.board.activeStrokeId = null;
      State.board.liveStroke = null;
      emitBoardOperation(operation, clientId);
      renderBoardPreviews();
      return;
    }

    if (tool === "shape") {
      emitBoardOperation({
        tool: "shape",
        shape: State.board.shapeType,
        start: normalizedPoint(State.board.startX, State.board.startY),
        end: normalizedPoint(point.x, point.y),
        color: primaryColor(),
        size: State.board.size,
        screen_size: true
      }, clientId);
    } else {
      if (point && Math.hypot(point.x - State.board.lastPoint.x, point.y - State.board.lastPoint.y) >= 1.5 && State.board.pendingPoints.length < 4096) {
        State.board.pendingPoints.push(normalizedPoint(point.x, point.y));
        State.board.previewPendingPoints.push(normalizedPoint(point.x, point.y));
      }
      while (State.board.previewPendingPoints.length) flushBrushPreview(true);
      const points = State.board.pendingPoints;
      if (points.length < 2) points.push({...points[0]});
      const operation = {
        tool: serializeBrushTool(tool),
        points,
        color: primaryColor(),
        size: State.board.size,
        screen_size: true
      };
      emitBoardOperation(operation, clientId);
    }
    State.board.pendingPoints = [];
    State.board.previewPendingPoints = [];
    State.board.activeStrokeId = null;
    State.board.liveStroke = null;
  }

  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);
  canvas.addEventListener("pointerleave", () => {
    sendBoardCursor(null, false);
    if (State.board.tool === "select" && !State.board.isDrawing) {
      State.board.hoverShapeId = null;
      canvas.style.cursor = "default";
      renderShapeOverlay();
    }
  });

  // Sincroniza o estado inicial dos controles com a interface.
  updateToolUI();
  updateBrushVariantUI();
  updateColorUI();

  function clearShapeSelection() {
    State.board.selectedShapeId = null;
    State.board.hoverShapeId = null;
    if (State.board.tool === "select") canvas.style.cursor = "default";
    renderShapeOverlay();
  }

  return {
    resizeCanvasPreserve,
    connectBoard,
    disconnectBoard,
    clearBoardCompletely,
    renderBoardFromHistory,
    renderShapeOverlay,
    clearShapeSelection,
    setTool,
    setBrushVariant,
    canvas,
    ctx,
    emitBoardOperation,
    normalizedPoint,
    createClientId
  };
}
