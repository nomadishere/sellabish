# Tina animation toolkit

Use this repository for shared tool definitions and integration code. Use private God Mode storage for memory-linked worlds, splats, images, and records. Secrets belong in the owner-gated God Mode vault and are used on the server. Tina's web and app clients must be able to work with the development Mac offline.

| Tool | Shared use | Access |
| --- | --- | --- |
| Canvas and JavaScript | Current signed-in Living Memory Web | Runs inside Tina's website |
| Three.js, Spark, GSAP, Rive runtime | Browser rendering, splats, transitions, character animation | Project dependencies when integrated |
| Vite, Vercel CLI | Development and deployment utilities | Reproducible build tooling. Existing private site stays on its current host |
| World Labs Atlas | Hosted world generation and reconstruction | Project key is in God Mode vault. Server-side generation still needs an authorized integration |
| COLMAP, Brush, SuperSplat | Camera pose reconstruction, splat training, splat cleanup | Candidates for browser tools or a shared worker |
| HY-World 1.0/2.0, ComfyUI | Optional generation workers | Evaluate hardware and license before deployment |
| Genie, OpenArt Worlds, Rive Editor | Hosted research or authoring | Provider account access as needed |

Prefer upstream references and pinned dependency manifests over copying external source trees or model weights. The pinned package files are the shared setup for a browser build or server worker. Run new experiments from a signed-in web surface and archive their inputs, outputs and provenance in God Mode. Local exploration installs are disposable. Shared runtime availability is verified separately.


## The toolbox (single home, Dec 7 2026)
`toolkit.json` in this folder lists every tool, its status (on, pinned-unused, half, wanted, candidate) and where it lives. The God Mode page `godmodedatabase/toolkit/` shows it. Rule: install here first and link back here from anywhere else. Brush and DigitalOcean are recorded as wanted: Brush needs a Mac install or the Chrome web demo, DigitalOcean needs Woz's yes and a spending limit.
