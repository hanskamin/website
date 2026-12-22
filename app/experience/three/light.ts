import * as THREE from "three";
import { fetchGzip } from "../waves";
import { MATCH_X, MATCH_Z } from "./constants";

// Four banks of floodlights on the roof light the court, one from each corner, so a
// player has four crossing shadows. The front of the stadium is cut away in the
// miniature. Its two banks hang where the missing roof would be.
export const LAMPS = 4;
const corner = (x: number, z: number) => new THREE.Vector3(x, 12.7, z);
export const lampAt = [corner(-13.3, -22), corner(13.3, -22), corner(-13.3, 21), corner(13.3, 21)];
const lampAim = lampAt.map((p) => new THREE.Vector3(-p.x * 0.1, 0, p.z * 0.1).sub(p).normalize());
// The banks do not have the same strength or colour. The strongest one is behind the far corner.
const lampGlow = [
  new THREE.Vector3(8.3, 8.3, 8.0),
  new THREE.Vector3(3.5, 3.65, 3.75),
  new THREE.Vector3(2.25, 2.35, 2.5),
  new THREE.Vector3(6.8, 6.85, 6.7),
];

/** The racks of lamps that a visitor sees on the roof. */
export const BANKS = [
  corner(-13.3, -22),
  corner(13.3, -22),
  corner(-16.4, -8.5),
  corner(16.4, -8.5),
  corner(-16.4, 8),
  corner(16.4, 8),
];

/** Objects on these layers are drawn into the matching shadow maps. */
export const STATIC_SHADOW = 1;
export const MOVING_SHADOW = 2;
/** The weak banks draw only the large parts of a player. */
export const ROUGH_SHADOW = 4;

// The box of air that tools/light.mjs samples. Six directions for each probe are
// stacked along Z, so the lookup needs one texture.
export const PROBES = {
  min: new THREE.Vector3(-26, 0.25, -34),
  max: new THREE.Vector3(26, 14.25, 22),
  count: [27, 11, 29] as const,
};

// Each bank sees a square of 108 degrees. `SPREAD` is its width at a distance of one metre.
const ANGLE = 108;
const SPREAD = 2 * Math.tan(THREE.MathUtils.degToRad(ANGLE / 2));
const NEAR = 2;
const FAR = 75;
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
  // Until the probes arrive, light bounces off the grass and the stands.
  const faces = [
    [0.7, 0.75, 0.7],
    [0.7, 0.75, 0.7],
    [0.4, 0.45, 0.6],
    [0.75, 0.95, 0.42],
    [0.7, 0.75, 0.7],
    [0.7, 0.75, 0.7],
  ];
  const data = new Uint16Array(6 * 4);
  faces.forEach((f, i) =>
    [...f, 1].forEach((v, j) => (data[i * 4 + j] = THREE.DataUtils.toHalfFloat(v))),
  );
  return probeTexture(data, 1, 1, 6);
}

export const light = {
  lampAt: { value: lampAt },
  lampAim: { value: lampAim },
  lampGlow: { value: lampGlow },
  staticShade: { value: null as THREE.Texture | null },
  staticMatrix: { value: lampAt.map(() => new THREE.Matrix4()) },
  staticRange: { value: null as THREE.Texture | null },
  lawnShade: { value: null as THREE.Texture | null },
  movingShade: { value: null as THREE.Texture | null },
  /** Two players for each bank. */
  movingMatrix: { value: Array.from({ length: 2 * LAMPS }, () => new THREE.Matrix4()) },
  probes: { value: openSky() as THREE.Data3DTexture },
  ballShade: { value: new THREE.Vector4(0, -10, 0, 0.035) },
  clock: { value: 0 },
};

const common = (taps: number) => /* glsl */ `
#define LAMPS ${LAMPS}
#define TAPS ${taps}
uniform vec3 lampAt[LAMPS], lampAim[LAMPS], lampGlow[LAMPS];
uniform highp sampler2D staticShade, movingShade, staticRange;
uniform sampler2D lawnShade;
uniform mat4 staticMatrix[LAMPS], movingMatrix[2*LAMPS];
uniform highp sampler3D probes;
uniform vec4 ballShade;
uniform float clock;
float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
vec2 disc(int i,int n,float turn){
  float r=sqrt((float(i)+.5)/float(n)), a=float(i)*2.39996323+turn;
  return r*vec2(cos(a),sin(a));
}
// Shutters on the lamps keep most of the light on the court. The upper rows are dim.
float spill(vec3 p){
  float out_=max(max(abs(p.x)-${MATCH_X.toFixed(2)},-p.z-${MATCH_Z.toFixed(2)}),(p.z-21.)*1.4);
  return mix(1.,.03,pow(smoothstep(-4.,7.5,out_),.52));
}
// Light of one bank before shade. "dir" points to the bank.
vec3 floodlight(int i, vec3 p, out vec3 dir){
  dir=lampAt[i]-p;
  float r=length(dir); dir/=r;
  float near_=28./r;
  return lampGlow[i]*sqrt(near_*sqrt(near_))*smoothstep(.6,.74,-dot(dir,lampAim[i]));
}
float metresOf(float d){ return ${(NEAR * FAR).toFixed(1)}/(${FAR.toFixed(1)}-d*${(FAR - NEAR).toFixed(1)}); }
// Percentage-closer soft shadows. The gap between the blocker and the surface sets
// the width of the penumbra, so a shoe has a hard shadow and a head a soft one.
float standShade(int i, vec3 p, vec3 n, vec3 dir, float turn){
  float r=distance(lampAt[i],p);
  // A coarse map needs more distance, or the ground puts dots of shade on itself.
  float gap=max(.02,r*${(SPREAD * 3).toFixed(3)}/float(textureSize(staticShade,0).x));
  vec4 c=staticMatrix[i]*vec4(p+(n+dir)*gap,1.);
  vec3 q=c.xyz/c.w;
  vec2 lo=vec2(i&1,i>>1)*.5, hi=lo+.5;
  if(c.w<=0.||any(lessThan(q.xy,lo))||any(greaterThan(q.xy,hi))) return 1.;
  // Most places are fully lit or fully shaded. One lookup finds them.
  vec2 range=textureLod(staticRange,q.xy,0.).rg;
  if(q.z<=range.x) return 1.;
  if(q.z>range.y) return 0.;
  float metre=.5/(c.w*${SPREAD.toFixed(4)});
  float blocker=0., count=0.;
  for(int k=0;k<TAPS/2;k++){
    float d=textureLod(staticShade,clamp(q.xy+disc(k,TAPS/2,turn)*.26*metre,lo,hi),0.).r;
    if(d<q.z){ blocker+=metresOf(d); count++; }
  }
  if(count<.5) return 1.;
  if(count>float(TAPS/2)-.5) return 0.;
  blocker/=count;
  float radius=clamp(.42*(c.w-blocker)/blocker,.014,.26), open=0.;
  for(int k=0;k<TAPS;k++)
    open+=step(q.z,textureLod(staticShade,clamp(q.xy+disc(k,TAPS,turn+1.7)*radius*metre,lo,hi),0.).r);
  return open/float(TAPS);
}
float moverShade(int i, vec3 p, vec3 n, float turn){
  float open=1.;
  for(int j=0;j<2;j++){
    vec3 q=(movingMatrix[i*2+j]*vec4(p+n*.018,1.)).xyz;
    vec2 cell=vec2(${(1 / LAMPS).toFixed(4)},.5), lo=vec2(i,j)*cell, hi=lo+cell;
    if(q.x<=lo.x||q.x>=hi.x||q.y<=lo.y||q.y>=hi.y||q.z<0.) continue;
    lo+=.0006; hi-=.0006; q.z=min(q.z,.9999);
    vec2 metre=cell/${MOVING_SPAN.toFixed(1)};
    float blocker=0., count=0.;
    for(int k=0;k<TAPS/2;k++){
      float d=textureLod(movingShade,clamp(q.xy+disc(k,TAPS/2,turn)*.075*metre,lo,hi),0.).r;
      // A soft comparison. A hard one puts dots along the edge of a round arm.
      float hit=smoothstep(q.z-.008/${MOVING_DEPTH.toFixed(1)},q.z-.026/${MOVING_DEPTH.toFixed(1)},d);
      blocker+=d*hit; count+=hit;
    }
    if(count<.02) continue;
    if(count>float(TAPS/2)-.02) return 0.;
    float radius=clamp((q.z-blocker/count)*${MOVING_DEPTH.toFixed(1)}*.0135,.005,.075), part=0.;
    for(int k=0;k<TAPS;k++){
      float d=textureLod(movingShade,clamp(q.xy+disc(k,TAPS,turn+1.7)*radius*metre,lo,hi),0.).r;
      part+=smoothstep(q.z-(.026+radius*.55)/${MOVING_DEPTH.toFixed(1)},q.z-(.008+radius*.4)/${MOVING_DEPTH.toFixed(1)},d);
    }
    open*=part/float(TAPS);
  }
  return open;
}
float ballBlock(vec3 p, vec3 dir){
  vec3 r=ballShade.xyz-p;
  float t=dot(r,dir);
  if(t<ballShade.w) return 1.;
  float soft=t*.019+.004;
  float edge=smoothstep(-soft,soft,length(r-dir*t)-ballShade.w);
  return 1.-(1.-edge)*min(1.,pow(ballShade.w/soft,2.));
}
float openTo(int i, vec3 p, vec3 n, vec3 dir, float turn){
  float open=standShade(i,p,n,dir,turn);
  if(open>.004) open*=moverShade(i,p,n,turn)*ballBlock(p,dir);
  return open;
}
// Enough for the stands: a few lookups for each bank, a fixed soft edge and no player shadows.
float farOpen(int i, vec3 p, vec3 n, vec3 dir, float turn){
  vec4 c=staticMatrix[i]*vec4(p+n*.03+dir*.12,1.);
  vec3 q=c.xyz/c.w;
  vec2 lo=vec2(i&1,i>>1)*.5;
  if(c.w<=0.||any(lessThan(q.xy,lo))||any(greaterThan(q.xy,lo+.5))) return 1.;
  vec2 range=textureLod(staticRange,q.xy,0.).rg;
  if(q.z<=range.x) return 1.;
  if(q.z>range.y) return 0.;
  float open=0.;
  for(int k=0;k<4;k++) open+=step(q.z,textureLod(staticShade,q.xy+disc(k,4,turn)*.00035,0.).r);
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
  /** Statements before the lamps, for example to dim `irradiance`. */
  ambient?: string;
  /**
   * Replaces the default response to each lamp. `ray` is the light that arrives,
   * `power` is the same light before shade, and `open` is the shade.
   */
  lamp?: string;
  /** Light from behind also counts. */
  thin?: boolean;
  /** Statements after all light is added. */
  finish?: string;
  uniforms?: Record<string, THREE.IUniform>;
  key?: string;
  /**
   * `play` receives the shadows of the players. `lawn` also does, and reads all other
   * shade from a sheet. `lock` finds its shade at each vertex, which is enough for hair.
   * `far` does all of its lamp light at the vertices.
   */
  range?: "play" | "lawn" | "lock" | "far";
};

/** Each bank of lamps, one after the other, in the fragment stage. */
const lampLoop = ({ range, thin, lamp }: Patch) => /* glsl */ `
{
  vec3 plane_=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
  float spin_=dither(gl_FragCoord.xy)*.7, spill_=spill(at);
  ${range === "lawn" ? `vec4 still_=texture2D(lawnShade,at.xz/vec2(${(2 * MATCH_X).toFixed(2)},${(2 * MATCH_Z).toFixed(2)})+.5);` : ""}
  #pragma unroll_loop_start
  for(int i=0;i<${LAMPS};i++){
    {
      vec3 to_, power=floodlight(UNROLLED_LOOP_INDEX,at,to_)*spill_;
      float slope_=dot(facing,to_)*power.g;
      if(${thin ? "power.g>.002" : "slope_>.015"}){
        float open=${
          range === "lock"
            ? "vOpen[UNROLLED_LOOP_INDEX]"
            : range === "lawn"
              ? "still_[UNROLLED_LOOP_INDEX]>.004?still_[UNROLLED_LOOP_INDEX]*moverShade(UNROLLED_LOOP_INDEX,at,plane_,spin_+float(UNROLLED_LOOP_INDEX)*1.9)*ballBlock(at,to_):0."
              : range === "play"
              ? "openTo(UNROLLED_LOOP_INDEX,at,plane_,to_,spin_+float(UNROLLED_LOOP_INDEX)*1.9)"
              : `${thin ? "" : "slope_<.12?.6:"}farOpen(UNROLLED_LOOP_INDEX,at,plane_,to_,spin_)`
        };
        IncidentLight ray;
        ray.direction=normalize((viewMatrix*vec4(to_,0.)).xyz);
        ray.color=power*open;
        ray.visible=true;
        ${lamp ?? "RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);"}
      }
    }
  }
  #pragma unroll_loop_end
}`;

/** The same work at a vertex: all of the light for `far`, only the shade for `lock`. */
const atVertex = (far: boolean) => /* glsl */ `
{
  vec4 spot_=vec4(transformed,1.);
  #ifdef USE_INSTANCING
    spot_=instanceMatrix*spot_;
  #endif
  vec3 at_=(modelMatrix*spot_).xyz;
  vec3 facing_=inverseTransformDirection(normalize(transformedNormal),viewMatrix);
  ${far ? "vLamps=vBehind=vec3(0.); float spill_=spill(at_);" : ""}
  for(int i=0;i<LAMPS;i++){
    vec3 to_, power=floodlight(i,at_,to_);
    ${
      far
        ? `power*=spill_*farOpen(i,at_,facing_,to_,1.);
    float slope_=dot(facing_,to_);
    vLamps+=power*max(slope_,0.); vBehind+=power*max(-slope_,0.);`
        : "vOpen[i]=openTo(i,at_,facing_,to_,1.);"
    }
  }
}`;

/**
 * Light a standard material with the shared lamps, probes and reflections. All
 * surfaces in the club use this function, so they agree on one exposure.
 */
export function lit<T extends THREE.MeshStandardMaterial>(material: T, patch: Patch = {}): T {
  // Shade that players do not stand in needs fewer samples.
  const detail = patch.range === "play" || patch.range === "lawn" ? taps : 4;
  const early = patch.range === "lock" || patch.range === "far";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light, patch.uniforms);
    shader.vertexShader =
      (early ? common(detail) + `varying ${patch.range === "far" ? "vec3 vLamps, vBehind" : "vec4 vOpen"};\n` : "") +
      (patch.vertexHead ?? "") +
      "\n" +
      shader.vertexShader
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (patch.vertex ?? ""))
        .replace("#include <project_vertex>", "#include <project_vertex>\n" + (early ? atVertex(patch.range === "far") : ""));
    shader.fragmentShader =
      common(detail) +
      (early ? `varying ${patch.range === "far" ? "vec3 vLamps, vBehind" : "vec4 vOpen"};\n` : "") +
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
          ${patch.ambient ?? ""}
          ${
            patch.range === "far"
              ? patch.lamp ?? "reflectedLight.directDiffuse+=vLamps*BRDF_Lambert(material.diffuseColor);"
              : lampLoop(patch)
          }`,
        )
        .replace(
          "#include <lights_fragment_maps>",
          patch.range === "far"
            ? ""
            : /* glsl */ `
          #ifdef USE_ENVMAP
            // The reflection was captured in the open. Dim it where the probes are dark.
            float reach=clamp(dot(around,vec3(.3333))*1.1,0.,1.);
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

/** Unlit surfaces such as scoreboards and paper. `level` is their brightness. */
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

/** Draws the shadow maps of the lamps. The stands are drawn once, the players on each frame. */
export function createShade(renderer: THREE.WebGLRenderer, detail: { still: number; moving: number }) {
  const target = (w: number, h: number) => {
    const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    return new THREE.WebGLRenderTarget(w, h, { depthTexture: depth });
  };
  const still = target(detail.still, detail.still);
  const moving = target(detail.moving * LAMPS, detail.moving * 2);
  light.staticShade.value = still.depthTexture;
  light.movingShade.value = moving.depthTexture;
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const wide = new THREE.PerspectiveCamera(ANGLE, 1, NEAR, FAR);
  wide.layers.set(STATIC_SHADOW);
  const reach = MOVING_SPAN / 2;
  const close = new THREE.OrthographicCamera(-reach, reach, reach, -reach, 0, MOVING_DEPTH);
  const bias = new THREE.Matrix4();
  /** From the world to one tile of a map. */
  const matrix = (out: THREE.Matrix4, camera: THREE.Camera, x: number, y: number, w: number, h: number) =>
    out
      .copy(bias.set(0.5 * w, 0, 0, x + 0.5 * w, 0, 0.5 * h, 0, y + 0.5 * h, 0, 0, 0.5, 0.5, 0, 0, 0, 1))
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
  const tile = (map: THREE.WebGLRenderTarget, x: number, y: number, size: number) => {
    map.viewport.set(x * size, y * size, size, size);
    map.scissor.copy(map.viewport);
    map.scissorTest = true;
    renderer.setRenderTarget(map);
  };
  const whole = (map: THREE.WebGLRenderTarget) => {
    map.scissorTest = false;
    map.viewport.set(0, 0, map.width, map.height);
    renderer.setRenderTarget(map);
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
  // The shade of the stands, the net and the officials on the lawn, one bank for each channel.
  const lawn = new THREE.WebGLRenderTarget(detail.still / 4, detail.still / 2, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: false,
    anisotropy: 8,
  });
  light.lawnShade.value = lawn.texture;
  const trace = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: light,
    vertexShader: "in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: `precision highp float; precision highp int; precision highp sampler3D;
      ${common(32)}
      out vec4 colour;
      void main(){
        vec2 uv=gl_FragCoord.xy/vec2(${detail.still / 4}.,${detail.still / 2}.)-.5;
        vec3 at=vec3(uv.x*${(2 * MATCH_X).toFixed(2)},.002,uv.y*${(2 * MATCH_Z).toFixed(2)}), dir;
        vec4 open;
        for(int i=0;i<LAMPS;i++){ floodlight(i,at,dir); open[i]=standShade(i,at,vec3(0.,1.,0.),dir,dither(gl_FragCoord.xy)*6.2831853); }
        colour=open;
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  sheet.frustumCulled = false;
  sheet.layers.enableAll();
  const table = new THREE.Scene().add(sheet);
  const centre = new THREE.Vector3();
  // One player at a time, without a walk through the rest of the scene.
  const alone = new THREE.Scene();
  alone.matrixWorldAutoUpdate = false;
  alone.overrideMaterial = material;
  return {
    still(scene: THREE.Scene) {
      const previous = renderer.getRenderTarget();
      const { overrideMaterial, background, environment } = scene;
      scene.overrideMaterial = material;
      scene.background = scene.environment = null;
      whole(still);
      renderer.clear();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      lampAt.forEach((at, i) => {
        wide.position.copy(at);
        wide.lookAt(centre.copy(at).add(lampAim[i]));
        wide.updateMatrixWorld();
        matrix(light.staticMatrix.value[i], wide, (i & 1) * 0.5, (i >> 1) * 0.5, 0.5, 0.5);
        tile(still, i & 1, i >> 1, detail.still / 2);
        renderer.render(scene, wide);
      });
      whole(still);
      renderer.autoClear = auto;
      Object.assign(scene, { overrideMaterial, background, environment });
      if (sorted)
        sweep.forEach((step, i) => {
          sheet.material = step;
          renderer.setRenderTarget(range[i]);
          renderer.render(table, wide);
        });
      sheet.material = trace;
      renderer.setRenderTarget(lawn);
      renderer.render(table, wide);
      renderer.setRenderTarget(previous);
    },
    moving(roots: THREE.Object3D[]) {
      const previous = renderer.getRenderTarget();
      whole(moving);
      renderer.clear();
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      roots.forEach((root, j) => {
        alone.children = [root];
        lampAt.forEach((at, i) => {
          // The bank is far away, so its light is almost parallel over one player.
          centre.copy(root.position).setY(1.32);
          close.position.copy(at).sub(centre).setLength(MOVING_DEPTH * 0.55).add(centre);
          close.lookAt(centre);
          close.updateMatrixWorld();
          close.layers.set(lampGlow[i].x > 4 ? MOVING_SHADOW : ROUGH_SHADOW);
          matrix(light.movingMatrix.value[i * 2 + j], close, i / LAMPS, j * 0.5, 1 / LAMPS, 0.5);
          tile(moving, i, j, detail.moving);
          renderer.render(alone, close);
        });
      });
      alone.children = [];
      whole(moving);
      renderer.autoClear = auto;
      renderer.setRenderTarget(previous);
    },
    dispose() {
      still.dispose();
      moving.dispose();
      lawn.dispose();
      [material, trace, sheet.geometry, unknown, ...range, ...sweep].forEach((made) => made.dispose());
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
