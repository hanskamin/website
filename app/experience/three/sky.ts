import * as THREE from "three";
import { SUN, squash } from "./light";

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
    varying vec2 coord;
    void main(){ coord=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader,
  });

/**
 * An English summer sky: blue overhead, a pale horizon and broken cumulus lit by
 * the same sun as the court. The clouds are drawn once into a panorama.
 */
export function createSky(renderer: THREE.WebGLRenderer) {
  const panorama = new THREE.WebGLRenderTarget(2048, 1024, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: false,
  });
  panorama.texture.wrapS = THREE.RepeatWrapping;
  const paint = pass(
    `
    uniform vec3 sun;
    varying vec2 coord;
    float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float noise(vec3 x){
      vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
      return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
    }
    float fbm(vec3 p){
      float v=0., a=.5;
      for(int i=0;i<6;i++){ v+=a*noise(p); p=p*2.03+vec3(1.7,.3,4.1); a*=.5; }
      return v;
    }
    float cover(vec3 p){
      float body=fbm(p*.62+4.), shape=fbm(p*1.9);
      return clamp((body*.62+shape*.5-.555)*5.2,0.,1.);
    }
    void main(){
      float phi=(coord.x-.5)*6.2831853, theta=(coord.y-.5)*3.14159265;
      vec3 d=vec3(cos(theta)*sin(phi),sin(theta),cos(theta)*cos(phi));
      float up=max(d.y,0.), mu=dot(d,sun);
      float air=exp(-up*3.4);
      vec3 sky=mix(vec3(.17,.40,.98),vec3(1.02,1.23,1.42),air);
      sky*=.82+.3*pow(max(mu,0.),3.);
      sky+=vec3(1.5,1.18,.8)*(.34*pow(max(mu,0.),9.)+1.3*pow(max(mu,0.),70.));
      sky+=vec3(1.,.82,.6)*.34*exp(-up*9.)*(.5+.5*mu);
      if(d.y>.012){
        vec3 p=vec3(d.xz/(d.y+.16)*1.25,0.).xzy;
        float c=cover(p);
        float toward=cover(p+vec3(sun.x,.12,sun.z)*.17);
        float thick=smoothstep(0.,1.,c);
        float shade=exp(-toward*1.55)*.86+.14;
        vec3 lit=vec3(5.6,5.05,4.35)*shade*(.72+.9*pow(max(mu,0.),5.));
        vec3 cloud=lit+vec3(.92,1.1,1.36)*(.62+.38*(1.-thick));
        float veil=.17*smoothstep(.42,.8,fbm(vec3(d.xz/(d.y+.3)*vec2(1.1,4.2),9.)));
        sky=mix(sky,vec3(2.2,2.3,2.4),veil);
        sky=mix(sky,cloud,smoothstep(.02,.62,c)*smoothstep(.012,.15,d.y)*.94);
      }
      sky=mix(sky,vec3(.2,.27,.11),smoothstep(.0,-.05,d.y));
      gl_FragColor=vec4(sky,1.);
    }`,
    { sun: { value: SUN } },
  );
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), paint);
  quad.frustumCulled = false;
  const stage = new THREE.Scene();
  stage.add(quad);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(panorama);
  renderer.render(stage, new THREE.Camera());
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  paint.dispose();

  const opacity = { value: 1 };
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    transparent: true,
    uniforms: { panorama: { value: panorama.texture }, opacity },
    vertexShader: `
    varying vec3 ray;
    void main(){
      ray=position;
      vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);
      gl_Position=p.xyww;
    }`,
    fragmentShader: `
    uniform sampler2D panorama;
    uniform float opacity;
    varying vec3 ray;
    void main(){
      vec3 d=normalize(ray);
      vec2 at=vec2(atan(d.x,d.z)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
      gl_FragColor=vec4(textureLod(panorama,at,0.).rgb,1.);
      ${squash()}
      gl_FragColor*=opacity;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), material);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  // Reflections: the sky above a ring of shaded stands and the grass.
  const room = new THREE.Scene();
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(100, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { panorama: { value: panorama.texture }, sun: { value: SUN } },
      vertexShader: "varying vec3 ray; void main(){ ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `
      uniform sampler2D panorama;
      uniform vec3 sun;
      varying vec3 ray;
      void main(){
        vec3 d=normalize(ray);
        vec2 at=vec2(atan(d.x,d.z)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
        vec3 c=textureLod(panorama,at,2.).rgb;
        float facing=max(dot(normalize(vec3(-d.x,.3,-d.z)),sun),0.);
        vec3 stands=mix(vec3(.05,.1,.075),vec3(.42,.4,.37),smoothstep(.02,.12,d.y))*(.35+2.1*facing);
        c=mix(stands,c,smoothstep(.56,.6,d.y));
        c=mix(vec3(.42,.56,.17)*1.1,c,smoothstep(-.03,.0,d.y));
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  room.add(shell);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = pmrem.fromScene(room, 0, 0.1, 200);
  pmrem.dispose();
  shell.geometry.dispose();
  shell.material.dispose();

  return {
    dome,
    reflections: reflections.texture,
    opacity,
    panorama: panorama.texture,
    dispose() {
      panorama.dispose();
      reflections.dispose();
      dome.geometry.dispose();
      material.dispose();
    },
  };
}
