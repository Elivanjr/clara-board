import {State} from "./state.js";

export function initBoardElements(app) {
  const {canvas, ctx, emitBoardOperation, normalizedPoint, createClientId, showToast} = app;
  const layer = document.getElementById("flashcardsLayer");
  const addFlashcardBtn = document.getElementById("btnAddFlashcard");
  const textIcon = addFlashcardBtn?.querySelector(".tool-icon-text");
  const cardIcon = addFlashcardBtn?.querySelector(".tool-icon-card");
  const DEFAULT_ACCENT = "#EC4899";
  const CARD_WIDTH = 210;
  const CARD_HEIGHT = 112;
  const MIN_CARD_WIDTH = 150;
  const MIN_CARD_HEIGHT = 96;
  const TEXT_WIDTH = 260;
  const MIN_TEXT_WIDTH = 160;
  const DEFAULT_FONT_SIZE = 20;
  const MIN_FONT_SIZE = 12;
  const MAX_FONT_SIZE = 96;
  const MAX_TEXT_LENGTH = 500;
  const EDGE_HIT = 12;
  let placementMode = false;
  let toolKind = "text";
  let previousToolButton = null;
  let currentRoomId = null;

  function updateToolKindUI() {
    if (!addFlashcardBtn) return;
    const isText = toolKind === "text";
    addFlashcardBtn.dataset.kind = toolKind;
    addFlashcardBtn.title = isText
      ? "Adicionar texto (F) — clique 2x para cartão"
      : "Adicionar flashcard (F) — clique 2x para texto";
    addFlashcardBtn.setAttribute("aria-label", isText ? "Adicionar texto" : "Adicionar flashcard");
    textIcon?.classList.toggle("hidden", !isText);
    cardIcon?.classList.toggle("hidden", isText);
  }

  function roundNorm(value) {
    return Math.round(Math.max(0, Math.min(1, value)) * 100000) / 100000;
  }

  function boardDimensions() {
    const rect = layer.getBoundingClientRect();
    const width = rect.width || canvas.width || 1;
    const height = rect.height || canvas.height || 1;
    return {rect, width, height};
  }

  function cardSize(fc) {
    const {rect, width: boardW, height: boardH} = boardDimensions();
    let width = fc.width ? Math.max(MIN_CARD_WIDTH, fc.width * boardW) : CARD_WIDTH;
    let height = fc.height ? Math.max(MIN_CARD_HEIGHT, fc.height * boardH) : CARD_HEIGHT;
    if (rect.width > 0) {
      width = Math.min(width, Math.max(MIN_CARD_WIDTH, rect.width - 16));
      height = Math.min(height, Math.max(MIN_CARD_HEIGHT, rect.height - 16));
    }
    return {width, height};
  }

  function autoResizeField(field) {
    if (field.classList.contains("flashcard-body")) return;
    field.style.height = "auto";
    field.style.height = `${Math.max(field.scrollHeight, 18)}px`;
  }

  function selectCard(cardId) {
    State.board.selectedFlashcardId = cardId;
    document.querySelectorAll(".flashcard-item").forEach((el) => {
      el.classList.toggle("selected", el.dataset.cardId === cardId);
    });
  }

  function clearFlashcardSelection() {
    State.board.selectedFlashcardId = null;
    document.querySelectorAll(".flashcard-item.selected").forEach((el) => el.classList.remove("selected"));
  }

  function startPlacement() {
    placementMode = true;
    previousToolButton = document.querySelector("#tools .tool-btn.active:not(#btnAddFlashcard)");
    if (previousToolButton) {
      previousToolButton.classList.remove("active");
      previousToolButton.setAttribute("aria-pressed", "false");
    }
    addFlashcardBtn.classList.add("active");
    addFlashcardBtn.setAttribute("aria-pressed", "true");
    canvas.classList.add("flashcard-placement");
    showToast(
      toolKind === "text"
        ? "Clique na lousa para posicionar o texto."
        : "Clique em qualquer lugar da lousa para posicionar o flashcard.",
      "info"
    );
  }

  function stopPlacement(restoreTool = true) {
    placementMode = false;
    addFlashcardBtn.classList.remove("active");
    addFlashcardBtn.setAttribute("aria-pressed", "false");
    canvas.classList.remove("flashcard-placement");
    if (restoreTool && previousToolButton) {
      previousToolButton.classList.add("active");
      previousToolButton.setAttribute("aria-pressed", "true");
    }
    previousToolButton = null;
  }

  function toggleFlashcardPlacement() {
    if (!State.room) return;
    if (placementMode) stopPlacement(true);
    else startPlacement();
  }

  function cancelFlashcardPlacement(restoreTool = false) {
    if (!placementMode) return;
    stopPlacement(restoreTool);
  }

  function placeElement(event) {
    if (!placementMode || !State.room) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    const active = document.activeElement;
    if (active && layer.contains(active) && typeof active.blur === "function") active.blur();

    const {rect, width: boardW, height: boardH} = boardDimensions();
    const isText = toolKind === "text";
    const width = isText ? Math.min(TEXT_WIDTH, Math.max(MIN_TEXT_WIDTH, rect.width - 16)) : CARD_WIDTH;
    const height = isText ? 48 : CARD_HEIGHT;
    const maxX = Math.max(8, rect.width - width - 8);
    const minY = isText ? 40 : 8;
    const maxY = Math.max(minY, rect.height - height - 8);
    const x = Math.max(8, Math.min(maxX, event.clientX - rect.left - width / 2));
    const y = Math.max(minY, Math.min(maxY, event.clientY - rect.top - height / 2));
    const element = isText
      ? {
          id: createClientId(),
          kind: "text",
          title: "",
          content: "",
          text: "",
          font_size: DEFAULT_FONT_SIZE,
          accent: DEFAULT_ACCENT,
          width: roundNorm(width / boardW),
          height: null,
          x,
          y
        }
      : {
          id: createClientId(),
          kind: "card",
          title: "",
          content: "",
          accent: DEFAULT_ACCENT,
          width: roundNorm(CARD_WIDTH / boardW),
          height: roundNorm(CARD_HEIGHT / boardH),
          x,
          y
        };
    State.room.flashcards.push(element);
    renderFlashcards();
    stopPlacement(true);
    const operation = {
      tool: "flashcard",
      action: "add",
      card_id: element.id,
      position: normalizedPoint(element.x, element.y),
      kind: element.kind,
      accent: element.accent,
      width: element.width
    };
    if (isText) {
      operation.text = "";
      operation.font_size = element.font_size;
    } else {
      operation.title = element.title;
      operation.content = element.content;
      operation.height = element.height;
    }
    emitBoardOperation(operation);
    if (isText) {
      const textField = [...layer.children]
        .find((child) => child.dataset.cardId === element.id)
        ?.querySelector(".text-content");
      textField?.focus();
      showToast("Texto posicionado. Digite para editar.", "success");
    } else {
      showToast("Flashcard posicionado na lousa.", "success");
    }
    return true;
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (placementMode) {
      placeElement(event);
      return;
    }
    const active = document.activeElement;
    if (active && layer.contains(active)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (typeof active.blur === "function") active.blur();
    }
  }, true);

  addFlashcardBtn.setAttribute("aria-pressed", "false");
  addFlashcardBtn.addEventListener("click", () => {
    if (!State.room) return;
    if (placementMode) {
      stopPlacement(true);
      return;
    }
    startPlacement();
  });
  addFlashcardBtn.addEventListener("dblclick", (event) => {
    event.preventDefault();
    if (!State.room) return;
    if (placementMode) stopPlacement(true);
    toolKind = toolKind === "text" ? "card" : "text";
    updateToolKindUI();
    showToast(
      toolKind === "text"
        ? "Modo texto ativo."
        : "Modo cartão ativo. Clique 2x para voltar ao texto.",
      "info"
    );
  });
  updateToolKindUI();

  document.getElementById("tools").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool]");
    if (!button || button === addFlashcardBtn) return;
    if (["select", "pen", "brush", "eraser", "shapes", "fill"].includes(button.dataset.tool) && placementMode) {
      stopPlacement(false);
    }
  });

  function emitCardUpdate(fc) {
    const kind = fc.kind === "text" ? "text" : "card";
    const operation = {
      tool: "flashcard",
      action: "update",
      card_id: fc.id,
      position: normalizedPoint(fc.x, fc.y),
      kind,
      title: fc.title || "",
      content: fc.content || "",
      accent: fc.accent || DEFAULT_ACCENT
    };
    if (kind === "text") {
      operation.text = fc.text || "";
      operation.font_size = fc.font_size || DEFAULT_FONT_SIZE;
    }
    if (fc.width !== null && fc.width !== undefined) operation.width = roundNorm(fc.width);
    if (fc.height !== null && fc.height !== undefined) operation.height = roundNorm(fc.height);
    emitBoardOperation(operation);
  }

  function commitCardEdit(fc, titleField, bodyField) {
    const title = titleField.value.trim().slice(0, 50);
    const content = bodyField.value.trim().slice(0, 160);
    titleField.value = title;
    bodyField.value = content;
    if (title === (fc.title || "") && content === (fc.content || "")) return;
    fc.title = title;
    fc.content = content;
    emitCardUpdate(fc);
  }

  function commitTextEdit(fc, field) {
    const text = field.value.slice(0, MAX_TEXT_LENGTH);
    field.value = text;
    if (text === (fc.text || "")) return;
    fc.text = text;
    emitCardUpdate(fc);
  }

  function changeFontSize(fc, delta, el, field) {
    const current = fc.font_size || DEFAULT_FONT_SIZE;
    const next = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, current + delta));
    if (next === current) return;
    fc.font_size = next;
    const textField = field || el.querySelector(".text-content");
    if (textField) {
      textField.style.fontSize = `${next}px`;
      autoResizeField(textField);
    }
    emitCardUpdate(fc);
  }

  function startCardMove(event, fc, el) {
    event.preventDefault();
    event.stopPropagation();
    selectCard(fc.id);
    app.clearShapeSelection?.();
    if (document.activeElement && layer.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = fc.x;
    const originY = fc.y;
    let moved = false;

    function onMove(moveEvent) {
      const rect = layer.getBoundingClientRect();
      const isText = fc.kind === "text";
      const fallback = isText ? null : cardSize(fc);
      const cardWidth = isText ? el.offsetWidth || TEXT_WIDTH : fallback.width;
      const cardHeight = isText ? Math.max(el.offsetHeight || 44, 44) : fallback.height;
      const maxX = Math.max(8, rect.width - cardWidth - 8);
      const minY = isText ? 40 : 8;
      const maxY = Math.max(minY, rect.height - cardHeight - 8);
      const nextX = Math.max(8, Math.min(maxX, originX + (moveEvent.clientX - startX)));
      const nextY = Math.max(minY, Math.min(maxY, originY + (moveEvent.clientY - startY)));
      if (nextX !== fc.x || nextY !== fc.y) moved = true;
      fc.x = nextX;
      fc.y = nextY;
      el.style.left = `${fc.x}px`;
      el.style.top = `${fc.y}px`;
    }

    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) return;
      emitBoardOperation({
        tool: "flashcard",
        action: "move",
        card_id: fc.id,
        position: normalizedPoint(fc.x, fc.y)
      });
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function cursorForResize(zone) {
    if (zone === "nw" || zone === "se") return "nwse-resize";
    if (zone === "ne" || zone === "sw") return "nesw-resize";
    if (zone === "w" || zone === "e") return "ew-resize";
    if (zone === "n" || zone === "s") return "ns-resize";
    return "";
  }

  function startCardResize(event, fc, el, direction) {
    event.preventDefault();
    event.stopPropagation();
    selectCard(fc.id);
    app.clearShapeSelection?.();
    if (document.activeElement && layer.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    const startX = event.clientX;
    const startY = event.clientY;
    const size = cardSize(fc);
    const origin = {x: fc.x, y: fc.y, width: size.width, height: size.height};
    let next = {...origin};
    let moved = false;

    function onMove(moveEvent) {
      const rect = layer.getBoundingClientRect();
      const maxBoardW = rect.width || canvas.width;
      const maxBoardH = rect.height || canvas.height;
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      let x = origin.x;
      let y = origin.y;
      let width = origin.width;
      let height = origin.height;

      if (direction.includes("e")) {
        const maxWidth = Math.max(MIN_CARD_WIDTH, maxBoardW - 8 - x);
        width = Math.max(MIN_CARD_WIDTH, Math.min(maxWidth, origin.width + dx));
      }
      if (direction.includes("w")) {
        const right = origin.x + origin.width;
        const minX = Math.max(8, right - Math.max(MIN_CARD_WIDTH, right - 8));
        x = Math.max(8, Math.min(right - MIN_CARD_WIDTH, origin.x + dx));
        if (x < minX) x = minX;
        width = Math.max(MIN_CARD_WIDTH, right - x);
      }
      if (direction.includes("s")) {
        const maxHeight = Math.max(MIN_CARD_HEIGHT, maxBoardH - 8 - y);
        height = Math.max(MIN_CARD_HEIGHT, Math.min(maxHeight, origin.height + dy));
      }
      if (direction.includes("n")) {
        const bottom = origin.y + origin.height;
        const minY = Math.max(8, bottom - Math.max(MIN_CARD_HEIGHT, bottom - 8));
        y = Math.max(8, Math.min(bottom - MIN_CARD_HEIGHT, origin.y + dy));
        if (y < minY) y = minY;
        height = Math.max(MIN_CARD_HEIGHT, bottom - y);
      }

      if (x !== next.x || y !== next.y || width !== next.width || height !== next.height) moved = true;
      next = {x, y, width, height};
      fc.x = Math.round(x);
      fc.y = Math.round(y);
      fc.width = roundNorm(width / maxBoardW);
      fc.height = roundNorm(height / maxBoardH);
      el.style.left = `${fc.x}px`;
      el.style.top = `${fc.y}px`;
      el.style.width = `${Math.round(width)}px`;
      el.style.height = `${Math.round(height)}px`;
    }

    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) return;
      emitCardUpdate(fc);
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function edgeZoneAt(el, event) {
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const nearL = x <= EDGE_HIT;
    const nearR = x >= rect.width - EDGE_HIT;
    const nearT = y <= EDGE_HIT;
    const nearB = y >= rect.height - EDGE_HIT;
    if (nearL && nearT) return "nw";
    if (nearR && nearT) return "ne";
    if (nearR && nearB) return "se";
    if (nearL && nearB) return "sw";
    if (nearL) return "w";
    if (nearR) return "e";
    if (nearT) return "n";
    if (nearB) return "s";
    return "";
  }

  function renderFlashcards() {
    const roomId = State.room?.id ?? null;
    if (roomId !== currentRoomId) {
      if (placementMode) stopPlacement(true);
      currentRoomId = roomId;
    }
    const active = document.activeElement;
    let editingState = null;
    if (active && layer.contains(active) && active.matches(".flashcard-title, .flashcard-body, .text-content")) {
      const cardEl = active.closest(".flashcard-item");
      editingState = {
        cardId: cardEl?.dataset.cardId,
        fieldClass: active.classList.contains("flashcard-title")
          ? ".flashcard-title"
          : active.classList.contains("text-content") ? ".text-content" : ".flashcard-body",
        value: active.value,
        selectionStart: active.selectionStart,
        selectionEnd: active.selectionEnd
      };
    }
    layer.innerHTML = "";
    if (!State.room) return;

    State.room.flashcards.forEach((fc) => {
      const isText = fc.kind === "text";
      const selected = State.board.selectedFlashcardId === fc.id;
      const el = document.createElement("div");
      el.className = "flashcard-item" + (isText ? " text-item" : "") + (selected ? " selected" : "");
      el.dataset.cardId = fc.id;
      el.style.left = `${fc.x}px`;
      el.style.top = `${fc.y}px`;

      if (isText) {
        const {rect, width: boardW} = boardDimensions();
        let width = fc.width ? Math.max(MIN_TEXT_WIDTH, fc.width * boardW) : TEXT_WIDTH;
        if (rect.width > 0) width = Math.min(width, Math.max(MIN_TEXT_WIDTH, rect.width - 16));
        el.style.width = `${width}px`;
        el.innerHTML = `
          <div class="text-drag-handle" title="Arraste para mover">⠿</div>
          <div class="text-font-controls">
            <button type="button" class="text-font-btn" data-font-delta="-2" aria-label="Diminuir fonte">A−</button>
            <button type="button" class="text-font-btn" data-font-delta="2" aria-label="Aumentar fonte">A+</button>
            <button type="button" class="text-font-btn text-delete-btn" aria-label="Excluir texto">✕</button>
          </div>
          <textarea class="text-content" rows="1" maxlength="${MAX_TEXT_LENGTH}" placeholder="Digite o texto..." aria-label="Texto na lousa"></textarea>
        `;

        const field = el.querySelector(".text-content");
        field.value = fc.text || "";
        field.style.fontSize = `${fc.font_size || DEFAULT_FONT_SIZE}px`;

        field.addEventListener("input", () => autoResizeField(field));
        field.addEventListener("focus", () => {
          selectCard(fc.id);
          app.clearShapeSelection?.();
        });
        field.addEventListener("blur", () => {
          commitTextEdit(fc, field);
          autoResizeField(field);
        });

        el.querySelector(".text-delete-btn").addEventListener("click", (event) => {
          event.stopPropagation();
          emitBoardOperation({
            tool: "flashcard",
            action: "delete",
            card_id: fc.id,
            position: normalizedPoint(fc.x, fc.y)
          });
        });

        el.querySelectorAll("[data-font-delta]").forEach((button) => {
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            changeFontSize(fc, Number(button.dataset.fontDelta), el, field);
          });
        });

        el.querySelector(".text-drag-handle").addEventListener("pointerdown", (event) => {
          startCardMove(event, fc, el);
        });

        el.addEventListener("pointerdown", (event) => {
          if (event.target.closest("button, textarea, .text-drag-handle")) return;
          selectCard(fc.id);
          app.clearShapeSelection?.();
          startCardMove(event, fc, el);
        });

        el.addEventListener("pointermove", (event) => {
          if (event.pointerType === "touch") return;
          if (event.target.closest("textarea, button, .text-drag-handle")) return;
          el.style.cursor = "move";
        });
        el.addEventListener("pointerleave", () => { el.style.cursor = ""; });

        layer.appendChild(el);
        autoResizeField(field);
        return;
      }

      const size = cardSize(fc);
      el.style.width = `${size.width}px`;
      el.style.height = `${size.height}px`;
      el.style.borderTopColor = fc.accent || DEFAULT_ACCENT;

      el.innerHTML = `
        <div class="flashcard-tape" title="Arraste para mover"></div>
        <button type="button" class="flashcard-del" aria-label="Excluir flashcard">✕</button>
        <textarea class="flashcard-title" rows="1" maxlength="50" placeholder="digite o titulo" aria-label="Título do flashcard"></textarea>
        <textarea class="flashcard-body" rows="1" maxlength="160" placeholder="digite o conteudo..." aria-label="Conteúdo do flashcard"></textarea>
        <span class="flashcard-resize-handle handle-nw" data-resize-dir="nw" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-n" data-resize-dir="n" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-ne" data-resize-dir="ne" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-e" data-resize-dir="e" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-se" data-resize-dir="se" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-s" data-resize-dir="s" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-sw" data-resize-dir="sw" aria-hidden="true"></span>
        <span class="flashcard-resize-handle handle-w" data-resize-dir="w" aria-hidden="true"></span>
      `;

      const titleField = el.querySelector(".flashcard-title");
      const bodyField = el.querySelector(".flashcard-body");
      titleField.value = fc.title || "";
      bodyField.value = fc.content || "";

      [titleField, bodyField].forEach((field) => {
        field.addEventListener("input", () => autoResizeField(field));
        field.addEventListener("keydown", (event) => {
          if (event.key === "Enter" && !event.isComposing) {
            event.preventDefault();
            field.blur();
          }
        });
        field.addEventListener("blur", () => {
          commitCardEdit(fc, titleField, bodyField);
          autoResizeField(titleField);
        });
      });

      el.querySelector(".flashcard-del").addEventListener("click", (event) => {
        event.stopPropagation();
        emitBoardOperation({
          tool: "flashcard",
          action: "delete",
          card_id: fc.id,
          position: normalizedPoint(fc.x, fc.y)
        });
      });

      el.addEventListener("pointerdown", (event) => {
        if (event.target.closest(".flashcard-del")) return;
        selectCard(fc.id);
        app.clearShapeSelection?.();
        const activeElement = document.activeElement;
        if (activeElement && layer.contains(activeElement) && activeElement !== event.target && !event.target.contains(activeElement)) {
          if (typeof activeElement.blur === "function") activeElement.blur();
        }
        if (State.board.tool === "select" && !event.target.closest("textarea, .flashcard-resize-handle, .flashcard-tape")) {
          startCardMove(event, fc, el);
        }
      });

      el.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        if (event.target.closest("textarea, .flashcard-tape, .flashcard-del, .flashcard-resize-handle")) return;
        const zone = edgeZoneAt(el, event);
        if (zone) el.style.cursor = cursorForResize(zone);
        else el.style.cursor = State.board.tool === "select" ? "move" : "";
      });
      el.addEventListener("pointerleave", () => { el.style.cursor = ""; });

      const tape = el.querySelector(".flashcard-tape");
      tape.addEventListener("pointerdown", (event) => startCardMove(event, fc, el));

      el.querySelectorAll(".flashcard-resize-handle").forEach((handle) => {
        handle.addEventListener("pointerdown", (event) => {
          startCardResize(event, fc, el, handle.dataset.resizeDir);
        });
      });

      layer.appendChild(el);
      autoResizeField(titleField);
    });

    if (editingState) {
      const targetEl = [...layer.children].find((child) => child.dataset.cardId === editingState.cardId);
      const targetField = targetEl?.querySelector(editingState.fieldClass);
      if (targetField) {
        targetField.value = editingState.value;
        autoResizeField(targetField);
        targetField.focus({preventScroll: true});
        const start = Math.min(editingState.selectionStart, targetField.value.length);
        const end = Math.min(editingState.selectionEnd, targetField.value.length);
        targetField.setSelectionRange(start, end);
      }
    }
  }

  function isBoardBlank() {
    const pixels = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    return !pixels.some((c) => c !== 0);
  }

  function drawWrappedText(context, text, x, y, maxWidth, lineHeight, maxLines) {
    const paragraphs = String(text || "").split(/\r?\n/);
    const lines = [];
    paragraphs.forEach((paragraph) => {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push("");
        return;
      }
      let line = "";
      words.forEach((word) => {
        const candidate = line ? `${line} ${word}` : word;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      });
      if (line) lines.push(line);
    });
    lines.slice(0, maxLines).forEach((lineText, index) => {
      const suffix = index === maxLines - 1 && lines.length > maxLines ? "…" : "";
      context.fillText(`${lineText}${suffix}`, x, y + index * lineHeight);
    });
  }

  function downloadPng(out, filename) {
    return new Promise((resolve, reject) => {
      if (!out.toBlob) {
        const link = document.createElement("a");
        link.download = filename;
        link.href = out.toDataURL("image/png");
        link.click();
        resolve();
        return;
      }
      out.toBlob((blob) => {
        if (!blob) {
          reject(new Error("PNG vazio"));
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.download = filename;
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
        resolve();
      }, "image/png");
    });
  }

  document.getElementById("btnExportPng").addEventListener("click", async () => {
    if (!State.room) return;
    if (isBoardBlank() && State.room.flashcards.length === 0) {
      showToast("A lousa está vazia. Desenhe ou adicione um texto ou flashcard antes de exportar.", "error");
      return;
    }

    try {
      const out = document.createElement("canvas");
      const scale = Math.max(1, Math.min(1280 / canvas.width, 1280 / canvas.height));
      const exportWidth = Math.round(canvas.width * scale);
      const exportHeight = Math.round(canvas.height * scale);
      const scaleX = scale;
      const scaleY = scale;
      out.width = exportWidth;
      out.height = exportHeight;
      const oCtx = out.getContext("2d");

      oCtx.fillStyle = "#FFFFFF";
      oCtx.fillRect(0, 0, out.width, out.height);
      oCtx.drawImage(canvas, 0, 0, exportWidth, exportHeight);

      State.room.flashcards.forEach((fc, index) => {
        const cardEl = [...layer.children].find((child) => child.dataset.cardId === fc.id);
        if (fc.kind === "text") {
          const {rect, width: boardW} = boardDimensions();
          let textWidth = fc.width ? Math.max(MIN_TEXT_WIDTH, fc.width * boardW) : TEXT_WIDTH;
          if (rect.width > 0) textWidth = Math.min(textWidth, Math.max(MIN_TEXT_WIDTH, rect.width - 16));
          const fontSize = fc.font_size || DEFAULT_FONT_SIZE;
          const lineHeight = fontSize * 1.3;
          const height = cardEl?.offsetHeight || lineHeight;
          const paddingX = 12;
          const paddingY = 8;
          oCtx.save();
          oCtx.translate(fc.x * scaleX, fc.y * scaleY);
          oCtx.scale(scaleX, scaleY);
          oCtx.font = `500 ${fontSize}px Inter, sans-serif`;
          oCtx.fillStyle = "#18132E";
          oCtx.textBaseline = "top";
          const maxLines = Math.max(1, Math.ceil((height - paddingY * 2 + 4) / lineHeight));
          drawWrappedText(oCtx, fc.text, paddingX, paddingY, Math.max(40, textWidth - paddingX * 2), lineHeight, maxLines);
          oCtx.restore();
          return;
        }
        const rotation = index % 3 === 1 ? 1.4 : index % 3 === 2 ? -0.5 : -1.2;
        const fallback = cardSize(fc);
        const width = cardEl?.offsetWidth || fallback.width;
        const height = Math.max(cardEl?.offsetHeight || fallback.height, fallback.height);
        const padding = 14;
        const maxTextWidth = width - padding * 2;
        oCtx.save();
        oCtx.translate(fc.x * scaleX + width * scaleX / 2, fc.y * scaleY + height * scaleY / 2);
        oCtx.rotate(rotation * Math.PI / 180);
        oCtx.scale(scaleX, scaleY);
        oCtx.translate(-width / 2, -height / 2);

        oCtx.shadowColor = "rgba(24, 19, 46, 0.22)";
        oCtx.shadowBlur = 8;
        oCtx.shadowOffsetX = 2;
        oCtx.shadowOffsetY = 4;
        oCtx.fillStyle = "#FFFDF5";
        oCtx.strokeStyle = "#D6D3C4";
        oCtx.lineWidth = 1;
        oCtx.fillRect(0, 0, width, height);
        oCtx.strokeRect(0, 0, width, height);
        oCtx.shadowColor = "transparent";
        oCtx.strokeStyle = "#BFDBFE";
        oCtx.lineWidth = 1;
        for (let lineY = 34; lineY < height; lineY += 22) {
          oCtx.beginPath();
          oCtx.moveTo(0, lineY);
          oCtx.lineTo(width, lineY);
          oCtx.stroke();
        }

        oCtx.save();
        oCtx.translate(width / 2, -9);
        oCtx.rotate(-2 * Math.PI / 180);
        oCtx.fillStyle = "rgba(253, 230, 138, 0.7)";
        oCtx.fillRect(-32, 0, 64, 18);
        oCtx.restore();

        oCtx.font = "600 11px Inter, sans-serif";
        oCtx.fillStyle = "#6D28D9";
        drawWrappedText(oCtx, fc.title, padding, 24, maxTextWidth, 14, 1);
        oCtx.strokeStyle = "#E2E8F0";
        oCtx.setLineDash([3, 3]);
        oCtx.beginPath();
        oCtx.moveTo(padding, 32);
        oCtx.lineTo(width - padding, 32);
        oCtx.stroke();
        oCtx.setLineDash([]);

        oCtx.font = "12px Inter, sans-serif";
        oCtx.fillStyle = "#334155";
        const contentLines = Math.max(3, Math.floor((height - 52) / 15));
        drawWrappedText(oCtx, fc.content, padding, 52, maxTextWidth, 15, contentLines);
        oCtx.restore();
      });

      await downloadPng(out, `lousa-clara-${Date.now()}.png`);
      showToast("Lousa exportada em PNG com sucesso", "success");
    } catch {
      showToast("Falha ao exportar a lousa em PNG.", "error");
    }
  });

  return {
    renderFlashcards,
    toggleFlashcardPlacement,
    cancelFlashcardPlacement,
    clearFlashcardSelection
  };
}
