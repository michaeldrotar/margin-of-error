// The moving pad. It centers itself under a thumb that lands in `zone`, then steers by which way the thumb slides.
const DEAD_ZONE = 6, REACH = 30;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function openPad(zone, steer) {
  const pad = zone.firstElementChild;
  let thumb = null, center = 0;
  const turn = side => { pad.dataset.side = side; steer(side); };
  // The center trails a long slide, so turning back takes the same short move from anywhere.
  const slide = event => {
    const x = event.clientX - zone.getBoundingClientRect().left;
    center = clamp(clamp(center, x - REACH, x + REACH), REACH, zone.clientWidth);
    pad.style.setProperty('--x', `${center - pad.offsetWidth / 2}px`);
    turn(x < center - DEAD_ZONE ? 'left' : x > center + DEAD_ZONE ? 'right' : '');
  };
  zone.addEventListener('pointerdown', event => {
    event.preventDefault();
    if (thumb !== null) return;
    thumb = event.pointerId; zone.setPointerCapture(thumb);
    const box = zone.getBoundingClientRect(), half = pad.offsetHeight / 2;
    center = event.clientX - box.left;
    pad.style.setProperty('--y', `${clamp(event.clientY - box.top, half, box.height - half) - box.height + half}px`);
    pad.classList.add('held');
    slide(event);
  });
  zone.addEventListener('pointermove', event => { if (event.pointerId === thumb) slide(event); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(name, event => {
    if (event.pointerId !== thumb) return;
    thumb = null; pad.classList.remove('held'); turn('');
  });
}
