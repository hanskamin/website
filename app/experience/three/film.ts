import * as THREE from "three";
import { SUN, light, unsquash } from "./light";

// Everything between the lit scene and the screen: contact occlusion, haze,
// bloom, focus, shutter blur and the film curve.

type Quality = { samples: number; occlusion: boolean; haze: boolean; blur: boolean; focus: boolean };
export type Shot = {
  /** 0 is the miniature on the page, 1 is the match. */
  play: number;
  /** Distance to the subject in metres, and the strength of the lens blur. */
  focus: number;
  aperture: number;
  /** Seconds since the last frame. Zero turns off the shutter blur. */
  dt: number;
  cut: boolean;
};

const vertexShader = `
out vec2 coord;
void main(){
  coord=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(coord*2.-1.,0.,1.);
}`;

const head = `
precision highp float;
precision highp int;
precision highp sampler3D;
in vec2 coord;
`;
const space = `
uniform highp sampler2D depthMap;
uniform mat4 unproject;
uniform vec2 clip;
vec3 viewAt(vec2 c,float d){ vec4 p=unproject*vec4(vec3(c,d)*2.-1.,1.); return p.xyz/p.w; }
// Low-resolution passes read one exact texel. A lookup between texels makes stripes.
vec2 centre(ivec2 cell){ return (vec2(min(cell*2,textureSize(depthMap,0)-1))+.5)/vec2(textureSize(depthMap,0)); }
float depthOf(ivec2 cell){ return texelFetch(depthMap,min(cell*2,textureSize(depthMap,0)-1),0).r; }
float metres(float d){ return clip.x*clip.y/(clip.y-d*(clip.y-clip.x)); }
float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
`;

export function createFilm(renderer: THREE.WebGLRenderer, quality: Quality) {
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
  const quad = new THREE.Mesh(triangle);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  stage.matrixWorldAutoUpdate = false;
  const lens = new THREE.Camera();
  const made: { dispose(): void }[] = [triangle];

  const target = (options: THREE.RenderTargetOptions = {}) => {
    const t = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      ...options,
    });
    made.push(t);
    return t;
  };
  const pass = (fragment: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: "precision highp float;\n" + vertexShader,
      fragmentShader: head + fragment,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    made.push(m);
    return m;
  };
  const run = (material: THREE.Material, out: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(out);
    renderer.render(stage, lens);
  };

  const depth = new THREE.DepthTexture(1, 1, THREE.FloatType);
  depth.minFilter = depth.magFilter = THREE.NearestFilter;
  const scene = target({ depthBuffer: true, depthTexture: depth, samples: quality.samples });
  const air = target();
  const airSoft = target();
  const plate = target();
  const near = target();
  const bokeh = target();
  const sharp = target();
  const speed = target({ depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const tiles = target({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const tileMax = target({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const chain = Array.from({ length: 6 }, () => target());
  const rise = Array.from({ length: 5 }, () => target());

  const u = {
    depthMap: { value: depth as THREE.Texture },
    unproject: { value: new THREE.Matrix4() },
    clip: { value: new THREE.Vector2(0.3, 900) },
    size: { value: new THREE.Vector2(1, 1) },
    play: { value: 0 },
  };
  const world = { value: new THREE.Matrix4() };

  // ── Occlusion in rgb-free alpha, haze in rgb ───────────────────────────
  const airPass = pass(
    `${space}
    uniform mat4 world;
    uniform vec2 size;
    uniform float play;
    uniform highp sampler2D staticShade;
    uniform mat4 staticMatrix;
    uniform vec3 sunDir;
    out vec4 colour;
    void main(){
      ivec2 cell=ivec2(gl_FragCoord.xy);
      vec2 full=vec2(textureSize(depthMap,0)), coord=centre(cell);
      float d=depthOf(cell);
      vec3 p=viewAt(coord,min(d,.999999));
      float turn=dither(gl_FragCoord.xy);
      float open=1.;
      ${
        quality.occlusion
          ? `
      if(d<.99999){
        // Normals come from the depth buffer. Use the nearer neighbour on each side.
        vec2 px=1./vec2(textureSize(depthMap,0));
        vec3 r=viewAt(coord+vec2(px.x,0.),textureLod(depthMap,coord+vec2(px.x,0.),0.).r)-p;
        vec3 l=p-viewAt(coord-vec2(px.x,0.),textureLod(depthMap,coord-vec2(px.x,0.),0.).r);
        vec3 t=viewAt(coord+vec2(0.,px.y),textureLod(depthMap,coord+vec2(0.,px.y),0.).r)-p;
        vec3 b=p-viewAt(coord-vec2(0.,px.y),textureLod(depthMap,coord-vec2(0.,px.y),0.).r);
        vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(b.z)<abs(t.z)?b:t));
        float reach=mix(2.6,.62,play);
        float scale=reach*.5/(-p.z*unproject[1][1]);
        float total=0.;
        vec3 v=normalize(-p);
        for(int s=0;s<3;s++){
          float a=(float(s)+turn)*1.0471976;
          vec2 dir=vec2(cos(a)*size.y/size.x,sin(a));
          vec2 lift=vec2(-1.);
          vec3 slice=vec3(cos(a),sin(a),0.);
          vec3 axis=normalize(cross(slice,v));
          vec3 tangent=cross(v,axis);
          vec3 flat_=n-axis*dot(n,axis);
          float len=length(flat_);
          float gamma=sign(dot(flat_,tangent))*acos(clamp(dot(flat_,v)/max(len,1e-4),-1.,1.));
          for(int i=0;i<4;i++){
            float q=(float(i)+fract(turn*7.+float(s)*.37))/4.;
            float rad=max(scale*q*q,2.5*float(i+1)/size.y*.5);
            for(int side=0;side<2;side++){
              vec2 c=coord+dir*rad*(side==0?-1.:1.);
              if(c.x<0.||c.x>1.||c.y<0.||c.y>1.) continue;
              c=(floor(c*full)+.5)/full;
              vec3 w=viewAt(c,textureLod(depthMap,c,0.).r)-p;
              float far=length(w);
              float h=mix(-1.,dot(w,v)/max(far,1e-4),clamp(1.6-1.6*far/reach,0.,1.));
              if(side==0) lift.x=max(lift.x,h); else lift.y=max(lift.y,h);
            }
          }
          float h1=-acos(clamp(lift.x,-1.,1.)), h2=acos(clamp(lift.y,-1.,1.));
          h1=gamma+max(h1-gamma,-1.5707963); h2=gamma+min(h2-gamma,1.5707963);
          float sg=sin(gamma), cg=cos(gamma);
          total+=len*.25*((-cos(2.*h1-gamma)+cg+2.*h1*sg)+(-cos(2.*h2-gamma)+cg+2.*h2*sg));
        }
        open=clamp(total/3.,0.,1.);
      }`
          : ""
      }
      vec3 haze=vec3(0.);
      ${
        quality.haze
          ? `
      if(play>.01){
        // Dust and pollen in the sun. March to the surface and count the lit air.
        vec3 eye=world[3].xyz, end=(world*vec4(p,1.)).xyz;
        vec3 ray=end-eye;
        float far=min(length(ray),64.);
        ray=normalize(ray);
        float lit=0.;
        for(int i=0;i<14;i++){
          vec3 x=eye+ray*far*(float(i)+turn)/14.;
          vec3 q=(staticMatrix*vec4(x,1.)).xyz;
          float inside=step(-1.,x.y)*exp(-max(x.y,0.)*.07);
          lit+=inside*((any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))?1.:step(q.z,textureLod(staticShade,q.xy,0.).r));
        }
        float mu=dot(ray,sunDir), g=.62;
        float lobe=(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.0796;
        haze=vec3(1.,.86,.66)*lit/14.*far*(lobe*.0105+.0003)*play;
        haze+=vec3(.55,.68,.85)*far*.00034*play;
      }`
          : ""
      }
      colour=vec4(haze,open);
    }`,
    { ...u, world, staticShade: light.staticShade, staticMatrix: light.staticMatrix, sunDir: { value: SUN } },
  );
  const soften = pass(
    `${space}
    uniform sampler2D image;
    out vec4 colour;
    void main(){
      ivec2 here=ivec2(gl_FragCoord.xy), last=textureSize(image,0)-1;
      float z=metres(depthOf(here)), total=0.;
      colour=vec4(0.);
      for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){
        ivec2 c=clamp(here+ivec2(x,y),ivec2(0),last);
        float w=(abs(x)==2?.5:1.)*(abs(y)==2?.5:1.)/(.02+abs(metres(depthOf(c))-z)/z*6.);
        colour+=texelFetch(image,c,0)*w; total+=w;
      }
      colour/=total;
    }`,
    { ...u, image: { value: air.texture } },
  );
  const develop = pass(
    `${space}
    uniform sampler2D image, airMap;
    uniform float play;
    out vec4 colour;
    ${unsquash}
    void main(){
      vec4 c=textureLod(image,coord,0.);
      vec3 light_=c.a>0.?expand(c.rgb/c.a):vec3(0.);
      ${
        quality.occlusion || quality.haze
          ? `
      float z=metres(textureLod(depthMap,coord,0.).r);
      vec2 cells=vec2(textureSize(airMap,0)), at=coord*cells-.5, f=fract(at);
      vec4 air=vec4(0.); float total=0.;
      for(int x=0;x<2;x++) for(int y=0;y<2;y++){
        ivec2 q=clamp(ivec2(floor(at))+ivec2(x,y),ivec2(0),ivec2(cells)-1);
        float w=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y)+.001;
        w/=.01+abs(metres(depthOf(q))-z)/z;
        air+=texelFetch(airMap,q,0)*w; total+=w;
      }
      air/=total;
      // Sunlit surfaces keep most of their light in a crease.
      float bright=dot(light_,vec3(.2126,.7152,.0722));
      float open=mix(air.a,1.,.55*smoothstep(.5,2.6,bright));
      vec3 tint=max(vec3(open),1.-(1.-open)*vec3(.92,1.,1.04));
      light_=light_*tint+air.rgb*c.a;`
          : ""
      }
      colour=vec4(min(light_,vec3(60.))*c.a,c.a);
    }`,
    { ...u, image: { value: scene.texture }, airMap: { value: airSoft.texture } },
  );

  // ── Lens ───────────────────────────────────────────────────────────────
  const focusAt = { value: new THREE.Vector2(10, 0) };
  const confusion = `
    uniform vec2 focusAt;
    float circle(float z){ return clamp(focusAt.y*(z-focusAt.x)/z,-1.,1.); }`;
  const halve = pass(
    `${space}${confusion}
    uniform sampler2D image;
    out vec4 colour;
    void main(){
      vec2 px=.5/vec2(textureSize(image,0));
      vec4 sum=vec4(0.); float most=0.,total=0.;
      for(int i=0;i<4;i++){
        vec2 c=coord+(vec2(i&1,i>>1)*2.-1.)*px;
        float z=metres(textureLod(depthMap,c,0.).r), k=circle(z);
        vec3 s=textureLod(image,c,0.).rgb;
        float w=1./(1.+max(s.r,max(s.g,s.b))*.4);
        sum+=vec4(s,1.)*w; total+=w;
        if(abs(k)>abs(most)) most=k;
      }
      colour=vec4(sum.rgb/total,most);
    }`,
    { ...u, focusAt, image: { value: plate.texture } },
  );
  const gather = pass(
    `
    uniform sampler2D image;
    uniform vec2 size;
    out vec4 colour;
    float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
    void main(){
      vec4 here=textureLod(image,coord,0.);
      float turn=dither(gl_FragCoord.xy)*6.2831853, limit=.0125;
      vec3 sum=here.rgb; float total=1., front=max(0.,-here.a);
      for(int i=0;i<40;i++){
        float r=sqrt((float(i)+.5)/40.), a=float(i)*2.39996323+turn;
        vec2 c=coord+r*limit*vec2(cos(a)*size.y/size.x,sin(a));
        vec4 s=textureLod(image,c,0.);
        // A sample counts when its own disc covers this pixel. Blur behind the
        // subject must not leak over a sharp edge in front of it.
        float k=s.a>here.a?min(abs(s.a),abs(here.a)):abs(s.a);
        float w=smoothstep(r-.12,r+.06,k);
        w*=1.+.35*smoothstep(1.5,8.,max(s.r,max(s.g,s.b)));
        sum+=s.rgb*w; total+=w;
        front=max(front,step(s.a,-.02)*w*-s.a);
      }
      colour=vec4(sum/total,max(abs(here.a),front));
    }`,
    { ...u, image: { value: near.texture } },
  );
  const refocus = pass(
    `
    uniform sampler2D image, soft;
    out vec4 colour;
    void main(){
      colour=textureLod(image,coord,0.);
      // A small tent removes the pattern of the sample turns.
      vec2 px=1./vec2(textureSize(soft,0)); vec4 b=vec4(0.);
      for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) b+=textureLod(soft,coord+vec2(x,y)*px,0.)*float((2-abs(x))*(2-abs(y)));
      b/=16.;
      colour.rgb=mix(colour.rgb,b.rgb,smoothstep(.05,.2,b.a));
    }`,
    { image: { value: plate.texture }, soft: { value: bokeh.texture } },
  );

  // ── Shutter ────────────────────────────────────────────────────────────
  const previous = { value: new THREE.Matrix4() };
  const shutter = { value: 0 };
  const flow = pass(
    `${space}
    uniform mat4 world, previous;
    uniform vec2 size;
    uniform float shutter;
    uniform sampler2D movers;
    out vec4 colour;
    void main(){
      // Half resolution is enough, because this data only steers a blur.
      ivec2 cell=ivec2(gl_FragCoord.xy);
      vec2 coord=centre(cell);
      float d=depthOf(cell);
      vec4 m=texelFetch(movers,cell,0);
      vec2 v;
      if(m.a>.5) v=m.xy;
      else { vec4 q=previous*world*vec4(viewAt(coord,min(d,.99999)),1.); v=coord-(q.xy/q.w*.5+.5); }
      v*=shutter;
      vec2 px=v*size; float len=length(px), top=size.y*.045;
      if(len>top) v*=top/len;
      colour=vec4(v,metres(d),1.);
    }`,
    { ...u, world, previous, shutter, movers: { value: speed.texture } },
  );
  const flowMap = target({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const tilePass = pass(
    `
    uniform sampler2D image;
    out vec4 colour;
    void main(){
      ivec2 full=textureSize(image,0), base=ivec2(gl_FragCoord.xy)*8;
      vec2 best=vec2(0.);
      for(int x=0;x<8;x++) for(int y=0;y<8;y++){
        vec2 v=texelFetch(image,min(base+ivec2(x,y),full-1),0).xy;
        if(dot(v,v)>dot(best,best)) best=v;
      }
      colour=vec4(best,0.,1.);
    }`,
    { image: { value: flowMap.texture } },
  );
  const spread = pass(
    `
    uniform sampler2D image;
    out vec4 colour;
    void main(){
      vec2 best=vec2(0.);
      ivec2 full=textureSize(image,0);
      for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){
        vec2 v=texelFetch(image,clamp(ivec2(gl_FragCoord.xy)+ivec2(x,y),ivec2(0),full-1),0).xy;
        if(dot(v,v)>dot(best,best)) best=v;
      }
      colour=vec4(best,0.,1.);
    }`,
    { image: { value: tiles.texture } },
  );
  const smear = pass(
    `
    uniform sampler2D image, flowMap, tileMax;
    uniform vec2 size;
    out vec4 colour;
    float dither(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
    void main(){
      colour=textureLod(image,coord,0.);
      vec2 top=textureLod(tileMax,coord,0.).xy;
      float len=length(top*size);
      if(len<.7) return;
      vec3 own=textureLod(flowMap,coord,0.).xyz;
      float mine=length(own.xy*size);
      float jitter=dither(gl_FragCoord.xy)-.5;
      vec4 sum=colour; float total=1.;
      for(int i=0;i<14;i++){
        float t=(float(i)+.5+jitter)/14.-.5;
        // Alternate between the fastest nearby motion and the motion of this pixel.
        vec2 dir=(i&1)==1&&mine>.5?own.xy:top;
        vec2 c=coord+dir*t;
        vec3 there=textureLod(flowMap,c,0.).xyz;
        float dist=abs(t)*length(dir*size), theirs=length(there.xy*size)*.5;
        float ahead=clamp(1.-(there.z-own.z)*5.,0.,1.), behind=clamp(1.-(own.z-there.z)*5.,0.,1.);
        float w=ahead*smoothstep(dist-1.,dist+1.,theirs+.5)+behind*smoothstep(dist-1.,dist+1.,mine*.5+.5);
        w=min(w,1.);
        sum+=textureLod(image,c,0.)*w; total+=w;
      }
      colour=sum/total;
    }`,
    { ...u, image: { value: plate.texture }, flowMap: { value: flowMap.texture }, tileMax: { value: tileMax.texture } },
  );

  // ── Bloom ──────────────────────────────────────────────────────────────
  const down = pass(
    `
    uniform sampler2D image;
    uniform float first;
    out vec4 colour;
    vec4 tap(vec2 o){ vec4 c=textureLod(image,coord+o/vec2(textureSize(image,0)),0.); if(first>.5) c/=1.+max(c.r,max(c.g,c.b))*.12; return c; }
    void main(){
      colour=tap(vec2(0.))*.125;
      colour+=(tap(vec2(-1.,-1.))+tap(vec2(1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,1.)))*.125;
      colour+=(tap(vec2(-2.,0.))+tap(vec2(2.,0.))+tap(vec2(0.,-2.))+tap(vec2(0.,2.)))*.0625;
      colour+=(tap(vec2(-2.,-2.))+tap(vec2(2.,-2.))+tap(vec2(-2.,2.))+tap(vec2(2.,2.)))*.03125;
    }`,
    { image: { value: null }, first: { value: 0 } },
  );
  const lift = pass(
    `
    uniform sampler2D image, base;
    out vec4 colour;
    void main(){
      vec2 px=1./vec2(textureSize(image,0));
      vec4 s=textureLod(image,coord,0.)*4.;
      for(int i=0;i<4;i++){ vec2 o=vec2(i&1,i>>1)*2.-1.; s+=textureLod(image,coord+o*px,0.); }
      s+=2.*(textureLod(image,coord+vec2(px.x,0.),0.)+textureLod(image,coord-vec2(px.x,0.),0.)+textureLod(image,coord+vec2(0.,px.y),0.)+textureLod(image,coord-vec2(0.,px.y),0.));
      colour=mix(textureLod(base,coord,0.),s/16.,.58);
    }`,
    { image: { value: null }, base: { value: null } },
  );

  // ── Print ──────────────────────────────────────────────────────────────
  const print = pass(
    `
    uniform sampler2D image, bloom;
    uniform vec2 size;
    uniform float play, exposure, clock;
    out vec4 colour;
    vec3 agx(vec3 c){
      c=mat3(.842479062,.0423282423,.0423756549,.0784336,.878468636,.0784336,.0792237451,.0791661275,.879142974)*c;
      c=clamp((log2(max(c,1e-10))+12.47393)/16.5,0.,1.);
      vec3 a=c*c, b=a*a;
      c=15.5*b*a-40.14*b*c+31.96*b-6.868*a*c+.4298*a+.1191*c-.00232;
      // More contrast and colour than the neutral curve, close to a sports broadcast.
      float grey=dot(c,vec3(.2126,.7152,.0722));
      // The miniature on the page keeps more light in the shade.
      c=pow(max(c,0.),mix(vec3(1.07,1.06,1.05),vec3(1.24,1.225,1.2),play));
      grey=pow(max(grey,0.),mix(1.06,1.225,play));
      c=grey+(c-grey)*mix(1.24,1.33,play);
      c=mat3(1.19687901,-.0528968518,-.0529716355,-.0980208811,1.15190313,-.0980434501,-.0990297441,-.0989611768,1.15107367)*c;
      return clamp(c,0.,1.);
    }
    float grain(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){
      vec2 px=1./size, mid=coord-.5;
      vec4 c=textureLod(image,coord,0.);
      if(play>.5){
        // A long lens separates the colours slightly at the corners.
        vec2 fringe=mid*dot(mid,mid)*.0011*play;
        c.r=textureLod(image,coord+fringe,0.).r;
        c.b=textureLod(image,coord-fringe,0.).b;
      }
      vec3 ring=textureLod(image,coord+vec2(px.x,0.),0.).rgb+textureLod(image,coord-vec2(px.x,0.),0.).rgb
              +textureLod(image,coord+vec2(0.,px.y),0.).rgb+textureLod(image,coord-vec2(0.,px.y),0.).rgb;
      vec3 detail=c.rgb-ring*.25;
      vec3 top=vec3(.16)*(c.rgb+.04);
      c.rgb+=clamp(detail*.32,-top,top);
      vec4 b=textureLod(bloom,coord,0.);
      c.rgb=mix(c.rgb,b.rgb,mix(.02,.055,play));
      float a=clamp(c.a,0.,1.);
      vec3 light_=max(c.rgb,0.)/max(a,1e-3);
      light_*=exposure*(1.-play*.42*pow(dot(mid,mid)*1.9,1.35));
      vec3 out_=agx(light_);
      float noise=grain(gl_FragCoord.xy+fract(clock)*391.)+grain(gl_FragCoord.xy*1.37+fract(clock*1.7)*271.)-1.;
      float mid_=dot(out_,vec3(.3333));
      out_+=noise*(.0055+.017*play*sqrt(max(mid_*(1.-mid_),0.)));
      colour=vec4(clamp(out_,0.,1.)*a,a);
    }`,
    {
      ...u,
      image: { value: null },
      bloom: { value: rise[0].texture },
      exposure: { value: 0.74 },
      clock: light.clock,
    },
  );

  const size = new THREE.Vector2();
  const last = new THREE.Vector2();
  const now = new THREE.Matrix4();
  let fresh = true;
  const resize = () => {
    renderer.getDrawingBufferSize(size);
    if (size.equals(last)) return;
    last.copy(size);
    fresh = true;
    const { x: w, y: h } = size;
    const part = (n: number) => [Math.max(1, Math.ceil(w / n)), Math.max(1, Math.ceil(h / n))] as const;
    scene.setSize(w, h);
    plate.setSize(w, h);
    sharp.setSize(w, h);
    for (const t of [air, airSoft, near, bokeh]) t.setSize(...part(2));
    if (quality.blur) {
      speed.setSize(...part(2));
      flowMap.setSize(...part(2));
      tiles.setSize(...part(16));
      tileMax.setSize(...part(16));
    }
    chain.forEach((t, i) => t.setSize(...part(2 ** (i + 1))));
    rise.forEach((t, i) => t.setSize(...part(2 ** (i + 1))));
    u.size.value.copy(size);
  };

  return {
    target: scene,
    print,
    /** Fewer samples at each edge, for a graphics card that cannot follow. */
    relax() {
      if (scene.samples <= 2) return false;
      scene.samples = 2;
      scene.dispose();
      return true;
    },
    /** Draw `stage`, then develop it onto the canvas. */
    render(
      world3d: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      shot: Shot,
      motion?: (depth: THREE.Texture, out: THREE.WebGLRenderTarget, view: THREE.Matrix4, before: THREE.Matrix4) => void,
    ) {
      resize();
      const auto = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setRenderTarget(scene);
      renderer.render(world3d, camera);

      u.unproject.value.copy(camera.projectionMatrixInverse);
      u.clip.value.set(camera.near, camera.far);
      u.play.value = shot.play;
      world.value.copy(camera.matrixWorld);
      now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (fresh || shot.cut) previous.value.copy(now);

      if (quality.occlusion || quality.haze) {
        run(airPass, air);
        run(soften, airSoft);
      }
      run(develop, plate);
      let image = plate;
      if (quality.focus && shot.aperture > 0.002) {
        focusAt.value.set(shot.focus, shot.aperture);
        halve.uniforms.image.value = image.texture;
        run(halve, near);
        run(gather, bokeh);
        refocus.uniforms.image.value = image.texture;
        run(refocus, sharp);
        image = sharp;
      }
      if (quality.blur && motion && shot.dt > 0 && !fresh && !shot.cut) {
        motion(depth, speed, now, previous.value);
        shutter.value = Math.min(1.4, 1 / 85 / shot.dt);
        run(flow, flowMap);
        run(tilePass, tiles);
        run(spread, tileMax);
        const out = image === plate ? sharp : plate;
        smear.uniforms.image.value = image.texture;
        run(smear, out);
        image = out;
      }
      previous.value.copy(now);
      fresh = false;

      chain.forEach((t, i) => {
        down.uniforms.image.value = i ? chain[i - 1].texture : image.texture;
        down.uniforms.first.value = i ? 0 : 1;
        run(down, t);
      });
      for (let i = rise.length - 1; i >= 0; i--) {
        lift.uniforms.image.value = (i === rise.length - 1 ? chain[i + 1] : rise[i + 1]).texture;
        lift.uniforms.base.value = chain[i].texture;
        run(lift, rise[i]);
      }
      print.uniforms.image.value = image.texture;
      run(print, null);
      renderer.autoClear = auto;
    },
    dispose: () => made.forEach((m) => m.dispose()),
  };
}
