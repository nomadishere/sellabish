// Layered scenery already used in the Creative Room day view.
export const landscapeScenes = Object.freeze({ montana: 'Montana river and mountains', 'costa-rica': 'Costa Rica jungle and beach', meadow: 'Mountain meadow' });

const artwork = {
  montana: ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fc7e8"/><stop offset=".7" stop-color="#f4e4c8"/></linearGradient></defs><rect width="1200" height="700" fill="url(#mt)"/><circle cx="930" cy="170" r="52" fill="#fff4cf" opacity=".9"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 470L150 330 260 420 420 250 560 400 700 300 860 430 1010 280 1200 420V700H0Z" fill="#8aa4c0"/><path d="M420 250l40 50-25-10-20 25-25-30z M1010 280l35 48-22-8-18 22-20-26z" fill="#fff" opacity=".85"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 520L180 430 340 500 520 420 720 510 900 440 1200 520V700H0Z" fill="#5f8c78"/><g fill="#3f6b58"><path d="M100 520l20-70 20 70z M150 530l16-56 16 56z M880 500l22-76 22 76z M940 510l17-58 17 58z M1060 520l19-66 19 66z"/></g></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V560C240 540 360 600 560 590S900 520 1200 560V700Z" fill="#7aa86a"/><path d="M420 700C470 640 560 610 640 580S800 540 820 500C840 560 760 610 700 650S560 690 520 700Z" fill="#7fc0d6" opacity=".9"/></svg>'],
  'costa-rica': ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="cr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd4e6"/><stop offset=".6" stop-color="#ffe9b8"/></linearGradient></defs><rect width="1200" height="700" fill="url(#cr)"/><circle cx="260" cy="150" r="56" fill="#fff0b8" opacity=".9"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><rect y="430" width="1200" height="90" fill="#4fb8c9"/><path d="M0 430C200 410 400 440 600 425S1000 410 1200 430V450H0Z" fill="#a8e6ee" opacity=".7"/><path d="M0 440L140 340 280 420 430 320 600 430V470H0Z" fill="#4c8f6a"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V540C300 520 500 580 760 560S1050 520 1200 550V700Z" fill="#f0dca4"/><g stroke="#6b4a2c" stroke-width="10" fill="none"><path d="M180 600C190 520 210 440 235 360"/><path d="M1000 620C1015 540 1040 470 1060 400"/></g><g fill="#2f8a52"><path d="M235 360C180 330 140 340 100 370C160 350 200 355 235 360Z M235 360C290 320 330 330 370 360C300 345 270 350 235 360Z M235 360C200 300 215 270 240 240C240 290 238 320 235 360Z"/><path d="M1060 400C1005 370 965 380 925 410C985 390 1025 395 1060 400Z M1060 400C1115 360 1155 370 1195 400C1125 385 1095 390 1060 400Z M1060 400C1025 340 1040 310 1065 280C1065 330 1063 360 1060 400Z"/></g></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V610C200 590 420 640 640 625S1000 590 1200 615V700Z" fill="#e9cf92"/><path d="M0 700V660C240 650 480 680 700 670S1000 650 1200 668V700Z" fill="#66c3d1" opacity=".55"/></svg>'],
  meadow: ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="md" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9d8f0"/><stop offset=".65" stop-color="#fdf0d6"/></linearGradient></defs><rect width="1200" height="700" fill="url(#md)"/><ellipse cx="300" cy="140" rx="110" ry="26" fill="#fff" opacity=".7"/><ellipse cx="860" cy="200" rx="140" ry="30" fill="#fff" opacity=".6"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 460L200 340 380 430 600 300 820 430 1000 350 1200 450V700H0Z" fill="#a3b6cf"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V500C250 450 450 520 700 490S1000 450 1200 500V700Z" fill="#8bbd6a"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V590C300 560 520 620 760 600S1050 570 1200 600V700Z" fill="#6aa550"/><g><circle cx="140" cy="640" r="7" fill="#f3a8c8"/><circle cx="260" cy="660" r="6" fill="#fff"/><circle cx="420" cy="630" r="7" fill="#f7d65a"/><circle cx="640" cy="665" r="6" fill="#f3a8c8"/><circle cx="800" cy="640" r="7" fill="#fff"/><circle cx="980" cy="660" r="7" fill="#f7d65a"/><circle cx="1100" cy="635" r="6" fill="#f3a8c8"/></g></svg>']
};

export function renderLandscape(target, name, className) {
  const scene = Object.hasOwn(landscapeScenes, name) ? name : 'montana';
  const layers = artwork[scene].map((svg, index) => {
    const element = target.ownerDocument.createElement('div');
    element.className = className(index);
    element.innerHTML = svg; // Only the built-in Creative Room artwork.
    return element;
  });
  target.replaceChildren(...layers);
}
