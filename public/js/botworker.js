// Thinks for hard bots off the main thread, so the page stays responsive on phones.
import { chooseSmartMove } from "./ai.js";
self.onmessage = (e) => {
  let move = null;
  try { move = chooseSmartMove(e.data.game); } catch {}
  self.postMessage({ moveNo: e.data.game.moveNo, move });
};
