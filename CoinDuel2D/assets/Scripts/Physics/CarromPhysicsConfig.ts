/**
 * Centralized tunable physics constants for CoinDuel's Carrom Pool / billiards
 * metal-medallion feel. Adjust any value here to fine-tune game feel.
 */
export const CARROM_PHYSICS = {
    /**
     * Mass / density multipliers by medallion color index:
     *   0 = Red (Heavy Medallion):  1.60x mass
     *   1 = Blue (Light Striker):   0.75x mass
     *   2 = Green (Standard):       1.00x mass
     *   3 = Purple/Gold (Weighted): 1.25x mass
     */
    massByColorIndex: [1.6, 0.75, 1.0, 1.25] as readonly number[],

    /** Metal-on-metal coin collision bounciness (crisp clinks). */
    coinRestitution: 0.88,
    /** Rail / cushion bounce bounciness (absorbs realistic energy). */
    wallRestitution: 0.68,
    /** Tangential friction on coin colliders so off-center hits induce spin. */
    coinSurfaceFriction: 0.18,

    /** Non-linear tabletop friction curve (Box2D linearDamping units & m/s). */
    highSpeedDamping: 1.45,
    lowSpeedThreshold: 4.5,
    lowSpeedMaxDamping: 5.8,
    /** Below this speed (m/s), snap cleanly to zero so coins never creep forever. */
    stopSnapSpeed: 0.12,

    /** Rotational dynamics & spin ("English"). */
    angularDamping: 2.2,
    /** Subtle lateral curve force proportional to angularVelocity * speed. */
    spinCurveStrength: 0.16,
    /** How strongly tangential rail scrape induces spin (rad/s per m/s). */
    wallScrapeSpinFactor: 0.42,
    /** How strongly incoming spin kicks tangential rebound speed off a rail. */
    wallSpinKickFactor: 0.24,
    /** Max angular speed (rad/s) to keep spin realistic and readable. */
    maxAngularVelocity: 18,

    /** High-precision collision detection & fixed physics stepping. */
    enableBulletCCD: true,
    fixedTimeStep: 1 / 120,
    velocityIterations: 10,
    positionIterations: 8,

    /** True radius-aware CircleCast deflection arrow length (px). */
    deflectionVectorLength: 92,

    /**
     * Progressive tabletop friction across rounds/ranks:
     * - Early rounds (Stage 1 / Rank 1): higher grip (`1.55x`) for forgiving control.
     * - Later rounds (Stage 10+ / High Ladder): slicker Carrom glide (`0.72x`).
     */
    earlyFloorFrictionMult: 1.55,
    lateFloorFrictionMult: 0.72,
    frictionRampRounds: 10,
} as const;

export function getFloorFrictionMultiplier(roundNumber: number): number {
    const r = Math.max(1, Number.isFinite(roundNumber) ? roundNumber : 1);
    const t = Math.min(1, (r - 1) / Math.max(1, CARROM_PHYSICS.frictionRampRounds - 1));
    return CARROM_PHYSICS.earlyFloorFrictionMult + (CARROM_PHYSICS.lateFloorFrictionMult - CARROM_PHYSICS.earlyFloorFrictionMult) * t;
}

export function getMassMultiplierForColor(colorIdx: number): number {
    const arr = CARROM_PHYSICS.massByColorIndex;
    const idx = ((Math.floor(colorIdx) % arr.length) + arr.length) % arr.length;
    return arr[idx] ?? 1.0;
}

/**
 * Velocity-dependent non-linear damping curve:
 * - At high speeds (>= lowSpeedThreshold): returns low sliding damping for crisp Carrom glide.
 * - Below lowSpeedThreshold: smoothly ramps up via smoothstep to lowSpeedMaxDamping for a clean stop.
 */
export function computeNonlinearDamping(speed: number, baseHighDamping: number = CARROM_PHYSICS.highSpeedDamping): number {
    const thresh = CARROM_PHYSICS.lowSpeedThreshold;
    if (speed >= thresh) return baseHighDamping;
    const t = Math.max(0, Math.min(1, 1 - speed / Math.max(0.01, thresh)));
    // Smoothstep (3t^2 - 2t^3) for natural rolling-to-static friction bite
    const s = t * t * (3 - 2 * t);
    return baseHighDamping + (CARROM_PHYSICS.lowSpeedMaxDamping - baseHighDamping) * s;
}
