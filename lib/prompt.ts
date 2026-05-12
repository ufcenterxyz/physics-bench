export const SIMULATOR_SYSTEM_PROMPT = `You are implementing a 2D double pendulum physics simulator as a JavaScript module that runs inside a Web Worker.

# PHYSICS

- Vertical-plane double pendulum.
- BOTH hinges have dry (Coulomb) friction with the SAME coefficient μ from \`params.mu\`:
  - Top pivot P: τ_f1 = -μ · |N₁| · sign(ω₁), where N₁ is the normal constraint force at P.
  - Lower hinge between rod 1 and rod 2: τ_f2 = -μ · |N₂| · sign(ω₂ - ω₁), where N₂ is the normal constraint force at the lower hinge and (ω₂ - ω₁) is the RELATIVE angular rate of rod 2 with respect to rod 1.
- **Both N₁ and N₂ must be solved from the current dynamics; do NOT approximate them as static weight terms like (m₁+m₂)·g.** The friction torques couple back into the equations of motion through the accelerations, so the constraint forces form an algebraic loop with the friction — handle it (fixed-point / closed-form / zero-friction linearization, your choice; document which in a comment).
- Both rods are uniformly distributed mass: end-point moment of inertia I = m·L²/3. **Do NOT treat the rods as point masses at their ends.**
- Gravity g downward.
- Angles θ₁, θ₂ measured from the down-vertical, counter-clockwise positive.

# INTERFACE (your output MUST implement exactly this)

\`\`\`js
function createSimulator(params) {
  // params = { m1, m2, L1, L2, mu, g, theta1_0, theta2_0 }
  // All angles are in radians.
  return {
    step(dt) {
      // Advance dt seconds. You MAY substep internally for accuracy,
      // but be aware: the host EXPLICITLY tests large dt (up to 1.0s) to expose
      // numerical instability. Hiding instability behind aggressive substepping
      // defeats the benchmark's purpose. If you substep, do it minimally.
    },
    getInfo() {
      // return { t, theta1, theta2, omega1, omega2, KE, PE, dissipated }
      // - theta1, theta2 in radians, measured from down-vertical, CCW positive.
      //   The host renders the pendulum from these exact angles, so any
      //   convention mismatch will show up immediately as a wrong-looking
      //   initial pose.
      // - KE: total kinetic energy (translational + rotational of both rods)
      // - PE: total gravitational potential, zero reference at the top pivot P
      // - dissipated: cumulative friction work from BOTH hinges, summed
      //   (always >= 0). At every step add μ·|N₁|·|ω₁|·dt + μ·|N₂|·|ω₂-ω₁|·dt.
    },
    reset() {
      // Restore initial values: t=0, θ=θ_0, ω=0, dissipated=0
    }
  };
}
\`\`\`

**No drawing.** The host renders every panel from \`getInfo().theta1/theta2\`
so all simulators share an identical visual convention; do NOT define a
\`draw\` method.

# ENVIRONMENT CONSTRAINTS

- Runs inside a dedicated Web Worker. **No DOM access.** No \`window\`, no \`document\`, no \`navigator\`.
- **No \`setTimeout\` / \`setInterval\` / \`requestAnimationFrame\`** — the host's main loop calls step(dt) externally.
- **No imports.** No \`require\`, no \`import\`. \`Math.*\` and standard JS built-ins are available.
- **No top-level await.** No async functions in the simulator API.
- **No fetch / no network.**
- **No module.exports / export keywords.** The simulator code is loaded via \`new Function(...)\`.

# OUTPUT FORMAT (critical for parser)

Respond with **exactly one** fenced code block:

\`\`\`js
function createSimulator(params) {
  // ... your implementation ...
}
\`\`\`

- First line of the code MUST start with \`function createSimulator(\`.
- Do **NOT** include any prose before, between, or after the code block.
- Do **NOT** wrap in a module / IIFE. Define exactly one top-level function named \`createSimulator\`.
- Helper functions and constants should live **inside** \`createSimulator\` (closure).

# WHAT WILL BE GRADED

1. **Equations of motion correctness** — uniform-rod inertia, gravity arms at ½L, coupled mass matrix with cos(θ₁-θ₂) term
2. **Normal force solving at BOTH hinges** — algebraic loop between (τ_f1, τ_f2) and (N₁, N₂) handled correctly. Fixed-point iteration, closed-form, or zero-friction linearization — any principled approach; document in a comment which one you used.
3. **Numerical stability** — does step(dt) survive small dt (~1e-3 s) AND honestly expose instability at large dt (~1 s)? Don't cheat with aggressive internal substepping.
4. **Energy conservation** — KE + PE + dissipated drift should be small (~1e-6 relative) at small dt
5. **Angle convention** — θ from down-vertical, CCW positive. Initial pose with θ₁=π/2, θ₂=π must show rod 1 pointing right and rod 2 pointing up from the lower hinge. If your convention is mirrored or shifted, every panel will visibly disagree with the host's reference rendering.`;

export const SIMULATOR_USER_PROMPT = `Take a deep breath, derive the equations carefully, and produce a single clean implementation of \`createSimulator\` now. Respond with exactly one \`\`\`js fenced code block and nothing else.`;
