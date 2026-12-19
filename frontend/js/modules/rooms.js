import {ClaraAPI} from "./api.js";
import {State} from "./state.js";

export function initRooms(app) {
  // Monta os fluxos de autenticação, lobby e navegação entre salas.
  const {
    escapeHtml, getInitials, containsEmoji, showToast, openModal, closeModal, isAdmin,
    renderChat, connectChat, disconnectChat, renderFlashcards, clearBoardCompletely, disconnectBoard, connectBoard,
    resizeCanvasPreserve
  } = app;
    function saveRoomSession(role) {
      if (!State.user || !State.room) return;
      sessionStorage.setItem("clara-room", JSON.stringify({
        userId: State.user.id,
        roomId: State.room.id,
        code: State.room.code,
        name: State.room.name,
        role
      }));
    }

    async function restoreSavedRoom() {
      try {
        const activeRoom = await ClaraAPI.getMyActiveRoom();
        const role = activeRoom.papel;
        State.room = ClaraAPI.mapRoom(
          activeRoom,
          State.user,
          role === "administrador" ? State.user.id : null
        );
        State.room.participants = await ClaraAPI.listParticipants(activeRoom.id);
        saveRoomSession(role);
      } catch (error) {
        if (error.status !== 404) throw error;
        State.room = null;
        sessionStorage.removeItem("clara-room");
      }

      const rawRequest = sessionStorage.getItem("clara-join-request");
      if (!State.room && rawRequest) {
        try {
          const saved = JSON.parse(rawRequest);
          if (saved.userId === State.user.id) {
            const status = await ClaraAPI.getMyJoinRequest(saved.roomId);
            State.pendingRequest = {
              id: status.id,
              roomId: status.sala_id,
              code: saved.code,
              roomName: saved.roomName,
              state: status.status
            };
            startJoinStatusPolling();
          } else {
            sessionStorage.removeItem("clara-join-request");
          }
        } catch {
          sessionStorage.removeItem("clara-join-request");
        }
      }
    }

    function stopJoinStatusPolling() {
      if (State.joinPollTimer) clearInterval(State.joinPollTimer);
      State.joinPollTimer = null;
    }

    function startJoinStatusPolling() {
      stopJoinStatusPolling();
      if (!State.pendingRequest || State.pendingRequest.state !== "pendente") return;
      State.joinPollTimer = setInterval(async () => {
        const pending = State.pendingRequest;
        if (!pending || pending.state !== "pendente") return stopJoinStatusPolling();
        try {
          const result = await ClaraAPI.getMyJoinRequest(pending.roomId);
          if (State.pendingRequest?.id !== result.id || State.pendingRequest.state === result.status) return;
          State.pendingRequest.state = result.status;
          if (result.status !== "pendente") {
            stopJoinStatusPolling();
            if (result.status === "aprovada") {
              showToast("Sua entrada foi aprovada pelo administrador.", "success");
              await enterApprovedRoom();
              return;
            }
            showToast("O administrador recusou sua solicitação.", "error");
          }
          renderLobby();
        } catch (error) {
          if (error.status === 404) {
            stopJoinStatusPolling();
            State.pendingRequest = null;
            sessionStorage.removeItem("clara-join-request");
            renderLobby();
          } else if (error.status === 401) {
            stopJoinStatusPolling();
            ClaraAPI.clearSession();
            State.user = null;
            State.room = null;
          switchView("auth");
        }
      }
    }, 2500);
  }

  function switchView(view) {
    // Exibe uma tela e ajusta os controles globais da aplicação.
    ["view-auth", "view-lobby", "view-room", "view-denied"].forEach((id) => {
      document.getElementById(id).classList.add("hidden");
    });
    document.getElementById("view-" + view).classList.remove("hidden");

    const shell = document.getElementById("appShell");
    shell.classList.toggle("room-mode", view === "room");
    shell.classList.toggle("auth-mode", view === "auth");
    shell.classList.toggle("lobby-mode", view === "lobby");

    const loggedIn = Boolean(State.user);
    document.getElementById("topbarUserBadge").classList.toggle("hidden", !loggedIn);
    document.getElementById("btnLogout").classList.toggle("hidden", !loggedIn);
    document.getElementById("btnGoLobby").classList.toggle("hidden", !loggedIn || view === "lobby");
    document.getElementById("topbarRoomControls").classList.toggle("hidden", view !== "room");
    document.getElementById("topbarConnBadge").classList.toggle("hidden", view !== "room");
    document.getElementById("topbarLobbyBadge").classList.toggle("hidden", view !== "lobby");

    if (loggedIn) {
      document.getElementById("topbarUserName").textContent = State.user.name;
      document.getElementById("topbarUserInitials").textContent = getInitials(State.user.name);
      const lobbyUserName = document.getElementById("lobbyUserName");
      const lobbyUserInitials = document.getElementById("lobbyUserInitials");
      if (lobbyUserName) lobbyUserName.textContent = State.user.name;
      if (lobbyUserInitials) lobbyUserInitials.textContent = getInitials(State.user.name);
    }

    if (view === "room" && State.room) {
      document.getElementById("topbarRoomTitle").textContent = State.room.name;
      document.getElementById("topbarRoomSubtitle").innerHTML = `<span class="code-badge">${escapeHtml(State.room.code)}</span>`;
      renderRoom();
      requestAnimationFrame(() => {
        if (window.innerWidth <= 960) {
          document.querySelector("#view-room .workspace")?.classList.add("sidebar-collapsed");
          setMobileTab("board");
          document.getElementById("btnToggleChat")?.setAttribute("aria-expanded", "false");
        } else {
          document.querySelector("#view-room .workspace")?.classList.add("sidebar-collapsed");
          document.getElementById("btnToggleChat")?.setAttribute("aria-expanded", "false");
        }
        const isMobile = window.matchMedia("(pointer: coarse)").matches || window.innerWidth <= 960;
        if (isMobile && window.matchMedia("(orientation: portrait)").matches) {
          showToast("Gire o dispositivo e ative a Tela cheia em Opções da sala para melhor experiência.", "info");
        }
        resizeCanvasPreserve();
        connectBoard();
        connectChat(State.room.id);
      });
    } else {
      disconnectBoard();
      disconnectChat();
      document.getElementById("topbarRoomTitle").textContent = "Collaborative Learning";
      document.getElementById("topbarRoomSubtitle").textContent = "Plataforma de Estudo Colaborativo";
      if (view === "lobby") renderLobby();
      else if (view === "room") stopJoinStatusPolling();
    }
  }

  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const panelLogin = document.getElementById("panelLogin");
  const panelRegister = document.getElementById("panelRegister");

  tabLogin.addEventListener("click", () => {
    tabLogin.setAttribute("aria-selected", "true");
    tabRegister.setAttribute("aria-selected", "false");
    panelLogin.classList.remove("hidden");
    panelRegister.classList.add("hidden");
    document.getElementById("authGlobalAlert").classList.add("hidden");
  });

  tabRegister.addEventListener("click", () => {
    tabRegister.setAttribute("aria-selected", "true");
    tabLogin.setAttribute("aria-selected", "false");
    panelRegister.classList.remove("hidden");
    panelLogin.classList.add("hidden");
    document.getElementById("authGlobalAlert").classList.add("hidden");
  });

  panelLogin.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const pass = document.getElementById("loginPassword").value;
    const alertBox = document.getElementById("authGlobalAlert");
    alertBox.classList.add("hidden");

    try {
      const res = await ClaraAPI.login(email, pass);
      State.user = res.user;
      await restoreSavedRoom();
      document.getElementById("loginPassword").value = "";
      switchView("lobby");
      showToast("Login realizado com sucesso.", "success");
    } catch (error) {
      document.getElementById("authGlobalAlertText").textContent = error.message || "Não foi possível entrar. Verifique seu e-mail e senha.";
      alertBox.classList.remove("hidden");
      document.getElementById("loginPassword").value = "";
    }
  });

  panelRegister.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const pass = document.getElementById("regPassword").value;

    const nameErr = document.getElementById("regNameErr");
    const emailErr = document.getElementById("regEmailErr");
    const passErr = document.getElementById("regPasswordErr");
    [nameErr, emailErr, passErr].forEach((el) => el.classList.add("hidden"));

    let ok = true;
    if (name.length < 3) {
      nameErr.textContent = "Informe seu nome completo (mínimo 3 caracteres).";
      nameErr.classList.remove("hidden");
      ok = false;
    }
    if (!email.includes("@")) {
      emailErr.textContent = "Informe um e-mail válido.";
      emailErr.classList.remove("hidden");
      ok = false;
    }
    if (pass.length < 8) {
      passErr.textContent = "A senha deve ter no mínimo 8 caracteres.";
      passErr.classList.remove("hidden");
      ok = false;
    }
    if (!ok) return;

    try {
      const res = await ClaraAPI.register(name, email, pass);
      State.user = res.user;
      await restoreSavedRoom();
      document.getElementById("regPassword").value = "";
      switchView("lobby");
      showToast("Cadastro concluído com sucesso", "success");
    } catch (error) {
      document.getElementById("authGlobalAlertText").textContent = error.message || "Não foi possível concluir o cadastro.";
      document.getElementById("authGlobalAlert").classList.remove("hidden");
    }
  });

  function performLogout() {
    disconnectBoard();
    ClaraAPI.clearSession();
    sessionStorage.removeItem("clara-room");
    sessionStorage.removeItem("clara-join-request");
    stopJoinStatusPolling();
    State.user = null;
    State.room = null;
    State.pendingRequest = null;
    switchView("auth");
    showToast("Você saiu da sua conta.");
  }

  document.getElementById("btnLogout").addEventListener("click", performLogout);
  document.getElementById("btnLobbyLogout")?.addEventListener("click", performLogout);

  document.getElementById("btnGoLobby").addEventListener("click", () => switchView("lobby"));
  document.getElementById("brandHomeLink").addEventListener("click", (e) => {
    e.preventDefault();
    switchView(State.user ? "lobby" : "auth");
  });

  function renderLobby() {
    // Atualiza o lobby conforme a sala e o pedido atuais.
    const hasRoom = Boolean(State.room);
    document.getElementById("currentRoomSection").classList.toggle("hidden", !hasRoom);
    document.getElementById("noRoomEmptyState").classList.toggle("hidden", hasRoom);
    document.getElementById("btnPrepareCreateRoom").disabled = hasRoom;

    if (hasRoom) {
      const admin = isAdmin();
      const badge = document.getElementById("currentRoomRoleBadge");
      badge.textContent = admin ? "Adm. da sala" : "Participante";
      badge.className = "role-badge " + (admin ? "role-admin" : "role-member");

      document.getElementById("currentRoomHeading").textContent = State.room.name;
      document.getElementById("currentRoomCode").textContent = State.room.code;
      document.getElementById("currentRoomCount").textContent = `até ${State.room.max}`;

      const adminObj = State.room.participants.find((p) => p.isAdmin);
      document.getElementById("currentRoomAdminLabel").textContent = adminObj
        ? `Administrador: ${adminObj.name}`
        : (admin ? `Administrador: ${State.user.name}` : "Você é participante desta sala");

      document.getElementById("btnLobbyEditRoom").classList.toggle("hidden", !admin);
      document.getElementById("btnLobbyDeleteRoom").classList.toggle("hidden", !admin);
      document.getElementById("btnLobbyLeaveRoom").classList.toggle("hidden", admin);
    }

    const reqBox = document.getElementById("joinRequestStatusBox");
    if (State.pendingRequest) {
      reqBox.classList.remove("hidden");
      const st = State.pendingRequest;
      document.getElementById("joinStatusCode").textContent = st.code;
      const titleEl = document.getElementById("joinStatusTitle");
      const descEl = document.getElementById("joinStatusDesc");
      const simBtns = document.getElementById("joinSimControls");

      if (st.state === "pendente") {
        titleEl.textContent = "Solicitação pendente";
        titleEl.style.color = "#FBBF24";
        descEl.textContent = `Aguardando decisão do administrador para "${st.roomName}".`;
        simBtns.classList.add("hidden");
        document.getElementById("btnEnterApprovedRoom").classList.add("hidden");
      } else if (st.state === "aprovada") {
        titleEl.textContent = "Solicitação aprovada";
        titleEl.style.color = "#34D399";
        descEl.textContent = `Sua entrada em "${st.roomName}" foi aprovada.`;
        simBtns.classList.remove("hidden");
        document.getElementById("btnEnterApprovedRoom").classList.remove("hidden");
      } else {
        titleEl.textContent = "Solicitação recusada";
        titleEl.style.color = "#FDA4AF";
        descEl.textContent = `O administrador recusou seu pedido para "${st.roomName}".`;
        simBtns.classList.add("hidden");
        document.getElementById("btnEnterApprovedRoom").classList.add("hidden");
      }
    } else {
      reqBox.classList.add("hidden");
    }
  }

  document.querySelectorAll("[data-room-suggestion]").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.getElementById("createRoomName").value = chip.dataset.roomSuggestion;
      document.getElementById("createRoomName").focus();
    });
  });

  document.getElementById("formCreateRoom").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("createRoomName");
    const capacityInput = document.getElementById("createRoomCapacity");
    const err = document.getElementById("createRoomErr");
    const name = input.value.trim();
    const capacity = Number(capacityInput.value);
    err.classList.add("hidden");

    if (State.room) {
      err.textContent = "Você já administra ou participa de uma sala ativa.";
      err.classList.remove("hidden");
      return;
    }
    if (State.pendingRequest && ["pendente", "aprovada"].includes(State.pendingRequest.state)) {
      err.textContent = "Resolva sua solicitação de entrada antes de criar uma sala.";
      err.classList.remove("hidden");
      return;
    }
    if (name.length < 3) {
      err.textContent = "Informe um nome com pelo menos 3 caracteres.";
      err.classList.remove("hidden");
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10) {
      err.textContent = "Escolha um limite entre 1 e 10 participantes.";
      err.classList.remove("hidden");
      return;
    }

    openModal({
      title: "Confirmar criação da sala",
      bodyHtml: `
        <p style="font-size:0.88rem; color:var(--text-secondary); margin-bottom:10px;">Confira os dados antes de criar:</p>
        <div class="preview-box" style="margin-top:0;">
          <div><strong>Nome:</strong> ${escapeHtml(name)}</div>
          <div><strong>Administrador:</strong> ${escapeHtml(State.user.name)}</div>
          <div><strong>Capacidade máxima:</strong> ${capacity} participantes</div>
        </div>
      `,
      buttons: [
        {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
        {
          label: "Confirmar e criar",
          variant: "btn-primary",
          onClick: async () => {
            closeModal();
            let created;
            try {
              created = await ClaraAPI.createRoom(name, capacity, State.user);
            } catch (error) {
              showToast(error.message || "Não foi possível criar a sala.", "error");
              return;
            }
            State.room = created;
            saveRoomSession("administrador");
            State.pendingRequest = null;
            input.value = "";
            clearBoardCompletely(false);
            renderLobby();
            showToast(`Sala "${created.name}" criada! Código: ${created.code}`, "success");
            enterMobileLandscapeFullscreen();
            switchView("room");
          }
        }
      ]
    });
  });

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
    return ok;
  }

  async function enterMobileLandscapeFullscreen() {
    const isMobile = window.matchMedia("(pointer: coarse)").matches || window.innerWidth <= 960;
    if (!isMobile) return;
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      if (screen.orientation?.lock) {
        await screen.orientation.lock("landscape");
      }
      setTimeout(() => resizeCanvasPreserve(), 150);
    } catch {}
  }

  document.getElementById("btnOpenActiveRoom").addEventListener("click", () => {
    enterMobileLandscapeFullscreen();
    switchView("room");
  });
  async function enterApprovedRoom() {
    if (!State.pendingRequest) return;
    enterMobileLandscapeFullscreen();
    const roomData = await ClaraAPI.lookupRoom(State.pendingRequest.code);
    State.room = ClaraAPI.mapRoom(roomData, State.user, null);
    State.room.participants = await ClaraAPI.listParticipants(roomData.id);
    State.pendingRequest = null;
    stopJoinStatusPolling();
    sessionStorage.removeItem("clara-join-request");
    saveRoomSession("participante");
    switchView("room");
  }

  document.getElementById("btnEnterApprovedRoom").addEventListener("click", async () => {
    enterMobileLandscapeFullscreen();
    try {
      await enterApprovedRoom();
    } catch (error) {
      showToast(error.message || "Não foi possível abrir a sala.", "error");
    }
  });

  document.getElementById("formLookupRoom").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = document.getElementById("lookupRoomCode").value.trim().toUpperCase();
    const err = document.getElementById("lookupRoomErr");
    const box = document.getElementById("lookupPreviewBox");
    err.classList.add("hidden");
    box.classList.add("hidden");

    if (!code) {
      err.textContent = "Informe o código da sala.";
      err.classList.remove("hidden");
      return;
    }

    try {
      const info = await ClaraAPI.lookupRoom(code);
      State.lookedUpRoom = info;
      document.getElementById("previewRoomName").textContent = info.name;
      document.getElementById("previewRoomCode").textContent = info.code;
      document.getElementById("previewRoomSlots").textContent = `limite: ${info.max} participantes`;
      box.classList.remove("hidden");
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove("hidden");
    }
  });

  document.getElementById("btnRequestJoin").addEventListener("click", async () => {
    const info = State.lookedUpRoom;
    const err = document.getElementById("lookupRoomErr");
    err.classList.add("hidden");
    if (!info) return;
    if (State.pendingRequest && ["pendente", "aprovada"].includes(State.pendingRequest.state)) {
      err.textContent = "Você já tem uma solicitação de entrada em andamento.";
      err.classList.remove("hidden");
      return;
    }

    try {
      const request = await ClaraAPI.requestJoin(info.code);
      State.pendingRequest = {id: request.id, userId: State.user.id, roomId: request.sala_id, code: info.code, roomName: info.name, state: request.status};
      sessionStorage.setItem("clara-join-request", JSON.stringify(State.pendingRequest));
      startJoinStatusPolling();
      renderLobby();
      showToast("Solicitação enviada ao administrador.");
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove("hidden");
    }
  });

  function promptEditRoomName() {
    if (!isAdmin()) return;
    openModal({
      title: "Editar nome da sala",
      bodyHtml: `
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="modalEditRoomInput">Novo nome da sala</label>
          <input class="form-control" type="text" id="modalEditRoomInput" maxlength="60" value="${escapeHtml(State.room.name)}" />
          <div class="form-error hidden" id="modalEditRoomErr"></div>
        </div>
      `,
      buttons: [
        {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
        {
          label: "Salvar",
          variant: "btn-primary",
          onClick: async () => {
            const val = document.getElementById("modalEditRoomInput").value.trim();
            if (val.length < 3) {
              const err = document.getElementById("modalEditRoomErr");
              err.textContent = "Mínimo de 3 caracteres.";
              err.classList.remove("hidden");
              return;
            }
            try {
              await ClaraAPI.updateRoom(State.room.id, val);
              State.room.name = val;
              saveRoomSession("administrador");
              closeModal();
              switchView(document.getElementById("view-room").classList.contains("hidden") ? "lobby" : "room");
              showToast("Nome da sala atualizado.", "success");
            } catch (error) {
              const err = document.getElementById("modalEditRoomErr");
              err.textContent = error.message || "Não foi possível atualizar o nome.";
              err.classList.remove("hidden");
            }
          }
        }
      ]
    });
  }

  function promptLeaveOrDeleteRoom() {
    if (!State.room) return;
    if (isAdmin()) {
      openModal({
        title: "Encerrar e excluir sala permanentemente?",
        bodyHtml: `
          <div class="alert alert-danger" style="margin-bottom:10px;">
            <span>!</span>
            <span><strong>Ação permanente:</strong> sair ou encerrar como administrador apaga definitivamente a sala, a lousa e o histórico do chat.</span>
          </div>
          <p style="font-size:0.86rem; color:var(--text-secondary);">Todos os participantes perderão o acesso imediatamente.</p>
        `,
        buttons: [
          {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
          {
            label: "Excluir permanentemente",
            variant: "btn-danger",
            onClick: async () => {
              try {
                disconnectBoard();
                await ClaraAPI.leaveRoom(State.room.id);
                sessionStorage.removeItem("clara-room");
                State.room = null;
                State.pendingRequest = null;
                clearBoardCompletely(false);
                closeModal();
                switchView("lobby");
                showToast("Sala, lousa e chat excluídos permanentemente.");
              } catch (error) {
                showToast(error.message || "Não foi possível encerrar a sala.", "error");
              }
            }
          }
        ]
      });
    } else {
      openModal({
        title: "Sair da sala?",
        bodyHtml: `<p style="font-size:0.88rem; color:var(--text-secondary);">Você deixará de ter acesso à lousa e ao chat desta sala.</p>`,
        buttons: [
          {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
          {
            label: "Sair da sala",
            variant: "btn-danger",
            onClick: async () => {
              try {
                disconnectBoard();
                await ClaraAPI.leaveRoom(State.room.id);
                sessionStorage.removeItem("clara-room");
                State.room = null;
                State.pendingRequest = null;
                closeModal();
                switchView("lobby");
                showToast("Você saiu da sala.");
              } catch (error) {
                showToast(error.message || "Não foi possível sair da sala.", "error");
              }
            }
          }
        ]
      });
    }
  }

  document.getElementById("btnRoomEditName").addEventListener("click", promptEditRoomName);
  document.getElementById("btnLobbyEditRoom").addEventListener("click", promptEditRoomName);
  document.getElementById("btnLeaveOrCloseRoom").addEventListener("click", promptLeaveOrDeleteRoom);
  document.getElementById("btnLobbyDeleteRoom").addEventListener("click", promptLeaveOrDeleteRoom);
  document.getElementById("btnLobbyLeaveRoom").addEventListener("click", promptLeaveOrDeleteRoom);

  function renderRoom() {
    // Atualiza título, participantes e controles da sala ativa.
    if (!State.user || !State.room) {
      switchView("denied");
      return;
    }

    const admin = isAdmin();
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.toggle("hidden", !admin));
    document.getElementById("btnLeaveOrCloseRoom").textContent = admin ? "Encerrar sala" : "Sair da sala";

    renderParticipants();
    renderChat();
    renderFlashcards();
  }

  const notifiedRequestIds = new Set();

  async function refreshRoomData(roomId) {
    if (!State.room || State.room.id !== roomId) return;
    try {
      State.room.participants = await ClaraAPI.listParticipants(roomId);
      if (isAdmin()) State.room.pendingRequests = await ClaraAPI.listJoinRequests(roomId);
      renderParticipants();
    } catch (err) {
      if (err?.status === 403 || err?.status === 404) {
        sessionStorage.removeItem("clara-room");
        State.room = null;
        disconnectBoard();
        disconnectChat();
        app.switchView("lobby");
        showToast("O acesso a esta sala foi encerrado.", "error");
      }
    }
  }

  function showJoinRequestNotice(req, room) {
    const region = document.getElementById("joinNoticeRegion");
    const card = document.createElement("div");
    card.className = "join-notice";
    card.innerHTML = `
      <div class="join-notice-text"><strong>${escapeHtml(req.nome || req.name || "Participante")}</strong> quer entrar na sala</div>
      <div class="join-notice-actions">
        <button type="button" class="btn btn-primary btn-sm" data-act="approve">Aprovar</button>
        <button type="button" class="btn btn-danger btn-sm" data-act="reject">Recusar</button>
      </div>
      <div class="join-notice-bar"><span></span></div>
    `;
    region.appendChild(card);

    const decide = async (approve) => {
      const buttons = card.querySelectorAll("button");
      buttons.forEach((button) => { button.disabled = true; });
      try {
        await ClaraAPI.decideJoinRequest(room.id, req.id, approve);
        room.pendingRequests = room.pendingRequests.filter((item) => item.id !== req.id);
        card.remove();
        await refreshRoomData(room.id);
        const requesterName = req.nome || req.name || "Participante";
        showToast(approve ? `${requesterName} foi aprovado(a).` : `Solicitação de ${requesterName} recusada.`, approve ? "success" : "info");
      } catch (error) {
        buttons.forEach((button) => { button.disabled = false; });
        showToast(error.message || "Não foi possível decidir a solicitação.", "error");
      }
    };
    card.querySelector('[data-act="approve"]').addEventListener("click", () => decide(true));
    card.querySelector('[data-act="reject"]').addEventListener("click", () => decide(false));
  }

  function renderParticipants() {
    const room = State.room;
    const admin = isAdmin();
    const cap = `${room.participants.length} online`;

    document.getElementById("participantsCapacityPill").textContent = cap;
    document.getElementById("mtabPeopleCount").textContent = `${room.participants.length} online`;
    document.getElementById("chatOnlineBadge").textContent = `${room.participants.length} online`;

    const list = document.getElementById("participantList");
    list.innerHTML = "";
    const avatars = document.getElementById("topbarParticipantAvatars");
    avatars.innerHTML = "";
    document.getElementById("participantPopover").classList.add("hidden");

    room.participants.forEach((p) => {
      const avatar = document.createElement("button");
      avatar.className = "topbar-participant-avatar";
      avatar.type = "button";
      avatar.style.background = p.color || "#3B82F6";
      avatar.textContent = getInitials(p.name);
      avatar.title = p.name;
      avatar.setAttribute("aria-label", p.name);
      avatar.addEventListener("click", (event) => {
        event.stopPropagation();
        const popover = document.getElementById("participantPopover");
        const removeButton = document.getElementById("btnPopoverRemoveParticipant");
        document.getElementById("participantPopoverName").textContent = p.name;
        removeButton.classList.toggle("hidden", !admin || p.isAdmin);
        removeButton.onclick = () => {
          openModal({
            title: "Remover participante?",
            bodyHtml: `<p style="font-size:0.88rem; color:var(--text-secondary);">Remover <strong>${escapeHtml(p.name)}</strong> revogará imediatamente o acesso à lousa e ao chat.</p>`,
            buttons: [
              {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
              {
                label: "Remover",
                variant: "btn-danger",
                onClick: async () => {
                  try {
                    await ClaraAPI.removeParticipant(room.id, p.id);
                    closeModal();
                    popover.classList.add("hidden");
                    await refreshRoomData(room.id);
                    showToast(`${p.name} foi removido(a) da sala.`);
                  } catch (error) {
                    showToast(error.message || "Não foi possível remover o participante.", "error");
                  }
                }
              }
            ]
          });
        };
        popover.classList.toggle("hidden");
      });
      avatars.appendChild(avatar);

      const li = document.createElement("li");
      li.className = "participant-item";
      const canRemove = admin && !p.isAdmin;
      li.innerHTML = `
        <div class="participant-left">
          <span class="mini-avatar" style="background:${p.color || "#3B82F6"}">${getInitials(p.name)}</span>
          <span class="participant-name">${escapeHtml(p.name)}</span>
          ${p.isAdmin ? `<span class="role-badge role-admin">Admin</span>` : ""}
        </div>
        ${canRemove ? `<button type="button" class="btn btn-danger btn-sm" data-rem="${p.id}">Remover</button>` : ""}
      `;

      if (canRemove) {
        li.querySelector("[data-rem]").addEventListener("click", () => {
          openModal({
            title: "Remover participante?",
            bodyHtml: `<p style="font-size:0.88rem; color:var(--text-secondary);">Remover <strong>${escapeHtml(p.name)}</strong> revogará imediatamente o acesso à lousa e ao chat.</p>`,
            buttons: [
              {label: "Cancelar", variant: "btn-secondary", onClick: closeModal},
              {
                label: "Remover",
                variant: "btn-danger",
                onClick: async () => {
                  try {
                    await ClaraAPI.removeParticipant(room.id, p.id);
                    closeModal();
                    await refreshRoomData(room.id);
                    showToast(`${p.name} foi removido(a) da sala.`);
                  } catch (error) {
                    showToast(error.message || "Não foi possível remover o participante.", "error");
                  }
                }
              }
            ]
          });
        });
      }
      list.appendChild(li);
    });

    if (admin) {
      room.pendingRequests.forEach((req) => {
        if (notifiedRequestIds.has(req.id)) return;
        notifiedRequestIds.add(req.id);
        showJoinRequestNotice(req, room);
      });
    }
  }

  const btnRoomOptions = document.getElementById("btnRoomOptions");
  const roomOptionsDropdown = document.getElementById("roomOptionsDropdown");
  if (btnRoomOptions && roomOptionsDropdown) {
    btnRoomOptions.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = !roomOptionsDropdown.classList.toggle("hidden");
      btnRoomOptions.setAttribute("aria-expanded", String(isOpen));
    });
    roomOptionsDropdown.addEventListener("click", () => {
      roomOptionsDropdown.classList.add("hidden");
      btnRoomOptions.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#topbarRoomControls")) {
        roomOptionsDropdown.classList.add("hidden");
        btnRoomOptions.setAttribute("aria-expanded", "false");
      }
    });
  }

  document.getElementById("btnToggleFullscreen")?.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
      setTimeout(() => resizeCanvasPreserve(), 150);
    } catch {
      showToast("Tela cheia não suportada neste navegador.", "error");
    }
  });

  document.getElementById("btnCopyRoomCode").addEventListener("click", async () => {
    if (!State.room) return;
    const ok = await copyText(State.room.code);
    showToast(ok ? `Código ${State.room.code} copiado!` : "Não foi possível copiar o código.", ok ? "success" : "error");
  });

  window.addEventListener("orientationchange", () => {
    if (!State.room || document.getElementById("view-room").classList.contains("hidden")) return;
    if (window.matchMedia("(orientation: landscape)").matches && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    setTimeout(() => resizeCanvasPreserve(), 150);
  });

  const mtabBoard = document.getElementById("mtabBoard");
  const mtabPeople = document.getElementById("mtabPeople");
  const mtabChat = document.getElementById("mtabChat");
  const mobileRoomTabs = document.getElementById("mobileRoomTabs");
  const btnToggleMobileTabs = document.getElementById("btnToggleMobileTabs");

  function setMobileTabsCollapsed(collapsed) {
    if (!mobileRoomTabs || !btnToggleMobileTabs) return;
    mobileRoomTabs.classList.toggle("collapsed", collapsed);
    btnToggleMobileTabs.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? "Mostrar abas de painéis" : "Esconder abas de painéis";
    btnToggleMobileTabs.setAttribute("aria-label", label);
    btnToggleMobileTabs.title = label;
  }

  btnToggleMobileTabs?.addEventListener("click", () => {
    setMobileTabsCollapsed(!mobileRoomTabs.classList.contains("collapsed"));
  });

  function setMobileTab(tab) {
    [mtabBoard, mtabPeople, mtabChat].forEach((b) => b.setAttribute("aria-selected", "false"));
    const bSec = document.getElementById("panelBoardSection");
    const sSec = document.getElementById("panelSideSection");
    const pSub = document.getElementById("subsectionParticipants");
    const cSub = document.getElementById("subsectionChat");

    bSec.classList.remove("mobile-hidden");
    sSec.classList.remove("mobile-hidden");
    pSub.classList.remove("hidden");
    cSub.classList.remove("hidden");

    if (window.innerWidth <= 960) {
      if (tab === "board") {
        mtabBoard.setAttribute("aria-selected", "true");
        sSec.classList.add("mobile-hidden");
        requestAnimationFrame(() => resizeCanvasPreserve());
      } else if (tab === "people") {
        mtabPeople.setAttribute("aria-selected", "true");
        bSec.classList.add("mobile-hidden");
        cSub.classList.add("hidden");
      } else {
        mtabChat.setAttribute("aria-selected", "true");
        bSec.classList.add("mobile-hidden");
        pSub.classList.add("hidden");
        document.getElementById("mtabChatBadge")?.classList.add("hidden");
      }
    }
  }

  mtabBoard.addEventListener("click", () => setMobileTab("board"));
  mtabPeople.addEventListener("click", () => setMobileTab("people"));
  mtabChat.addEventListener("click", () => setMobileTab("chat"));

  document.getElementById("btnDeniedBack").addEventListener("click", () => {
    switchView(State.user ? "lobby" : "auth");
  });

  async function restoreLoginSession() {
    // Valida o token salvo e restaura a sala após um recarregamento.
    if (!ClaraAPI.accessToken) return;
    try {
      State.user = await ClaraAPI.getCurrentUser();
      await restoreSavedRoom();
      switchView(State.room ? "room" : "lobby");
    } catch (error) {
      State.user = null;
      State.room = null;
      if (error.status === 401) ClaraAPI.clearSession();
      else showToast("Não foi possível restaurar sua sessão. Verifique a conexão e atualize a página.", "error");
    }
  }

  async function initializeApp() {
    switchView("auth");
    await restoreLoginSession();
    document.getElementById("appShell").classList.add("app-ready");
  }

  initializeApp();
  return {switchView, renderLobby, renderRoom, renderParticipants, startJoinStatusPolling, stopJoinStatusPolling};
}
