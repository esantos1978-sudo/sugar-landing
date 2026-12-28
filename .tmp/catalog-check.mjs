/**
 * Valida el catálogo 047 definitivo (5 modelos, layout 3+2):
 * estructura de las cards, colorways, sin badges, contador 05 ITEMS, textos,
 * layout 1600 / 1024 / 390 (filas, anchos, centrado, sin scroll horizontal),
 * swap front/back en BALDOSINES/POKER/VERMUT y loop en vídeo al hover en
 * FLAMENCO/CARPAS (sin huecos, pause + reset al salir, sin mp4 en carga
 * inicial), URL Tally de RESERVE con data-model + talla, regresión del Next
 * Drop y estado bloqueado (lock-text nuevo).
 * Requiere: `node .tmp/serve-range.mjs 8124` + Chrome con --remote-debugging-port=9222.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8124/index.html';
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
const httpResponses = [];
const runtimeExceptions = [];
const requestUrls = new Map();

ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else p.resolve(msg.result);
        return;
    }
    if (msg.method === 'Network.requestWillBeSent') {
        requestUrls.set(msg.params.requestId, msg.params.request.url);
    }
    if (msg.method === 'Network.responseReceived') {
        httpResponses.push({ url: msg.params.response.url, status: msg.params.response.status });
    }
    if (msg.method === 'Runtime.exceptionThrown') {
        runtimeExceptions.push(msg.params.exceptionDetails.text);
    }
});

const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId;
    const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout CDP ${method}`));
    }, 20000);
    pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (err) => { clearTimeout(timer); reject(err); },
    });
    ws.send(JSON.stringify({ id, method, params }));
});

async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression, returnByValue: true, awaitPromise: true,
    });
    if (exceptionDetails) {
        throw new Error(`${exceptionDetails.text} ${exceptionDetails.exception?.description ?? ''}`);
    }
    return result.value;
}

async function waitForLoad() {
    for (let i = 0; i < 80; i++) {
        if ((await evaluate('document.readyState')) === 'complete') break;
        await sleep(200);
    }
    await sleep(700);
}

async function loadPage({ code = 'SUGR047', fresh = false } = {}) {
    const url = `${BASE}?${code ? `code=${code}&` : ''}_=${Date.now()}`;
    await send('Page.navigate', { url });
    await waitForLoad();
    if (fresh) {
        // Sesión limpia: el gate 047 vuelve a pedir el código.
        await evaluate(`(() => { try { sessionStorage.clear(); } catch (e) {} return true; })()`);
        await send('Page.navigate', { url: `${BASE}?_=${Date.now()}` });
        await waitForLoad();
    }
}

async function screenshot(name) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT, name);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
}

async function pointOf(selector) {
    return evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
}

async function hoverSelector(selector) {
    const p = await pointOf(selector);
    if (!p) throw new Error(`No encontrado: ${selector}`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, buttons: 0 });
    await sleep(900); // transición de opacidad 0.6s + margen
    return p;
}

const unhover = async () => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4, buttons: 0 });
    await sleep(900);
};

async function clickSelector(selector) {
    const p = await pointOf(selector);
    if (!p) throw new Error(`No encontrado: ${selector}`);
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, buttons: 0 });
    await sleep(80);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 1 });
    await sleep(60);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(200);
    return p;
}

const VIEWPORTS = {
    desktop: { width: 1600, height: 1000, mobile: false },
    tablet: { width: 1024, height: 900, mobile: false },
    mobile: { width: 390, height: 844, mobile: true },
};

async function setViewport(name) {
    await send('Emulation.setDeviceMetricsOverride', { ...VIEWPORTS[name], deviceScaleFactor: 1 });
    await sleep(250);
}
const gridInfo = () => evaluate(`(() => {
    const grid = document.getElementById('drop-047-grid');
    if (!grid) return { exists: false };
    const cards = [...grid.querySelectorAll('.product-item')];
    const g = grid.getBoundingClientRect();
    const cs = getComputedStyle(grid);
    return {
        exists: true,
        display: cs.display,
        gap: cs.columnGap,
        gridWidth: +g.width.toFixed(1),
        rects: cards.map((c) => {
            const r = c.getBoundingClientRect();
            const s = getComputedStyle(c);
            return {
                product: c.dataset.product,
                x: +(r.left - g.left).toFixed(1),
                y: +(r.top - g.top).toFixed(1),
                right: +(r.right - g.left).toFixed(1),
                w: +r.width.toFixed(1),
                h: +r.height.toFixed(1),
                colStart: s.gridColumnStart,
                colEnd: s.gridColumnEnd,
            };
        }),
        clientWidth: document.documentElement.clientWidth,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
})()`);

const cardsInfo = () => evaluate(`(() => {
    const grid = document.getElementById('drop-047-grid');
    return [...grid.querySelectorAll('.product-item')].map((c) => {
        const colorway = c.querySelector('.product-colorway');
        const cs = colorway ? getComputedStyle(colorway) : null;
        const cw = colorway ? colorway.getBoundingClientRect() : null;
        const header = c.querySelector('.product-header');
        const selector = c.querySelector('.size-selector');
        const hR = header ? header.getBoundingClientRect() : null;
        const sR = selector ? selector.getBoundingClientRect() : null;
        const reserve = c.querySelector('.reserve-btn');
        const info = c.querySelector('.product-info-rich');
        return {
            className: c.className,
            product: c.dataset.product,
            cardModel: c.dataset.model ?? null,
            badges: c.querySelectorAll('.product-badge, .neon-badge').length,
            name: c.querySelector('.product-name')?.textContent.trim() ?? null,
            price: c.querySelector('.product-price')?.textContent.trim() ?? null,
            colorway: colorway ? colorway.textContent.trim() : null,
            colorwayStyle: cs ? { font: cs.fontFamily, size: cs.fontSize, color: cs.color, spacing: cs.letterSpacing, transform: cs.textTransform } : null,
            colorwayBetween: !!(cw && hR && sR) && cw.top >= hR.bottom - 1 && cw.bottom <= sR.top + 1,
            infoOrder: info ? [...info.children].map((el) => (el.className || el.tagName).split(' ')[0]) : [],
            imgs: [...c.querySelectorAll('.product-img-wrap img')].map((img) => ({
                cls: img.className,
                src: img.getAttribute('src'),
                natural: [img.naturalWidth, img.naturalHeight],
                complete: img.complete,
            })),
            videos: [...c.querySelectorAll('.product-img-wrap video')].map((v) => ({
                cls: v.className,
                src: v.getAttribute('src'),
                preload: v.getAttribute('preload'),
                muted: v.hasAttribute('muted'),
                loop: v.hasAttribute('loop'),
                playsinline: v.hasAttribute('playsinline'),
                autoplay: v.hasAttribute('autoplay'),
            })),
            sizes: [...c.querySelectorAll('.size-btn')].map((b) => ({
                size: b.dataset.size,
                text: b.textContent.trim(),
                active: b.classList.contains('active'),
                pressed: b.getAttribute('aria-pressed'),
            })),
            reserveModel: reserve ? reserve.dataset.model : null,
            reserveText: reserve ? reserve.textContent.trim() : null,
        };
    });
})()`);
const sectionInfo = () => evaluate(`(() => {
    const sec = document.getElementById('drops');
    const counter = sec.querySelector('.grid-counter');
    const cs = counter ? getComputedStyle(counter) : null;
    const r = counter ? counter.getBoundingClientRect() : null;
    const lock = sec.querySelector('.lock-panel');
    const lr = lock ? lock.getBoundingClientRect() : null;
    return {
        counterText: counter ? counter.textContent.trim() : null,
        counterVisible: !!(r && r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'),
        counterStyle: cs ? { font: cs.fontFamily, size: cs.fontSize, color: cs.color, spacing: cs.letterSpacing } : null,
        subtitle: sec.querySelector('.section-subtitle')?.textContent.trim() ?? null,
        lockText: sec.querySelector('.lock-text')?.textContent.trim() ?? null,
        lockVisible: !!(lr && lr.width > 0 && lr.height > 0 && getComputedStyle(lock).display !== 'none'),
        badgesInSection: sec.querySelectorAll('.product-badge, .neon-badge').length,
        cardsInGrid: sec.querySelectorAll('#drop-047-grid .product-item').length,
    };
})()`);

const nextDropInfo = () => evaluate(`(() => {
    const grid = document.querySelector('.next-drop-grid');
    const g = grid.getBoundingClientRect();
    return [...grid.querySelectorAll('.product-item')].map((c) => {
        const r = c.getBoundingClientRect();
        const s = getComputedStyle(c);
        return { x: +(r.left - g.left).toFixed(1), y: +(r.top - g.top).toFixed(1), w: +r.width.toFixed(1), start: s.gridColumnStart, end: s.gridColumnEnd };
    });
})()`);

const cardState = (n) => evaluate(`(() => {
    const card = document.querySelector('#drop-047-grid .product-item:nth-child(${n})');
    const front = card.querySelector('.img-front');
    const back = card.querySelector('.img-back');
    const cs = getComputedStyle(card);
    return {
        frontOpacity: +getComputedStyle(front).opacity,
        backOpacity: back ? +getComputedStyle(back).opacity : null,
        frontTransform: getComputedStyle(front).transform,
        boxShadow: cs.boxShadow,
        borderColor: cs.borderTopColor,
        cardTransform: cs.transform,
        cardTransition: cs.transitionProperty,
    };
})()`);

const videoState = (n) => evaluate(`(() => {
    const card = document.querySelector('#drop-047-grid .product-item:nth-child(${n})');
    const video = card.querySelector('.product-loop');
    const front = card.querySelector('.img-front');
    const wrap = card.querySelector('.product-img-wrap');
    if (!video) return null;
    const cs = getComputedStyle(video);
    const vr = video.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    return {
        src: video.getAttribute('src'),
        className: video.className,
        preload: video.getAttribute('preload'),
        playsinline: video.hasAttribute('playsinline'),
        mutedAttr: video.hasAttribute('muted'),
        muted: video.muted,
        loop: video.loop,
        paused: video.paused,
        currentTime: +video.currentTime.toFixed(2),
        duration: Number.isFinite(video.duration) ? +video.duration.toFixed(2) : null,
        readyState: video.readyState,
        videoSize: [video.videoWidth, video.videoHeight],
        opacity: +cs.opacity,
        objectFit: cs.objectFit,
        position: cs.position,
        inset: [cs.top, cs.right, cs.bottom, cs.left].join(' '),
        zIndex: cs.zIndex,
        transition: cs.transition,
        coversPlate: Math.abs(vr.top - wr.top) <= 1 && Math.abs(vr.left - wr.left) <= 1 &&
            Math.abs(vr.width - wr.width) <= 1 && Math.abs(vr.height - wr.height) <= 1,
        frontOpacity: +getComputedStyle(front).opacity,
        hasBack: !!card.querySelector('.img-back'),
        plate: { w: +wr.width.toFixed(1), h: +wr.height.toFixed(1) },
    };
})()`);

function groupRows(rects, tol = 2) {
    const rows = [];
    for (const r of rects) {
        const row = rows.find((g) => Math.abs(g.y - r.y) <= tol);
        if (row) row.items.push(r);
        else rows.push({ y: r.y, items: [r] });
    }
    return rows.map((g) => ({ y: g.y, count: g.items.length, items: g.items }));
}

const spread = (values) => +(Math.max(...values) - Math.min(...values)).toFixed(1);

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
const EXPECT = [
    { slug: 'baldosines', model: 'BALDOSINES', colorway: 'OFF-WHITE · GOLD LOGO' },
    { slug: 'flamenco', model: 'FLAMENCO', colorway: 'BEIGE · FLAMENCO PRINT' },
    { slug: 'poker', model: 'POKER', colorway: 'BLACK · POKER PRINT' },
    { slug: 'carpas', model: 'CARPAS', colorway: 'BLACK · CARPAS PRINT' },
    { slug: 'vermut', model: 'VERMUT', colorway: 'NAVY · ORANGE LOGO' },
];
const SUBTITLE = 'Five models. Thirty euros. No restocks. Named after the block we come from.';
const LOCK_TEXT = '047 is our postal code — the block we were born in. Enter your code to view the five models.';
const VIDEO_CARDS = [2, 4]; // FLAMENCO y CARPAS: loop en vídeo al hover
const SWAP_CARDS = [1, 3, 5]; // BALDOSINES, POKER, VERMUT: swap front/back
const CARD_LOOP_RE = /\/assets\/video\/(flamenco|carpas)-loop\.mp4/;
const cardLoopRequests = () => [...new Set([...requestUrls.values()].filter((u) => CARD_LOOP_RE.test(u)))];

async function screenshotElement(selector, name) {
    const rect = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    })()`);
    if (!rect) throw new Error(`No encontrado para captura: ${selector}`);
    const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { ...rect, scale: 1 },
    });
    const file = path.join(OUT, name);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
}

const scrollToDrops = async () => {
    // Recorre las cards como haría el usuario para que el IntersectionObserver
    // dispare el reveal (.fade-in) en todas, luego vuelve arriba y espera a que
    // la transición de 0.7s termine: así se mide la geometría ya asentada.
    await evaluate(`(() => {
        document.getElementById('drops').scrollIntoView({ block: 'start', behavior: 'instant' });
        return true;
    })()`);
    await sleep(400);
    for (let n = 1; n <= 5; n++) {
        await evaluate(`(() => {
            document.querySelector('#drop-047-grid .product-item:nth-child(${n})').scrollIntoView({ block: 'center', behavior: 'instant' });
            return true;
        })()`);
        await sleep(350);
    }
    await evaluate(`(() => {
        document.getElementById('drops').scrollIntoView({ block: 'start', behavior: 'instant' });
        return true;
    })()`);
    for (let i = 0; i < 50; i++) {
        const pending = await evaluate(`[...document.querySelectorAll('#drop-047-grid .product-item')].filter((c) => {
            const s = getComputedStyle(c);
            return !c.classList.contains('visible') || s.opacity !== '1' || s.transform !== 'matrix(1, 0, 0, 1, 0, 0)';
        }).length`);
        if (pending === 0) break;
        await sleep(150);
    }
    await sleep(250);
};

// ---------- 1. Escritorio 1600 ----------
await setViewport('desktop');
await loadPage({ code: 'SUGR047' });
await scrollToDrops();

// Red: con preload="none" los mp4 de card no deben pedirse hasta el primer hover.
const loopReqAtLoad = cardLoopRequests();
check('red: en carga inicial NO se solicita ningún .mp4 de card (preload="none")',
    loopReqAtLoad.length === 0, loopReqAtLoad);

const g1600 = await gridInfo();
const rows1600 = groupRows(g1600.rects);
const row1 = rows1600[0]?.items ?? [];
const row2 = rows1600[1]?.items ?? [];
const leftGap1600 = row2[0]?.x ?? -1;
const rightGap1600 = row2[1] ? +(g1600.gridWidth - row2[1].right).toFixed(1) : -1;

check('1600: el grid 047 tiene 5 cards', g1600.exists && g1600.rects.length === 5, g1600.rects.map((r) => r.product));
check('1600: fila de 3 + fila de 2', rows1600.length === 2 && row1.length === 3 && row2.length === 2,
    rows1600.map((r) => r.count));
check('1600: las 5 cards miden lo mismo (span 4)', spread(g1600.rects.map((r) => r.w)) <= 1 && g1600.rects[0].w > 300,
    g1600.rects.map((r) => r.w));
check('1600: la fila de 3 ocupa toda la retícula (pega a ambos bordes)',
    Math.abs(row1[0]?.x ?? -1) <= 1 && Math.abs((row1[2]?.right ?? 0) - g1600.gridWidth) <= 1,
    { firstX: row1[0]?.x, lastRight: row1[2]?.right, gridWidth: g1600.gridWidth });
check('1600: la fila de 2 queda centrada (hueco igual a izquierda y derecha, 2 columnas cada lado)',
    Math.abs(leftGap1600 - rightGap1600) <= 1 && leftGap1600 > 20,
    { leftGap: leftGap1600, rightGap: rightGap1600, gridWidth: g1600.gridWidth });
check('1600: mismo alto dentro de cada fila',
    spread(row1.map((r) => r.h)) <= 1 && spread(row2.map((r) => r.h)) <= 1,
    { row1: row1.map((r) => r.h), row2: row2.map((r) => r.h) });
check('1600: grid-column efectivo = 3 / span 4 y 7 / span 4 en la fila de 2',
    row2[0]?.colStart === '3' && row2[0]?.colEnd === 'span 4' &&
    row2[1]?.colStart === '7' && row2[1]?.colEnd === 'span 4',
    row2.map((r) => `${r.colStart} / ${r.colEnd}`));
check('1600: sin scroll horizontal', g1600.overflowX <= 1,
    { overflowX: g1600.overflowX, clientWidth: g1600.clientWidth });
const cards = await cardsInfo();
const section = await sectionInfo();
const shot1600 = await screenshotElement('#drops', 'catalog-1600.png');

check('catálogo: nombres en orden BALDOSINES → VERMUT',
    cards.length === 5 && cards.every((c, i) => c.name === EXPECT[i].model),
    cards.map((c) => c.name));
check('catálogo: colorways exactos en cada card',
    cards.every((c, i) => c.colorway === EXPECT[i].colorway),
    cards.map((c) => c.colorway));
check('catálogo: precio €30.00 en las 5 y botón RESERVE →',
    cards.every((c) => c.price === '€30.00' && c.reserveText === 'RESERVE →'),
    cards.map((c) => `${c.price} | ${c.reserveText}`));
check('catálogo: data-model en card y en RESERVE (y data-product = slug)',
    cards.every((c, i) => c.cardModel === EXPECT[i].model && c.reserveModel === EXPECT[i].model && c.product === EXPECT[i].slug),
    cards.map((c) => `${c.product} / ${c.cardModel} / ${c.reserveModel}`));
check('catálogo: 0 badges (.product-badge / .neon-badge) en las cards y en la sección',
    cards.every((c) => c.badges === 0) && section.badgesInSection === 0,
    { perCard: cards.map((c) => c.badges), section: section.badgesInSection });
check('catálogo: sin featured-item (grid uniforme)',
    cards.every((c) => !/featured-item/.test(c.className)), cards.map((c) => c.className));
check('catálogo: orden header → colorway → tallas → RESERVE',
    cards.every((c) => c.infoOrder.join('>') === 'product-header>product-colorway>size-selector>reserve-btn'),
    cards[0].infoOrder);
check('catálogo: colorway entre nombre y selector de tallas (geometría)',
    cards.every((c) => c.colorwayBetween), cards.map((c) => c.colorwayBetween));
check('colorway: Space Mono 10px #888, letter-spacing .1em, uppercase',
    cards.every((c) => c.colorwayStyle &&
        /Space Mono/.test(c.colorwayStyle.font) && c.colorwayStyle.size === '10px' &&
        c.colorwayStyle.color === 'rgb(136, 136, 136)' && c.colorwayStyle.spacing === '1px' &&
        c.colorwayStyle.transform === 'uppercase'),
    cards[0].colorwayStyle);
check('imágenes: BALDOSINES/POKER/VERMUT con par front/back .webp y FLAMENCO/CARPAS con img-front + <video.product-loop> (sin img-back)',
    cards.every((c, i) => {
        const isVideo = VIDEO_CARDS.includes(i + 1);
        const front = c.imgs[0] || {};
        const okFront = c.imgs.length === (isVideo ? 1 : 2) &&
            front.cls === 'img-front' &&
            front.src === `assets/images/${EXPECT[i].slug}-front.webp` &&
            front.complete && front.natural[0] > 200 && front.natural[1] > 200;
        if (isVideo) {
            return okFront && c.videos.length === 1 &&
                c.videos[0].cls === 'product-loop' &&
                c.videos[0].src === `assets/video/${EXPECT[i].slug}-loop.mp4` &&
                c.videos[0].preload === 'none' && c.videos[0].muted === true &&
                c.videos[0].loop === true && c.videos[0].playsinline === true &&
                c.videos[0].autoplay === false;
        }
        return okFront && c.videos.length === 0 &&
            c.imgs[1].cls === 'img-back' &&
            c.imgs[1].src === `assets/images/${EXPECT[i].slug}-back.webp` &&
            c.imgs[1].complete && c.imgs[1].natural[0] > 200 && c.imgs[1].natural[1] > 200;
    }),
    cards.map((c, i) => ({
        slug: EXPECT[i].slug,
        imgs: c.imgs.map((img) => `${img.src.split('/').pop()} ${img.natural.join('x')}`),
        videos: c.videos.map((v) => `${v.src} preload=${v.preload} autoplay=${v.autoplay}`),
    })));
check('tallas: S/M/L/XL en las 5 cards, con exactamente una activa y aria-pressed coherente',
    cards.every((c) => c.sizes.length === 4 &&
        c.sizes.map((s) => s.size).join('') === 'SMLXL' &&
        c.sizes.filter((s) => s.active).length === 1 &&
        c.sizes.every((s) => (s.active ? s.pressed === 'true' : s.pressed === 'false'))),
    cards.map((c) => c.sizes.map((s) => `${s.size}${s.active ? '*' : ''}`).join(' ')));

check('textos: subtítulo "Five models…" y lock-text del código postal',
    section.subtitle === SUBTITLE && section.lockText === LOCK_TEXT,
    { subtitle: section.subtitle, lockText: section.lockText });
check('contador: 05 ITEMS visible en Space Mono 10px fucsia y 5 cards en el grid',
    section.counterText === '05 ITEMS' && section.counterVisible && section.cardsInGrid === 5 &&
    /Space Mono/.test(section.counterStyle?.font ?? '') && section.counterStyle?.size === '10px',
    { text: section.counterText, visible: section.counterVisible, style: section.counterStyle, cards: section.cardsInGrid });
check('estado desbloqueado: lock oculto', section.lockVisible === false, section.lockVisible);
// ---------- Hover en las 5 cards: swap (3) y loop en vídeo (2) ----------
const hoverStates = [];
for (let n = 1; n <= 5; n++) {
    await unhover();
    const idle = await cardState(n);
    await hoverSelector(`#drop-047-grid .product-item:nth-child(${n}) .product-img-wrap`);
    const hover = await cardState(n);
    await unhover();
    const after = await cardState(n);
    hoverStates.push({ n, idle, hover, after });
}
const swapHover = hoverStates.filter((s) => SWAP_CARDS.includes(s.n));
const swapLog = swapHover.map((s) => ({ n: s.n, idleBack: s.idle.backOpacity, hoverBack: s.hover.backOpacity, afterBack: s.after.backOpacity }));
check('swap (BALDOSINES, POKER, VERMUT): .img-back aparece (opacity 1) al hover sin apagar el front',
    swapHover.every((s) => s.idle.backOpacity === 0 && s.hover.backOpacity === 1 && s.hover.frontOpacity === 1), swapLog);
check('swap (BALDOSINES, POKER, VERMUT): al salir del hover la trasera vuelve a opacity 0',
    swapHover.every((s) => s.after.backOpacity === 0), swapLog);
check('las 5 cards: la img frontal nunca baja de opacity 1 (reposo, hover y salida)',
    hoverStates.every((s) => s.idle.frontOpacity === 1 && s.hover.frontOpacity === 1 && s.after.frontOpacity === 1),
    hoverStates.map((s) => ({ n: s.n, idle: s.idle.frontOpacity, hover: s.hover.frontOpacity, after: s.after.frontOpacity })));
check('hover minimal intacto: solo sombra, borde #E1E1E1 y la card no se mueve',
    hoverStates.every((s) => s.idle.boxShadow === 'none' && s.hover.boxShadow !== 'none' &&
        s.hover.borderColor === s.idle.borderColor && s.idle.borderColor === 'rgb(225, 225, 225)' &&
        s.hover.cardTransform === s.idle.cardTransform),
    { idle: hoverStates[0].idle, hover: hoverStates[0].hover });
check('zoom suave de la imagen: scale 1.05 al hover en las 5 cards',
    hoverStates.every((s) => /^matrix\(1\.05,/.test(s.hover.frontTransform)),
    hoverStates.map((s) => s.hover.frontTransform));
check('encuadre en reposo: scale 1.06 solo en FLAMENCO y CARPAS (fotos pequeñas); el resto sin transform',
    hoverStates.every((s) => (VIDEO_CARDS.includes(s.n)
        ? /^matrix\(1\.06,/.test(s.idle.frontTransform)
        : s.idle.frontTransform === 'none')),
    hoverStates.map((s) => ({ n: s.n, idle: s.idle.frontTransform })));

// Red: tras el primer hover ya se han pedido los 2 mp4 de card (y solo esos).
const loopReq = cardLoopRequests();
check('red: los 2 .mp4 de card se piden solo tras el primer hover (flamenco + carpas, ninguno más)',
    loopReq.length === 2 &&
    loopReq.some((u) => /flamenco-loop\.mp4$/.test(u)) &&
    loopReq.some((u) => /carpas-loop\.mp4$/.test(u)),
    loopReq);

// ---------- Loop en vídeo: FLAMENCO (2) y CARPAS (4) ----------
const videoLoops = [];
for (const n of VIDEO_CARDS) {
    await unhover();
    const idle = await videoState(n);
    await hoverSelector(`#drop-047-grid .product-item:nth-child(${n}) .product-img-wrap`);
    const hover1 = await videoState(n);
    await sleep(800);
    const hover2 = await videoState(n);
    // Salto al final del clip: comprueba que el loop reinicia sin quedarse parado.
    await evaluate(`(() => {
        const v = document.querySelector('#drop-047-grid .product-item:nth-child(${n}) .product-loop');
        v.currentTime = Math.max(0, v.duration - 0.35);
        return true;
    })()`);
    await sleep(1300);
    const looped = await videoState(n);
    await unhover();
    const after = await videoState(n);
    videoLoops.push({ n, idle, hover1, hover2, looped, after });
}
const vLog = videoLoops.map((v) => ({
    n: v.n, src: v.idle?.src, idleOpacity: v.idle?.opacity, idlePaused: v.idle?.paused,
    hoverOpacity: v.hover1?.opacity, hoverPaused: v.hover1?.paused, muted: v.hover1?.muted, loop: v.hover1?.loop,
    t1: v.hover1?.currentTime, t2: v.hover2?.currentTime, duration: v.hover1?.duration,
    loopedPaused: v.looped?.paused, loopedTime: v.looped?.currentTime,
    afterPaused: v.after?.paused, afterTime: v.after?.currentTime, afterOpacity: v.after?.opacity,
}));
check('loop: <video> encima del frontal (absolute, inset 0, object-fit cover, z-index 2) y oculto en reposo',
    videoLoops.every((v) => v.idle && v.idle.position === 'absolute' && v.idle.objectFit === 'cover' &&
        v.idle.zIndex === '2' && v.idle.inset === '0px 0px 0px 0px' && v.idle.coversPlate &&
        v.idle.opacity === 0 && v.idle.paused === true && v.idle.currentTime === 0 &&
        v.idle.hasBack === false),
    videoLoops.map((v) => ({ n: v.n, idle: v.idle })));
check('loop: al hover el clip se funde a opacity 1, muteado, en loop y reproduciendo (clip de ~4s)',
    videoLoops.every((v) => v.hover1.opacity === 1 && v.hover1.paused === false && v.hover1.muted === true &&
        v.hover1.mutedAttr === true && v.hover1.loop === true && v.hover1.playsinline === true &&
        v.hover1.duration >= 3 && v.hover1.duration <= 5.5),
    vLog);
check('loop: el tiempo avanza mientras el puntero está encima',
    videoLoops.every((v) => v.hover2.currentTime > v.hover1.currentTime + 0.3),
    videoLoops.map((v) => ({ n: v.n, t1: v.hover1.currentTime, t2: v.hover2.currentTime })));
check('loop: al llegar al final reinicia solo (no se queda parado)',
    videoLoops.every((v) => v.looped.paused === false && v.looped.currentTime < 1.5),
    videoLoops.map((v) => ({ n: v.n, paused: v.looped.paused, time: v.looped.currentTime })));
check('loop: al salir del hover se pausa, vuelve al fotograma 0 y se oculta (opacity 0)',
    videoLoops.every((v) => v.after.paused === true && v.after.currentTime === 0 && v.after.opacity === 0),
    videoLoops.map((v) => ({ n: v.n, paused: v.after.paused, time: v.after.currentTime, opacity: v.after.opacity })));
check('loop: la img frontal sigue a opacity 1 en todo el ciclo (sin huecos)',
    videoLoops.every((v) => v.idle.frontOpacity === 1 && v.hover1.frontOpacity === 1 &&
        v.hover2.frontOpacity === 1 && v.looped.frontOpacity === 1 && v.after.frontOpacity === 1),
    videoLoops.map((v) => ({ n: v.n, idle: v.idle.frontOpacity, hover: v.hover1.frontOpacity, after: v.after.frontOpacity })));


// ---------- Prueba visual del swap (BALDOSINES) y del loop (FLAMENCO, CARPAS) ----------
await hoverSelector('#drop-047-grid .product-item:nth-child(1) .product-img-wrap');
const shotSwap = await screenshotElement('#drop-047-grid .product-item:nth-child(1)', 'catalog-swap-1600.png');
await unhover();
const shotLoops = {};
for (const [n, name] of [[2, 'flamenco'], [4, 'carpas']]) {
    await hoverSelector(`#drop-047-grid .product-item:nth-child(${n}) .product-img-wrap`);
    await sleep(1000); // deja que el clip avance para capturar un frame representativo
    shotLoops[name] = await screenshotElement(`#drop-047-grid .product-item:nth-child(${n})`, `catalog-loop-${name}-1600.png`);
    await unhover();
}

// La toast fija vive fuera del viewport (translateY 100% + 6rem): las capturas
// de elemento la dibujan por captureBeyondViewport, pero no debe estar visible.
const toast = await evaluate(`(() => {
    const t = document.getElementById('cart-toast');
    if (!t) return null;
    const r = t.getBoundingClientRect();
    return { className: t.className, text: t.textContent.trim(), top: +r.top.toFixed(1), vh: window.innerHeight, visible: t.classList.contains('visible') };
})()`);
check('toast oculto en reposo (sin .visible y por debajo del viewport)',
    !!toast && toast.visible === false && toast.top >= toast.vh, toast);

// ---------- Next Drop intacto ----------
const next1600 = await nextDropInfo();
check('Next Drop intacto en 1600: 4 cards en una fila (span 3)',
    next1600.length === 4 && next1600.every((c) => c.start === 'span 3') && spread(next1600.map((c) => c.y)) <= 1,
    next1600.map((c) => `${c.start} y=${c.y}`));

// ---------- RESERVE -> URL de Tally ----------
await evaluate(`(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; return true; })()`);
const reserveUrls = [];
for (let n = 1; n <= 5; n++) {
    await clickSelector(`#drop-047-grid .product-item:nth-child(${n}) .reserve-btn`);
    const opened = await evaluate('window.__opened.slice()');
    reserveUrls.push(opened[opened.length - 1] ?? null);
}
const expectedUrls = EXPECT.map((e) => `https://tally.so/r/WJz19Q?model=${e.model}&size=M`);
check('RESERVE: URL Tally con el data-model nuevo + talla activa (M) en las 5 cards',
    reserveUrls.every((u, i) => u === expectedUrls[i]),
    reserveUrls.map((u, i) => ({ got: u, expected: expectedUrls[i] })));

await clickSelector('#drop-047-grid .product-item:nth-child(2) .size-btn[data-size="L"]');
const sizeAfter = await evaluate(`(() => {
    const card = document.querySelector('#drop-047-grid .product-item:nth-child(2)');
    return [...card.querySelectorAll('.size-btn')].map((b) => b.dataset.size + (b.classList.contains('active') ? '*' : '') + ':' + b.getAttribute('aria-pressed'));
})()`);
await clickSelector('#drop-047-grid .product-item:nth-child(2) .reserve-btn');
const opened2 = await evaluate('window.__opened.slice()');
const url2 = opened2[opened2.length - 1];
check('RESERVE: al elegir la talla L la URL pasa a model=FLAMENCO&size=L',
    url2 === 'https://tally.so/r/WJz19Q?model=FLAMENCO&size=L' && sizeAfter.join(' ') === 'S:false M:false L*:true XL:false',
    { url2, sizeAfter });
// ---------- 2. Tablet 1024 ----------
await setViewport('tablet');
await sleep(500);
await scrollToDrops();
const g1024 = await gridInfo();
const rows1024 = groupRows(g1024.rects);
const last1024 = rows1024[rows1024.length - 1]?.items ?? [];
const centered1024 = last1024.length === 1
    ? { left: last1024[0].x, right: +(g1024.gridWidth - last1024[0].right).toFixed(1) }
    : null;
const shot1024 = await screenshotElement('#drops', 'catalog-1024.png');
check('1024: layout 2 + 2 + 1', rows1024.length === 3 && rows1024.map((r) => r.count).join(',') === '2,2,1',
    rows1024.map((r) => r.count));
check('1024: las 5 cards a media retícula (span 6) y sin scroll horizontal',
    spread(g1024.rects.map((r) => r.w)) <= 1 &&
    Math.abs(g1024.rects[0].w - (g1024.gridWidth - parseFloat(g1024.gap)) / 2) <= 2 &&
    g1024.overflowX <= 1,
    { widths: g1024.rects.map((r) => r.w), gridWidth: g1024.gridWidth, gap: g1024.gap, overflowX: g1024.overflowX });
check('1024: la 5ª card queda centrada (hueco igual a ambos lados)',
    !!centered1024 && Math.abs(centered1024.left - centered1024.right) <= 1 && centered1024.left > 100, centered1024);
const next1024 = await nextDropInfo();
check('Next Drop intacto en 1024: 2 + 2 (span 6)',
    next1024.length === 4 && next1024.every((c) => c.start === 'span 6') && groupRows(next1024).length === 2,
    next1024.map((c) => `${c.start} y=${c.y}`));

// ---------- 3. Móvil 390 ----------
await setViewport('mobile');
await sleep(500);
await scrollToDrops();
const g390 = await gridInfo();
const rows390 = groupRows(g390.rects, 3);
const shot390 = await screenshot('catalog-390.png');
check('390: apilado (5 filas de 1 card)', rows390.length === 5 && rows390.every((r) => r.count === 1),
    rows390.map((r) => r.count));
check('390: todas las cards a ancho completo y sin scroll horizontal',
    spread(g390.rects.map((r) => r.x)) <= 1 && spread(g390.rects.map((r) => r.w)) <= 1 &&
    Math.abs(g390.rects[0].w - g390.gridWidth) <= 1 && g390.overflowX <= 1,
    { xs: g390.rects.map((r) => r.x), widths: g390.rects.map((r) => r.w), gridWidth: g390.gridWidth, overflowX: g390.overflowX });
const next390 = await nextDropInfo();
check('Next Drop intacto en 390: 4 filas de 1 (span 12)',
    next390.length === 4 && next390.every((c) => c.start === 'span 12') && groupRows(next390, 3).length === 4,
    next390.map((c) => c.start));
const cards390 = await evaluate(`(() => {
    return [...document.querySelectorAll('#drop-047-grid .product-item')].map((c) => {
        const v = c.querySelector('.product-loop');
        const f = c.querySelector('.img-front');
        const wr = c.querySelector('.product-img-wrap').getBoundingClientRect();
        const vr = v ? v.getBoundingClientRect() : null;
        return {
            model: c.dataset.model,
            hasVideo: !!v,
            opacity: v ? +getComputedStyle(v).opacity : null,
            paused: v ? v.paused : null,
            covers: vr ? (Math.abs(vr.width - wr.width) <= 1 && Math.abs(vr.height - wr.height) <= 1) : null,
            frontOpacity: +getComputedStyle(f).opacity,
        };
    });
})()`);
check('390: sin hover las 2 cards de vídeo muestran la foto limpia (vídeo oculto, en pausa y tapando el plato)',
    cards390.filter((c) => c.hasVideo).length === 2 &&
    cards390.filter((c) => c.hasVideo).every((c) => c.opacity === 0 && c.paused === true && c.covers === true && c.frontOpacity === 1),
    cards390);

// ---------- 4. Estado bloqueado (lock-text nuevo) ----------
await setViewport('desktop');
const loopReqBeforeReload = cardLoopRequests().length;
await loadPage({ code: null, fresh: true });
await scrollToDrops();
const loopReqAfterReload = cardLoopRequests().length;
check('red: una recarga fresca sin hover no vuelve a pedir los .mp4 de card',
    loopReqAfterReload === loopReqBeforeReload,
    { before: loopReqBeforeReload, after: loopReqAfterReload, urls: cardLoopRequests() });
const lockedSection = await sectionInfo();
const shotLocked = await screenshotElement('#drops', 'catalog-locked.png');
check('estado bloqueado: lock visible con el nuevo lock-text, contador 05 ITEMS y subtítulo visibles',
    lockedSection.lockVisible === true && lockedSection.lockText === LOCK_TEXT &&
    lockedSection.counterText === '05 ITEMS' && lockedSection.counterVisible &&
    lockedSection.subtitle === SUBTITLE, lockedSection);

// ---------- Reporte ----------
const failed = checks.filter((c) => !c.ok);
// 206 (Partial Content) es la respuesta correcta del mp4 con Range: el servidor
// de validación soporta Range, así que se acepta junto a 200.
const okStatus = (s) => s === 200 || s === 206;
const non200 = httpResponses.filter((r) => !okStatus(r.status));
const localNon200 = non200.filter((r) => r.url.startsWith('http://127.0.0.1:8124'));
check('red: todas las peticiones locales responden 200/206 (imágenes nuevas incluidas)',
    localNon200.length === 0, localNon200);
const imageStatuses = httpResponses
    .filter((r) => r.url.includes('/assets/images/'))
    .map((r) => ({ file: r.url.split('/').pop(), status: r.status }));
check('sin excepciones de runtime', runtimeExceptions.length === 0, runtimeExceptions);

const report = {
    generatedAt: new Date().toISOString(),
    url: BASE,
    screenshots: { desktop1600: shot1600, tablet1024: shot1024, mobile390: shot390, locked1600: shotLocked, swapHover1600: shotSwap, loopFlamenco1600: shotLoops.flamenco, loopCarpas1600: shotLoops.carpas },
    layout: {
        desktop: { gridWidth: g1600.gridWidth, gap: g1600.gap, rows: rows1600.map((r) => r.count), rects: g1600.rects, leftGap: leftGap1600, rightGap: rightGap1600 },
        tablet: { gridWidth: g1024.gridWidth, rows: rows1024.map((r) => r.count), rects: g1024.rects, centered: centered1024 },
        mobile: { gridWidth: g390.gridWidth, rows: rows390.map((r) => r.count), rects: g390.rects, overflowX: g390.overflowX },
    },
    cards,
    section,
    swap: swapLog,
    videoLoops: vLog,
    loopRequests: loopReq,
    cards390,
    reserveUrls,
    nextDrop: { desktop: next1600, tablet: next1024, mobile: next390 },
    lockedSection,
    http: { localNon200, allNon200: non200, imageStatuses, runtimeExceptions },
    summary: { total: checks.length, passed: checks.length - failed.length, failed: failed.length },
    checks,
};
writeFileSync(path.join(OUT, 'catalog-report.json'), JSON.stringify(report, null, 2));

console.log('=== LAYOUT ===');
console.log(JSON.stringify({ desktop: report.layout.desktop.rows, tablet: report.layout.tablet.rows, mobile: report.layout.mobile.rows, leftGap: leftGap1600, rightGap: rightGap1600, tabletCentered: centered1024 }, null, 2));
console.log('\n=== RESERVE URLS ===');
console.log(JSON.stringify({ reserveUrls, url2 }, null, 2));
console.log('\n=== TOAST ===');
console.log(JSON.stringify(toast, null, 2));
console.log('\n=== VIDEO LOOPS ===');
console.log(JSON.stringify(vLog, null, 2));
console.log('\n=== LOOP REQUESTS ===');
console.log(JSON.stringify({ atLoad: loopReqAtLoad, afterHover: loopReq, reloadDelta: loopReqAfterReload - loopReqBeforeReload }, null, 2));
console.log('\n=== CHECKS ===');
for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail === '' ? '' : `  -> ${JSON.stringify(c.detail)}`}`);
}
console.log(`\n=== RESUMEN: ${checks.length - failed.length}/${checks.length} OK, ${failed.length} fallos ===`);
console.log(`Capturas: ${shot1600} | ${shot1024} | ${shot390} | ${shotLocked} | ${shotSwap} | ${shotLoops.flamenco} | ${shotLoops.carpas}`);
console.log(`Informe: ${path.join(OUT, 'catalog-report.json')}`);

ws.close();
process.exit(failed.length ? 1 : 0);






