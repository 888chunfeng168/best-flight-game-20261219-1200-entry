// Keyboard and mouse input, gathered into one small state object the
// flight model reads each frame. Edge-triggered actions (pause, camera,
// drop) are queued as one-shot flags so a held key fires exactly once.

export const input = {
  pitch: 0,        // -1 nose up .. +1 nose down (stick)
  roll: 0,         // -1 bank left .. +1 bank right
  rudder: 0,       // -1 yaw left .. +1 yaw right (Q / E)
  throttleDelta: 0,
  mouseSteer: null, // {x, y} in -1..1 while the mouse is held down
  pressed: new Set(),
};

const held = new Set();

function recomputeAxes() {
  const up = held.has("KeyW") || held.has("ArrowUp");
  const down = held.has("KeyS") || held.has("ArrowDown");
  const left = held.has("KeyA") || held.has("ArrowLeft");
  const right = held.has("KeyD") || held.has("ArrowRight");
  input.pitch = (up ? -1 : 0) + (down ? 1 : 0);
  input.roll = (right ? 1 : 0) + (left ? -1 : 0);
  const faster = held.has("ShiftLeft") || held.has("ShiftRight") || held.has("KeyR");
  const slower = held.has("ControlLeft") || held.has("ControlRight") || held.has("KeyF");
  input.throttleDelta = (faster ? 1 : 0) + (slower ? -1 : 0);
  input.rudder = (held.has("KeyE") ? 1 : 0) + (held.has("KeyQ") ? -1 : 0);
}

export function attachInput(canvas, onAnyKey) {
  window.addEventListener("keydown", (event) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
      event.preventDefault();
    }
    if (!event.repeat) input.pressed.add(event.code);
    held.add(event.code);
    recomputeAxes();
    if (onAnyKey) onAnyKey(event.code);
  });
  window.addEventListener("keyup", (event) => {
    held.delete(event.code);
    recomputeAxes();
  });
  window.addEventListener("blur", () => {
    held.clear();
    input.mouseSteer = null;
    recomputeAxes();
  });

  let mouseDown = false;
  canvas.addEventListener("pointerdown", (event) => {
    mouseDown = true;
    updateMouse(event);
    if (onAnyKey) onAnyKey("MouseDown");
  });
  canvas.addEventListener("pointermove", (event) => {
    if (mouseDown) updateMouse(event);
  });
  window.addEventListener("pointerup", () => {
    mouseDown = false;
    input.mouseSteer = null;
  });

  function updateMouse(event) {
    const rect = canvas.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    input.mouseSteer = {
      x: Math.max(-1, Math.min(1, nx * 1.6)),
      y: Math.max(-1, Math.min(1, ny * 1.6)),
    };
  }
}

// Consume a one-shot key press; returns true once per physical press.
export function takePress(code) {
  if (input.pressed.has(code)) {
    input.pressed.delete(code);
    return true;
  }
  return false;
}

export function clearPresses() {
  input.pressed.clear();
}
