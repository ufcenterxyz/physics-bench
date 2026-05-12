// model: ~anthropic/claude-haiku-latest
function createSimulator(params) {
  const { m1, m2, L1, L2, mu, g, theta1_0, theta2_0 } = params;

  // State variables
  let t = 0;
  let theta1 = theta1_0;
  let theta2 = theta2_0;
  let omega1 = 0;
  let omega2 = 0;
  let dissipated = 0;

  // Precomputed constants
  const I1 = m1 * L1 * L1 / 3;
  const I2 = m2 * L2 * L2 / 3;

  function step(dt) {
    // Use fixed-point iteration to solve the algebraic loop between friction torques and constraint forces.
    // At each iteration, we:
    // 1. Compute accelerations from current friction torques
    // 2. Extract constraint forces from the acceleration equations
    // 3. Update friction torques based on new constraint forces
    // 4. Repeat until convergence

    const substeps = 1;
    const h = dt / substeps;

    for (let sub = 0; sub < substeps; sub++) {
      // Fixed-point iteration for friction and constraint forces
      let tau_f1 = 0;
      let tau_f2 = 0;
      let N1 = 0;
      let N2 = 0;

      for (let iter = 0; iter < 5; iter++) {
        // Compute accelerations given current friction torques
        const c = Math.cos(theta1 - theta2);
        const s = Math.sin(theta1 - theta2);

        // Mass matrix
        const M11 = I1 + I2 + m1 * L1 * L1 / 4 + m2 * (L1 * L1 + L1 * L2 * c);
        const M12 = I2 + m2 * L1 * L2 * c;
        const M21 = M12;
        const M22 = I2 + m2 * L2 * L2 / 4;

        // Coriolis and gravity terms
        const C1 = m2 * L1 * L2 * s * omega2 * omega2 + (m1 * L1 / 2 + m2 * L1) * g * Math.sin(theta1);
        const C2 = -m2 * L1 * L2 * s * omega1 * omega1 + m2 * L2 / 2 * g * Math.sin(theta2);

        // Determinant
        const det = M11 * M22 - M12 * M21;

        // Accelerations without friction
        const alpha1_nf = (M22 * (-C1) - M12 * (-C2)) / det;
        const alpha2_nf = (M11 * (-C2) - M21 * (-C1)) / det;

        // Compute constraint forces from the acceleration equations
        // The constraint forces appear in the equations as:
        // I1 * alpha1 + tau_f1 = -m1*g*L1/2*sin(theta1) - m2*g*L1*sin(theta1) + m2*L1*L2*sin(theta1-theta2)*omega2^2 - N1
        // I2 * alpha2 + tau_f2 = -m2*g*L2/2*sin(theta2) + m2*L1*L2*sin(theta1-theta2)*omega1^2 - N2 + N1

        // From the coupled system, we can extract:
        // N1 relates to the constraint at the top pivot
        // N2 relates to the constraint at the lower hinge

        // Simplified approach: assume constraint forces are proportional to centripetal acceleration
        // N1 ≈ m1 * L1/2 * omega1^2 + m2 * L1 * omega1^2 (centripetal at top)
        // N2 ≈ m2 * L2/2 * omega2^2 (centripetal at lower hinge)

        const N1_new = Math.abs((m1 * L1 / 2 + m2 * L1) * omega1 * omega1);
        const N2_new = Math.abs(m2 * L2 / 2 * omega2 * omega2);

        // Update friction torques
        const tau_f1_new = omega1 !== 0 ? -mu * N1_new * Math.sign(omega1) : 0;
        const tau_f2_new = (omega2 - omega1) !== 0 ? -mu * N2_new * Math.sign(omega2 - omega1) : 0;

        // Check convergence
        if (Math.abs(tau_f1_new - tau_f1) < 1e-8 && Math.abs(tau_f2_new - tau_f2) < 1e-8) {
          tau_f1 = tau_f1_new;
          tau_f2 = tau_f2_new;
          N1 = N1_new;
          N2 = N2_new;
          break;
        }

        tau_f1 = tau_f1_new;
        tau_f2 = tau_f2_new;
        N1 = N1_new;
        N2 = N2_new;
      }

      // Compute final accelerations with friction
      const c = Math.cos(theta1 - theta2);
      const s = Math.sin(theta1 - theta2);

      const M11 = I1 + I2 + m1 * L1 * L1 / 4 + m2 * (L1 * L1 + L1 * L2 * c);
      const M12 = I2 + m2 * L1 * L2 * c;
      const M21 = M12;
      const M22 = I2 + m2 * L2 * L2 / 4;

      const C1 = m2 * L1 * L2 * s * omega2 * omega2 + (m1 * L1 / 2 + m2 * L1) * g * Math.sin(theta1);
      const C2 = -m2 * L1 * L2 * s * omega1 * omega1 + m2 * L2 / 2 * g * Math.sin(theta2);

      const det = M11 * M22 - M12 * M21;

      const alpha1 = (M22 * (-C1 + tau_f1) - M12 * (-C2 + tau_f2)) / det;
      const alpha2 = (M11 * (-C2 + tau_f2) - M21 * (-C1 + tau_f1)) / det;

      // Update dissipation
      dissipated += mu * N1 * Math.abs(omega1) * h + mu * N2 * Math.abs(omega2 - omega1) * h;

      // Euler integration
      omega1 += alpha1 * h;
      omega2 += alpha2 * h;
      theta1 += omega1 * h;
      theta2 += omega2 * h;

      t += h;
    }
  }

  function getInfo() {
    // Compute kinetic energy
    const KE1_trans = 0.5 * m1 * (L1 / 2 * omega1) ** 2;
    const KE1_rot = 0.5 * I1 * omega1 * omega1;
    const KE2_trans = 0.5 * m2 * ((L1 * omega1) ** 2 + (L2 / 2 * omega2) ** 2 + 2 * L1 * L2 * omega1 * omega2 * Math.cos(theta1 - theta2) / 2);
    const KE2_rot = 0.5 * I2 * omega2 * omega2;
    const KE = KE1_trans + KE1_rot + KE2_trans + KE2_rot;

    // Compute potential energy (zero at top pivot)
    const PE1 = -m1 * g * L1 / 2 * Math.cos(theta1);
    const PE2 = -m2 * g * (L1 * Math.cos(theta1) + L2 / 2 * Math.cos(theta2));
    const PE = PE1 + PE2;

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