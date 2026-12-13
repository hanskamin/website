import * as THREE from "three";
import type { ViewId } from "./constants";
import { canvasTexture } from "./builder";

export type MusicState = {
  playing: boolean;
  index: number;
  title: string;
  year: number;
  videoId: string;
  total: number;
};
export type MonitorInfo = { year: string; role: string; co: string };
export type Pick = "monitor" | "photo" | "stage";
type Room = Exclude<ViewId, "play" | "home">;

// Reproduce the cameras in tools/sets.py. Only the lighting is baked.
// The geometry writes depth so instruments occlude the LED wall and moving
// photo prints can actually lift off the signed pages.
export const sets = {
  software: { height: 2.33, az: 0.28, el: 0.334, span: 12.1, depth: 5.65, width: 9.6, base: -0.53 },
  music: { height: 2.94, az: -0.145, el: 0.19, span: 13.46, depth: 6, width: 10.8, base: -0.68 },
  volunteering: { height: 0.72, az: -0.143, el: 1.075, span: 12.75, depth: 8.33, width: 10.94, base: -0.15 },
};
const pi = Math.PI;
const screen = (width: number, height: number, map: THREE.Texture) => {
  const mat = new THREE.MeshBasicMaterial({ map });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
};
function shade(width: number, depth: number, opacity: number) {
  const tex = canvasTexture(512, 512, (c) => {
    for (const [blur, strength] of [
      [38, 0.27],
      [14, 0.41],
      [6, 0.17],
    ]) {
      c.shadowOffsetX = 1000;
      c.shadowBlur = blur;
      c.shadowColor = "rgba(29,23,15," + strength + ")";
      c.fillRect(-930, 70, 372, 372);
    }
  });
  const m = screen(width * 1.38, depth * 1.38, tex);
  m.material.transparent = true;
  m.material.depthWrite = false;
  m.material.opacity = opacity;
  m.rotation.x = -pi / 2;
  return m;
}
async function loadGeometry(id: Room) {
  const res = await fetch("/static/sets/" + id + ".mesh.gz");
  if (!res.ok) throw new Error(res.statusText);
  let buffer = await res.arrayBuffer();
  if (new Uint8Array(buffer)[0] === 31) {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
    buffer = await new Response(stream).arrayBuffer();
  }
  const n = new Uint32Array(buffer, 0, 1)[0];
  const pos = new Int16Array(buffer, 4, 3 * n);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(
      Float32Array.from(pos, (v) => v / 4000),
      3,
    ),
  );
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer, 4 + Math.ceil(n * 1.5) * 4), 1));
  return geo;
}

function buildSet(id: Room) {
  const group = new THREE.Group();
  const { height, az, el, span, width, depth, base } = sets[id];
  const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(span / 96)), 1, 0.3, 100);
  camera.position.set(
    48 * Math.sin(az) * Math.cos(el),
    height + 48 * Math.sin(el),
    48 * Math.cos(az) * Math.cos(el),
  );
  camera.lookAt(0, height, 0);
  camera.updateMatrixWorld();
  const shadow = shade(width, depth, 0.96);
  shadow.position.y = base;
  group.add(shadow);
  let lit = false,
    assembled = false;
  const plate = new THREE.TextureLoader().load("/static/sets/" + id + ".webp", () => {
    lit = true;
    group.visible = assembled;
  });
  plate.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      plate: { value: plate },
      projector: {
        value: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      },
    },
    vertexShader: `
    uniform mat4 projector;
    varying vec4 projected;
    void main(){
      projected=projector*vec4(position,1.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `
    uniform sampler2D plate;
    varying vec4 projected;
    void main(){
      vec2 p=projected.xy/projected.w*.5+.5;
      vec4 colour=texture2D(plate,p);
      if(colour.a<.14) discard;
      gl_FragColor=vec4(colour.rgb,1.);
      #include <colorspace_fragment>
    }`,
  });
  let disposed = false;
  group.visible = false;
  loadGeometry(id)
    .then((geo) => {
      if (disposed) {
        geo.dispose();
        return;
      }
      group.add(new THREE.Mesh(geo, mat));
      assembled = true;
      group.visible = lit;
    })
    .catch(() => {
      // Still provide the interactive surfaces on browsers without gzip streams.
      if (disposed) return;
      const fallback = screen(span * 1.14, span * 1.14, plate);
      fallback.material.transparent = true;
      fallback.material.alphaTest = 0.08;
      fallback.position
        .copy(camera.position)
        .sub(new THREE.Vector3(0, height, 0))
        .multiplyScalar(-0.14)
        .add(new THREE.Vector3(0, height, 0));
      fallback.quaternion.copy(camera.quaternion);
      group.add(fallback);
      assembled = true;
      group.visible = lit;
    });
  return {
    group,
    dispose() {
      disposed = true;
      mat.dispose();
      plate.dispose();
    },
  };
}

function terminal(group: THREE.Group, roles: MonitorInfo[], pickables: THREE.Object3D[]) {
  const map = canvasTexture(1080, 800, () => {});
  const c = map.image.getContext("2d") as CanvasRenderingContext2D;
  const crt = screen(4.085, 3.03, map);
  crt.position.set(0, 3.49, 1.52);
  group.add(crt);
  let selected = 0,
    hover = -1;
  roles.forEach((_, i) => {
    const hit = new THREE.Mesh(
      new THREE.PlaneGeometry(3.91, 0.394),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hit.position.set(0, 3.49 + ((400 - 213 - i * 105) * 3.03) / 800, 1.548);
    hit.userData = { kind: "monitor", index: i };
    group.add(hit);
    pickables.push(hit);
  });
  const draw = () => {
    const glow = c.createRadialGradient(540, 400, 190, 540, 400, 655);
    glow.addColorStop(0, "#16362e");
    glow.addColorStop(1, "#040f10");
    c.fillStyle = glow;
    c.fillRect(0, 0, 1080, 800);
    const green = "#9dffbb";
    c.fillStyle = green;
    c.shadowColor = "#5dffab";
    c.shadowBlur = 6;
    c.font = "bold 48px monospace";
    c.fillText("HK:~/career", 59, 95);
    c.font = "bold 33px monospace";
    c.fillText("SELECT A ROLE", 751, 91);
    c.fillRect(54, 137, 972, 3);
    roles.forEach((role, i) => {
      const y = 213 + i * 105;
      c.fillStyle = i === selected ? green : i === hover ? "#427865" : "transparent";
      c.fillRect(48, y - 43, 985, 88);
      c.fillStyle = selected === i ? "#0c271e" : green;
      c.font = "bold 49px monospace";
      c.fillText(role.co, 91, y + 15);
      c.fillText(role.year, 790, y + 15, 214);
    });
    c.fillStyle = green;
    c.font = "bold 42px monospace";
    c.fillText("> " + roles[selected].role, 67, 741, 930);
    c.shadowBlur = 0;
    const gloss = c.createLinearGradient(290, 0, 460, 560);
    gloss.addColorStop(0, "#d2fff226");
    gloss.addColorStop(0.5, "#abcdef00");
    c.fillStyle = gloss;
    c.fillRect(0, 0, 1080, 800);
    c.fillStyle = "#011f2630";
    for (let y = 0; y < 800; y += 6) c.fillRect(0, y, 1080, 2);
    map.needsUpdate = true;
  };
  draw();
  const power = new THREE.Mesh(
    new THREE.SphereGeometry(0.041, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xc1ff79 }),
  );
  power.position.set(0.13, 0.54, 1.51);
  group.add(power);
  return {
    select(i: number) {
      selected = i;
      draw();
    },
    hover(i: number) {
      if (i !== hover) {
        hover = i;
        draw();
      }
    },
    update(t: number) {
      power.visible = Math.sin(t * 13) * Math.sin(t * 5) < 0.61;
    },
  };
}

function album(group: THREE.Group, photos: string[], pickables: THREE.Object3D[]) {
  let hover = -1,
    selected = 0;
  const frames = photos.map((url, i) => {
    const holder = new THREE.Group();
    group.add(holder);
    const side = i % 2 ? 1 : -1;
    holder.position.set(side * 2.68, 0.79, i < 2 ? -1.37 : 1.42);
    const print = new THREE.Group();
    holder.add(print);
    print.rotation.x = -pi / 2;
    const paper = new THREE.Mesh(
      new THREE.BoxGeometry(3.85, 2.55, 0.036),
      new THREE.MeshBasicMaterial({ color: 0xfffdf3 }),
    );
    print.add(paper);
    const shadow = shade(3.96, 2.61, 1);
    shadow.position.set(0.043, 0.001, 0.055);
    holder.add(shadow);
    const photo = new THREE.TextureLoader().load(url, (tex) => {
      const aspect = tex.image.width / tex.image.height;
      const frame = 3.64 / 2.28;
      tex.repeat.set(Math.min(1, frame / aspect), Math.min(1, aspect / frame));
      tex.offset.set((1 - tex.repeat.x) / 2, (1 - tex.repeat.y) / 2);
    });
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.anisotropy = 8;
    const image = screen(3.64, 2.28, photo);
    image.position.set(0, 0.037, 0.02);
    print.add(image);
    paper.userData = { kind: "photo", index: i };
    pickables.push(paper);
    return { print, paper, image, shadow, lift: 0 };
  });
  return {
    select(i: number) {
      selected = i;
    },
    hover(i: number) {
      hover = i;
    },
    update(dt: number) {
      frames.forEach(({ image, paper, print, shadow }, i) => {
        const f = frames[i];
        const target = i === selected ? 1 : i === hover ? 0.55 : 0;
        f.lift = THREE.MathUtils.damp(f.lift, target, 8, dt);
        print.position.y = 0.03 + f.lift * 0.55;
        print.scale.setScalar(1 + f.lift * 0.146);
        print.rotation.z = [-0.039, 0.034, 0.026, -0.043][i] * (1 + f.lift * 0.36);
        print.rotation.x = -pi / 2 + 0.22 * f.lift;
        shadow.position.x = 0.05 + f.lift * 0.22;
        shadow.position.z = 0.042 + f.lift * 0.22;
        shadow.material.opacity = 0.97 - f.lift * 0.42;
        paper.material.color.setHex(i === selected ? 0xfffefa : 0xf6e8d0);
        image.material.color.setScalar(0.69 + 0.31 * f.lift);
      });
    },
  };
}

function stage(group: THREE.Group, pickables: THREE.Object3D[]) {
  let track: MusicState | undefined,
    art: HTMLImageElement | undefined,
    energy = 0;
  const wall = canvasTexture(1280, 720, () => {});
  const panel = screen(6.27, 3.58, wall);
  panel.position.set(0, 3.18, -1.451);
  panel.userData = { kind: "stage", index: 0 };
  group.add(panel);
  pickables.push(panel);
  const draw = () => {
    const c = wall.image.getContext("2d") as CanvasRenderingContext2D;
    c.fillStyle = "#150b22";
    c.fillRect(0, 0, 1280, 720);
    if (art) {
      const w = Math.max(1280, (720 * art.width) / art.height),
        h = (w * art.height) / art.width;
      c.drawImage(art, (1280 - w) / 2, (720 - h) * 0.32, w, h);
    }
    const g = c.createLinearGradient(0, 0, 0, 720);
    g.addColorStop(0, "#0e041655");
    g.addColorStop(0.33, "#11142316");
    g.addColorStop(1, "#140e23db");
    c.fillStyle = g;
    c.fillRect(0, 0, 1280, 720);
    c.fillStyle = "#fff7dd";
    c.textAlign = "center";
    c.font = "bold 94px Arial, sans-serif";
    c.fillText(track?.title ?? "", 640, 446, 1150);
    c.fillStyle = "#13052448";
    for (let y = 0; y < 720; y += 5) c.fillRect(0, y, 1280, 1);
    wall.needsUpdate = true;
  };
  const pool = canvasTexture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#ffffffff");
    g.addColorStop(0.11, "#ffffffa0");
    g.addColorStop(0.34, "#ffffff41");
    g.addColorStop(1, "#ffffff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const spots = Array.from({ length: 8 }, (_, i) => {
    const x = (i - 3.5) * 1.21;
    const color = i % 2 ? 0xffb459 : 0xd3a2ff;
    const light = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: pool,
        transparent: true,
        color,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    light.position.set(x, 5.45, 0.59);
    const shape = new THREE.CylinderGeometry(0.085, 0.92, 5.22, 16, 1, true);
    shape.translate(0, -2.61, 0);
    const cone = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    cone.position.copy(light.position);
    group.add(cone, light);
    return { cone, light };
  });
  const bars = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.038, 1, 0.016),
    new THREE.MeshBasicMaterial({ color: 0xffbb54 }),
    64,
  );
  bars.frustumCulled = false;
  group.add(bars);
  const m = new THREE.Matrix4();
  return {
    set(state: MusicState) {
      if (state.index !== track?.index) {
        const img = new Image();
        img.onload = () => {
          if (track?.index === state.index) {
            art = img;
            draw();
          }
        };
        img.src =
          "/_next/image?url=%2Fstatic%2Fimages%2Fconcert" +
          [2, 0, 4, 3, 1][state.index % 5] +
          ".jpeg&w=1200&q=75";
      }
      track = state;
      draw();
    },
    update(dt: number, t: number) {
      energy = THREE.MathUtils.damp(energy, track?.playing ? 1 : 0.22, 4, dt);
      spots.forEach(({ cone, light }, i) => {
        const beat = 0.64 + 0.36 * Math.sin(i * 1.7 + t * (1 + energy * 3));
        cone.rotation.z = Math.sin(i * 3.2 + 0.4 * t) * 0.32;
        cone.material.opacity = energy * (0.058 + 0.092 * beat);
        light.scale.setScalar(1.68 + beat * energy);
        light.material.opacity = 0.58 + beat * 0.42;
      });
      for (let i = 0; i < 64; i++) {
        const h = 0.036 + 0.28 * energy * Math.abs(Math.sin(i * 0.78 + t * 4) * Math.cos(t * 6 - i * 0.3));
        bars.setMatrixAt(i, m.makeScale(1, h, 1).setPosition((i - 31.5) * 0.075, h / 2 + 0.08, 2.89));
      }
      bars.instanceMatrix.needsUpdate = true;
    },
  };
}

export function buildAreas(input: { monitors: MonitorInfo[]; photos: string[] }) {
  const group = new THREE.Group(),
    pickables: THREE.Object3D[] = [];
  const rooms = new Map<Room, ReturnType<typeof buildSet>>();
  let software: ReturnType<typeof terminal> | undefined,
    vol: ReturnType<typeof album> | undefined,
    music: ReturnType<typeof stage> | undefined;
  let view: ViewId = "home";
  return {
    group,
    pickables,
    show(v: ViewId) {
      view = v;
      group.visible = v !== "home" && v !== "play";
      if (v === "home" || v === "play") return;
      if (!rooms.has(v)) {
        const set = buildSet(v);
        const root = new THREE.Group();
        root.add(set.group);
        rooms.set(v, set);
        group.add(root);
        if (v === "music") music = stage(set.group, pickables);
        else if (v === "software") software = terminal(set.group, input.monitors, pickables);
        else vol = album(set.group, input.photos, pickables);
      }
      rooms.forEach((r, id) => (r.group.parent!.visible = id === v));
    },
    update(dt: number, t: number) {
      if (view === "music") music?.update(dt, t);
      if (view === "volunteering") vol?.update(dt);
      if (view === "software") software?.update(t);
    },
    setMusic: (s: MusicState) => music?.set(s),
    setMonitor: (i: number) => software?.select(i),
    setPhoto: (i: number) => vol?.select(i),
    setHover(kind: string | null, i: number) {
      software?.hover(kind === "monitor" ? i : -1);
      vol?.hover(kind === "photo" ? i : -1);
    },
    dispose() {
      rooms.forEach((r) => r.dispose());
      group.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
          if (o instanceof THREE.Mesh) o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
          if (o instanceof THREE.InstancedMesh) o.dispose();
        }
      });
    },
  };
}
