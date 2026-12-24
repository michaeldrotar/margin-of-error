// Lets the player drag items into a new order: by the grip with any pointer, or by the picture too with a mouse.
const EDGE = 80, FAR_ENOUGH = 5;

// `ready` says whether dragging is on. `moved` gets the item, the one whose place it took, and a way to put it back.
export function sortByDragging(place, { ready, moved }) {
  place.addEventListener('dragstart', event => { if (ready()) event.preventDefault(); });
  place.addEventListener('pointerdown', event => {
    const item = event.target.closest('li');
    if (!item || event.button || !ready() || !event.target.closest(event.pointerType === 'mouse' ? '.grip,.sheet' : '.grip')) return;
    const next = item.nextElementSibling, from = [...place.children].indexOf(item), start = event;
    const undo = () => place.insertBefore(item, next), stop = new AbortController(), { signal } = stop;
    let { clientX: x, clientY: y } = event, over = item, frame;

    // The other items make room while the pointer moves over them, and the page scrolls when it is near the edge.
    function follow() {
      const beyond = y < EDGE ? y - EDGE : Math.max(0, y - innerHeight + EDGE);
      if (beyond) scrollBy(0, beyond / 4);
      const under = document.elementFromPoint(x, y)?.closest('li');
      if (under !== over) {
        over = under;
        if (over && over !== item && over.parentElement === place) {
          const after = item.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
          over[after ? 'after' : 'before'](item);
        }
      }
      frame = requestAnimationFrame(follow);
    }
    function end(dropped) {
      stop.abort();
      cancelAnimationFrame(frame);
      item.classList.remove('moving');
      if (!frame) return;
      // Letting go of the mouse over the picture would open the map.
      const ignore = event => { event.preventDefault(); event.stopPropagation(); };
      addEventListener('click', ignore, { capture: true });
      setTimeout(() => removeEventListener('click', ignore, { capture: true }));
      if (!dropped) { undo(); return; }
      const to = [...place.children].indexOf(item);
      if (to !== from) moved(item, to > from ? item.previousElementSibling : item.nextElementSibling, undo);
    }
    addEventListener('pointermove', event => {
      if (event.pointerId !== start.pointerId) return;
      ({ clientX: x, clientY: y } = event);
      if (frame || Math.hypot(x - start.clientX, y - start.clientY) < FAR_ENOUGH) return;
      item.classList.add('moving');
      follow();
    }, { signal });
    addEventListener('pointerup', event => { if (event.pointerId === start.pointerId) end(true); }, { signal });
    addEventListener('pointercancel', event => { if (event.pointerId === start.pointerId) end(false); }, { signal });
    addEventListener('keydown', event => { if (event.key === 'Escape') end(false); }, { signal });
  });
}
