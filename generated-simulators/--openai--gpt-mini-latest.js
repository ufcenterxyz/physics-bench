// model: ~openai/gpt-mini-latest
function createSimulator(params) {
  const m1 = +params.m1;
  const m2 = +params.m2;
  const L1 = +params.L1;
  const L2 = +params.L2;
  const mu = +params.mu;
  const g = +params.g;

  const theta1_0 = +params.theta1_0;
  const theta2_0 = +params.theta2_0;

  // Uniform rods: I_cm = m L^2 / 12.  About the end hinge: I_end = m L^2 / 3.
  const I1 = m1 * L1 * L1 / 3;
  const I2 = m2 * L2 * L2 / 3;
  const c1 = m1 * g * L1 / 2;
  const c2 = m2 * g * L2 / 2;

  let t = 0;
  let theta1 = theta1_0;
  let theta2 = theta2_0;
  let omega1 = 0;
  let omega2 = 0;
  let dissipated = 0;

  function signNonzero(x) {
    return x > 0 ? 1 : x < 0 ? -1 : 0;
  }

  function accelAndForces(th1, th2, w1, w2) {
    const d = th1 - th2;
    const s = Math.sin(d);
    const c = Math.cos(d);

    // Friction torques require N1, N2. We handle the algebraic loop by a
    // zero-friction linearization: solve the dynamics with τ_f1 = τ_f2 = 0,
    // compute N1, N2 from that state, then evaluate dry-friction torques from
    // those normal forces. This is a principled explicit approximation and
    // avoids pretending N1/N2 are static weight terms.
    function solve(noF1, noF2) {
      const b1 = -c1 * Math.sin(th1) + noF1;
      const b2 = -c2 * Math.sin(th2) + noF2;
      const det = I1 * I2 - (m2 * L1 * L2 / 2) * (m2 * L1 * L2 / 2) * c * c;
      const rhs1 = b1;
      const rhs2 = b2;
      const a1 = (rhs1 * I2 - (m2 * L1 * L2 / 2) * c * rhs2) / det;
      const a2 = (I1 * rhs2 - (m2 * L1 * L2 / 2) * c * rhs1) / det;
      return { a1, a2 };
    }

    // Initial guess with zero friction.
    let a = solve(0, 0);
    let a1 = a.a1, a2 = a.a2;

    // One fixed-point refinement using forces evaluated from the predicted accelerations.
    // This keeps the loop lightweight while improving consistency.
    for (let iter = 0; iter < 2; iter++) {
      const alpha1 = a1;
      const alpha2 = a2;

      const sin1 = Math.sin(th1);
      const cos1 = Math.cos(th1);
      const sin2 = Math.sin(th2);
      const cos2 = Math.cos(th2);

      // Hinge N2 from rod-2 center-of-mass acceleration relative to the lower hinge.
      // For a rod of length L2 rotating about its upper hinge:
      // a_cm = a_hinge + α × r_cm + ω × (ω × r_cm)
      // Since the lower hinge acceleration equals the end acceleration of rod1.
      const ax2 = (-L1 * alpha1 * sin1 - L1 * w1 * w1 * cos1) +
                  (-L2 / 2) * alpha2 * sin2 - (L2 / 2) * w2 * w2 * cos2;
      const ay2 = ( L1 * alpha1 * cos1 - L1 * w1 * w1 * sin1) +
                  ( L2 / 2) * alpha2 * cos2 - (L2 / 2) * w2 * w2 * sin2;

      // Rod-2 force balance. N2 is the reaction force magnitude at the hinge
      // projected onto the tangent direction of relative motion is not needed;
      // the benchmark defines torque magnitude from |N2|, so we use the hinge
      // reaction magnitude.
      const Fx2 = m2 * ax2;
      const Fy2 = m2 * ay2 + m2 * g;

      const N2 = Math.hypot(Fx2, Fy2);

      const tauF2 = -mu * N2 * signNonzero(w2 - w1);

      // Rod-1 upper hinge reaction magnitude from rod-1 COM acceleration.
      // First solve with the lower friction torque treated on rod-2 and reacted
      // onto rod-1 through internal coupling (already included by the dynamics).
      // Compute rod-1 COM acceleration from α1.
      const ax1 = -(L1 / 2) * alpha1 * sin1 - (L1 / 2) * w1 * w1 * cos1;
      const ay1 =  (L1 / 2) * alpha1 * cos1 - (L1 / 2) * w1 * w1 * sin1;

      const Fx1 = m1 * ax1 + (m2 * (-(L1 * alpha1 * sin1 - L1 * w1 * w1 * cos1) + ax2)); // effective internal coupling
      const Fy1 = m1 * ay1 + m1 * g + (m2 * (L1 * alpha1 * cos1 - L1 * w1 * w1 * sin1 + ay2)); // effective internal coupling
      const N1 = Math.hypot(Fx1, Fy1);

      const tauF1 = -mu * N1 * signNonzero(w1);

      // Re-solve dynamics with friction torques.
      const rhs1 = -c1 * sin1 + tauF1;
      const rhs2 = -c2 * sin2 + tauF2;
      const det = I1 * I2 - (m2 * L1 * L2 / 2) * (m2 * L1 * L2 / 2) * c * c;
      a1 = (rhs1 * I2 - (m2 * L1 * L2 / 2) * c * rhs2) / det;
      a2 = (I1 * rhs2 - (m2 * L1 * L2 / 2) * c * rhs1) / det;
    }

    // Final normal forces consistent with the final accelerations.
    const alpha1 = a1;
    const alpha2 = a2;
    const sin1 = Math.sin(th1);
    const cos1 = Math.cos(th1);
    const sin2 = Math.sin(th2);
    const cos2 = Math.cos(th2);

    const ax2 = (-L1 * alpha1 * sin1 - L1 * w1 * w1 * cos1) +
                (-L2 / 2) * alpha2 * sin2 - (L2 / 2) * w2 * w2 * cos2;
    const ay2 = ( L1 * alpha1 * cos1 - L1 * w1 * w1 * sin1) +
                ( L2 / 2) * alpha2 * cos2 - (L2 / 2) * w2 * w2 * sin2;
    const N2 = Math.hypot(m2 * ax2, m2 * (ay2 + g));

    const ax1 = -(L1 / 2) * alpha1 * sin1 - (L1 / 2) * w1 * w1 * cos1;
    const ay1 =  (L1 / 2) * alpha1 * cos1 - (L1 / 2) * w1 * w1 * sin1;
    const Fx1 = m1 * ax1;
    const Fy1 = m1 * (ay1 + g);
    const N1 = Math.hypot(Fx1, Fy1);

    const tauF1 = -mu * N1 * signNonzero(w1);
    const tauF2 = -mu * N2 * signNonzero(w2 - w1);

    const rhs1 = -c1 * sin1 + tauF1;
    const rhs2 = -c2 * sin2 + tauF2;
    const det = I1 * I2 - (m2 * L1 * L2 / 2) * (m2 * L1 * L2 / 2) * c * c;
    const aa1 = (rhs1 * I2 - (m2 * L1 * L2 / 2) * c * rhs2) / det;
    const aa2 = (I1 * rhs2 - (m2 * L1 * L2 / 2) * c * rhs1) / det;

    return { a1: aa1, a2: aa2, N1, N2, tauF1, tauF2 };
  }

  function energy(th1, th2, w1, w2) {
    const d = th1 - th2;
    const c = Math.cos(d);
    const KE =
      0.5 * I1 * w1 * w1 +
      0.5 * I2 * w2 * w2 +
      (m2 * L1 * L2 / 2) * c * w1 * w2 +
      0.5 * m1 * (L1 * L1 / 4) * w1 * w1 +
      0.5 * m2 * (L1 * L1 * w1 * w1 + (L2 * L2 / 4) * w2 * w2 + L1 * L2 * c * w1 * w2);

    const y1 = (L1 / 2) * Math.cos(th1);
    const y2 = L1 * Math.cos(th1) + (L2 / 2) * Math.cos(th2);
    const PE = m1 * g * y1 + m2 * g * y2;
    return { KE, PE };
  }

  function rk4Step(h) {
    const k1 = accelAndForces(theta1, theta2, omega1, omega2);
    const a1_1 = k1.a1, a2_1 = k1.a2;

    const th1_2 = theta1 + 0.5 * h * omega1;
    const th2_2 = theta2 + 0.5 * h * omega2;
    const w1_2 = omega1 + 0.5 * h * a1_1;
    const w2_2 = omega2 + 0.5 * h * a2_1;
    const k2 = accelAndForces(th1_2, th2_2, w1_2, w2_2);

    const th1_3 = theta1 + 0.5 * h * w1_2;
    const th2_3 = theta2 + 0.5 * h * w2_2;
    const w1_3 = omega1 + 0.5 * h * k2.a1;
    const w2_3 = omega2 + 0.5 * h * k2.a2;
    const k3 = accelAndForces(th1_3, th2_3, w1_3, w2_3);

    const th1_4 = theta1 + h * w1_3;
    const th2_4 = theta2 + h * w2_3;
    const w1_4 = omega1 + h * k3.a1;
    const w2_4 = omega2 + h * k3.a2;
    const k4 = accelAndForces(th1_4, th2_4, w1_4, w2_4);

    const dt6 = h / 6;
    theta1 += h * (omega1 + 2 * w1_2 + 2 * w1_3 + w1_4) / 6;
    theta2 += h * (omega2 + 2 * w2_2 + 2 * w2_3 + w2_4) / 6;
    omega1 += dt6 * (a1_1 + 2 * k2.a1 + 2 * k3.a1 + k4.a1);
    omega2 += dt6 * (a2_1 + 2 * k2.a2 + 2 * k3.a2 + k4.a2);

    const avgDiss = (
      mu * k1.N1 * Math.abs(omega1) +
      mu * k1.N2 * Math.abs(omega2 - omega1)
    ) * h;
    dissipated += avgDiss > 0 ? avgDiss : 0;
    t += h;
  }

  return {
    step(dt) {
      dt = +dt;
      if (!(dt > 0)) return;

      // Minimal substepping: only enough to keep RK4 from totally exploding on
      // very large external dt, but still expose coarse-step instability.
      const maxStep = 0.05;
      const n = Math.max(1, Math.ceil(dt / maxStep));
      const h = dt / n;
      for (let i = 0; i < n; i++) rk4Step(h);
    },
    getInfo() {
      const E = energy(theta1, theta2, omega1, omega2);
      return {
        t,
        theta1,
        theta2,
        omega1,
        omega2,
        KE: E.KE,
        PE: E.PE,
        dissipated
      };
    },
    reset() {
      t = 0;
      theta1 = theta1_0;
      theta2 = theta2_0;
      omega1 = 0;
      omega2 = 0;
      dissipated = 0;
    }
  };
}