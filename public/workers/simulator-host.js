// /workers/simulator-host.js
//
// Static worker host. The main thread postMessage()s an `init` containing:
//   * code   — JS source string for the simulator factory (string!)
//   * params — physical parameters object
//   * canvas — OffscreenCanvas transferred via transferControlToOffscreen()
//   * w / h  — logical pixel size (DPR already multiplied in by main thread)
//
// The host evaluates the code through `new Function(...)` and wires the
// returned `{ step, draw, getInfo, reset, setParams }` simulator object into
// a real-time stepping loop driven by a self-rescheduling setTimeout (the
// worker has no requestAnimationFrame in plain workers — only in
// DedicatedWorkerGlobalScope on some browsers, so setTimeout is the portable
// path).
//
// Time-stepping policy (matches the spec from the task):
//   * Wall time delta is multiplied by `speed` and chopped into integer
//     multiples of `dt`. Remainder is accumulated for the next frame.
//   * Per-frame step count is capped to avoid runaway when speed/dt is bad.
"use strict";

let sim = null;
let ctx = null;
let canvas = null;
let w = 0;
let h = 0;
let running = false;
let speed = 1;
let dt = 0.01;
let lastTime = 0;
let accumulator = 0;
let timerId = null;
let factory = null;
// Latest params handed to the factory / setParams. Kept here (not just inside
// the sim) so the host can derive the rendering `view` from L1+L2 each frame
// without poking the sim's internals.
let currentParams = null;

const MAX_STEPS_PER_FRAME = 4000;
const FRAME_MS = 16;

// Fraction of the shorter canvas dimension that the fully extended pendulum
// (L1+L2) should span. 0.40 → tip reaches 40% of min(w,h) from the centre
// in any direction, leaving ~10% margin around it.
const VIEW_FILL = 0.40;

/**
 * Fixed-layout viewport passed as the 4th argument to sim.draw. Pivot is
 * anchored to the canvas centre so every model renders with the same on-
 * screen anchor and scale — that's what lets the side-by-side comparison
 * line up frame-by-frame. Older simulators that ignore the 4th arg simply
 * keep using their own layout.
 */
function computeView() {
  const p = currentParams || {};
  let L1 = Number(p.L1);
  let L2 = Number(p.L2);
  if (!Number.isFinite(L1) || L1 <= 0) L1 = 1;
  if (!Number.isFinite(L2) || L2 <= 0) L2 = 1;
  const totalL = L1 + L2;
  return {
    pivotX: w / 2,
    pivotY: h / 2,
    pxPerMeter: (VIEW_FILL * Math.min(w, h)) / totalL,
  };
}

function broadcastInfo(extra) {
  if (!sim) return;
  let info;
  try {
    info = sim.getInfo();
  } catch (e) {
    self.postMessage({ type: "error", where: "getInfo", message: String(e) });
    return;
  }
  self.postMessage(
    Object.assign({ type: "info", info: info }, extra || {})
  );
}

/**
 * Render the pendulum with the host's own draw code, anchored to `view`
 * and using θ₁, θ₂ from the simulator. Every panel goes through this
 * exact function, so the only thing that can differ across models is the
 * angle values — i.e. real physics divergence, not rendering convention.
 *
 * Convention (matches prompt spec): θ from down-vertical, CCW positive.
 * In canvas coords (y points down), the rod direction from a hinge is
 * (sin(θ), cos(θ)).
 */
function drawDoublePendulum(view, info) {
  const p = currentParams || {};
  let L1 = Number(p.L1);
  let L2 = Number(p.L2);
  if (!Number.isFinite(L1) || L1 <= 0) L1 = 1;
  if (!Number.isFinite(L2) || L2 <= 0) L2 = 1;

  const t1 = Number(info && info.theta1);
  const t2 = Number(info && info.theta2);

  const px = view.pxPerMeter;
  const cx = view.pivotX;
  const cy = view.pivotY;

  // Joint and bob positions in canvas pixels.
  const j1x = cx + L1 * px * Math.sin(t1);
  const j1y = cy + L1 * px * Math.cos(t1);
  const j2x = j1x + L2 * px * Math.sin(t2);
  const j2y = j1y + L2 * px * Math.cos(t2);

  const minDim = Math.min(w, h);
  const rodWidth = Math.max(2, minDim * 0.008);
  const pivotR = Math.max(3, minDim * 0.011);
  const jointR = Math.max(4, minDim * 0.014);
  const bobR = Math.max(5, minDim * 0.018);

  // Dark background.
  ctx.fillStyle = "#04040c";
  ctx.fillRect(0, 0, w, h);

  // Quick safety net: if the angles are non-finite (sim broke), just
  // render the empty background. The status badge / NaN readouts already
  // surface the failure elsewhere.
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return;

  // Rods.
  ctx.strokeStyle = "#fafafa";
  ctx.lineWidth = rodWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(j1x, j1y);
  ctx.lineTo(j2x, j2y);
  ctx.stroke();

  // Pivot (fixed point P).
  ctx.fillStyle = "#94a3b8";
  ctx.beginPath();
  ctx.arc(cx, cy, pivotR, 0, Math.PI * 2);
  ctx.fill();

  // Lower hinge.
  ctx.fillStyle = "#22d3ee";
  ctx.beginPath();
  ctx.arc(j1x, j1y, jointR, 0, Math.PI * 2);
  ctx.fill();

  // Bob (rod 2 tip).
  ctx.fillStyle = "#f472b6";
  ctx.beginPath();
  ctx.arc(j2x, j2y, bobR, 0, Math.PI * 2);
  ctx.fill();
}

function safeDraw() {
  if (!sim || !ctx) return;
  let info;
  try {
    info = sim.getInfo();
  } catch (e) {
    self.postMessage({ type: "error", where: "draw:getInfo", message: String(e) });
    return;
  }
  try {
    drawDoublePendulum(computeView(), info);
  } catch (e) {
    self.postMessage({ type: "error", where: "draw", message: String(e) });
  }
}

function stopLoop() {
  running = false;
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
  lastTime = 0;
}

function tick() {
  if (!running || !sim) return;
  const now = performance.now();
  if (lastTime === 0) lastTime = now;
  const wall = Math.min((now - lastTime) / 1000, 0.1); // clip to 100ms
  lastTime = now;
  accumulator += wall * speed;

  let n = 0;
  while (accumulator >= dt && n < MAX_STEPS_PER_FRAME) {
    try {
      sim.step(dt);
    } catch (e) {
      self.postMessage({
        type: "error",
        where: "step",
        message: String(e),
      });
      stopLoop();
      return;
    }
    accumulator -= dt;
    n++;
  }
  if (n >= MAX_STEPS_PER_FRAME) accumulator = 0;

  safeDraw();
  broadcastInfo();

  // Auto-stop if the simulation diverged.
  try {
    const info = sim.getInfo();
    if (info && info.diverged) {
      stopLoop();
      self.postMessage({ type: "status", status: "diverged" });
      return;
    }
  } catch (_e) {
    // already reported above
  }

  timerId = setTimeout(tick, FRAME_MS);
}

function startLoop() {
  if (running) return;
  running = true;
  lastTime = 0;
  accumulator = 0;
  timerId = setTimeout(tick, FRAME_MS);
}

function instantiate(code, params) {
  factory = new Function("return (" + code + ")")();
  if (typeof factory !== "function") {
    throw new Error("Simulator code did not evaluate to a function");
  }
  currentParams = params;
  sim = factory(params);
  // `draw` is no longer required: rendering is host-owned now (uniform
  // visuals across panels). We still allow simulators to ship one for
  // back-compat, but it's never called.
  if (
    !sim ||
    typeof sim.step !== "function" ||
    typeof sim.getInfo !== "function" ||
    typeof sim.reset !== "function"
  ) {
    throw new Error(
      "Simulator factory must return { step, getInfo, reset, setParams }"
    );
  }
}

self.onmessage = function (e) {
  const msg = e.data || {};
  try {
    switch (msg.type) {
      case "init": {
        canvas = msg.canvas;
        w = msg.w | 0;
        h = msg.h | 0;
        if (canvas && canvas.getContext) {
          ctx = canvas.getContext("2d");
          // Resize OffscreenCanvas to the logical pixel size handed in.
          canvas.width = w;
          canvas.height = h;
        }
        instantiate(msg.code, msg.params);
        safeDraw();
        broadcastInfo({ status: "idle" });
        break;
      }
      case "start": {
        if (!sim) return;
        startLoop();
        self.postMessage({ type: "status", status: "running" });
        break;
      }
      case "pause": {
        stopLoop();
        self.postMessage({ type: "status", status: "paused" });
        break;
      }
      case "reset": {
        stopLoop();
        if (sim) sim.reset();
        safeDraw();
        broadcastInfo({ status: "idle" });
        break;
      }
      case "step": {
        if (!sim) return;
        stopLoop();
        sim.step(dt);
        safeDraw();
        broadcastInfo({ status: "paused" });
        break;
      }
      case "setDt": {
        if (Number.isFinite(msg.dt) && msg.dt > 0) dt = msg.dt;
        break;
      }
      case "setSpeed": {
        if (Number.isFinite(msg.speed) && msg.speed > 0) speed = msg.speed;
        break;
      }
      case "setParams": {
        if (!sim) return;
        const wasRunning = running;
        stopLoop();
        currentParams = msg.params;
        if (typeof sim.setParams === "function") {
          sim.setParams(msg.params);
        } else {
          sim = factory(msg.params);
        }
        safeDraw();
        broadcastInfo({ status: wasRunning ? "paused" : "idle" });
        break;
      }
      case "setCode": {
        // Hot-swap the simulator factory with new code (e.g. after a
        // runtime-error correction round). Canvas + ctx are unaffected;
        // we just rebuild the sim instance from msg.code and reset to t=0.
        if (typeof msg.code !== "string" || !msg.code) return;
        stopLoop();
        instantiate(msg.code, currentParams || msg.params || {});
        safeDraw();
        broadcastInfo({ status: "idle" });
        break;
      }
      case "resize": {
        if (!canvas) return;
        w = msg.w | 0;
        h = msg.h | 0;
        canvas.width = w;
        canvas.height = h;
        safeDraw();
        break;
      }
      default:
        // ignore unknown
        break;
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      where: msg.type || "unknown",
      message: String(err && err.message ? err.message : err),
    });
  }
};
