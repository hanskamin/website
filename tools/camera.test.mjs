import { expect, test } from "bun:test";
import { PerspectiveCamera, Vector3 } from "three";
import { CameraPose, homeAngle, homeTilt, intro } from "../app/experience/three/camera.ts";

function baseline() {
  const pose = new CameraPose();
  pose.play = 1;
  pose.target.copy(intro.target);
  pose.orbit.setFromVector3(intro.position.clone().sub(pose.target));
  pose.tan = intro.tan;
  return pose;
}

test("both camera directions follow the same path above the grandstands after a drag", () => {
  const home = new CameraPose();
  const play = baseline();
  const down = new CameraPose();
  const up = new CameraPose();
  const camera = new PerspectiveCamera();
  const point = new Vector3();
  let lowest = Infinity;
  let error = 0;
  for (const tilt of [0.26, homeTilt, 1.32]) {
    for (let step = 0; step < 36; step++) {
      home.home(1440, 900, homeAngle + step * Math.PI / 18, tilt);
      for (let i = 0; i <= 100; i++) {
        down.fly(home, play, i / 100);
        up.fly(play, home, 1 - i / 100);
        down.apply(camera, 1440, 900);
        point.copy(camera.position);
        up.apply(camera, 1440, 900);
        error = Math.max(error, point.distanceTo(camera.position));
        if (Math.abs(point.x) > 16.4 && point.z < 17 && point.z > -14.55)
          lowest = Math.min(lowest, point.y);
      }
    }
  }
  expect(lowest).toBeGreaterThan(12.5);
  expect(error).toBeLessThan(1e-10);
});

test("reversing a flight preserves the current camera and its framing", () => {
  const home = new CameraPose();
  const play = baseline();
  const halfway = new CameraPose();
  const back = new CameraPose();
  const camera = new PerspectiveCamera();
  home.home(1440, 900, homeAngle, homeTilt);
  halfway.fly(home, play, 0.72);
  halfway.apply(camera, 1440, 900);
  const position = camera.position.clone();
  const projection = camera.projectionMatrix.clone();
  back.fly(halfway, home, 0);
  back.apply(camera, 1440, 900);
  expect(camera.position.distanceTo(position)).toBeLessThan(1e-10);
  expect(camera.projectionMatrix.equals(projection)).toBe(true);
  expect(back.play).toBe(halfway.play);
});
