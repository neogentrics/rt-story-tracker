'use strict';
// What Reading mode does to the window: it's made as big as the screen has room for, and its menu bar goes where it sits inside the
// window. Leaving puts both back. A window that was already maximised or full screen stays as it is, then and afterwards. On a Mac the
// menu bar is the screen's, and stays.
function readingWindow() {
  // The window in Reading mode, and whether it was this that made it bigger.
  let held = null;
  const set = (window, on) => {
    if (!window || window.isDestroyed()) {
      held = null;
      return;
    }
    if (held && held.window !== window) held = null;
    if (on) {
      if (!held) {
        held = { window, grew: !window.isMaximized() && !window.isFullScreen() };
        if (held.grew) window.maximize();
      }
      window.setMenuBarVisibility(false);
      return;
    }
    if (!held) return;
    const { grew } = held;
    held = null;
    window.setMenuBarVisibility(true);
    if (grew && window.isMaximized()) window.unmaximize();
  };
  // A menu that's built again comes back into sight, so it's put away again.
  const keep = () => {
    if (held && !held.window.isDestroyed()) held.window.setMenuBarVisibility(false);
  };
  return { set, keep };
}

module.exports = { readingWindow };
