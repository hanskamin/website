import * as THREE from "three";

/**
 * A depth-aware still of the grounds for software WebGL. Players, flags,
 * the net and the live board can move in front of or behind the scenery.
 * Rebuild only after a resize or camera change.
 */
export function createCourtCache(renderer: THREE.WebGLRenderer) {
  const blur = { value: 0 };
  const depth = new THREE.DepthTexture(1, 1);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    depthTexture: depth,
    colorSpace: THREE.SRGBColorSpace,
  });
  const copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { blur, colour: { value: target.texture }, depthMap: { value: depth } },
      vertexShader: `
      varying vec2 coord;
      void main(){
        coord = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
      fragmentShader: `
      uniform sampler2D colour, depthMap;
      uniform float blur;
      varying vec2 coord;
      void main(){
        float d=texture2D(depthMap,coord).x;
        gl_FragDepth=d;
        vec4 light=texture2D(colour,coord);
        // Focus on the server during the introduction. Only the background
        // is sampled here, so no foreground silhouette bleeds into the rows.
        float radius=blur*smoothstep(.953,.99,d);
        if(radius>.1){
          vec2 pixel=radius/vec2(textureSize(colour,0));
          vec2 direction=vec2(1.,0.);
          for(int i=1;i<=16;i++){
            direction=mat2(-.737,.676,-.676,-.737)*direction;
            light+=texture2D(colour,coord+pixel*direction*sqrt(float(i)/16.));
          }
          light/=17.;
        }
        gl_FragColor=light;
        #include <colorspace_fragment>
      }`,
    }),
  );
  copy.frustumCulled = false;
  copy.renderOrder = -100;
  const size = new THREE.Vector2();
  const matrix = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  const render = (
    scene: THREE.Scene,
    camera: THREE.Camera,
    grounds: THREE.Group,
    movers: THREE.Group,
    focus = 0,
    refresh = false,
  ) => {
    renderer.getDrawingBufferSize(size);
    blur.value = focus * size.y * 0.0046;
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (refresh || target.width !== size.x || target.height !== size.y || !matrix.equals(previous)) {
      previous.copy(matrix);
      target.setSize(size.x, size.y);
      movers.visible = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      movers.visible = true;
    }
    grounds.visible = false;
    scene.add(copy);
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, camera);
    scene.remove(copy);
    renderer.shadowMap.autoUpdate = true;
    grounds.visible = true;
  };
  return {
    render,
    invalidate() {
      previous.identity();
    },
    dispose() {
      copy.geometry.dispose();
      copy.material.dispose();
      target.dispose();
    },
  };
}
