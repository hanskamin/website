import * as THREE from "three";
import { fetchGzip } from "../waves";

// One sun lights the court, the stands and the players. It is high in the
// south-west, behind the far corner, so the roof throws its shade over the run-off
// and every figure has a bright rim and a long shadow.
export const SUN = new THREE.Vector3(-0.8, 1, -0.7).normalize();
export const SUN_LIGHT = new THREE.Vector3(14.6, 12.5, 9.7);

/** Objects on these layers are drawn into the matching sun shadow map. */
export const STATIC_SHADOW = 1;
export const MOVING_SHADOW = 2;

// The box of air that tools/light.mjs samples. Six directions for each probe are
// stacked along Z, so the lookup needs one texture.
export const PROBES = {
  min: new THREE.Vector3(-26, 0.25, -34),
  max: new THREE.Vector3(26, 14.25, 22),
  count: [27, 11, 29] as const,
};

const STATIC_SPAN = 66;
const STATIC_DEPTH = 100;
const MOVING_SPAN = 4.3;
const MOVING_DEPTH = 9;

export function probeTexture(data: Uint16Array<ArrayBuffer>, w: number, h: number, d: number) {
  const map = new THREE.Data3DTexture(data, w, h, d);
  map.type = THREE.HalfFloatType;
  map.format = THREE.RGBAFormat;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return map;
}

function openSky() {
  // Until the probes arrive, light comes from the sky and bounces off the grass.
  const faces = [
    [1.5, 1.7, 1.7],
    [1.3, 1.5, 1.6],
    [3.2, 3.9, 4.7],
    [0.75, 0.95, 0.42],
    [1.4, 1.6, 1.6],
    [1.4, 1.6, 1.6],
  ];
  const data = new Uint16Array(6 * 4);
  faces.forEach((f, i) =>
    [...f, 1].forEach((v, j) => (data[i * 4 + j] = THREE.DataUtils.toHalfFloat(v))),
  );
  return probeTexture(data, 1, 1, 6);
}

export const light = {
  sunDir: { value: SUN },
  sunLight: { value: SUN_LIGHT },
  staticShade: { value: null as THREE.Texture | null },
  staticMatrix: { value: new THREE.Matrix4() },
  staticRange: { value: null as THREE.Texture | null },
  movingShade: { value: null as THREE.Texture | null },
  movingMatrix: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
  probes: { value: openSky() as THREE.Data3DTexture },
  ballShade: { value: new THREE.Vector4(0, -10, 0, 0.035) },
  clock: { value: 0 },
};

const common = (taps: number) => /* glsl */ `
#define SUN_TAPS ${taps}
uniform vec3 sunDir, sunLight;
uniform highp sampler2D staticShade, movingShade, staticRange;
uniform mat4 staticMatrix, movingMatrix[2];
uniform highp sampler3D probes;
uniform vec4 ballShade;
uniform float clock;
float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 disc(int i,int n,float turn){
  float r=sqrt((float(i)+.5)/float(n)), a=float(i)*2.39996323+turn;
  return r*vec2(cos(a),sin(a));
}
// Percentage-closer soft shadows. The gap between the blocker and the surface sets
// the width of the penumbra, so a shoe has a hard shadow and the roof a soft one.
float penumbra(highp sampler2D map, vec3 q, vec2 lo, vec2 hi, float metres, float depth, float reach, float least, float bias, float turn){
  float blocker=0., count=0.;
  for(int i=0;i<SUN_TAPS/2;i++){
    float d=textureLod(map,clamp(q.xy+disc(i,SUN_TAPS/2,turn)*reach/metres*(hi-lo),lo,hi),0.).r;
    if(d<q.z-bias/depth){ blocker+=d; count++; }
  }
  if(count<.5) return 1.;
  if(count>float(SUN_TAPS/2)-.5) return 0.;
  float gap=(q.z-blocker/count)*depth;
  float radius=clamp(gap*.0085,least,reach);
  float open=0.;
  for(int i=0;i<SUN_TAPS;i++){
    float d=textureLod(map,clamp(q.xy+disc(i,SUN_TAPS,turn+1.7)*radius/metres*(hi-lo),lo,hi),0.).r;
    open+=step(q.z-(bias+radius*.55)/depth,d);
  }
  return open/float(SUN_TAPS);
}
float standShade(vec3 p, vec3 n, float turn){
  // A coarse map needs more distance, or the ground puts dots of shade on itself.
  float gap=max(.035,${(1.5 * STATIC_SPAN).toFixed(1)}/float(textureSize(staticShade,0).x));
  vec3 q=(staticMatrix*vec4(p+n*gap,1.)).xyz;
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.)))) return 1.;
  // Most places are fully lit or fully shaded. One lookup finds them.
  vec2 range=textureLod(staticRange,q.xy,0.).rg;
  float at_=q.z-gap/${STATIC_DEPTH.toFixed(1)};
  if(at_<=range.x) return 1.;
  if(at_>range.y) return 0.;
  return penumbra(staticShade,q,vec2(0.),vec2(1.),${STATIC_SPAN.toFixed(1)},${STATIC_DEPTH.toFixed(1)},.24,.014,gap,turn);
}
float moverShade(vec3 p, vec3 n, float turn){
  float open=1.;
  for(int i=0;i<2;i++){
    vec3 q=(movingMatrix[i]*vec4(p+n*.007,1.)).xyz;
    vec2 lo=vec2(float(i)*.5,0.), hi=lo+vec2(.5,1.);
    if(q.x<=lo.x||q.x>=hi.x||q.y<=0.||q.y>=1.||q.z<0.) continue;
    open*=penumbra(movingShade,vec3(q.xy,min(q.z,.9999)),lo+.002,hi-.002,${MOVING_SPAN.toFixed(1)},${MOVING_DEPTH.toFixed(1)},.05,.0032,.007,turn);
  }
  return open;
}
float ballBlock(vec3 p){
  vec3 r=ballShade.xyz-p;
  float t=dot(r,sunDir);
  if(t<ballShade.w) return 1.;
  float soft=t*.0085+.004;
  float edge=smoothstep(-soft,soft,length(r-sunDir*t)-ballShade.w);
  return 1.-(1.-edge)*min(1.,pow(ballShade.w/soft,2.));
}
float sunlight(vec3 p, vec3 n, vec2 pixel){
  float turn=dither(pixel)*6.2831853;
  float open=standShade(p,n,turn);
  #ifdef NEAR_PLAY
  if(open>.004) open*=moverShade(p,n,turn)*ballBlock(p);
  #endif
  return open;
}
// Enough for a face in the crowd: a fixed soft edge and no player shadows.
float farSun(vec3 p, vec3 n, vec2 pixel){
  vec3 q=(staticMatrix*vec4(p+n*.02,1.)).xyz;
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.)))) return 1.;
  float turn=dither(pixel)*6.2831853, open=0.;
  for(int i=0;i<4;i++) open+=step(q.z-.00045,textureLod(staticShade,q.xy+disc(i,4,turn)*.0006,0.).r);
  return open*.25;
}
vec3 skylight(vec3 p, vec3 n){
  vec3 size=vec3(textureSize(probes,0));
  float depth=size.z/6.;
  vec3 cells=vec3(size.xy,depth);
  vec3 at=clamp((p+n*.55-vec3(${PROBES.min.toArray().map((v) => v.toFixed(2))}))/vec3(${PROBES.max
    .clone()
    .sub(PROBES.min)
    .toArray()
    .map((v) => v.toFixed(2))}),0.,1.);
  at=(at*(cells-1.)+.5)/cells;
  vec3 w=n*n;
  vec3 layer=(vec3(0.,2.,4.)+step(n,vec3(-.0001)))/6.;
  float z=at.z/6.;
  return w.x*textureLod(probes,vec3(at.xy,layer.x+z),0.).rgb
       + w.y*textureLod(probes,vec3(at.xy,layer.y+z),0.).rgb
       + w.z*textureLod(probes,vec3(at.xy,layer.z+z),0.).rgb;
}
`;

let taps = 16;
export const setShadowTaps = (n: number) => (taps = n);

type Patch = {
  /** GLSL declarations and functions for each stage. */
  vertexHead?: string;
  fragmentHead?: string;
  /** Statements after `transformed` exists. */
  vertex?: string;
  /** Statements after `diffuseColor` exists. World position is `at`, world normal is `facing`. */
  surface?: string;
  /** Statements after the shading normal exists. */
  normal?: string;
  /** Replaces the default response to the sun. */
  sun?: string;
  /** Statements after all light is added. */
  finish?: string;
  uniforms?: Record<string, THREE.IUniform>;
  key?: string;
  /** `play` receives the shadows of the players. `far` uses the cheapest light. */
  range?: "play" | "far";
};

/**
 * Light a standard material with the shared sun, probes and reflections. All
 * surfaces in the club use this function, so they agree on one exposure.
 */
export function lit<T extends THREE.MeshStandardMaterial>(material: T, patch: Patch = {}): T {
  // Shade that players do not stand in needs fewer samples.
  const detail = patch.range === "play" ? taps : Math.max(4, Math.round(taps * 0.56));
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, patch.uniforms);
    shader.vertexShader =
      (patch.vertexHead ?? "") +
      "\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (patch.vertex ?? ""));
    shader.fragmentShader =
      (patch.range === "play" ? "#define NEAR_PLAY\n" : "") +
      common(detail) +
      (patch.fragmentHead ?? "") +
      "\n" +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
          vec3 at=cameraPosition-inverseTransformDirection(vViewPosition,viewMatrix)*length(vViewPosition);
          #include <map_fragment>`,
        )
        .replace("#include <color_fragment>", "#include <color_fragment>\n" + (patch.surface ?? ""))
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + (patch.normal ?? ""))
        .replace(
          "#include <lights_fragment_begin>",
          `
          #include <lights_fragment_begin>
          vec3 facing=inverseTransformDirection(geometryNormal,viewMatrix);
          vec3 around=skylight(at,facing);
          irradiance+=around;
          {
            float open=${patch.range === "far" ? "farSun" : "sunlight"}(at,inverseTransformDirection(nonPerturbedNormal,viewMatrix),gl_FragCoord.xy);
            IncidentLight ray;
            ray.direction=normalize((viewMatrix*vec4(sunDir,0.)).xyz);
            ray.color=sunLight*open;
            ray.visible=true;
            ${patch.sun ?? "RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);"}
          }`,
        )
        .replace(
          "#include <lights_fragment_maps>",
          patch.range === "far"
            ? ""
            : `
          #ifdef USE_ENVMAP
            // The reflection was captured in the open. Dim it where the probes are dark.
            float reach=clamp(dot(around,vec3(.3333))*.36,0.,1.);
            float sheen_=smoothstep(.88,.8,material.roughness)*reach;
            if(sheen_>.004) radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*sheen_;
            #ifdef USE_CLEARCOAT
              clearcoatRadiance+=getIBLRadiance(geometryViewDir,geometryClearcoatNormal,material.clearcoatRoughness)*reach;
            #endif
          #endif`,
        )
        .replace("#include <opaque_fragment>", (patch.finish ?? "") + "\n#include <opaque_fragment>\n#include <squash>");
    shader.fragmentShader = shader.fragmentShader.replace("#include <squash>", squash());
  };
  material.customProgramCacheKey = () => (patch.key ?? "plain") + detail;
  return material;
}

// Multisampling averages colours before the tone curve, which leaves hard steps
// around bright edges. Compress the range here. The first screen pass expands it.
let film = false;
export const setFilmed = (on: boolean) => (film = on);
export const filmed = () => film;
export const squash = () =>
  film
    ? `
  gl_FragColor.rgb=max(gl_FragColor.rgb,vec3(0.));
  gl_FragColor.rgb/=1.+max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b));
`
    : "";
export const unsquash = /* glsl */ `
vec3 expand(vec3 c){ return c/max(1e-3,1.-max(c.r,max(c.g,c.b))); }
`;

/** Unlit surfaces such as scoreboards and paper. `level` is their brightness in daylight. */
export function glow<T extends THREE.Material>(material: T, level = 1): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `#include <opaque_fragment>
      gl_FragColor.rgb*=${level.toFixed(3)};
      ${squash()}`,
    );
  };
  material.customProgramCacheKey = () => "glow" + level;
  return material;
}

/** Draws the two sun shadow maps. The stands are drawn once, the players on each frame. */
export function createSun(renderer: THREE.WebGLRenderer, detail: { still: number; moving: number }) {
  const target = (w: number, h: number) => {
    const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    return new THREE.WebGLRenderTarget(w, h, { depthTexture: depth });
  };
  const still = target(detail.still, detail.still);
  const moving = target(detail.moving * 2, detail.moving);
  light.staticShade.value = still.depthTexture;
  light.movingShade.value = moving.depthTexture;
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const camera = new THREE.OrthographicCamera();
  camera.matrixAutoUpdate = true;
  const place = (centre: THREE.Vector3, span: number, depth: number, layer: number) => {
    camera.left = camera.bottom = -span / 2;
    camera.right = camera.top = span / 2;
    camera.near = 0;
    camera.far = depth;
    camera.position.copy(centre).addScaledVector(SUN, depth * 0.55);
    camera.lookAt(centre);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    camera.layers.set(layer);
  };
  const bias = new THREE.Matrix4();
  const matrix = (out: THREE.Matrix4, x: number, w: number) =>
    out
      .copy(bias.set(0.5 * w, 0, 0, x + 0.5 * w, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1))
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
  const draw = (scene: THREE.Scene) => {
    const { overrideMaterial, background, environment } = scene;
    scene.overrideMaterial = material;
    scene.background = scene.environment = null;
    renderer.render(scene, camera);
    Object.assign(scene, { overrideMaterial, background, environment });
  };
  // The nearest and the farthest blocker around each square of 16 texels.
  const cells = detail.still / 16;
  const range = [0, 1].map(
    () =>
      new THREE.WebGLRenderTarget(cells, cells, {
        type: THREE.FloatType,
        format: THREE.RGFormat,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: false,
      }),
  );
  // Without float targets, this range makes each lookup search the map.
  const unknown = new THREE.DataTexture(new Float32Array([-1, 2]), 1, 1, THREE.RGFormat, THREE.FloatType);
  unknown.needsUpdate = true;
  const sorted = renderer.extensions.has("EXT_color_buffer_float");
  light.staticRange.value = sorted ? range[1].texture : unknown;
  const sweep = [
    `for(int x=0;x<16;x++) for(int y=0;y<16;y++){ float d=texelFetch(map,cell*16+ivec2(x,y),0).r; r=vec2(min(r.x,d),max(r.y,d)); }`,
    `for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec2 d=texelFetch(map,clamp(cell+ivec2(x,y),ivec2(0),textureSize(map,0)-1),0).rg; r=vec2(min(r.x,d.x),max(r.y,d.y)); }`,
  ].map(
    (loop, i) =>
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { map: { value: i ? range[0].texture : still.depthTexture } },
        vertexShader: "in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }",
        fragmentShader: `precision highp float; precision highp int; uniform highp sampler2D map; out vec4 colour;
          void main(){ ivec2 cell=ivec2(gl_FragCoord.xy); vec2 r=vec2(1.,0.); ${loop} colour=vec4(r,0.,1.); }`,
        depthTest: false,
        depthWrite: false,
      }),
  );
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  sheet.frustumCulled = false;
  sheet.layers.enableAll();
  const table = new THREE.Scene().add(sheet);
  const centre = new THREE.Vector3();
  return {
    still(scene: THREE.Scene) {
      const previous = renderer.getRenderTarget();
      place(centre.set(0, 3, -6), STATIC_SPAN, STATIC_DEPTH, STATIC_SHADOW);
      matrix(light.staticMatrix.value, 0, 1);
      renderer.setRenderTarget(still);
      renderer.clear();
      draw(scene);
      if (sorted) sweep.forEach((step, i) => {
        sheet.material = step;
        renderer.setRenderTarget(range[i]);
        renderer.render(table, camera);
      });
      renderer.setRenderTarget(previous);
    },
    moving(scene: THREE.Scene, roots: THREE.Object3D[]) {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(moving);
      renderer.clear();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      roots.forEach((root, i) => {
        place(centre.copy(root.position).setY(1.32), MOVING_SPAN, MOVING_DEPTH, MOVING_SHADOW);
        matrix(light.movingMatrix.value[i], i * 0.5, 0.5);
        moving.viewport.set(i * detail.moving, 0, detail.moving, detail.moving);
        moving.scissor.copy(moving.viewport);
        moving.scissorTest = true;
        renderer.setRenderTarget(moving);
        draw(scene);
      });
      moving.scissorTest = false;
      moving.viewport.set(0, 0, detail.moving * 2, detail.moving);
      renderer.autoClear = auto;
      renderer.setRenderTarget(previous);
    },
    dispose() {
      still.dispose();
      moving.dispose();
      [material, sheet.geometry, unknown, ...range, ...sweep].forEach((made) => made.dispose());
    },
  };
}

/** Bounced light in the stadium, measured by tools/light.mjs. */
export async function loadProbes() {
  const buffer = await fetchGzip("/static/sets/light.gz");
  const [w, h, d] = PROBES.count;
  const rgb = new Uint16Array(buffer);
  if (rgb.length !== w * h * d * 6 * 3) return;
  const one = THREE.DataUtils.toHalfFloat(1);
  const data = new Uint16Array(w * h * d * 6 * 4);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    data[j] = rgb[i];
    data[j + 1] = rgb[i + 1];
    data[j + 2] = rgb[i + 2];
    data[j + 3] = one;
  }
  light.probes.value.dispose();
  light.probes.value = probeTexture(data, w, h, d * 6);
}
