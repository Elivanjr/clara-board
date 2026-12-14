import {State} from "./state.js";

export function initBoardElements(app) {
  const {canvas, ctx, emitBoardOperation, normalizedPoint, createClientId, escapeHtml, showToast, openModal, closeModal} = app;
  let pendingFlashcard = null;

  function placePendingFlashcard(event) {
    if (!pendingFlashcard) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const layer = document.getElementById("flashcardsLayer");
    const rect = layer.getBoundingClientRect();
    const width = 210;
    const height = 112;
    const x = Math.max(8, Math.min(rect.width - width - 8, event.clientX - rect.left - width / 2));
    const y = Math.max(8, Math.min(rect.height - height - 8, event.clientY - rect.top - height / 2));
    const card = {...pendingFlashcard, x, y};
    pendingFlashcard = null;
    State.room.flashcards.push(card);
    renderFlashcards();
    emitBoardOperation({
      tool: "flashcard",
      action: "add",
      card_id: card.id,
      position: normalizedPoint(card.x, card.y),
      title: card.title,
      content: card.content,
      accent: card.accent
    });
    showToast("Flashcard posicionado na lousa.", "success");
  }

  canvas.addEventListener("pointerdown", placePendingFlashcard, true);
  function renderFlashcards() {
    const layer = document.getElementById("flashcardsLayer");
    layer.innerHTML = "";
    if (!State.room) return;

    State.room.flashcards.forEach((fc) => {
      const el = document.createElement("div");
      el.className = "flashcard-item";
      el.style.left = fc.x + "px";
      el.style.top = fc.y + "px";
      el.style.borderTopColor = fc.accent || "#EC4899";

      el.innerHTML = `
        <div class="flashcard-header" title="Arraste para mover">
          <span class="flashcard-tag">Flashcard</span>
          <button type="button" class="flashcard-del" aria-label="Excluir flashcard">✕</button>
        </div>
        <div class="flashcard-title">${escapeHtml(fc.title)}</div>
        <div class="flashcard-body">${escapeHtml(fc.content)}</div>
      `;

      el.querySelector(".flashcard-del").addEventListener("click", () => {
        emitBoardOperation({
          tool: "flashcard",
          action: "delete",
          card_id: fc.id,
        position: normalizedPoint(fc.x, fc.y)
        });
      });

      const header = el.querySelector(".flashcard-header");
      header.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".flashcard-del")) return;
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY;
        const ox = fc.x, oy = fc.y;

        function onMove(ev) {
          const rect = layer.getBoundingClientRect();
          fc.x = Math.max(8, Math.min(rect.width - 218, ox + (ev.clientX - sx)));
          fc.y = Math.max(8, Math.min(rect.height - 120, oy + (ev.clientY - sy)));
          el.style.left = fc.x + "px";
          el.style.top = fc.y + "px";
        }

        function onUp() {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          emitBoardOperation({
            tool: "flashcard",
            action: "move",
            card_id: fc.id,
            position: normalizedPoint(fc.x, fc.y)
          });
        }

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
      });

      layer.appendChild(el);
    });
  }

  document.getElementById("btnAddFlashcard").addEventListener("click", () => {
    if (!State.room) return;
    openModal({
      title: "Criar flashcard na lousa",
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="fcTitle">Título / Conceito</label>
          <input class="form-control" type="text" id="fcTitle" maxlength="50" placeholder="Ex.: Teorema de Fubini" />
        </div>
        <div class="form-group">
          <label class="form-label" for="fcBody">Conteúdo</label>
          <textarea class="form-control" id="fcBody" rows="3" maxlength="160" placeholder="Ex.: Permite calcular a integral dupla como integral iterada."></textarea>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="fcAccent">Cor de destaque</label>
          <select class="form-control" id="fcAccent">
            <option value="#EC4899">Magenta</option>
            <option value="#8B5CF6">Violeta</option>
            <option value="#3B82F6">Azul Elétrico</option>
            <option value="#10B981">Verde</option>
          </select>
        </div>
        <div class="form-error hidden" id="fcErr"></div>
      `,
      buttons: [
        {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
        {
          label: "Adicionar à lousa",
          variant: "btn-primary",
          onClick: () => {
            const title = document.getElementById("fcTitle").value.trim();
            const content = document.getElementById("fcBody").value.trim();
            const accent = document.getElementById("fcAccent").value;
            if (!title || !content) {
              const err = document.getElementById("fcErr");
              err.textContent = "Preencha título e conteúdo.";
              err.classList.remove("hidden");
              return;
            }
            pendingFlashcard = {
              id: createClientId(),
              title,
              content,
              accent
            };
            closeModal();
            showToast("Clique na lousa para posicionar o flashcard.", "info");
          }
        }
      ]
    });
  });

  function isBoardBlank() {
    const pixels = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    return !pixels.some((c) => c !== 0);
  }

  function drawWrappedText(context, text, x, y, maxWidth, lineHeight, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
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
      showToast("A lousa está vazia. Desenhe ou crie um flashcard antes de exportar.", "error");
      return;
    }

    try {
      const out = document.createElement("canvas");
      const exportWidth = 1280;
      const exportHeight = 720;
      const scaleX = exportWidth / canvas.width;
      const scaleY = exportHeight / canvas.height;
      out.width = exportWidth;
      out.height = exportHeight;
      const oCtx = out.getContext("2d");

      oCtx.fillStyle = "#FFFFFF";
      oCtx.fillRect(0, 0, out.width, out.height);
      oCtx.drawImage(canvas, 0, 0, exportWidth, exportHeight);

      State.room.flashcards.forEach((fc, index) => {
        const rotation = index % 3 === 1 ? 1.4 : index % 3 === 2 ? -0.5 : -1.2;
        const width = 210;
        const height = 112;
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
        oCtx.fillText("Flashcard", padding, 24);
        oCtx.strokeStyle = "#E2E8F0";
        oCtx.setLineDash([3, 3]);
        oCtx.beginPath();
        oCtx.moveTo(padding, 32);
        oCtx.lineTo(width - padding, 32);
        oCtx.stroke();
        oCtx.setLineDash([]);

        oCtx.font = "700 12px Inter, sans-serif";
        oCtx.fillStyle = "#18132E";
        drawWrappedText(oCtx, fc.title, padding, 52, maxTextWidth, 15, 2);
        oCtx.font = "12px Inter, sans-serif";
        oCtx.fillStyle = "#334155";
        drawWrappedText(oCtx, fc.content, padding, 72, maxTextWidth, 15, 2);
        oCtx.restore();
      });

      await downloadPng(out, `lousa-clara-${Date.now()}.png`);
      showToast("Lousa exportada em PNG com sucesso", "success");
    } catch {
      showToast("Falha ao exportar a lousa em PNG.", "error");
    }
  });

  return {renderFlashcards};
}
