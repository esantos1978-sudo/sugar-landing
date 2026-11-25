/**
 * Verifica el hero con la foto de campaña (hero-overlay.webp):
 * src real, sin velo, nitidez, legibilidad del titular y sin scroll horizontal.
 * Requiere: `python -m http.server 8123` + Chrome con --remote-debugging-port=9222
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:8123/index.html';
const DEBUG = 'http://127.0.0.1:9222';
const OUT = path.resolve('.tmp/validation');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPageTarget() {
    for (let i = 0; i < 80; i++) {
        try {
            const res = await fetch(`${DEBUG}/json/list`);
            const targets = await res.json();
            const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
            if (page) return page;
        } catch { /* Chrome arrancando */ }
        await sleep(250);
    }
    throw new Error('No se pudo conectar al puerto de depuración de Chrome');
}

const target = await findPageTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
});

let msgId = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (!msg.id) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
    else p.resolve(msg.result);
});

const log = (msg) => console.log(`[hero-check] ${msg}`);

const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId;
    const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout CDP ${method}`));
    }, 12000);
    pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (err) => { clearTimeout(timer); reject(err); }
    });
    ws.send(JSON.stringify({ id, method, params }));
});

async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: true
    });
    if (exceptionDetails) {
        throw new Error(`${exceptionDetails.text} ${exceptionDetails.exception?.description ?? ''}`);
    }
    return result.value;
}

async function waitForLoad() {
    for (let i = 0; i < 60; i++) {
        const state = await evaluate('document.readyState');
        if (state === 'complete') break;
        await sleep(200);
    }
    await evaluate(`(async () => {
        const heroImg = document.querySelector('.hero-image');
        await Promise.race([
            new Promise((r) => {
                if (!heroImg || heroImg.complete) r();
                else { heroImg.onload = heroImg.onerror = r; }
            }),
            new Promise((r) => setTimeout(r, 4000))
        ]);
        if (document.fonts?.ready) await document.fonts.ready;
        return true;
    })()`);
    await sleep(400);
}

async function loadPage() {
    log('Page.enable');
    await send('Page.enable');
    log('Page.navigate');
    const nav = await send('Page.navigate', { url: BASE });
    log(`navigate -> ${nav.frameId ? 'ok' : 'sin frameId'}`);
    log('waitForLoad');
    await waitForLoad();
    log('load listo');
}

const heroSnapshot = () => evaluate(`(() => {
    const img = document.querySelector('.hero-image');
    const container = document.querySelector('.hero-image-container');
    const after = getComputedStyle(container, '::after');
    const cs = getComputedStyle(img);
    const rect = container.getBoundingClientRect();
    return {
        src: img.getAttribute('src'),
        served: (img.currentSrc || '').split('/').pop(),
        loaded: img.complete && img.naturalWidth > 0,
        natural: img.naturalWidth + 'x' + img.naturalHeight,
        filter: cs.filter,
        opacity: cs.opacity,
        objectPosition: cs.objectPosition,
        scrimContent: after.content,
        scrimBg: after.backgroundColor,
        box: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
        titleColor: getComputedStyle(document.querySelector('.hero-title')).color,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        viewport: window.innerWidth + 'x' + window.innerHeight
    };
})()`);

async function shot(name, selector) {
    const clip = await evaluate(`(() => {
        const r = document.querySelector('${selector}').getBoundingClientRect();
        return { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.width, height: r.height, scale: 1 };
    })()`);
    const { data } = await send('Page.captureScreenshot', {
        format: 'png', clip, captureBeyondViewport: true
    });
    writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
    return name;
}

const report = [];

log('viewport 1600x900');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await loadPage();
log('snapshot desktop');
const desktop = await heroSnapshot();
log(`shot desktop: ${await shot('hero-desktop-1600.png', '.hero-brutal')}`);
report.push({ viewport: '1600x900', hero: desktop });

log('viewport 390x844');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await loadPage();
log('snapshot movil');
const mobile = await heroSnapshot();
log(`shot movil: ${await shot('hero-mobile-390.png', '.hero-brutal')}`);
report.push({ viewport: '390x844', hero: mobile });

console.log(JSON.stringify(report, null, 2));
ws.close();
