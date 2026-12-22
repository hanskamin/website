import * as THREE from "three";

/** Fast things on this layer leave a streak while the shutter is open. */
export const BLURRED = 3;

/**
 * Screen velocity of the players, the racquets and the ball. It keeps the pose of
 * the previous frame, including the skeleton.
 */
export function createMotion(renderer: THREE.WebGLRenderer) {
  const models = new Map<THREE.Object3D, THREE.Matrix4>();
  const poses = new Map<THREE.Skeleton, THREE.DataTexture>();
  const still = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      depthMap: { value: null },
      now: { value: new THREE.Matrix4() },
      before: { value: new THREE.Matrix4() },
      lastModel: { value: new THREE.Matrix4() },
      lastBones: { value: still },
    },
    vertexShader: `
    #include <common>
    #include <skinning_pars_vertex>
    uniform mat4 now, before, lastModel;
    uniform highp sampler2D lastBones;
    varying vec4 here, there;
    #ifdef USE_SKINNING
    mat4 lastBone(float i){
      int size=textureSize(lastBones,0).x, j=int(i)*4, x=j%size, y=j/size;
      return mat4(texelFetch(lastBones,ivec2(x,y),0),texelFetch(lastBones,ivec2(x+1,y),0),
                  texelFetch(lastBones,ivec2(x+2,y),0),texelFetch(lastBones,ivec2(x+3,y),0));
    }
    #endif
    void main(){
      vec3 transformed=position;
      vec4 old=vec4(position,1.);
      #ifdef USE_SKINNING
        old=lastBone(skinIndex.x)*old*skinWeight.x+lastBone(skinIndex.y)*old*skinWeight.y
           +lastBone(skinIndex.z)*old*skinWeight.z+lastBone(skinIndex.w)*old*skinWeight.w;
      #endif
      #include <skinbase_vertex>
      #include <skinning_vertex>
      here=now*modelMatrix*vec4(transformed,1.);
      there=before*lastModel*vec4(old.xyz,1.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);
    }`,
    fragmentShader: `
    uniform highp sampler2D depthMap;
    varying vec4 here, there;
    void main(){
      float d=texelFetch(depthMap,min(ivec2(gl_FragCoord.xy)*2,textureSize(depthMap,0)-1),0).r;
      if(gl_FragCoord.z>d+.00012+fwidth(gl_FragCoord.z)) discard;
      gl_FragColor=vec4((here.xy/here.w-there.xy/there.w)*.5,0.,1.);
    }`,
  });
  material.onBeforeRender = (_r, _s, _c, _g, object) => {
    const u = material.uniforms;
    u.lastModel.value = models.get(object) ?? object.matrixWorld;
    const { skeleton } = object as THREE.SkinnedMesh;
    u.lastBones.value = (skeleton && (poses.get(skeleton) ?? skeleton.boneTexture)) || still;
    material.uniformsNeedUpdate = true;
  };
  const eye = new THREE.PerspectiveCamera();
  return {
    draw(
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      depth: THREE.Texture,
      out: THREE.WebGLRenderTarget,
      now: THREE.Matrix4,
      before: THREE.Matrix4,
    ) {
      material.uniforms.depthMap.value = depth;
      material.uniforms.now.value.copy(now);
      material.uniforms.before.value.copy(before);
      eye.copy(camera, false);
      eye.layers.set(BLURRED);
      const colour = renderer.getClearColor(new THREE.Color());
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(out);
      scene.overrideMaterial = material;
      renderer.render(scene, eye);
      scene.overrideMaterial = null;
      renderer.setClearColor(colour, alpha);
    },
    /** Remember this frame. */
    keep(roots: THREE.Object3D[]) {
      for (const root of roots)
        root.traverse((o) => {
          if (!o.layers.isEnabled(BLURRED)) return;
          let m = models.get(o);
          if (!m) models.set(o, (m = new THREE.Matrix4()));
          m.copy(o.matrixWorld);
          // Each pose has its own texture for a few frames.
          const { skeleton } = o as THREE.SkinnedMesh;
          if (skeleton?.boneTexture) poses.set(skeleton, skeleton.boneTexture);
        });
    },
    dispose() {
      material.dispose();
      still.dispose();
    },
  };
}
