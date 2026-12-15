import * as THREE from "three";
import { HALF_LEN, HALF_W, MATCH_X, MATCH_Z, NET_POST_X, SINGLES_W } from "./constants";

export function randomSource(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Broad mowing bands, fine ryegrass and the exposed soil of the second
// Sunday. All noise is seeded so a match has the same footing on reload.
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
      return 1.-smoothstep(-edge,edge,abs(d)-max(w,.6*edge)-grit);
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
    float z=a.y-${HALF_LEN};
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
            stripe(min(abs(a.x-${SINGLES_W}),abs(a.x-${HALF_W})),.026,grit)*step(a.y,11.9));
    paint=max(paint,stripe(a.y-6.4,.026,grit)*step(a.x,4.13));
    paint=max(paint,stripe(p.x,.026,grit)*max(step(a.y,6.41),step(abs(a.y-11.8),.07)));
    turf=mix(turf,vec3(.89,.89,.82)*(1.+coarse*.48),paint*.96);
    float edge=min(${MATCH_X}-a.x,${MATCH_Z}-a.y);
    float shade=.57+.43*smoothstep(0.,3.8,edge);
    shade*=1.-.38*exp(-edge*edge*10.);
    shade*=1.-.16*exp(-p.y*p.y*4.)*step(a.x,${NET_POST_X}+.12);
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
