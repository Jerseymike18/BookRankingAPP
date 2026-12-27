let locks = 0;
let before = "";

/** Stop the page behind a sheet from scrolling; returns the release. Counted, because
 *  sheets stack and a link can close two at once in either order: the page scrolls again
 *  only when the last one is gone. */
export function lockScroll(style: { overflow: string } = document.body.style): () => void {
  if (locks++ === 0) {
    before = style.overflow;
    style.overflow = "hidden";
  }
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--locks === 0) style.overflow = before;
  };
}
