import * as THREE from "three";
import { BANKS, squash } from "./light";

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
 * The end of a summer night in London: almost dark overhead, a last blue band in the
 * north-west, thin cloud with the light of the town under it, and a few stars.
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
    void main(){
      float phi=(coord.x-.5)*6.2831853, theta=(coord.y-.5)*3.14159265;
      vec3 d=vec3(cos(theta)*sin(phi),sin(theta),cos(theta)*cos(phi));
      float up=max(d.y,0.), west=.5+.5*dot(normalize(d.xz+1e-4),normalize(vec2(-.75,-.66)));
      vec3 sky=mix(vec3(.010,.017,.045),vec3(.034,.062,.15),exp(-up*2.6));
      sky+=vec3(.10,.17,.34)*exp(-up*5.5)*(.25+.75*west*west);
      sky+=vec3(.26,.15,.10)*exp(-up*13.)*(.3+.7*pow(west,4.));
      if(d.y>.012){
        vec3 p=vec3(d.xz/(d.y+.2)*vec2(.9,1.7),0.).xzy;
        float c=smoothstep(.42,.78,fbm(p*.8+4.)*.65+fbm(p*2.3)*.35);
        vec3 cloud=mix(vec3(.05,.05,.07),vec3(.19,.15,.13),exp(-up*3.))*(.7+.6*fbm(p*3.1+9.));
        sky=mix(sky,cloud,c*.75*smoothstep(.012,.1,d.y));
        vec3 cell=floor(d*190.), at=fract(d*190.)-.5;
        float star=hash(cell+3.7);
        sky+=vec3(.8,.88,1.)*step(.9965,star)*smoothstep(.45,.1,length(at))*(1.-c)*.5*smoothstep(.1,.5,d.y);
      }
      sky=mix(sky,vec3(.02,.025,.018),smoothstep(.0,-.05,d.y));
      gl_FragColor=vec4(sky,1.);
    }`,
    {},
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
  // Reflections: the sky and the lamps above a ring of dim stands and the bright grass.
  const room = new THREE.Scene();
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(100, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { panorama: { value: panorama.texture }, banks: { value: BANKS } },
      vertexShader: "varying vec3 ray; void main(){ ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `
      uniform sampler2D panorama;
      uniform vec3 banks[${BANKS.length}];
      varying vec3 ray;
      void main(){
        vec3 d=normalize(ray);
        vec2 at=vec2(atan(d.x,d.z)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
        vec3 c=textureLod(panorama,at,2.).rgb;
        vec3 stands=mix(vec3(.05,.11,.08),vec3(.34,.32,.30),smoothstep(.02,.12,d.y))*mix(1.,.3,smoothstep(.1,.5,d.y));
        c=mix(stands,c,smoothstep(.56,.6,d.y));
        c=mix(vec3(.42,.56,.17)*.9,c,smoothstep(-.03,.0,d.y));
        for(int i=0;i<${BANKS.length};i++) c+=vec3(1.,.96,.88)*26.*smoothstep(.9975,.9992,dot(d,normalize(banks[i]-vec3(0.,1.,0.))));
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
