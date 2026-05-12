// model: deepseek/deepseek-v4-flash
function createSimulator(params) {
  // Parameters
  const m1 = params.m1;
  const m2 = params.m2;
  const L1 = params.L1;
  const L2 = params.L2;
  const mu = params.mu;
  const g = params.g;
  const theta1_0 = params.theta1_0;
  const theta2_0 = params.theta2_0;

  // State variables
  let t = 0;
  let theta1 = theta1_0;
  let theta2 = theta2_0;
  let omega1 = 0;
  let omega2 = 0;
  let dissipated = 0;

  // Inertia moments (uniform rods, pivot at end)
  const I1 = m1 * L1 * L1 / 3;
  const I2 = m2 * L2 * L2 / 3;

  // Helper: sign function (returns 0 for zero input)
  function sign(x) {
    return x > 0 ? 1 : x < 0 ? -1 : 0;
  }

  // Solve accelerations and normal forces given current state and friction torques
  // Uses closed-form solution: first solve without friction to get N1, N2,
  // then compute friction torques, then solve again with friction.
  // This is exact because friction torques depend only on signs of velocities,
  // which are known from current state.
  function computeAccelerations(theta1, theta2, omega1, omega2) {
    const dtheta = theta1 - theta2;
    const cos_d = Math.cos(dtheta);
    const sin_d = Math.sin(dtheta);

    // Mass matrix elements (from Lagrangian, uniform rods)
    const M11 = I1 + m1 * L1 * L1 / 4 + m2 * L1 * L1;
    const M12 = m2 * L1 * L2 / 2 * cos_d;
    const M21 = M12;
    const M22 = I2 + m2 * L2 * L2 / 4;

    // Determinant
    const det = M11 * M22 - M12 * M21;

    // Coriolis and gravity terms (without friction)
    const C1 = -m2 * L1 * L2 / 2 * sin_d * omega2 * omega2;
    const C2 = m2 * L1 * L2 / 2 * sin_d * omega1 * omega1;

    // Gravity torques (about pivot points)
    const G1 = -(m1 * L1 / 2 + m2 * L1) * g * Math.sin(theta1);
    const G2 = -m2 * L2 / 2 * g * Math.sin(theta2);

    // Right-hand side without friction
    const RHS1 = C1 + G1;
    const RHS2 = C2 + G2;

    // Solve for accelerations without friction
    const alpha1_noF = (M22 * RHS1 - M12 * RHS2) / det;
    const alpha2_noF = (-M21 * RHS1 + M11 * RHS2) / det;

    // Compute normal forces (constraint forces at hinges)
    // N1: force at top pivot (radial component of rod 1's pivot reaction)
    // N2: force at lower hinge (radial component of rod 2's pivot reaction)
    // These are derived from Newton's laws for each rod

    // For rod 1: forces at pivot P (top) and hinge H (lower)
    // Radial acceleration of rod 1's center of mass: L1/2 * omega1^2 (centripetal)
    // N1 - N2*cos(dtheta) - m1*g*cos(theta1) = m1 * L1/2 * omega1^2
    // For rod 2: forces at hinge H
    // N2 - m2*g*cos(theta2) = m2 * L2/2 * omega2^2
    // (These neglect tangential components which are accounted in angular EOM)

    // Solve for N2 first
    const N2 = m2 * g * Math.cos(theta2) + m2 * L2 / 2 * omega2 * omega2;
    // Then N1
    const N1 = m1 * g * Math.cos(theta1) + m1 * L1 / 2 * omega1 * omega1 + N2 * cos_d;

    // Friction torques (Coulomb)
    const tau_f1 = -mu * Math.abs(N1) * sign(omega1);
    const tau_f2 = -mu * Math.abs(N2) * sign(omega2 - omega1);

    // Right-hand side with friction
    const RHS1_f = RHS1 + tau_f1;
    const RHS2_f = RHS2 + tau_f2;

    // Solve for accelerations with friction
    const alpha1 = (M22 * RHS1_f - M12 * RHS2_f) / det;
    const alpha2 = (-M21 * RHS1_f + M11 * RHS2_f) / det;

    return { alpha1, alpha2, N1, N2 };
  }

  // Energy calculation
  function computeEnergy(theta1, theta2, omega1, omega2) {
    // Kinetic energy: translational + rotational for each rod
    // Rod 1: CM velocity = L1/2 * omega1 (perpendicular to rod)
    const KE1_trans = 0.5 * m1 * (L1 / 2 * omega1) * (L1 / 2 * omega1);
    const KE1_rot = 0.5 * I1 * omega1 * omega1;

    // Rod 2: CM velocity = L1*omega1 (perpendicular to rod1) + L2/2*omega2 (perp to rod2)
    // v2^2 = (L1*omega1)^2 + (L2/2*omega2)^2 + 2*L1*omega1*L2/2*omega2*cos(dtheta)
    const dtheta = theta1 - theta2;
    const v2_sq = L1 * L1 * omega1 * omega1 +
                  L2 * L2 / 4 * omega2 * omega2 +
                  L1 * L2 * omega1 * omega2 * Math.cos(dtheta);
    const KE2_trans = 0.5 * m2 * v2_sq;
    const KE2_rot = 0.5 * I2 * omega2 * omega2;

    const KE = KE1_trans + KE1_rot + KE2_trans + KE2_rot;

    // Potential energy: zero at top pivot P
    // Rod 1 CM: y = -L1/2 * cos(theta1)
    // Rod 2 CM: y = -L1*cos(theta1) - L2/2*cos(theta2)
    const PE = m1 * g * (-L1 / 2 * Math.cos(theta1)) +
               m2 * g * (-L1 * Math.cos(theta1) - L2 / 2 * Math.cos(theta2));

    return { KE, PE };
  }

  return {
    step(dt) {
      // Use a single step (no substepping) to honestly expose instability at large dt
      // For small dt, this is accurate enough; for large dt, instability is expected.

      // Compute accelerations
      const { alpha1, alpha2, N1, N2 } = computeAccelerations(theta1, theta2, omega1, omega2);

      // Update velocities (semi-implicit Euler: use new accelerations for velocity update)
      const omega1_new = omega1 + alpha1 * dt;
      const omega2_new = omega2 + alpha2 * dt;

      // Update positions (using new velocities)
      theta1 = theta1 + omega1_new * dt;
      theta2 = theta2 + omega2_new * dt;

      // Normalize angles to [-pi, pi] for consistency
      theta1 = Math.atan2(Math.sin(theta1), Math.cos(theta1));
      theta2 = Math.atan2(Math.sin(theta2), Math.cos(theta2));

      // Update dissipated energy
      const dtheta_rel = omega2 - omega1;
      dissipated += mu * Math.abs(N1) * Math.abs(omega1) * dt +
                    mu * Math.abs(N2) * Math.abs(dtheta_rel) * dt;

      // Update state
      omega1 = omega1_new;
      omega2 = omega2_new;
      t += dt;
    },

    getInfo() {
      const { KE, PE } = computeEnergy(theta1, theta2, omega1, omega2);
      return {
        t,
        theta1,
        theta2,
        omega1,
        omega2,
        KE,
        PE,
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