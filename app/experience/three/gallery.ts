import * as THREE from "three";
import { fetchGzip } from "../waves";
import { STATIC_SHADOW, lit } from "./light";
import { randomSource } from "./turf";

const FIGURES = 24;

/** 24 figures, then the same figures again with fewer triangles for the upper rows. */
export function readGallery(buffer: ArrayBuffer) {
  const data = new DataView(buffer);
  let offset = 0;
  return Array.from({ length: FIGURES * 2 }, () => {
    const count = data.getUint32(offset, true);
    const indices = data.getUint32(offset + 4, true);
    offset += 8;
    const pos = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const joint = new Uint8Array(count);
    for (let i = 0; i < count; i++, offset += 10) {
      for (let j = 0; j < 3; j++) {
        pos[i * 3 + j] = data.getInt16(offset + 2 * j, true) * 0.0001;
        color[i * 3 + j] = (data.getUint8(offset + 6 + j) / 255) ** 2.2;
      }
      joint[i] = data.getUint8(offset + 9);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
    geo.setAttribute("joint", new THREE.BufferAttribute(joint, 1));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, offset, indices), 1));
    offset += indices * 2;
    return geo;
  });
}

export function gallery(group: THREE.Group, invalidate: () => void) {
  const rnd = randomSource(118);
  const uniforms = {
    sight: { value: new THREE.Vector3() },
    time: { value: 0 },
    point: { value: -10 },
    celebration: { value: 0 },
  };
  const material = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), {
    key: "gallery",
    range: "far",
    uniforms,
    vertexHead: `
      attribute float joint;
      attribute vec4 dye;
      attribute vec2 pose;
      uniform vec3 sight;
      uniform float time,point,celebration;
      mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}`,
    vertex: `
      {
        vec3 p=position;
        float seed=pose.x;
        bool staff=pose.y>.5;
        vec3 line=normalize(sight-instanceMatrix[3].xyz);
        float yaw=dot(line,instanceMatrix[0].xyz);
        float delay=time-point-.1-.42*seed;
        float clap=staff?0.:smoothstep(0.,.29,delay)*(1.-smoothstep(1.2,2.1,delay));
        float idle=sin(time*(1.35+seed)+seed*62.);
        if(joint==1. || joint==5.){
          float pivot=staff?(instanceMatrix[3].y>1.? .04:.11): .065;
          p.z-=pivot;
          p.xz=turn(clamp(yaw,-.9,.9)+idle*.042)*(p.xz);
          p.z+=pivot;
        }
        if(joint==2. || joint==3.) {
          float s=joint==2.?-1.:1.;
          vec3 elbow=vec3(.172*s,.745,.158);
          p-=elbow;
          p.yz=turn(clap*1.04)*p.yz;
          p.xz=turn(s*clap*(.32*cos(delay*(22.+seed*9.))+.26))*p.xz;
          p+=elbow;
        }
        float lean=staff?0.:.026*idle+.09*clap;
        if(p.y>.48) {
          p.y-=.48;
          p.yz=turn(lean)*p.yz;
          p.y+=.48;
        }
        if(!staff && seed>.29) p.y+=celebration*clap*.34*smoothstep(.1,.51,p.y);
        vColor=color*dye.a;
        if(joint==4. || ((joint==2. || joint==3.) && color.b>color.r)) vColor*=dye.rgb;
        if(joint==5. && seed<.32) vColor*=.09+dye.rgb*.46;
        transformed=p;
      }`,
  });
  const shirts = [
    0x314157, 0xf4ecda, 0x8499aa, 0x606477, 0xe7ebe9, 0x38353c, 0xc5a88e, 0x344256, 0x818986, 0xf4ede6,
    0x2d3040, 0x935362, 0x7591bb, 0xd8c3bd, 0xbfccd6, 0x70788c, 0x493f53, 0x947f6e, 0xebe9e3, 0x426074,
    0x9d9db2,
  ];
  const models = Array.from({ length: FIGURES * 2 }, () => ({
    matrices: [] as THREE.Matrix4[],
    dyes: [] as number[],
    poses: [] as number[],
  }));
  let disposed = false;
  return {
    seat(matrix: THREE.Matrix4, index = Math.floor(rnd() * 20)) {
      const staff = index >= 20;
      const far = !staff && matrix.elements[13] > 2.4;
      const { matrices, dyes, poses } = models[index + (far ? FIGURES : 0)];
      if (!staff)
        matrix
          .multiply(new THREE.Matrix4().makeRotationY((rnd() - 0.5) * 0.45))
          .scale(new THREE.Vector3(0.92 + rnd() * 0.13, 0.9 + rnd() * 0.2, 1));
      matrices.push(matrix);
      const color = new THREE.Color(shirts[Math.floor(rnd() * shirts.length)]);
      dyes.push(color.r, color.g, color.b, staff ? 1 : 0.72 + rnd() * 0.42);
      poses.push(rnd(), staff ? 1 : 0);
    },
    async fill() {
      const buffer = await fetchGzip("/static/sets/gallery.mesh.gz");
      if (disposed) return;
      readGallery(buffer).forEach((geo, i) => {
        const { matrices, dyes, poses } = models[i];
        if (!matrices.length) return geo.dispose();
        geo.setAttribute("dye", new THREE.InstancedBufferAttribute(new Float32Array(dyes), 4));
        geo.setAttribute("pose", new THREE.InstancedBufferAttribute(new Float32Array(poses), 2));
        const people = new THREE.InstancedMesh(geo, material, matrices.length);
        matrices.forEach((m, j) => people.setMatrixAt(j, m));
        geo.computeVertexNormals();
        people.layers.enable(STATIC_SHADOW);
        // The crowd hides most of the seats and steps, so it goes first.
        people.renderOrder = -2;
        group.add(people);
      });
      invalidate();
    },
    update(time: number, ball: THREE.Vector3, dt: number) {
      uniforms.sight.value.lerp(ball, 1 - Math.exp(-dt * 6));
      uniforms.time.value = time;
    },
    cheer(match: boolean) {
      uniforms.point.value = uniforms.time.value;
      uniforms.celebration.value = match ? 1 : 0;
    },
    dispose() {
      disposed = true;
      material.dispose();
    },
  };
}
