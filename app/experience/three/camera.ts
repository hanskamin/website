import * as THREE from "three";

const { lerp, smoothstep } = THREE.MathUtils;
export const homeAngle = 0.31;
export const homeTilt = 0.68;
export const intro = {
  position: new THREE.Vector3(4.31, 1.89, 16.48),
  target: new THREE.Vector3(-0.27, 0.999, 12.22),
  tan: 0.305,
};

export class CameraPose {
  target = new THREE.Vector3();
  orbit = new THREE.Spherical();
  tan = 0.3;
  ox = 0;
  oy = 0;
  play = 0;

  home(width: number, height: number, angle: number, tilt: number, drift = 0) {
    const aspect = width / height;
    const mobile = (width < 760 && height > 480) || (aspect <= 0.9 && height > 540);
    const turn = smoothstep(1 - Math.cos(angle - homeAngle), 0, 0.14);
    const extra = Math.max(0, Math.sin(tilt) - Math.sin(homeTilt)) * 55;
    const span = mobile
      ? Math.max((76 + 7 * turn) / aspect, (55 + extra + 4 * turn) / 0.356)
      : Math.max((70 + 7 * turn) / (aspect * 0.63), 64.5 + extra + 5 * turn);
    this.target.set(0, 2.5, -5.6);
    this.orbit.set(128, Math.PI / 2 - tilt, angle + drift);
    this.tan = span / (2 * this.orbit.radius);
    this.ox = mobile ? -0.03 * (1 - turn) : -0.15;
    this.oy = mobile ? 0.085 : 0.035;
    this.play = 0;
  }

  copy(other: CameraPose) {
    this.target.copy(other.target);
    this.orbit.copy(other.orbit);
    this.tan = other.tan;
    this.ox = other.ox;
    this.oy = other.oy;
    this.play = other.play;
  }

  fly(from: CameraPose, to: CameraPose, progress: number) {
    const t = smoothstep(progress, 0, 1);
    const a = from.orbit;
    const b = to.orbit;
    const turn = b.theta - a.theta;
    const lift = Math.max(0, (a.phi + b.phi) / 2 - 0.78) * Math.abs(from.play - to.play);
    this.orbit.set(
      a.radius * (b.radius / a.radius) ** t,
      lerp(a.phi, b.phi, t) - 4 * t * (1 - t) * lift,
      a.theta + Math.atan2(Math.sin(turn), Math.cos(turn)) * t,
    );
    this.play = lerp(from.play, to.play, t);
    const aim = to.play > from.play ? 1 - (1 - t) ** 2 : t * t;
    this.target.lerpVectors(from.target, to.target, aim);
    this.tan = lerp(from.tan, to.tan, t);
    this.ox = lerp(from.ox, to.ox, t);
    this.oy = lerp(from.oy, to.oy, t);
  }

  apply(camera: THREE.PerspectiveCamera, width: number, height: number) {
    camera.position.setFromSpherical(this.orbit).add(this.target);
    camera.lookAt(this.target);
    camera.fov = THREE.MathUtils.radToDeg(Math.atan(this.tan) * 2);
    camera.aspect = width / height;
    if (this.ox || this.oy) {
      camera.setViewOffset(width, height, this.ox * width, this.oy * height, width, height);
    } else if (camera.view) {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  }
}
