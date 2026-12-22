import * as THREE from "three";

/**
 * The parts that the animation moves. They have no geometry. figure.ts and
 * racquet.ts follow them, and a replay records them.
 */
export function athlete() {
  const part = () => new THREE.Object3D();
  const leg = () => ({ thigh: part(), shin: part(), shoe: part() });
  const arm = () => ({ upper: part(), lower: part() });
  return {
    body: part(),
    head: part(),
    hips: part(),
    /** Index 0 is on the -X side, the right hand of the athlete. */
    legs: [leg(), leg()],
    arms: [arm(), arm()],
    /** The free hand. +Z is the direction of the fingers, +Y comes out of the palm. */
    palm: part(),
    /** Its position is how far the fingers, the index finger and the thumb are closed, from 0 to 1. At 2 the thumb covers the fist. */
    fingers: part(),
    /** The middle of the grip. +Y runs to the head of the racquet. */
    racquet: part(),
  };
}

export type Model = ReturnType<typeof athlete>;
