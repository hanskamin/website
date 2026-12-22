import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STATIC_SHADOW, lit } from "./light";
import { noiseField } from "./turf";

type V3 = [number, number, number];

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();

// Roughness, metalness and the pattern in `finish()`: 0 paint, 1 concrete, 2 cloth,
// 3 bare metal, 4 timber, 5 glass, 6 leaves, 7 glass with a lit room behind it.
const FINISH = {
  paint: [0.42, 0, 0],
  concrete: [0.9, 0, 1],
  cloth: [0.94, 0, 2],
  steel: [0.36, 0.85, 3],
  timber: [0.55, 0, 4],
  glass: [0.08, 0, 5],
  leaves: [0.6, 0, 6],
  plastic: [0.3, 0, 0],
  window: [0.1, 0, 7],
} as const;
export type Finish = keyof typeof FINISH;

/**
 * Collects many static primitives and merges them into one vertex-coloured
 * mesh, so that a full set of props costs one draw call.
 */
export class Builder {
  private parts: THREE.BufferGeometry[] = [];
  private base = new THREE.Matrix4();
  private coat: Finish = "paint";

  constructor(base?: THREE.Matrix4) {
    if (base) this.base.copy(base);
  }

  /** Runs `fn` with an extra local transform applied to everything it adds. */
  sub(local: THREE.Matrix4, fn: () => void) {
    const saved = this.base.clone();
    this.base.multiply(local);
    fn();
    this.base.copy(saved);
    return this;
  }

  /** The material of everything added after this call. */
  finish(coat: Finish) {
    this.coat = coat;
    return this;
  }

  add(
    geo: THREE.BufferGeometry,
    color: THREE.ColorRepresentation,
    pos: V3,
    rot: V3 = [0, 0, 0],
    scale: V3 = [1, 1, 1],
  ) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    tmpE.set(rot[0], rot[1], rot[2]);
    tmpQ.setFromEuler(tmpE);
    tmpP.set(pos[0], pos[1], pos[2]);
    tmpS.set(scale[0], scale[1], scale[2]);
    tmpM.compose(tmpP, tmpQ, tmpS).premultiply(this.base);
    g.applyMatrix4(tmpM);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const coat = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) coat.set(FINISH[this.coat], i * 3);
    g.setAttribute("coat", new THREE.BufferAttribute(coat, 3));
    // Position on a flat face and the size of that face, in metres. The shader rounds
    // the edges of each box with it. Curved parts have no edges to round.
    const edge = new Float32Array(n * 4).fill(9);
    if (geo.constructor === THREE.BoxGeometry) {
      const { width, height, depth } = (geo as THREE.BoxGeometry).parameters;
      const w = width * scale[0],
        h = height * scale[1],
        d = depth * scale[2];
      const uv = g.attributes.uv;
      const faces = [
        [d, h],
        [d, h],
        [w, d],
        [w, d],
        [w, h],
        [w, h],
      ];
      for (let i = 0; i < n; i++) {
        const [a, b] = faces[Math.floor(i / 6)];
        edge.set([uv.getX(i) * a, uv.getY(i) * b, a, b], i * 4);
      }
    }
    g.setAttribute("edge", new THREE.BufferAttribute(edge, 4));
    g.deleteAttribute("uv");
    this.parts.push(g);
    geo.dispose();
    return this;
  }

  box(
    w: number,
    h: number,
    d: number,
    color: THREE.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    rot?: V3,
  ) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, [x, y, z], rot);
  }

  cyl(
    rTop: number,
    rBottom: number,
    h: number,
    color: THREE.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    rot?: V3,
    seg = 12,
  ) {
    return this.add(
      new THREE.CylinderGeometry(rTop, rBottom, h, seg),
      color,
      [x, y, z],
      rot,
    );
  }

  sphere(
    r: number,
    color: THREE.ColorRepresentation,
    x: number,
    y: number,
    z: number,
    scale?: V3,
  ) {
    return this.add(
      new THREE.SphereGeometry(r, 12, 8),
      color,
      [x, y, z],
      undefined,
      scale,
    );
  }

  build(material?: THREE.Material): THREE.Mesh {
    const geo = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    const mesh = new THREE.Mesh(geo, material ?? finish());
    mesh.layers.enable(STATIC_SHADOW);
    if (!material) {
      // Most of these faces hide behind others. Drawing the depth first means that
      // only the visible ones are shaded.
      const veil = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          colorWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
      );
      veil.renderOrder = -1;
      mesh.add(veil);
    }
    return mesh;
  }
}

/**
 * Paint, concrete, timber and steel for all of the built parts. Edges catch the
 * light, rain leaves streaks on walls, and dirt collects near the ground.
 */
export function finish() {
  const field = noiseField(256, 90125);
  const material = lit(new THREE.MeshStandardMaterial({ vertexColors: true }), {
    key: "finish",
    uniforms: { field: { value: field } },
    vertexHead: `
      attribute vec3 coat; attribute vec4 edge;
      varying vec3 vCoat; varying vec4 vEdge;`,
    vertex: "vCoat=coat; vEdge=edge;",
    fragmentHead: `
      uniform sampler2D field;
      varying vec3 vCoat; varying vec4 vEdge;
      // Project along the main axis of the face.
      vec2 wrap(vec3 p, vec3 n){
        vec3 a=abs(n);
        return a.y>max(a.x,a.z)?p.xz:a.x>a.z?p.zy:p.xy;
      }`,
    surface: `
      vec3 flat_=inverseTransformDirection(normalize(vNormal)*(gl_FrontFacing?1.:-1.),viewMatrix);
      float coat=floor(vCoat.z+.5);
      vec2 sheet=wrap(at,flat_);
      float texel=length(fwidth(at)), level=log2(max(texel,1e-5)*181.);
      // Skip the small patterns where one pixel covers all of them.
      #define look(scale) (textureLod(field,sheet*(scale),max(0.,level+log2(scale)))-.5)
      vec4 broad=look(.013), mottle=look(.11), pores=vec4(0.), fine=vec4(0.);
      if(texel<.06) pores=look(1.35);
      if(texel<.012) fine=look(7.);
      float upright=1.-abs(flat_.y);
      float streak=(texture2D(field,vec2(dot(at.xz,vec2(flat_.z,-flat_.x))*.9,at.y*.022)).x-.5)*upright;
      float grime=smoothstep(.75,.0,at.y)*upright*.3+max(0.,mottle.x+broad.y)*.4;
      vec2 rim=min(vEdge.xy,vEdge.zw-vEdge.xy);
      float corner=min(rim.x,rim.y);
      float relief=0., rough=vCoat.x;
      if(coat==1.){
        diffuseColor.rgb*=1.+broad.x*.5+mottle.y*.5+pores.z*.34+fine.x*.3+streak*.5;
        rough+=pores.x*.12; relief=.9;
      } else if(coat==2.){
        float weave=sin(dot(at,vec3(1900.,0.,1100.)))*sin(at.y*2100.);
        diffuseColor.rgb*=1.+mottle.x*.18+pores.y*.12+weave*.06*(1.-smoothstep(.0004,.0014,texel));
        relief=.55;
      } else if(coat==3.){
        diffuseColor.rgb*=1.+pores.x*.25+streak*.3;
        rough+=mottle.z*.25+fine.y*.1; relief=.12;
      } else if(coat==4.){
        float grainLine=texture2D(field,vec2(dot(at.xz,vec2(1.,1.))*1.7,at.y*.16+at.x*.07)).y-.5;
        diffuseColor.rgb*=1.+grainLine*.7+pores.x*.2;
        rough+=grainLine*.2; relief=.3;
      } else if(coat==6.){
        diffuseColor.rgb*=.62+1.1*(pores.x+.5)*(fine.y+.7);
        relief=2.6;
      } else if(coat<.5){
        diffuseColor.rgb*=1.+broad.x*.24+mottle.x*.2+streak*.55+fine.z*.05;
        rough+=mottle.y*.24+streak*.3+fine.x*.08; relief=.2;
      }
      if(coat!=5.&&coat!=7.){
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.45+vec3(.03,.026,.017),clamp(grime,0.,.55));
        // Edges lose their paint first.
        float bare=smoothstep(.012,.0,corner)*smoothstep(.02,.34,mottle.w+pores.w*.6)*step(coat,.5);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.21,.18),bare*.5);
      }`,
    normal: `
      roughnessFactor=clamp(rough,.05,1.);
      metalnessFactor=vCoat.y;
      {
        vec3 bump=vec3(pores.x*.7+fine.x*.6,pores.y*.7+fine.y*.6,pores.z*.7+fine.z*.6);
        vec3 bent=flat_+(bump-flat_*dot(bump,flat_))*relief*.6*(1.-smoothstep(.004,.03,texel));
        float round_=min(.016,min(vEdge.z,vEdge.w)*.22);
        float show=1.-smoothstep(round_*.7,round_*3.,texel);
        if(show>0.&&vEdge.x<8.){
          vec3 px=dFdx(at), py=dFdy(at);
          vec2 ex=dFdx(vEdge.xy), ey=dFdy(vEdge.xy);
          float det=ex.x*ey.y-ex.y*ey.x;
          if(abs(det)>1e-14){
            vec3 tu=normalize((px*ey.y-py*ex.y)/det), tv=normalize((py*ex.x-px*ey.x)/det);
            vec2 out_=(1.-smoothstep(vec2(0.),vec2(round_),rim))*sign(vEdge.xy-vEdge.zw*.5);
            bent+=(tu*out_.x+tv*out_.y)*.9*show;
          }
        }
        normal=normalize((viewMatrix*vec4(bent,0.)).xyz);
      }`,
    finish: `
      if(vCoat.z>6.5){
        // Warm lamps in the rooms. Some rooms are dark.
        vec3 room=floor(at*vec3(.43,.31,.43)+.5);
        float who=fract(sin(dot(room,vec3(12.9,78.2,37.7)))*43758.5);
        vec2 pane=vEdge.xy/vEdge.zw;
        float bright=mix(.25,1.,who)*(.45+.75*pane.y*pane.y)*(.8+.4*(textureLod(field,sheet*.9,1.).x));
        outgoingLight+=vec3(1.5,.86,.36)*bright*1.35;
      }`,
  });
  material.addEventListener("dispose", () => field.dispose());
  return material;
}

export function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function canvasFont(size: number, weight = 700) {
  return `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
}

export function signTexture(text: string, w = 1024, h = 160) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = "#0e2e22";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#d8b25a";
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#e6c574";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = h * 0.52;
    const spaced = text.split("").join("  ");
    do {
      ctx.font = canvasFont(size, 600);
      size -= 4;
    } while (ctx.measureText(spaced).width > w - 80 && size > 20);
    ctx.fillText(spaced, w / 2, h / 2 + 4);
  });
}
