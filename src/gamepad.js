// Controller buttons that act once for each press. The numbers follow the standard gamepad layout.
const ACTIONS = { 0: 'go', 3: 'retry', 4: 'first', 5: 'last', 9: 'map', 14: 'left', 15: 'right' };
const TILT = .5;

export function gamepad() {
  // Some WebViews deny gamepad access.
  try { return navigator.getGamepads?.().find(Boolean); } catch { return undefined; }
}

export function heldActions(pad = gamepad()) {
  const held = new Set(Object.keys(ACTIONS).filter(button => pad?.buttons[button]?.pressed).map(button => ACTIONS[button]));
  const [x = 0, y = 0] = pad?.axes ?? [];
  // A stick pushed diagonally counts as its stronger direction.
  if (Math.max(Math.abs(x), Math.abs(y)) > TILT) held.add(Math.abs(x) >= Math.abs(y) ? x > 0 ? 'right' : 'left' : y > 0 ? 'down' : 'up');
  return held;
}

// Returns the actions pressed since the last call. A button already down on the first call has to come up first.
export function watchPad() {
  let before = heldActions();
  return () => {
    const held = heldActions(), pressed = new Set([...held].filter(action => !before.has(action)));
    before = held;
    return pressed;
  };
}
