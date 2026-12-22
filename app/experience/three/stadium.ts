import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as K from "./constants";
import { Builder, canvasTexture } from "./builder";
import { STATIC_SHADOW, glow, lit } from "./light";

export function plinth() {
  const b = new Builder();
  const base = (w: number, h: number, d: number, y: number, color: number, r: number) => {
    b.add(new RoundedBoxGeometry(w, h, d, 3, r), color, [0, y, -6.75]);
  };
  base(51.3, 1.8, 54.5, -0.96, 0x104538, 0.38);
  base(51.38, 0.1, 54.58, -1.56, 0xe7bd69, 0.045);
  base(51.4, 0.218, 54.6, -0.201, 0x337458, 0.1);
  base(51.33, 0.12, 54.53, -0.108, 0x193b31, 0.05);
  return b.build();
}

export function shadow() {
  const map = canvasTexture(1024, 1024, (c) => {
    for (const [blur, alpha] of [
      [60, 0.31],
      [18, 0.25],
      [5, 0.19],
    ]) {
      c.shadowColor = "rgba(34,49,22," + alpha + ")";
      c.shadowBlur = blur;
      c.shadowOffsetX = 1024;
      c.fillRect(-880, 144, 736, 736);
    }
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(71.5, 75.9),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  glow(m.material, 1);
  m.position.set(0, -1.88, -6.75);
  m.rotation.x = -Math.PI / 2;
  return m;
}

// Knotted cord, a doubled canvas band and a strap that pulls the centre down to 91 cm.
export function net() {
  const post = K.NET_POST_X;
  const group = new THREE.Group();
  const mesh = 0.045;
  const segs = 48;
  const strip = (from: (x: number) => number, to: (x: number) => number, z = 0, rows = 1) => {
    const geo = new THREE.PlaneGeometry(2 * post, 1, segs, rows);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = THREE.MathUtils.lerp(from(x), to(x), p.getY(i) + 0.5);
      p.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const cord = new THREE.Mesh(
    strip(() => 0.012, (x) => netHeightAt(x) - 0.03, 0, 4),
    lit(
      new THREE.MeshStandardMaterial({
        color: 0x15181a,
        roughness: 0.75,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
      {
        key: "net",
        surface: `
        vec2 cell=at.xy/${mesh}+.02*sin(at.yx*9.), wide=fwidth(cell);
        vec2 line_=abs(fract(cell-.5)-.5);
        float thick=.036;
        // Integrate the cord over the pixel, so a distant net turns into an even veil.
        vec2 hit=clamp((thick+wide*.5-line_)/max(wide,vec2(1e-4)),0.,1.)*min(vec2(1.),2.*thick/max(wide,vec2(2.*thick)));
        float knot=1.-smoothstep(.06,.1+wide.x,length(line_));
        float veil=max(1.-(1.-hit.x)*(1.-hit.y),knot*(1.-smoothstep(.2,.6,wide.x)));
        diffuseColor.a=veil;`,
      },
    ),
  );
  cord.renderOrder = 2;
  group.add(cord);

  const canvas = () =>
    lit(new THREE.MeshStandardMaterial({ color: 0xe9e8e0, roughness: 0.9, side: THREE.DoubleSide }), {
      key: "band",
      surface: `
        float stitch=smoothstep(.0016,.0006,abs(abs(at.z)-9.))*0.;
        float weave=sin(at.x*2600.)*sin(at.y*2600.)*(1.-smoothstep(.0003,.001,fwidth(at.x)));
        diffuseColor.rgb*=1.+weave*.07+stitch-.05*sin(at.x*7.)*sin(at.x*23.);`,
    });
  // The band folds over the cable, so give it two faces and a rounded top.
  const band = new THREE.BufferGeometry();
  const points: number[] = [],
    faces: number[] = [];
  const profile: [number, number][] = [
    [-0.066, 0.0052],
    [-0.012, 0.0068],
    [-0.003, 0.0052],
    [0.002, 0],
    [-0.003, -0.0052],
    [-0.012, -0.0068],
    [-0.066, -0.0052],
  ];
  for (let i = 0; i <= segs; i++) {
    const x = -post + (i / segs) * 2 * post;
    for (const [y, z] of profile) points.push(x, netHeightAt(x) + y, z + 0.0016 * Math.sin(x * 31 + y * 60));
    if (i)
      for (let j = 0; j < profile.length - 1; j++) {
        const k = i * profile.length + j,
          q = k - profile.length;
        faces.push(q, k, q + 1, k, k + 1, q + 1);
      }
  }
  band.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  band.setIndex(faces);
  band.computeVertexNormals();
  const tape = new THREE.Mesh(band, canvas());
  tape.layers.enable(STATIC_SHADOW);
  group.add(tape);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, K.NET_H + 0.004, 0.017, 1, 8, 1), canvas());
  strap.position.set(0, K.NET_H / 2, 0);
  strap.layers.enable(STATIC_SHADOW);
  group.add(strap);

  const b = new Builder();
  for (const s of [-1, 1]) {
    const x = s * post;
    b.finish("timber");
    b.cyl(0.048, 0.054, 1.095, 0x9a6a3a, x, 0.556, 0, undefined, 28);
    b.finish("paint");
    b.cyl(0.088, 0.104, 0.085, 0x133629, x, 0.044, 0);
    b.finish("steel");
    b.cyl(0.053, 0.055, 0.023, 0xc99c56, x, 1.092, 0, undefined, 28);
    b.sphere(0.046, 0xe0bc7d, x, 1.11, 0, [1, 0.52, 1]);
    b.box(0.042, 0.15, 0.068, 0x584738, x + s * 0.049, 0.81, 0);
    b.cyl(0.022, 0.022, 0.09, 0xbd9258, x + s * 0.061, 0.78, 0.061, [Math.PI / 2, 0, 0]);
    b.box(0.016, 0.019, 0.214, 0xe4dbc7, x, 0.991, 0);
  }
  group.add(b.build());
  return group;
}

export function netHeightAt(x: number) {
  const t = Math.min(1, Math.abs(x) / K.NET_POST_X);
  return K.NET_H + (K.NET_POST_H - K.NET_H) * t * t;
}
