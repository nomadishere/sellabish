const groups = [
  ['Explore and generate worlds', [
    ['Project Genie','https://deepmind.google/models/genie/','Generates interactive scenes as you navigate.'],
    ['World Labs Atlas','https://worldlabs.ai/','Generates and reconstructs editable 3D scenes.'],
    ['OpenArt Worlds','https://openart.ai/features/openart-worlds/','Hosted world creation powered by World Labs.'],
    ['HunyuanWorld 1.0','https://github.com/Tencent-Hunyuan/HunyuanWorld-1.0','Prompt or image to an explorable world.'],
    ['HY-World 2.0','https://github.com/Tencent-Hunyuan/HY-World-2.0','Editable meshes and splats. Local generation needs CUDA.'],
    ['Meta WorldGen','https://www.meta.com/blog/worldgen-3d-world-generation-reality-labs-generative-ai-research/','Research on traversable worlds from text.'],
  ]],
  ['Capture, edit, and render', [
    ['Brush','https://github.com/ArthurBrussee/brush','Reconstruct a real place from a prepared photo dataset.'],
    ['SuperSplat','https://github.com/playcanvas/supersplat','Edit and optimize splat files.'],
    ['Spark','https://sparkjs.dev/docs/','Render and stream splats in the browser.'],
    ['Three.js','https://threejs.org/','Interactive 3D, camera controls, and effects.'],
    ['Musée du Monde','https://worldlabs.ai/labs/showcase/musee-du-monde','Reference for preloading a world as you approach its portal.'],
  ]],
  ['Animate and ship', [
    ['Rive','https://rive.app/','State-driven character and interface animation.'],
    ['GSAP','https://gsap.com/','Timeline and interactive transitions.'],
    ['ComfyUI','https://github.com/Comfy-Org/ComfyUI','Repeatable image and video generation workflows.'],
    ['Vite','https://vite.dev/','Local development and web builds.'],
    ['Vercel','https://vercel.com/docs/cli','Deployment tooling.'],
  ]],
];

export function addResearch(doc) {
  const section = doc.createElement('section');
  section.id = 'interactive-3d-research';
  section.style.cssText = 'padding:clamp(1rem,3vw,2.4rem);margin-top:2.5rem;background:#131a28;border:1px solid #3d5362;border-radius:1rem';
  const heading = doc.createElement('h2');
  heading.textContent = 'How to Find the Best Thing';
  section.append(heading);
  const note = doc.createElement('p');
  note.textContent = 'Creating interactive 3D spaces · Compare the tools on the same real task. Track load time, gesture response, source links, and whether the world can preserve state.';
  section.append(note);
  const grid = doc.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:1rem';
  for (const [label, tools] of groups) {
    const card = doc.createElement('section');
    card.style.cssText = 'padding:.8rem 1rem;border:1px solid #435362;border-radius:.7rem';
    const title = doc.createElement('h3');
    title.textContent = label;
    card.append(title);
    const list = doc.createElement('ul');
    for (const [name, href, description] of tools) {
      const item = doc.createElement('li');
      const link = doc.createElement('a');
      link.textContent = name;
      link.href = href;
      item.append(link, ' · ' + description);
      list.append(item);
    }
    card.append(list);
    grid.append(card);
  }
  section.append(grid);
  const pending = doc.createElement('p');
  pending.textContent = 'To verify: the Spatial tool mention and which WorldGen implementation, if any, is suitable for self-hosting.';
  section.append(pending);
  (doc.querySelector('main') ?? doc.body).append(section);
}
