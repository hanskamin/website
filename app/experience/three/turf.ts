import * as THREE from "three";
import { HALF_LEN, HALF_W, MATCH_X, MATCH_Z, SINGLES_W } from "./constants";
import { STATIC_SHADOW, lit } from "./light";

export function randomSource(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function noiseField(size: number, seed: number) {
  const rnd = randomSource(seed);
  const data = Uint8Array.from({ length: size * size * 4 }, () => rnd() * 256);
  const noise = new THREE.DataTexture(data, size, size);
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipMapLinearFilter;
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.generateMipmaps = true;
  noise.anisotropy = 8;
  noise.needsUpdate = true;
  return noise;
}

const SPAN = 1.06;

/**
 * Grow a tile of ryegrass and look at it from above. The first image holds colour
 * and height, the second holds the direction of each blade and the light that
 * reaches it. Mowed grass lies along the roller, so most blades point along V.
 */
function growTile(renderer: THREE.WebGLRenderer, size: number) {
  const rnd = randomSource(4711);
  const blades = 46000;
  const steps = 5;
  const strip: number[] = [],
    index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    strip.push(-1, i / steps, 0, 1, i / steps, 0);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const root: number[] = [],
    form: number[] = [],
    tone: number[] = [];
  for (let i = 0; i < blades; i++) {
    const x = rnd(),
      y = rnd();
    const lie = (rnd() + rnd() + rnd() - 1.5) * 1.5;
    const length = (0.016 + 0.021 * rnd()) / SPAN;
    const width = (0.0009 + 0.0011 * rnd()) / SPAN;
    const stand = 0.35 + 0.65 * rnd();
    const t = [rnd(), rnd(), rnd()];
    // Repeat blades near a border so the tile has no seam.
    for (const ox of [-1, 0, 1])
      for (const oy of [-1, 0, 1]) {
        const px = x + ox,
          py = y + oy;
        if (px < -0.09 || px > 1.09 || py < -0.09 || py > 1.09) continue;
        root.push(px, py, lie);
        form.push(length, width, stand);
        tone.push(...t);
      }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
  geometry.setIndex(index);
  geometry.setAttribute("root", new THREE.InstancedBufferAttribute(new Float32Array(root), 3));
  geometry.setAttribute("form", new THREE.InstancedBufferAttribute(new Float32Array(form), 3));
  geometry.setAttribute("tone", new THREE.InstancedBufferAttribute(new Float32Array(tone), 3));
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    side: THREE.DoubleSide,
    vertexShader: `
    precision highp float;
    in vec3 position, root, form, tone;
    out vec3 blade, tint, facing;
    out float height;
    void main(){
      float t=position.y;
      float bend=root.z+(tone.y-.5)*1.3*t*t;
      vec2 along=vec2(sin(bend),cos(bend)), across=vec2(along.y,-along.x);
      float w=form.y*(1.-pow(t,2.6)*.94)*(.75+.5*min(1.,t*4.));
      vec2 p=root.xy+along*form.x*(t-.16*t*t)+across*position.x*w;
      height=form.z*(1.35*t-.62*t*t)*1.32;
      float slope=form.z*(1.35-1.24*t)*.55;
      facing=normalize(vec3(-along*slope+across*position.x*.62,1.));
      blade=vec3(position.x,t,tone.z);
      float dry=smoothstep(.84,1.,tone.x);
      tint=mix(vec3(.78,.92,.66),vec3(1.16,1.1,1.18),tone.z);
      tint=mix(tint,vec3(2.25,1.55,1.9),dry*(.35+.5*t));
      gl_Position=vec4(p*2.-1.,1.-2.*height*.9-.05,1.);
    }`,
    fragmentShader: `
    precision highp float;
    in vec3 blade, tint, facing;
    in float height;
    layout(location=0) out vec4 colour;
    layout(location=1) out vec4 form;
    void main(){
      float rib=1.-.2*exp(-blade.x*blade.x*26.)+.1*cos(blade.x*17.);
      float reach=mix(.44,1.,smoothstep(.02,.72,height));
      colour=vec4(tint*rib*.42,height);
      form=vec4((gl_FrontFacing?facing:facing).xy*.5+.5,reach,blade.y);
    }`,
  });
  const target = new THREE.WebGLRenderTarget(size, size, { count: 2, generateMipmaps: true });
  for (const map of target.textures) {
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    map.generateMipmaps = true;
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(mesh);
  const previous = renderer.getRenderTarget();
  const clear = renderer.getClearColor(new THREE.Color()),
    alpha = renderer.getClearAlpha();
  renderer.setClearColor(new THREE.Color(0.29, 0.28, 0.24).convertLinearToSRGB(), 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(stage, new THREE.Camera());
  renderer.setRenderTarget(previous);
  renderer.setClearColor(clear, alpha);
  geometry.dispose();
  material.dispose();
  return target;
}

// Wear, paint and mowing at one point. The vertex stage of the standing blades uses
// the same function as the lawn below them.
const bedGlsl = `
uniform sampler2D field;
struct Bed { vec3 grass; float wear, way, paint, stripe; vec4 tufts, fleck, grain; };
float stripe(float d,float w,float grit,float wide){
  float edge=max(.0045,wide*.64);
  return 1.-smoothstep(-edge,edge,abs(d)-max(w,.6*edge)-grit);
}
Bed bed(vec2 p, vec2 wide){
  Bed b;
  vec2 a=abs(p);
  vec4 macro=FETCH(field,p*vec2(.0034,.0021))-.5;
  b.tufts=FETCH(field,p*vec2(.022,.033))-.5;
  b.fleck=FETCH(field,p*vec2(.19,.24))-.5;
  b.grain=FETCH(field,p*vec2(.93,.77))-.5;
  float drag=FETCH(field,p*vec2(.072,.0024)).x-.5;
  float stripeX=p.x+.05*macro.y+.03*b.tufts.r+.016*b.fleck.z;
  b.way=smoothstep(-.12,.12,sin((stripeX+.35)*3.14159/1.27))*2.-1.;
  float z=a.y-${HALF_LEN};
  float erosion=macro.g*.42+b.tufts.g*.4+b.fleck.g*.3+b.grain.z*.14;
  float behind=z-.42+erosion*.9;
  float wear=1.42*exp(-behind*behind*.74-p.x*p.x*.034);
  wear+=.46*exp(-p.x*p.x*.094-z*z*.043);
  wear+=.27*exp(-(a.x-4.1)*(a.x-4.1)*.81-z*z*.23);
  wear+=.16*exp(-p.x*p.x*.5-(a.y-5.6)*(a.y-5.6)*.3);
  wear+=.6*smoothstep(17.6,19.4,a.y)*0.+.24*smoothstep(9.9,10.8,a.x);
  b.wear=wear+erosion*1.2+.24*macro.a;

  vec3 fresh=vec3(.119,.182,.045), tired=vec3(.222,.227,.086), straw=vec3(.44,.37,.19);
  vec3 grass=mix(fresh,tired,smoothstep(.05,.62,b.wear+drag*.3));
  grass=mix(grass,straw,smoothstep(.42,1.02,b.wear+b.fleck.y*.3)*.86);
  grass*=1.+macro.x*.22+b.tufts.x*.26+b.fleck.x*.2+drag*.12;
  grass+=vec3(.026,.012,-.008)*(b.tufts.z+macro.b);
  b.grass=grass*(1.+.075*b.way);

  float grit=.0075*b.fleck.y+.0065*b.grain.y;
  float paint=max(stripe(z,.05,grit,wide.y)*step(a.x,5.51),
          stripe(min(abs(a.x-${SINGLES_W}),abs(a.x-${HALF_W})),.026,grit,wide.x)*step(a.y,11.93));
  paint=max(paint,stripe(a.y-6.4,.026,grit,wide.y)*step(a.x,4.14));
  b.paint=max(paint,stripe(p.x,.026,grit,wide.x)*max(step(a.y,6.42),step(abs(a.y-11.8),.07)));
  return b;
}`;

const turfGlsl = `
#define FETCH texture2D
${bedGlsl}
uniform sampler2D blades, lie;
struct Turf { vec3 colour; vec3 normal; float open, soil, gloss; };
vec2 scatter(vec2 c){ vec3 q=fract(vec3(c.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
// Three shifted copies of the tile meet on a triangular grid, so no repeat shows.
void blade(vec2 p, out vec4 c, out vec4 f){
  vec2 q=p/${SPAN.toFixed(3)}, dx=dFdx(q), dy=dFdy(q);
  vec2 g=mat2(1.,0.,-.57735027,1.15470054)*q*1.7, base=floor(g), t=fract(g);
  float third=1.-t.x-t.y;
  vec3 w; vec2 i0,i1,i2;
  if(third>0.){ w=vec3(third,t.y,t.x); i0=base; i1=base+vec2(0.,1.); i2=base+vec2(1.,0.); }
  else { w=vec3(-third,1.-t.y,1.-t.x); i0=base+1.; i1=base+vec2(1.,0.); i2=base+vec2(0.,1.); }
  w=pow(w,vec3(6.)); w/=w.x+w.y+w.z;
  vec2 a=q+scatter(i0), b=q+scatter(i1), d=q+scatter(i2);
  c=textureGrad(blades,a,dx,dy)*w.x+textureGrad(blades,b,dx,dy)*w.y+textureGrad(blades,d,dx,dy)*w.z;
  f=textureGrad(lie,a,dx,dy)*w.x+textureGrad(lie,b,dx,dy)*w.y+textureGrad(lie,d,dx,dy)*w.z;
}
Turf turf(vec2 p, vec3 view){
  Turf t;
  Bed b=bed(p,fwidth(p));
  float side=b.way<0.?-1.:1.;
  vec4 c,f;
  blade(vec2(p.x,p.y*side),c,f);
  // From far away the gaps between blades are smaller than a pixel.
  float sharp=smoothstep(.012,.0009,length(fwidth(p)));
  c=mix(vec4(.35,.38,.30,.62),c,.4+.6*sharp);
  f.z=mix(.8,f.z,.4+.6*sharp);
  // Tall blades survive longest. This leaves torn clumps, not a soft stain.
  float cover=smoothstep(-.12,.24,c.a*.75+.96+b.fleck.w*mix(.16,.34,sharp)-b.wear);
  t.soil=1.-cover;
  vec3 grass=b.grass*c.rgb*2.3;
  vec4 crumbs=texture2D(field,p*2.3)-.5;
  vec3 dust=mix(vec3(.30,.232,.14),vec3(.43,.345,.215),texture2D(field,p*.31).x*.6+texture2D(field,p*1.7).y*.5);
  dust*=1.+(crumbs.z*.5+b.grain.x*.4)*mix(.45,1.,sharp);
  // Broken straw stays pressed into the earth.
  dust=mix(dust,vec3(.50,.43,.25)*c.rgb*2.2,smoothstep(.5,.8,c.a+b.fleck.z*.3)*.42);
  t.colour=mix(dust,grass,cover);
  t.open=mix(.86+.14*f.z,f.z,cover);

  // Chalk sits on the tips and wears thin where the players push off.
  float worn=smoothstep(.75,1.7,b.wear)*.5+.06;
  float coat=smoothstep(worn-.2,worn+.3,mix(.62,c.a*.75+.32,.8)+b.fleck.x*.3+b.grain.x*.28);
  float chalk=b.paint*coat;
  t.colour=mix(t.colour,vec3(.80,.80,.75)*(.74+.36*c.a)*(1.+b.tufts.x*.14),chalk);

  // The roller lays each stripe the other way. That changes its tone more than its shade.
  vec2 n=(f.xy*2.-1.)*vec2(1.15,side*.6)*cover;
  n.y-=b.way*.1*cover;
  n+=(crumbs.xy*.55+b.fleck.zw*.2)*t.soil;
  t.normal=normalize(vec3(n.x,1.,n.y));
  t.gloss=cover*(1.-chalk*.8);
  return t;
}`;

// Light from the far lamps shines through the blades toward the camera.
const throughBlades = (gloss: string, colour: string, open: string) => `
    // Blades stand at all angles, so low light still finds many that face it.
    vec3 mean_=normalize(geometryNormal+(viewMatrix*vec4(0.,.7,0.,0.)).xyz);
    RE_Direct(ray,geometryPosition,mean_,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
    float past=max(dot(-geometryViewDir,ray.direction),0.);
    float thin=(.16+.95*pow(past,3.))*${gloss}*${open}*smoothstep(-.35,.7,dot(geometryNormal,ray.direction));
    reflectedLight.directDiffuse+=ray.color*${colour}*vec3(1.06,1.12,.42)*thin*.17;`;

/** Standing ryegrass, 9 mm high, around the subject of a close shot. */
function standing(noise: THREE.Texture) {
  const side = 172,
    gap = 0.047;
  const rnd = randomSource(20);
  const points: number[] = [],
    seeds: number[] = [];
  for (let i = 0; i < 8; i++) {
    const x = (rnd() - 0.5) * gap * 1.5,
      z = (rnd() - 0.5) * gap * 1.5,
      turn = rnd() * Math.PI,
      tone = rnd(),
      tall = 0.55 + 0.6 * rnd();
    for (const [u, v] of [
      [-1, 0],
      [1, 0],
      [-0.8, 0.55],
      [1, 0],
      [0.8, 0.55],
      [-0.8, 0.55],
      [-0.8, 0.55],
      [0.8, 0.55],
      [0, 1],
    ]) {
      points.push(x + Math.cos(turn) * u * 0.0011, v * tall, z + Math.sin(turn) * u * 0.0011);
      seeds.push(turn, tone);
    }
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(points.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 2));
  const cells = new Float32Array(side * side * 2);
  for (let i = 0; i < side * side; i++) cells.set([(i % side) - side / 2, Math.floor(i / side) - side / 2], i * 2);
  geometry.setAttribute("cell", new THREE.InstancedBufferAttribute(cells, 2));
  geometry.instanceCount = side * side;
  const middle = { value: new THREE.Vector2() };
  const material = lit(new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }), {
    key: "standing",
    range: "lawn",
    uniforms: { field: { value: noise }, middle },
    vertexHead: `
      #define FETCH(map,at) textureLod(map,at,0.)
      ${bedGlsl}
      attribute vec2 seed, cell;
      uniform vec2 middle;
      varying vec4 vBlade;
      varying float vTall;
      vec2 scatter(vec2 c){ vec3 q=fract(vec3(c.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }`,
    vertex: `
      {
        vec2 index=cell+floor(middle/${gap.toFixed(4)}+.5);
        vec2 r=scatter(index+300.);
        float a=r.x*6.2831853;
        mat2 spin=mat2(cos(a),sin(a),-sin(a),cos(a));
        vec2 root=(index+r-.5)*${gap.toFixed(4)};
        vec2 foot=root+spin*position.xz;
        Bed b=bed(foot,vec2(.002));
        float far=length(cell)/${(side / 2).toFixed(1)};
        float keep=smoothstep(1.,.72,far)*smoothstep(.95,.5,b.wear+(seed.y-.5)*.7)
          *step(abs(foot.x),${(MATCH_X - 0.03).toFixed(2)})*step(abs(foot.y),${(MATCH_Z - 0.03).toFixed(2)});
        float v=position.y;
        float high=.0115*keep*(.75+.5*r.y);
        vec2 lean=vec2(sin(seed.x*3.+a),cos(seed.x*3.+a))*.6+vec2(0.,b.way*-.9);
        transformed=vec3(foot.x,v*high,foot.y);
        transformed.xz+=lean*high*v*v*.7;
        vTall=v;
        vBlade=vec4(b.grass*(.62+.5*v)*(.86+.34*seed.y),keep);
        vBlade.rgb=mix(vBlade.rgb,vec3(.7,.7,.64),b.paint*smoothstep(.2,.8,v)*.75);
        objectNormal=normalize(vec3(lean.x*.35,1.,lean.y*.35));
        transformedNormal=normalMatrix*objectNormal;
        vNormal=normalize(transformedNormal);
      }`,
    fragmentHead: "varying vec4 vBlade; varying float vTall;",
    surface: `
      if(vBlade.a<.04) discard;
      diffuseColor.rgb=vBlade.rgb;`,
    normal: "normal=normalize(vNormal);",
    thin: true,
    lamp: throughBlades("1.35", "vBlade.rgb", "(.4+.6*vTall)"),
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, middle: middle.value };
}

/**
 * The second Sunday of the tournament: striped ryegrass, chalk lines and bare
 * earth behind the baselines. Blades stand up around the subject of a close shot.
 */
export function matchLawn(renderer: THREE.WebGLRenderer, fine: boolean) {
  const noise = noiseField(512, 869);
  const tile = growTile(renderer, fine ? 2048 : 1024);
  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * MATCH_X + 0.02, 2 * MATCH_Z + 0.02).rotateX(-Math.PI / 2),
    lit(new THREE.MeshStandardMaterial({ roughness: 0.74 }), {
      key: "turf",
      range: "lawn",
      uniforms: {
        field: { value: noise },
        blades: { value: tile.textures[0] },
        lie: { value: tile.textures[1] },
      },
      fragmentHead: turfGlsl,
      surface: `
        Turf sod=turf(at.xz,normalize(cameraPosition-at));
        diffuseColor.rgb=sod.colour*mix(.55,1.,sod.open);`,
      normal: "normal=normalize((viewMatrix*vec4(sod.normal,0.)).xyz);",
      thin: true,
      lamp: throughBlades("sod.gloss", "sod.colour", "sod.open"),
      finish: "outgoingLight-=reflectedLight.indirectSpecular*(1.-.28*sod.gloss)+reflectedLight.directSpecular*.6;",
    }),
  );
  lawn.layers.enable(STATIC_SHADOW);
  // After the stands and the players that stand in front of it.
  lawn.renderOrder = 1;
  const group = new THREE.Group();
  group.add(lawn);
  const stand = fine ? standing(noise) : undefined;
  if (stand) group.add(stand.mesh);
  return {
    group,
    /** Move the standing blades to the ground in front of a low camera. */
    follow(camera: THREE.Camera) {
      if (!stand) return;
      stand.mesh.visible = camera.position.y < 3.4;
      const e = camera.matrixWorld.elements;
      const flat = Math.hypot(e[8], e[10]) || 1;
      stand.middle.set(camera.position.x - (e[8] / flat) * 5.2, camera.position.z - (e[10] / flat) * 5.2);
    },
    dispose() {
      noise.dispose();
      tile.dispose();
    },
  };
}
