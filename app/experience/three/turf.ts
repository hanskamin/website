import * as THREE from "three";
import { canvasTexture } from "./builder";
import { HALF_LEN, MATCH_X, MATCH_Z } from "./constants";

export function randomSource(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Broad mowing bands, fine ryegrass and the exposed soil of the second
// Sunday. All noise is seeded so a match has the same footing on reload.
export function lawn() {
  const rnd = randomSource(20080706);
  const tex = canvasTexture(1280, 2304, (c, w, h) => {
    const noise = Float32Array.from({ length: 65536 }, () => rnd() - 0.5);
    function field(x: number, z: number) {
      const i = Math.floor(x),
        j = Math.floor(z);
      const s = x - i,
        t = z - j;
      const a = (i & 255) + ((j & 255) << 8),
        b = (a + 256) & 65535;
      return (
        (1 - t) * (noise[a] * (1 - s) + noise[(a + 1) & 65535] * s) +
        t * (noise[b] * (1 - s) + noise[(b + 1) & 65535] * s)
      );
    }
    const image = c.createImageData(w, h);
    for (let v = 0; v < h; v++) {
      const z = (34 * v) / h - 17;
      const band = Math.cos((z * Math.PI) / 1.49);
      const m = band > 0 ? 4 : -4;
      for (let u = 0; u < w; u++) {
        const x = (u * 19) / w - 9.5;
        const macro = field(x * 1.8, z * 2.7),
          patch = field(x * 12, z * 18),
          grain = rnd() - 0.5;
        const dry = macro * 0.45 + patch * 0.35 + grain * 0.54;
        const behind = Math.abs(z) - HALF_LEN - 0.46 + macro * 0.38 + patch * 0.12;
        const foot = Math.exp(-behind * behind * 0.96 - x * x * 0.05);
        const run = Math.exp(-x * x * 0.108) * Math.exp(-((Math.abs(z) - 9.3) ** 2) * 0.056);
        const wear = THREE.MathUtils.clamp(foot * 1.72 + run * 0.51 + dry * 1.34 - 0.65, 0, 1);
        const pool = Math.max(0, Math.abs(x) - 7.55) * 0.058 + Math.max(0, Math.abs(z) - 14) * 0.039;
        const light = (1 - pool) * (1 + macro * 0.097 + patch * 0.133 + grain * 0.33);
        const i = (v * w + u) * 4;
        image.data[i] = (107 + m + wear * 78 + dry * 21) * light;
        image.data[i + 1] = (141 + m + wear * 7 + dry * 10) * light;
        image.data[i + 2] = (64 + m + wear * 33 + dry * 8) * light;
        image.data[i + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
    c.setTransform(w / 19, 0, 0, h / 34, w / 2, h / 2);
    for (let i = 0; i < 2600; i++) {
      const x = (rnd() + rnd() - 1) * 5.5,
        z = (rnd() + rnd() + rnd() - 1.5) * 1.43;
      c.fillStyle = i % 2 ? "#65472a24" : "#efd7a52c";
      c.beginPath();
      c.ellipse(
        x,
        (i % 3 ? 1 : -1) * (HALF_LEN + 0.37 + z),
        0.012 + rnd() * 0.1,
        0.011 + rnd() * 0.032,
        rnd() * 2,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.lineWidth = 0.35;
    c.strokeStyle = "#071e1538";
    c.shadowColor = "#071e15dc";
    c.shadowBlur = 86;
    c.strokeRect(-9.5, -17, 19, 34);
    c.fillStyle = "#071d1599";
    for (const s of [-1, 1]) c.fillRect(-8.98, 4 * s - 1.55, 0.71, 3.1);
    c.fillRect(-8.11, -0.78, 0.88, 1.56);
  });
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(19, 34), new THREE.MeshLambertMaterial({ map: tex }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

// The match has a much closer camera. Sample the different scales of the
// sward in metres so the blades and the lime break up even near the lens.
export function matchLawn() {
  const rnd = randomSource(869);
  const data = Uint8Array.from({ length: 512 * 512 * 4 }, () => rnd() * 256);
  const noise = new THREE.DataTexture(data, 512, 512);
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipMapLinearFilter;
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.generateMipmaps = true;
  noise.anisotropy = 8;
  noise.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.field = { value: noise };
    shader.vertexShader =
      "varying vec2 lawn;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    lawn=vec2(position.x,-position.y);`,
      );
    shader.fragmentShader =
      `
    uniform sampler2D field;
    varying vec2 lawn;
    float stripe(float d,float w,float grit){
      float edge=max(.004,fwidth(d)*.64);
      return 1.-smoothstep(-edge,edge,abs(d)-w-grit);
    }
    ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
    vec2 p=lawn;
    vec2 a=abs(p);
    vec4 macro=texture2D(field,p*vec2(.0034,.0021))-.5;
    vec4 tufts=texture2D(field,p*vec2(.022,.033))-.5;
    vec4 fleck=texture2D(field,p*vec2(.19,.24))-.5;
    vec4 grain=texture2D(field,p*vec2(.43,.27))-.5;
    float track=texture2D(field,p*vec2(.072,.0014)).x-.5;
    float stripeX=p.x+.035*macro.y+.018*tufts.r+.012*fleck.z;
    float cut=smoothstep(-.21,.21,sin((stripeX+.35)*3.14159/1.27))-.5;
    float coarse=macro.x*.29+tufts.x*.33+fleck.x*.34+grain.x*.45;
    float z=a.y-11.885;
    float erosion=macro.g*.38+tufts.g*.31+fleck.g*.39+grain.z*.40;
    float behind=z-.39+erosion*.67;
    float wear=1.35*exp(-behind*behind*.76-p.x*p.x*.037);
    wear+=.44*exp(-p.x*p.x*.094-z*z*.043);
    wear+=.27*exp(-(a.x-4.1)*(a.x-4.1)*.81-z*z*.23);
    wear+=.86*smoothstep(16.7,19.,a.y)+.61*smoothstep(9.4,10.8,a.x);
    wear+=erosion*1.2+.24*macro.a;
    vec3 turf=vec3(.145,.231,.073)*(1.+.19*cut+track*.135);
    turf=mix(turf,vec3(.216,.241,.106),smoothstep(.12,.9,wear));
    turf=mix(turf,vec3(.35,.258,.163)*(1.+macro.y*.22),smoothstep(.76,1.42,wear));
    turf+=vec3(.034,.018,-.012)*(tufts.z+macro.b);
    turf*=1.+coarse+fleck.a*.29+grain.a*.22;
    float grit=.007*fleck.y+.006*grain.y;
    float paint=max(stripe(z,.05,grit)*step(a.x,5.5),
            stripe(min(abs(a.x-4.115),abs(a.x-5.485)),.026,grit)*step(a.y,11.9));
    paint=max(paint,stripe(a.y-6.4,.026,grit)*step(a.x,4.13));
    paint=max(paint,stripe(p.x,.026,grit)*max(step(a.y,6.41),step(abs(a.y-11.8),.07)));
    turf=mix(turf,vec3(.89,.89,.82)*(1.+coarse*.48),paint*.96);
    float edge=min(${MATCH_X}-a.x,${MATCH_Z}-a.y);
    float shade=.57+.43*smoothstep(0.,3.8,edge);
    shade*=1.-.38*exp(-edge*edge*10.);
    shade*=1.-.16*exp(-p.y*p.y*4.)*step(a.x,5.15);
    diffuseColor.rgb=turf*shade;
    `,
      );
  };
  material.addEventListener("dispose", () => noise.dispose());
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * MATCH_X + 0.02, 2 * MATCH_Z + 0.02), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}
