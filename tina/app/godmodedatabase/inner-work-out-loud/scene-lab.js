export function addSceneLab(doc) {
  const lab = doc.createElement('section');
  lab.id = 'scene-lab';
  lab.innerHTML = '<h2>3D scene lab</h2><p>Load the public Spark sample, then click it to test an animated turn.</p><button type="button">Load scene</button><p role="status"></p><div></div>';
  lab.style.cssText = 'margin:2rem 0;padding:1rem;border:1px solid #435362;border-radius:1rem';
  const mount = lab.lastElementChild;
  mount.style.cssText = 'max-width:760px';
  (doc.querySelector('main') ?? doc.body).append(lab);

  const imports = doc.createElement('script');
  imports.type = 'importmap';
  imports.textContent = JSON.stringify({imports:{
    three:'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js',
    'three/addons/':'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/',
    '@sparkjsdev/spark':'https://sparkjs.dev/releases/spark/2.4.0/spark.module.js',
    gsap:'https://cdn.jsdelivr.net/npm/gsap@3.15.1/index.js',
  }});
  doc.head.append(imports);
  const script = doc.createElement('script');
  script.type = 'module';
  script.textContent = `
const lab = document.querySelector('#scene-lab');
const button = lab.querySelector('button');
const status = lab.querySelector('[role=status]');
const mount = lab.lastElementChild;
let renderer;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
button.onclick = async () => {
  button.disabled = true;
  status.textContent = 'Loading the sample scene…';
  try {
    const [THREE, {SparkRenderer, SplatMesh}, {gsap}] = await Promise.all([
      import('three'), import('@sparkjsdev/spark'), import('gsap'),
    ]);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#101521');
    const camera = new THREE.PerspectiveCamera(56, 1, .1, 100);
    renderer = new THREE.WebGLRenderer({antialias:false});
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    const spark = new SparkRenderer({renderer});
    scene.add(spark);
    const sample = new SplatMesh({url:'https://sparkjs.dev/assets/splats/butterfly.spz'});
    sample.position.z = -3;
    sample.rotation.x = Math.PI;
    scene.add(sample);
    mount.replaceChildren(renderer.domElement);
    const draw = () => renderer.render(scene,camera);
    const resize = () => {
      const width = mount.clientWidth;
      const height = Math.max(210, Math.min(380,width*.57));
      renderer.setSize(width,height);
      camera.aspect = width/height;
      camera.updateProjectionMatrix();
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    renderer.setAnimationLoop(draw);
    await sample.initialized;
    resize();
    let frames = 0;
    renderer.setAnimationLoop(() => {
      draw();
      if (++frames > 45) renderer.setAnimationLoop(null);
    });
    const turn = () => {
      status.textContent = 'Sample selected.';
      gsap.to(sample.rotation, {y:sample.rotation.y+Math.PI/2,
        duration:reduce.matches?0:.65, overwrite:true, onUpdate:draw, onComplete:draw});
    };
    button.textContent = 'Turn sample';
    button.onclick = turn;
    renderer.domElement.onclick = turn;
    button.disabled = false;
    status.textContent = 'Scene ready.';
  } catch {
    renderer?.setAnimationLoop(null);
    renderer?.dispose();
    mount.replaceChildren();
    status.textContent = 'The scene could not load. Check browser WebGL support and try again.';
    button.disabled = false;
  }
};`;
  doc.body.append(script);
}
