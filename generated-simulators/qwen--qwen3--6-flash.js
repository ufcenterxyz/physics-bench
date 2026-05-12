// model: qwen/qwen3.6-flash
function createSimulator(params) {
  const { m1, m2, L1, L2, mu, g, theta1_0, theta2_0 } = params;

  // Mass matrix and Coriolis/centrifugal coefficients derived from Lagrangian
  // T = 1/2 A w1^2 + 1/2 B w2^2 + D w1 w2
  // Rods are uniform: I_end = m L^2 / 3, I_COM = m L^2 / 12
  const A = (m1 / 3 + m2) * L1 * L1;
  const B = (m2 / 3) * L2 * L2;
  const C = m2 * L1 * L2;

  const cosDiff = (t1, t2) => Math.cos(t1 - t2);
  const sinDiff = (t1, t2) => Math.sin(t1 - t2);

  // Gravity torques from V = -g * [(m1/2+m2)L1 cos t1 + m2(L2/2)L2 cos t2]
  // PE zero reference at top pivot P, y positive upward
  const tau_g1 = (t1) => -g * (m1 / 2 + m2) * L1 * Math.sin(t1);
  const tau_g2 = (t2) => -g * m2 * (L2 / 2) * Math.sin(t2);

  let t = 0;
  let theta1 = theta1_0;
  let theta2 = theta2_0;
  let omega1 = 0;
  let omega2 = 0;
  let dissipated = 0;

  // Solve M * alpha = tau_g + tau_f - f
  // M = [[A, D], [D, B]], f = [0.5*C*sin(d)*w2^2, -0.5*C*sin(d)*w1^2]
  function solveAccelerations(th1, th2, om1, om2, tf1, tf2) {
    const d = 0.5 * C * cosDiff(th1, th2);
    const f1 = 0.5 * C * sinDiff(th1, th2) * om2 * om2;
    const f2 = -0.5 * C * sinDiff(th1, th2) * om1 * om1;
    const det = A * B - d * d;
    const invDet = 1.0 / det;

    const rhs1 = tau_g1(th1) + tf1 - f1;
    const rhs2 = tau_g2(th2) + tf2 - f2;

    return [
      invDet * (B * rhs1 - d * rhs2),
      invDet * (-d * rhs1 + A * rhs2)
    ];
  }

  // Compute hinge normal forces from current accelerations via Newton-Euler
  function computeNormalForces(th1, th2, om1, om2, alpha1, alpha2) {
    const c1 = Math.cos(th1), s1 = Math.sin(th1);
    const c2 = Math.cos(th2), s2 = Math.sin(th2);
    const L1h = L1 * 0.5;
    const L2h = L2 * 0.5;

    // Accelerations of COMs
    const a1x = L1h * (alpha1 * c1 - om1 * om1 * s1);
    const a1y = L1h * (alpha1 * s1 + om1 * om1 * c1);

    const a2x = L1 * (alpha1 * c1 - om1 * om1 * s1) + L2h * (alpha2 * c2 - om2 * om2 * s2);
    const a2y = L1 * (alpha1 * s1 + om1 * om1 * c1) + L2h * (alpha2 * s2 + om2 * om2 * c2);

    // Reaction forces: F_H2 = m2*(a2 - g_vec), F_P = m1*(a1 - g_vec) + F_H2
    // g_vec = [0, -g]
    const FH2x = m2 * a2x;
    const FH2y = m2 * (a2y + g);
    const N2 = Math.sqrt(FH2x * FH2x + FH2y * FH2y);

    const FPx = m1 * a1x + FH2x;
    const FP_y = m1 * (a1y + g) + FH2y;
    const N1 = Math.sqrt(FPx * FPx + FP_y * FP_y);

    return [N1, N2];
  }

  function step(dt) {
    // Algebraic loop handling: Fixed-point / zero-friction linearization
    // 1. Estimate normal forces assuming zero friction
    const [alpha1_0, alpha2_0] = solveAccelerations(theta1, theta2, omega1, omega2, 0, 0);
    const [N1, N2] = computeNormalForces(theta1, theta2, omega1, omega2, alpha1_0, alpha2_0);

    // 2. Compute Coulomb friction torques using estimated normal forces
    const tf1 = -mu * N1 * Math.sign(omega1);
    const tf2 = -mu * N2 * Math.sign(omega2 - omega1);

    // 3. Recompute accelerations with friction torques applied
    const [alpha1, alpha2] = solveAccelerations(theta1, theta2, omega1, omega2, tf1, tf2);

    // Semi-implicit Euler integration (symplectic, stable for small dt, exposes instability at large dt)
    const om1_old = omega1;
    const om2_old = omega2;

    omega1 += alpha1 * dt;
    omega2 += alpha2 * dt;
    theta1 += omega1 * dt;
    theta2 += omega2 * dt;

    // Accumulate dissipated friction work
    dissipated += mu * N1 * Math.abs(om1_old) * dt + mu * N2 * Math.abs(om2_old - om1_old) * dt;
    t += dt;
  }

  function getInfo() {
    const d = 0.5 * C * cosDiff(theta1, theta2);
    const KE = 0.5 * A * omega1 * omega1 + 0.5 * B * omega2 * omega2 + d * omega1 * omega2;
    const PE = -g * ((m1 / 2 + m2) * L1 * Math.cos(theta1) + m2 * (L2 / 2) * Math.cos(theta2));
    return { t, theta1, theta2, omega1, omega2, KE, PE, dissipated };
  }

  function reset() {
    t = 0;
    theta1 = theta1_0;
    theta2 = theta2_0;
    omega1 = 0;
    omega2 = 0;
    dissipated = 0;
  }

  return { step, getInfo, reset };
}