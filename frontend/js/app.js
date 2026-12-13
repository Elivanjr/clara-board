import {loadViews} from "./modules/view-loader.js";

async function bootstrap() {
  await loadViews();
  const [{ClaraAPI}, {State}, {initUI}, {initChat}, {initBoard}, {initBoardElements}, {initRooms}] = await Promise.all([
    import("./modules/api.js"),
    import("./modules/state.js"),
    import("./modules/ui.js"),
    import("./modules/chat.js"),
    import("./modules/board.js"),
    import("./modules/board-elements.js"),
    import("./modules/rooms.js")
  ]);

  const app = {ClaraAPI, State};
  Object.assign(app, initUI(app));
  Object.assign(app, initChat(app));
  Object.assign(app, initBoard(app));
  Object.assign(app, initBoardElements(app));
  Object.assign(app, initRooms(app));
}

bootstrap().catch((error) => {
  console.error(error);
  document.body.dataset.appError = "true";
});
