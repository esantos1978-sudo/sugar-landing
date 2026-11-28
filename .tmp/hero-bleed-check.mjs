import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8123/index.html';
const DEBUG = 'http://127.0.0.1:9222';
const OUT = path.resolve('.tmp/validation');
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

async function findPageTarget() {
  for (let i = 0; i < 40; i++) {
    const pages = (await json(`${DEBUG}/json/list`)).filter((t) => t.type === 'page');
    if (pages.length) return pages[0].webSocketDebuggerUrl;
    await sleep(250);
  }
  throw new Error('No hay pestaña CDP disponible');
}

const wsUrl = await findPageTarget();
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (!msg.id) return;
  const entry = pending.get(msg.id);
  if (!entry) return;
  pending.delete(msg.id);
  if (msg.error) entry.reject(new Error(msg.error.message));
  else entry.resolve(msg.result);
});

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  }
  return res.result.value;
}

async function waitForLoad(timeout = 15000) {
  const start = Date.now();
  let last = -1;
  while (Date.now() - start < timeout) {
    const state = await evaluate('document.readyState');
    if (state === 'complete') {
      if (last === 0) return;
      last = 0;
    }
    await sleep(200);
  }
  throw new Error('Timeout esperando document.readyState = complete');
}

async function screenshot(name, selector) {
  const clip = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height, scale: 1 };
  })()`);
  if (!clip) throw new Error(`No existe ${selector}`);
  const res = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip,
  });
  const file = path.join(OUT, name);
  writeFileSync(file, Buffer.from(res.data, 'base64'));
  return file;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });

/* ================= Setup viewport ================= */
await send('Emulation.setDeviceMetricsOverride', {
  width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false,
});
await send('Page.navigate', { url: BASE });
await waitForLoad();
await evaluate('document.fonts.ready.then(() => true)');
await evaluate(`(async () => {
  const step = 500;
  for (let y = 0; y < document.body.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 80));
  }
  window.scrollTo(0, 0);
  await new Promise((r) => setTimeout(r, 350));
  return true;
})()`);
await sleep(500);

const checks = [];
const check = (name, pass, detail = '') => checks.push({ name, pass: !!pass, detail });
const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const eq = (a, b) => norm(a) === norm(b);
const FAFA = 'rgb(250, 250, 250)';
const BLACK = 'rgb(10, 10, 10)';
const MUTED = 'rgb(161, 161, 170)';
const ACCENT = 'rgb(255, 0, 153)';

/* ================= Hero ================= */
const hero = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const img = q('.hero-image');
  const cont = q('.hero-image-container');
  const after = getComputedStyle(cont, '::after');
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  return {
    classList: [...q('.hero-brutal').classList],
    heroBg: getComputedStyle(q('.hero-brutal')).backgroundColor,
    src: img.getAttribute('src'),
    alt: img.alt,
    natural: { w: img.naturalWidth, h: img.naturalHeight },
    filter: getComputedStyle(img).filter,
    objectPosition: getComputedStyle(img).objectPosition,
    titleColor: getComputedStyle(q('.hero-title')).color,
    outlineStroke: getComputedStyle(q('.hero-title .outline-text')).getPropertyValue('-webkit-text-stroke-color'),
    outlineWidth: getComputedStyle(q('.hero-title .outline-text')).getPropertyValue('-webkit-text-stroke-width'),
    metaInfoColor: getComputedStyle(q('.hero-meta-info')).color,
    metaScrollColor: getComputedStyle(q('.hero-meta-scroll')).color,
    metaBorder: getComputedStyle(q('.hero-meta')).borderTopColor,
    tagBg: getComputedStyle(q('.quality-tag')).backgroundColor,
    tagColor: getComputedStyle(q('.quality-tag')).color,
    tagBorderStyle: getComputedStyle(q('.quality-tag')).borderTopStyle,
    tagBorderColor: getComputedStyle(q('.quality-tag')).borderTopColor,
    scrimContent: after.content,
    scrimPosition: after.position,
    scrimBg: after.backgroundColor,
    scrimInset: [after.top, after.right, after.bottom, after.left].join(' '),
    titleRect: rect(q('.hero-title')),
    imageRect: rect(cont),
    viewport: { w: innerWidth, h: innerHeight },
  };
})()`);

check('hero usa bleed-block.webp', hero.src === 'assets/images/bleed-block.webp', hero.src);
check('hero tiene la clase hero--dark', hero.classList.includes('hero--dark'), hero.classList);
check('hero fondo #0a0a0a (contraste del titular claro)', eq(hero.heroBg, BLACK), hero.heroBg);
check('titular solido #fafafa', eq(hero.titleColor, FAFA), hero.titleColor);
check('titular outline stroke #fafafa 2px', eq(hero.outlineStroke, FAFA) && hero.outlineWidth === '2px',
  { stroke: hero.outlineStroke, width: hero.outlineWidth });
check('hero meta info #fafafa', eq(hero.metaInfoColor, FAFA), hero.metaInfoColor);
check('hero meta scroll muted inverso', eq(hero.metaScrollColor, MUTED), hero.metaScrollColor);
check('borde meta visible sobre negro', hero.metaBorder === 'rgba(250, 250, 250, 0.18)', hero.metaBorder);
check('quality tag fondo #fafafa / texto #0a0a0a', eq(hero.tagBg, FAFA) && eq(hero.tagColor, BLACK),
  { bg: hero.tagBg, color: hero.tagColor });
check('quality tag conserva borde punteado fucsia',
  hero.tagBorderStyle === 'dashed' && eq(hero.tagBorderColor, ACCENT),
  { style: hero.tagBorderStyle, color: hero.tagBorderColor });
check('scrim ::after activo y scopeado',
  hero.scrimContent !== 'none' && hero.scrimPosition === 'absolute' && hero.scrimBg === 'rgba(0, 0, 0, 0.25)',
  { content: hero.scrimContent, position: hero.scrimPosition, bg: hero.scrimBg, inset: hero.scrimInset });
check('hero imagen cargada', hero.natural.w > 0 && hero.natural.h > 0, hero.natural);

/* ================= Bleed ================= */
const bleed = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const img = q('.bleed-bg img');
  const cont = q('.bleed-overlay');
  const cr = cont.getBoundingClientRect();
  const rectOf = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { x: b.x - cr.x, y: b.y - cr.y, w: b.width, h: b.height };
  };
  const textRects = [...document.querySelectorAll('.bleed-title span, .bleed-subtitle, .bleed-label')].map(rectOf);
  const W = cr.width, H = cr.height;
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const scale = Math.max(W / nw, H / nh);
  const dw = nw * scale, dh = nh * scale;
  const op = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
  const ox = (dw - W) * (Number.isFinite(op[0]) ? op[0] : 0.5);
  const oy = (dh - H) * (Number.isFinite(op[1]) ? op[1] : 0.5);
  /* Caja aproximada de la cara en coordenadas relativas de la foto. */
  const face = { x: 0.63 * dw - ox, y: 0.28 * dh - oy, w: 0.20 * dw, h: 0.32 * dh };
  const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return {
    src: img.getAttribute('src'),
    alt: img.alt,
    natural: { w: nw, h: nh },
    filter: getComputedStyle(img).filter,
    objectPosition: getComputedStyle(img).objectPosition,
    container: { x: cr.x, y: cr.y, w: W, h: H },
    rendered: { w: dw, h: dh, ox, oy },
    face,
    textRects,
    overlaps: textRects.map((r) => area(face, r)),
    titleColor: getComputedStyle(q('.bleed-title')).color,
    outlineStroke: getComputedStyle(q('.bleed-outline')).getPropertyValue('-webkit-text-stroke-color'),
    labelColor: getComputedStyle(q('.bleed-label')).color,
    subColor: getComputedStyle(q('.bleed-subtitle')).color,
    titleFont: getComputedStyle(q('.bleed-title')).fontSize,
  };
})()`);

check('bleed usa hero-overlay.webp', bleed.src === 'assets/images/hero-overlay.webp', bleed.src);
check('bleed imagen cargada', bleed.natural.w > 0 && bleed.natural.h > 0, bleed.natural);
check('bleed texto claro (#fafafa / outline)', eq(bleed.titleColor, FAFA) && eq(bleed.outlineStroke, FAFA),
  { title: bleed.titleColor, stroke: bleed.outlineStroke });
check('bleed subtitulo #fafafa (legibilidad)', eq(bleed.subColor, FAFA), bleed.subColor);
check('bleed sin solapamiento texto/cara',
  bleed.overlaps.every((a) => a === 0),
  { face: bleed.face, rects: bleed.textRects, overlaps: bleed.overlaps });

/* ================= Contraste local del bleed ================= */
const analysis = await evaluate(`(async () => {
  const img = document.querySelector('.bleed-bg img');
  const cont = document.querySelector('.bleed-overlay');
  const cr = cont.getBoundingClientRect();
  const W = Math.round(cr.width), H = Math.round(cr.height);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rects = [...document.querySelectorAll('.bleed-title span, .bleed-subtitle')].map((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { x: b.x - cr.x, y: b.y - cr.y, w: b.width, h: b.height };
  });
  const out = {};
  for (const b of [0.35, 0.45, 0.55]) {
    ctx.clearRect(0, 0, W, H);
    ctx.filter = 'grayscale(100%) contrast(1.15) brightness(' + b + ')';
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const scale = Math.max(W / nw, H / nh);
    const dw = nw * scale, dh = nh * scale;
    const op = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (dw - W) * (Number.isFinite(op[0]) ? op[0] : 0.5);
    const oy = (dh - H) * (Number.isFinite(op[1]) ? op[1] : 0.5);
    ctx.drawImage(img, -ox, -oy, dw, dh);
    const data = ctx.getImageData(0, 0, W, H).data;
    const lum = (x, y) => {
      const i = (y * W + x) * 4;
      const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(data[i]) + 0.7152 * f(data[i + 1]) + 0.0722 * f(data[i + 2]);
    };
    const sample = (areas, step) => {
      const vals = [];
      for (const r of areas) {
        for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(H, r.y + r.h); y += step) {
          for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(W, r.x + r.w); x += step) {
            vals.push(lum(x, y));
          }
        }
      }
      vals.sort((a, c) => a - c);
      const q = (p) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] || 0;
      return {
        mean: vals.reduce((a, c) => a + c, 0) / (vals.length || 1),
        p50: q(0.5), p90: q(0.9), p95: q(0.95), max: vals[vals.length - 1] || 0, count: vals.length,
      };
    };
    const text = sample(rects, 4);
    const face = sample([{ x: 0.63 * dw - ox, y: 0.28 * dh - oy, w: 0.20 * dw, h: 0.32 * dh }], 4);
    const skin = sample([{ x: 0.60 * dw - ox, y: 0.40 * dh - oy, w: 0.16 * dw, h: 0.22 * dh }], 4);
    const sub = sample([rects[2]], 4);
    const contrast = (L) => (0.957 + 0.05) / (L + 0.05);
    out[b] = { text, face, skin, sub, contrastP95: contrast(text.p95), contrastMax: contrast(text.max), contrastSub: contrast(sub.p95) };
  }
  return out;
})()`);

/* ================= Filtro del bleed ================= */
check('bleed brightness 0.45 (rango 0.35-0.55)', bleed.filter.includes('brightness(0.45)'), bleed.filter);
check('bleed conserva grayscale + contraste', bleed.filter.includes('grayscale(1)') && bleed.filter.includes('contrast(1.15)'), bleed.filter);
check('bleed titulo grande con contraste >= 3:1 (p95)',
  analysis['0.45'].contrastP95 >= 3,
  { p95: analysis['0.45'].text.p95.toFixed(3), ratio: analysis['0.45'].contrastP95.toFixed(2) });
check('bleed subtitulo con contraste >= 4.5:1 (p95)',
  analysis['0.45'].contrastSub >= 4.5,
  { p95: analysis['0.45'].sub.p95.toFixed(3), ratio: analysis['0.45'].contrastSub.toFixed(2) });
check('bleed conserva detalle en la zona de la cara',
  analysis['0.45'].face.p95 > 0.05 && analysis['0.45'].face.mean > 0.005,
  { mean: analysis['0.45'].face.mean.toFixed(3), p95: analysis['0.45'].face.p95.toFixed(3),
    skinMean: analysis['0.45'].skin.mean.toFixed(3), skinP95: analysis['0.45'].skin.p95.toFixed(3) });

/* ================= Interacciones ================= */
const interaction = await evaluate(`(async () => {
  const card = document.querySelector('[data-product="tee-black"]');
  const xl = card.querySelector('.size-btn[data-size="XL"]');
  xl.click();
  await new Promise((r) => setTimeout(r, 80));
  const activeSize = card.querySelector('.size-btn.active').textContent.trim();
  const add = card.querySelector('.quick-add-btn');
  add.click();
  await new Promise((r) => setTimeout(r, 120));
  const addedText = add.querySelector('.btn-text').textContent.trim();
  const addedClass = add.classList.contains('added');
  const toast = document.getElementById('cart-toast');
  const toastVisible = toast.classList.contains('visible');
  return { activeSize, addedText, addedClass, toastVisible };
})()`);
check('JS: talla XL activa y Quick Add -> ADDED + toast',
  interaction.activeSize === 'XL' && /ADDED \[XL\]/.test(interaction.addedText) &&
  interaction.addedClass && interaction.toastVisible, interaction);
await evaluate("document.getElementById('cart-toast').style.visibility = 'hidden'");

/* ================= Capturas 1600 ================= */
const heroShot = await screenshot('hero-bleed-hero-1600.png', '.hero-brutal');
const bleedShot = await screenshot('hero-bleed-bleed-1600.png', '.bleed-overlay');

const variants = {};
for (const b of [0.35, 0.45, 0.55]) {
  await evaluate(`document.querySelector('.bleed-bg img').style.filter = 'grayscale(100%) contrast(1.15) brightness(${b})'`);
  await sleep(250);
  variants[b] = await screenshot(`hero-bleed-brightness-${String(b).replace('.', '')}.png`, '.bleed-overlay');
}
await evaluate("document.querySelector('.bleed-bg img').style.filter = ''");

/* ================= Overflow 1600 ================= */
const overflow1600 = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
check('sin scroll horizontal a 1600px', overflow1600 === 0, `${overflow1600}px`);

/* ================= Responsive 390 ================= */
await send('Emulation.setDeviceMetricsOverride', {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
});
await sleep(800);
await evaluate('document.fonts.ready.then(() => true)');
await evaluate('window.scrollTo(0, 0)');
await sleep(400);

const mobile = await evaluate(`(() => {
  const q = (s) => document.querySelector(s);
  const cs = (s) => getComputedStyle(q(s));
  return {
    titleColor: cs('.hero-title').color,
    outlineStroke: getComputedStyle(q('.hero-title .outline-text')).getPropertyValue('-webkit-text-stroke-color'),
    metaInfo: cs('.hero-meta-info').color,
    tagBg: cs('.quality-tag').backgroundColor,
    tagColor: cs('.quality-tag').color,
    heroBg: cs('.hero-brutal').backgroundColor,
    titleRect: (() => { const r = q('.hero-title').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
    tagRect: (() => { const r = q('.quality-tag').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
    viewport: { w: innerWidth, h: innerHeight },
  };
})()`);
check('390px: titular #fafafa y outline #fafafa', eq(mobile.titleColor, FAFA) && eq(mobile.outlineStroke, FAFA),
  { title: mobile.titleColor, stroke: mobile.outlineStroke });
check('390px: tag #fafafa / texto #0a0a0a', eq(mobile.tagBg, FAFA) && eq(mobile.tagColor, BLACK),
  { bg: mobile.tagBg, color: mobile.tagColor });
check('390px: meta info #fafafa', eq(mobile.metaInfo, FAFA), mobile.metaInfo);
check('390px: hero oscuro', eq(mobile.heroBg, BLACK), mobile.heroBg);
const overflow390 = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
check('sin scroll horizontal a 390px', overflow390 === 0, `${overflow390}px`);
const hero390 = await screenshot('hero-bleed-hero-390.png', '.hero-brutal');
const bleed390 = await screenshot('hero-bleed-bleed-390.png', '.bleed-overlay');
const mobileBleed = await evaluate(`(() => {
  const img = document.querySelector('.bleed-bg img');
  const cont = document.querySelector('.bleed-overlay');
  const cr = cont.getBoundingClientRect();
  const W = cr.width, H = cr.height;
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const scale = Math.max(W / nw, H / nh);
  const dw = nw * scale, dh = nh * scale;
  const op = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
  const ox = (dw - W) * (Number.isFinite(op[0]) ? op[0] : 0.5);
  const oy = (dh - H) * (Number.isFinite(op[1]) ? op[1] : 0.5);
  const face = { x: 0.63 * dw - ox, y: 0.28 * dh - oy, w: 0.20 * dw, h: 0.32 * dh };
  const rects = [...document.querySelectorAll('.bleed-title span, .bleed-subtitle')].map((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { x: b.x - cr.x, y: b.y - cr.y, w: b.width, h: b.height };
  });
  const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return {
    objectPosition: getComputedStyle(img).objectPosition,
    titleFont: getComputedStyle(document.querySelector('.bleed-title')).fontSize,
    face, rects, overlaps: rects.map((r) => area(face, r)),
  };
})()`);
check('390px: bleed sin solapamiento texto/cara', mobileBleed.overlaps.every((a) => a === 0), mobileBleed);

/* ================= Responsive intermedio ================= */
const responsive = {};
for (const w of [1024, 768, 480]) {
  await send('Emulation.setDeviceMetricsOverride', {
    width: w, height: 1000, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(600);
  const m = await evaluate(`(() => {
    const img = document.querySelector('.bleed-bg img');
    const cont = document.querySelector('.bleed-overlay');
    const cr = cont.getBoundingClientRect();
    const W = cr.width, H = cr.height;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const scale = Math.max(W / nw, H / nh);
    const dw = nw * scale, dh = nh * scale;
    const op = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (dw - W) * (Number.isFinite(op[0]) ? op[0] : 0.5);
    const oy = (dh - H) * (Number.isFinite(op[1]) ? op[1] : 0.5);
    const face = { x: 0.63 * dw - ox, y: 0.28 * dh - oy, w: 0.20 * dw, h: 0.32 * dh };
    const rects = [...document.querySelectorAll('.bleed-title span, .bleed-subtitle')].map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return { x: b.x - cr.x, y: b.y - cr.y, w: b.width, h: b.height };
    });
    const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return {
      titleFont: getComputedStyle(document.querySelector('.bleed-title')).fontSize,
      face, rects, overlaps: rects.map((r) => area(face, r)),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
  responsive[w] = m;
  check(`${w}px: bleed sin solape/overflow`,
    m.overlaps.every((a) => a === 0) && m.overflow === 0, m);
}



/* ================= Reporte ================= */
const passed = checks.filter((c) => c.pass).length;
const report = {
  generatedAt: new Date().toISOString(),
  viewport: { desktop: { w: 1600, h: 1000 }, mobile: { w: 390, h: 844 } },
  passed,
  total: checks.length,
  checks,
  hero,
  bleed,
  mobile,
  mobileBleed,
  responsive,
  brightnessAnalysis: analysis,
  interaction,
  overflow: { desktop: overflow1600, mobile: overflow390 },
  screenshots: { hero1600: heroShot, bleed1600: bleedShot, hero390, bleed390, variants },
};
const reportPath = path.join(OUT, 'hero-bleed-report.json');
writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`${passed}/${checks.length} checks OK`);
for (const c of checks) {
  console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? '  ' + JSON.stringify(c.detail) : ''}`);
}
console.log('\nBleed brightness analysis:');
for (const [b, v] of Object.entries(analysis)) {
  console.log(`  ${b}: text mean=${v.text.mean.toFixed(3)} p95=${v.text.p95.toFixed(3)} ` +
    `contrastP95=${v.contrastP95.toFixed(2)} maxLum=${v.text.max.toFixed(3)} ` +
    `face mean=${v.face.mean.toFixed(3)} p95=${v.face.p95.toFixed(3)} ` +
    `skin mean=${v.skin.mean.toFixed(3)} subContrast=${v.contrastSub.toFixed(2)}`);
}
console.log(`\nHero: ${JSON.stringify(hero, null, 2)}`);
console.log(`\nBleed: ${JSON.stringify({ ...bleed, textRects: undefined, overlaps: undefined }, null, 2)}`);
console.log(`Bleed overlaps: ${JSON.stringify(bleed.overlaps)}`);
console.log(`Report: ${reportPath}`);

ws.close();
if (passed !== checks.length) process.exitCode = 1;




