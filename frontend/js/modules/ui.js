import {State} from "./state.js";

export function initUI(app) {
  void app;
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function getInitials(name) {
    return name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((n) => n[0].toUpperCase())
      .join("");
  }

  function containsEmoji(text) {
    return /[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}]/u.test(text);
  }

  function showToast(msg, type = "info") {
    const region = document.getElementById("toastRegion");
    const el = document.createElement("div");
    el.className = "toast " + type;
    el.textContent = msg;
    region.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  let lastFocus = null;
  function openModal({title, bodyHtml, buttons}) {
    lastFocus = document.activeElement;
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    const footer = document.getElementById("modalFooter");
    footer.innerHTML = "";

    buttons.forEach((b) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn " + (b.variant || "btn-secondary");
      btn.textContent = b.label;
      btn.addEventListener("click", b.onClick);
      footer.appendChild(btn);
    });

    const backdrop = document.getElementById("modalBackdrop");
    backdrop.classList.remove("hidden");
    const firstInput = backdrop.querySelector("input, textarea, select, button:not(#btnModalClose)");
    if (firstInput) firstInput.focus();
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.add("hidden");
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
  }

  document.getElementById("btnModalClose").addEventListener("click", closeModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.getElementById("modalBackdrop").classList.contains("hidden")) {
      closeModal();
    }
  });

  function isAdmin() {
    return Boolean(State.user && State.room && State.room.adminId === State.user.id);
  }

  return {escapeHtml, getInitials, containsEmoji, showToast, openModal, closeModal, isAdmin};
}
