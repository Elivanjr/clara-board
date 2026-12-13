const VIEW_FILES = ["auth", "lobby", "room", "denied"];

export async function loadViews() {
  // Carrega as telas HTML antes de registrar os eventos dos módulos.
  const container = document.getElementById("screenViews");
  const fragments = await Promise.all(VIEW_FILES.map(async (name) => {
    const response = await fetch(`views/${name}.html`, {cache: "no-cache"});
    if (!response.ok) throw new Error(`Não foi possível carregar a tela ${name}.`);
    return response.text();
  }));
  container.innerHTML = fragments.join("\n");
  container.classList.add("views-ready");
}
