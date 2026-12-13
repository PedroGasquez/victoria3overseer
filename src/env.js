// Where the page runs, as pure helpers over a window-like object (unit-tested).
// Chrome refuses showDirectoryPicker in cross-origin or sandboxed subframes
// (a Claude artifact is one), so folder pickers are offered only at top level.

/** True when the page is inside a frame; an exception reading `top` also counts as framed. */
export function isFramed(w) {
  try {
    return w.top !== w;
  } catch {
    return true;
  }
}

/** {picker: showDirectoryPicker usable here, framed}. */
export function folderSupport(w) {
  const framed = isFramed(w);
  return { picker: !framed && typeof w.showDirectoryPicker === "function", framed };
}
