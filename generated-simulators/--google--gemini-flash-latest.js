// model: ~google/gemini-flash-latest
function createSimulator(params) {
  const { m1, m2, L1, L2, mu, g, theta1_0, theta2_0 } = params;

  let t = 0;
  let theta1 = theta1_0;
  let theta2 = theta2_0;
  let omega1 = 0;
  let omega2 = 0;
  let dissipated = 0;

  // Uniform rod properties
  const I1 = (m1 * L1 * L1) / 3;
  const I2 = (m2 * L2 * L2) / 3;
  const r1 = L1 / 2; // COM distance
  const r2 = L2 / 2;

  /**
   * PHYSICS DERIVATION:
   * Using Lagrangian mechanics for the base EOM:
   * M(q)q'' + C(q, q') + G(q) = Tau_friction
   * 
   * Mass Matrix M:
   * M11 = I1 + m2*L1^2
   * M12 = m2*r2*L1*cos(theta1 - theta2)
   * M21 = M12
   * M22 = I2
   * 
   * Normal Forces (N1 at pivot, N2 at hinge):
   * These are solved by looking at the D'Alembert forces.
   * N2 (Hinge): Force exerted by rod 2 on rod 1 at the joint.
   * N1 (Pivot): Total reaction force at the top support.
   * 
   * To handle the algebraic loop (Friction depends on N, N depends on accelerations, 
   * accelerations depend on Friction), we use "Zero-Friction Linearization":
   * 1. Calculate accelerations (a1, a2) assuming mu = 0.
   * 2. Calculate N1, N2 based on those accelerations.
   * 3. Apply friction torques using those N values.
   */

  function getDerivatives(q1, q2, w1, w2) {
    const s12 = Math.sin(q1 - q2);
    const c12 = Math.cos(q1 - q2);

    // Mass matrix elements
    const M11 = I1 + m2 * L1 * L1;
    const M12 = m2 * r2 * L1 * c12;
    const M21 = M12;
    const M22 = I2;

    // Right hand side (Gravity + Coriolis)
    const rhs1 = -m1 * g * r1 * Math.sin(q1) - m2 * g * L1 * Math.sin(q1) - m2 * r2 * L1 * w2 * w2 * s12;
    const rhs2 = -m2 * g * r2 * Math.sin(q2) + m2 * r2 * L1 * w1 * w1 * s12;

    // Solve for accelerations (mu=0 case)
    const det = M11 * M22 - M12 * M21;
    const alpha1 = (rhs1 * M22 - rhs2 * M12) / det;
    const alpha2 = (M11 * rhs2 - M21 * rhs1) / det;

    // Calculate Normal Forces N1, N2
    // N2 is the constraint force at the hinge (L1). 
    // Components of acceleration of COM of rod 2:
    // ax2 = -L1*w1^2*sin(q1) + L1*alpha1*cos(q1) - r2*w2^2*sin(q2) + r2*alpha2*cos(q2)
    // ay2 =  L1*w1^2*cos(q1) + L1*alpha1*sin(q1) + r2*w2^2*cos(q2) + r2*alpha2*sin(q2) + g
    const n2x = m2 * (-L1 * w1 * w1 * Math.sin(q1) + L1 * alpha1 * Math.cos(q1) - r2 * w2 * w2 * Math.sin(q2) + r2 * alpha2 * Math.cos(q2));
    const n2y = m2 * (L1 * w1 * w1 * Math.cos(q1) + L1 * alpha1 * Math.sin(q1) + r2 * w2 * w2 * Math.cos(q2) + r2 * alpha2 * Math.sin(q2) + g);
    const N2 = Math.sqrt(n2x * n2x + n2y * n2y);

    // N1 is the constraint force at the pivot.
    // Total system COM acceleration approach:
    const n1x = n2x + m1 * (-r1 * w1 * w1 * Math.sin(q1) + r1 * alpha1 * Math.cos(q1));
    const n1y = n2y + m1 * (r1 * w1 * w1 * Math.cos(q1) + r1 * alpha1 * Math.sin(q1) + g);
    const N1 = Math.sqrt(n1x * n1x + n1y * n1y);

    // Friction Torques
    const tau_f1 = -mu * N1 * Math.sign(w1 || 0);
    const tau_f2 = -mu * N2 * Math.sign(w2 - w1 || 0);

    // Re-solve accelerations with friction
    const res1 = rhs1 + tau_f1 - tau_f2;
    const res2 = rhs2 + tau_f2;
    
    const a1 = (res1 * M22 - res2 * M12) / det;
    const a2 = (M11 * res2 - M21 * res1) / det;

    return { a1, a2, N1, N2 };
  }

  return {
    step(dt) {
      // Simple Runge-Kutta 4 (RK4) integration
      const k1 = getDerivatives(theta1, theta2, omega1, omega2);
      
      const k2_t1 = theta1 + 0.5 * dt * omega1;
      const k2_t2 = theta2 + 0.5 * dt * omega2;
      const k2_w1 = omega1 + 0.5 * dt * k1.a1;
      const k2_w2 = omega2 + 0.5 * dt * k1.a2;
      const k2 = getDerivatives(k2_t1, k2_t2, k2_w1, k2_w2);

      const k3_t1 = theta1 + 0.5 * dt * k2_w1;
      const k3_t2 = theta2 + 0.5 * dt * k2_w2;
      const k3_w1 = omega1 + 0.5 * dt * k2.a1;
      const k3_w2 = omega2 + 0.5 * dt * k2.a2;
      const k3 = getDerivatives(k3_t1, k3_t2, k3_w1, k3_w2);

      const k4_t1 = theta1 + dt * k3_w1;
      const k4_t2 = theta2 + dt * k3_w2;
      const k4_w1 = omega1 + dt * k3.a1;
      const k4_w2 = omega2 + dt * k3.a2;
      const k4 = getDerivatives(k4_t1, k4_t2, k4_w1, k4_w2);

      // Update state
      theta1 += (dt / 6) * (omega1 + 2 * k2_w1 + 2 * k3_w1 + k4_w1);
      theta2 += (dt / 6) * (omega2 + 2 * k2_w2 + 2 * k3_w2 + k4_w2);
      omega1 += (dt / 6) * (k1.a1 + 2 * k2.a1 + 2 * k3.a1 + k4.a1);
      omega2 += (dt / 6) * (k1.a2 + 2 * k2.a2 + 2 * k3.a2 + k4.a2);

      // Accumulate dissipation (using k1 values for simplicity)
      dissipated += (mu * k1.N1 * Math.abs(omega1) + mu * k1.N2 * Math.abs(omega2 - omega1)) * dt;
      t += dt;
    },

    getInfo() {
      // Kinetic Energy: 0.5 * m * v_com^2 + 0.5 * I_com * w^2
      // For rod 1: KE1 = 0.5 * I1 * w1^2 (since it rotates about pivot)
      // For rod 2: KE2 = 0.5 * m2 * (v_hinge^2 + r2^2*w2^2 + 2*L1*r2*w1*w2*cos(t1-t2)) + 0.5 * (I2 - m2*r2^2) * w2^2
      // Simplified:
      const KE1 = 0.5 * I1 * omega1 * omega1;
      const v2_sq = (L1 * omega1) ** 2 + (r2 * omega2) ** 2 + 2 * L1 * r2 * omega1 * omega2 * Math.cos(theta1 - theta2);
      const I2_com = I2 - m2 * r2 * r2;
      const KE2 = 0.5 * m2 * v2_sq + 0.5 * I2_com * omega2 * omega2;

      // Potential Energy (zero at pivot, down is positive theta, but PE = -mgh)
      const PE1 = -m1 * g * r1 * Math.cos(theta1);
      const PE2 = -m2 * g * (L1 * Math.cos(theta1) + r2 * Math.cos(theta2));

      return {
        t,
        theta1,
        theta2,
        omega1,
        omega2,
        KE: KE1 + KE2,
        PE: PE1 + PE2,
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