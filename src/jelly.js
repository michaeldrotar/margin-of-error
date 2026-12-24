// Two damped springs that make a body lag behind its own movement. `x` is how far its top trails sideways and
// `y` how squashed it is, both in cells. A pure function of the path, so replays wobble the same way as play.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const jelly = () => ({ x: 0, y: 0, dx: 0, dy: 0, vx: 0, vy: 0, sit: 0 });
export function sway(j, vx, vy, dt, { give = 1, grounded = true } = {}) {
  j.dx += (j.vx - vx) * .62 * give; j.dy += (j.vy - vy) * .62 * give * (grounded || vy > j.vy ? 1 : .3);
  j.vx = vx; j.vy = vy;
  j.dx -= (j.x * 300 + j.dx * 9) * dt; j.dy -= (j.y * 420 + j.dy * 10) * dt;
  j.x = clamp(j.x + j.dx * dt, -.4, .4); j.y = clamp(j.y + j.dy * dt, -.4, .5);
  j.sit += (Number(grounded) - j.sit) * Math.min(1, dt * 28);
  return j;
}
