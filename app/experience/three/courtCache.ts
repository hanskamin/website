import * as THREE from "three";

/**
 * A depth-aware still of the grounds for software WebGL. Players, flags,
 * the net and the live board can move in front of or behind the scenery.
 * Rebuild only after a resize or camera change.
 */
export function createCourtCache(renderer: THREE.WebGLRenderer) {
  const depth = new THREE.DepthTexture(1, 1);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    depthTexture: depth,
    type: THREE.HalfFloatType,
  });
  const copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { colour: { value: target.texture }, depthMap: { value: depth } },
      vertexShader: `
      varying vec2 coord;
      void main(){
        coord = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
      fragmentShader: `
      uniform sampler2D colour, depthMap;
      varying vec2 coord;
      void main(){
        float d=texture2D(depthMap,coord).x;
        gl_FragDepth=d;
        gl_FragColor=texture2D(colour,coord);
        #include <tonemapping_fragment>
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
  ) => {
    renderer.getDrawingBufferSize(size);
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (target.width !== size.x || target.height !== size.y || !matrix.equals(previous)) {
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
    renderer.render(scene, camera);
    scene.remove(copy);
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
