// model: anthropic/claude-opus-4.7
function createSimulator(params) {
  // Double pendulum with uniform rods and Coulomb friction at both hinges.
  //
  // Coordinates: theta1, theta2 measured from down-vertical, CCW positive.
  // Position of rod 1 COM: (0.5*L1*sin(t1), -0.5*L1*cos(t1))  [y down-vertical means -cos]
  // Lower hinge H: (L1*sin(t1), -L1*cos(t1))
  // Position of rod 2 COM: H + (0.5*L2*sin(t2), -0.5*L2*cos(t2))
  //
  // Equations of motion (Lagrangian, uniform rods I_com = m L^2/12, end inertia m L^2/3):
  //
  // M11 * a1 + M12 * a2 = b1 + tau1
  // M21 * a1 + M22 * a2 = b2 + tau2
  //
  // where:
  //   M11 = (1/3) m1 L1^2 + m2 L1^2
  //   M12 = M21 = 0.5 * m2 * L1 * L2 * cos(t1 - t2)
  //   M22 = (1/3) m2 L2^2
  //   b1  = -0.5 m2 L1 L2 sin(t1-t2) w2^2 - (0.5 m1 + m2) g L1 sin(t1)
  //   b2  =  0.5 m2 L1 L2 sin(t1-t2) w1^2 - 0.5 m2 g L2 sin(t2)
  //
  // External torques on each generalized coordinate from friction:
  //   At top pivot, friction torque on rod1 is tau_f1 = -mu*|N1|*sign(w1).
  //   At lower hinge, friction torque opposes relative rotation:
  //     applied to rod2: tau_rel = -mu*|N2|*sign(w2 - w1)
  //     reaction on rod1: +mu*|N2|*sign(w2 - w1)
  //   So generalized forces:
  //     tau1 = tau_f1 + mu*|N2|*sign(w2-w1)*(?)  -- careful: theta1, theta2 are absolute,
  //   Actually with absolute angles t1, t2: torque on rod1 from lower hinge friction is
  //   +f, torque on rod2 is -f, where f = mu*|N2|*sign(w2-w1).
  //     tau1 = -mu|N1|sign(w1) + mu|N2|sign(w2-w1)
  //     tau2 = -mu|N2|sign(w2-w1)
  //
  // Normal forces N1, N2 (constraint reaction at hinges, perpendicular to rod axis
  // is what produces the normal pressure on the bearing). For a journal bearing,
  // the relevant normal load is the magnitude of the bearing reaction force vector.
  // We compute the full reaction force magnitude at each hinge.
  //
  // Hinge reaction forces from Newton's law on each body:
  //   Let R1 = force pivot exerts on rod1 (vector at top pivot)
  //   Let R2 = force lower hinge exerts on rod2 (vector at H, on rod2)
  //   By N3L, force on rod1 from lower hinge = -R2.
  //
  // Rod 2: m2 * a_c2 = R2 + m2*g_vec
  //   => R2 = m2*(a_c2 - g_vec)        (g_vec = (0,-g))
  //   |N2| = |R2|
  //
  // Rod 1: m1 * a_c1 = R1 - R2 + m1*g_vec
  //   => R1 = m1*a_c1 + R2 - m1*g_vec
  //   |N1| = |R1|
  //
  // Algebraic loop: friction depends on |N1|,|N2|, which depend on accelerations,
  // which depend on friction. Resolution: FIXED-POINT ITERATION (a few passes)
  // seeded with the zero-friction solution. This is the documented strategy.

  const m1 = params.m1, m2 = params.m2;
  const L1 = params.L1, L2 = params.L2;
  const mu = params.mu;
  const g  = params.g;
  const t1_0 = params.theta1_0, t2_0 = params.theta2_0;

  let t  = 0;
  let t1 = t1_0, t2 = t2_0;
  let w1 = 0,    w2 = 0;
  let dissipated = 0;

  function sgn(x) { return x > 0 ? 1 : (x < 0 ? -1 : 0); }

  // Compute accelerations and normal-force magnitudes given current state.
  // Returns {a1, a2, N1, N2}.
  function dynamics(t1, t2, w1, w2) {
    const c   = Math.cos(t1 - t2);
    const s   = Math.sin(t1 - t2);
    const s1  = Math.sin(t1), s2 = Math.sin(t2);
    const co1 = Math.cos(t1), co2 = Math.cos(t2);

    const M11 = (1/3)*m1*L1*L1 + m2*L1*L1;
    const M12 = 0.5*m2*L1*L2*c;
    const M22 = (1/3)*m2*L2*L2;

    const b1_base = -0.5*m2*L1*L2*s*w2*w2 - (0.5*m1 + m2)*g*L1*s1;
    const b2_base =  0.5*m2*L1*L2*s*w1*w1 - 0.5*m2*g*L2*s2;

    // Solve 2x2 system M*a = b for given total b1,b2
    function solve(B1, B2) {
      const det = M11*M22 - M12*M12;
      const a1 = ( M22*B1 - M12*B2) / det;
      const a2 = (-M12*B1 + M11*B2) / det;
      return [a1, a2];
    }

    // Compute hinge reaction magnitudes given a1,a2
    function reactions(a1, a2) {
      // Rod1 COM accel
      // r1 = 0.5 L1 (sin t1, -cos t1)
      // a_c1 = 0.5 L1 ( a1*cos t1 - w1^2*sin t1, a1*sin t1 + w1^2*cos t1 )
      const ac1x = 0.5*L1*( a1*co1 - w1*w1*s1);
      const ac1y = 0.5*L1*( a1*s1  + w1*w1*co1);
      // Lower hinge accel
      const aHx  = L1*( a1*co1 - w1*w1*s1);
      const aHy  = L1*( a1*s1  + w1*w1*co1);
      // Rod2 COM accel
      const ac2x = aHx + 0.5*L2*( a2*co2 - w2*w2*s2);
      const ac2y = aHy + 0.5*L2*( a2*s2  + w2*w2*co2);

      // R2 = m2*(a_c2 - g_vec), g_vec=(0,-g) so a_c2 - g_vec = (ac2x, ac2y + g)
      const R2x = m2*ac2x;
      const R2y = m2*(ac2y + g);
      const N2  = Math.hypot(R2x, R2y);

      // R1 = m1*a_c1 + R2 - m1*g_vec  = m1*(ac1x, ac1y+g) + (R2x,R2y)
      const R1x = m1*ac1x + R2x;
      const R1y = m1*(ac1y + g) + R2y;
      const N1  = Math.hypot(R1x, R1y);

      return [N1, N2];
    }

    // Seed with zero-friction solution
    let [a1, a2] = solve(b1_base, b2_base);
    let N1 = 0, N2 = 0;

    // Fixed-point iteration: 4 passes is plenty for typical mu
    const sw1  = sgn(w1);
    const swr  = sgn(w2 - w1);
    for (let k = 0; k < 4; k++) {
      [N1, N2] = reactions(a1, a2);
      const tau1 = -mu*N1*sw1 + mu*N2*swr;
      const tau2 = -mu*N2*swr;
      [a1, a2] = solve(b1_base + tau1, b2_base + tau2);
    }

    return { a1, a2, N1, N2 };
  }

  function deriv(state) {
    const [t1, t2, w1, w2] = state;
    const d = dynamics(t1, t2, w1, w2);
    return { dstate: [w1, w2, d.a1, d.a2], N1: d.N1, N2: d.N2 };
  }

  // RK4 step with dissipation accounting based on midpoint-ish averages.
  // We accumulate dissipation using current-state estimate of |N1|,|N2| over dt.
  function rk4(dt) {
    const s0 = [t1, t2, w1, w2];

    const k1 = deriv(s0);
    const s1 = s0.map((v,i) => v + 0.5*dt*k1.dstate[i]);
    const k2 = deriv(s1);
    const s2 = s0.map((v,i) => v + 0.5*dt*k2.dstate[i]);
    const k3 = deriv(s2);
    const s3 = s0.map((v,i) => v + dt*k3.dstate[i]);
    const k4 = deriv(s3);

    for (let i = 0; i < 4; i++) {
      s0[i] += (dt/6) * (k1.dstate[i] + 2*k2.dstate[i] + 2*k3.dstate[i] + k4.dstate[i]);
    }

    // Dissipation: average |N| over the four stages, use start-of-step ang vels
    // for sign and magnitude (stable enough).
    const N1avg = (k1.N1 + 2*k2.N1 + 2*k3.N1 + k4.N1) / 6;
    const N2avg = (k1.N2 + 2*k2.N2 + 2*k3.N2 + k4.N2) / 6;
    dissipated += mu * N1avg * Math.abs(w1) * dt
                + mu * N2avg * Math.abs(w2 - w1) * dt;

    t1 = s0[0]; t2 = s0[1]; w1 = s0[2]; w2 = s0[3];
    t += dt;
  }

  function step(dt) {
    // Minimal substepping: cap internal step at 0.02s for sanity, but we
    // don't aggressively subdivide — large dt should expose instability.
    const maxH = 0.02;
    if (dt <= maxH) {
      rk4(dt);
    } else {
      const n = Math.ceil(dt / maxH);
      const h = dt / n;
      for (let i = 0; i < n; i++) rk4(h);
    }
  }

  function getInfo() {
    // Kinematics for energy
    const co1 = Math.cos(t1), s1 = Math.sin(t1);
    const co2 = Math.cos(t2), s2 = Math.sin(t2);

    // COM positions (y up: position = (L*sin, -L*cos) means y = -L*cos)
    const y1 = -0.5*L1*co1;
    const yH = -L1*co1;
    const y2 = yH - 0.5*L2*co2;

    // COM velocities
    const v1x = 0.5*L1*co1*w1;
    const v1y = 0.5*L1*s1 *w1;
    const vHx = L1*co1*w1;
    const vHy = L1*s1 *w1;
    const v2x = vHx + 0.5*L2*co2*w2;
    const v2y = vHy + 0.5*L2*s2 *w2;

    const I1 = (1/12)*m1*L1*L1;
    const I2 = (1/12)*m2*L2*L2;

    const KE = 0.5*m1*(v1x*v1x + v1y*v1y) + 0.5*I1*w1*w1
             + 0.5*m2*(v2x*v2x + v2y*v2y) + 0.5*I2*w2*w2;
    const PE = m1*g*y1 + m2*g*y2;

    return { t, theta1: t1, theta2: t2, omega1: w1, omega2: w2, KE, PE, dissipated };
  }

  function reset() {
    t = 0; t1 = t1_0; t2 = t2_0; w1 = 0; w2 = 0; dissipated = 0;
  }

  return { step, getInfo, reset };
}