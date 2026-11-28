/**
 * Verificación visual/computada de las nuevas product cards (estilo FA World).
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

const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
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
    await new Promise((resolve) => {
        const onMsg = (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.method === 'Page.loadEventFired') {
                ws.removeEventListener('message', onMsg);
                resolve();
            }
        };
        ws.addEventListener('message', onMsg);
        setTimeout(resolve, 15000);
    });
    await sleep(900);
}

async function scrollThroughPage() {
    await evaluate(`(async () => {
        const step = Math.round(window.innerHeight * 0.75);
        for (let y = 0; y < document.body.scrollHeight; y += step) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 250));
        return document.body.scrollHeight;
    })()`);
    await sleep(600);
}

async function screenshot(name, clip) {
    const params = { format: 'png', captureBeyondViewport: true };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await send('Page.captureScreenshot', params);
    const file = path.join(OUT, name);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
}

async function hoverPoint(selector) {
    const pointOf = () => evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    let point = await pointOf();
    if (!point) throw new Error(`No encontrado: ${selector}`);
    await sleep(350);
    for (let attempt = 0; attempt < 4; attempt++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, buttons: 0 });
        await sleep(300);
        const hovered = await evaluate(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            return Boolean(el && el.matches(':hover'));
        })()`);
        if (hovered) {
            await sleep(400);
            return { ...point, hovered: true };
        }
        point = await pointOf();
    }
    throw new Error(`No se pudo activar :hover en ${selector}`);
}

async function unhover() {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, buttons: 0 });
    await sleep(600);
}

const css = (selector, props, pseudo = null) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const cs = getComputedStyle(el, ${JSON.stringify(pseudo)});
    const out = {};
    for (const p of ${JSON.stringify(props)}) out[p] = cs.getPropertyValue(p).trim();
    return out;
})()`);

const rectOf = (selector) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
})()`);

const clipOf = (selector) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + window.scrollX), y: Math.round(r.top + window.scrollY), width: Math.round(r.width), height: Math.round(r.height) };
})()`);

/* ================= Setup ================= */
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: BASE });
await waitForLoad();
await scrollThroughPage();

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const eq = (a, b) => norm(a) === norm(b);

const BORDER = 'rgb(225, 225, 225)';
const PLATE = 'rgb(247, 247, 247)';
const ACCENT = 'rgb(255, 0, 153)';
const BLACK = 'rgb(0, 0, 0)';
const WHITE = 'rgb(255, 255, 255)';

/* ================= Card base ================= */
const card = await css('[data-product="tee-black"]', ['background-color', 'border-top-color', 'border-top-width', 'border-top-style', 'border-top-left-radius', 'border-top-right-radius', 'box-shadow', 'display', 'flex-direction']);
check('card base: blanca, borde 1px #E1E1E1, radio 3px, sin sombra',
    eq(card['background-color'], WHITE) && eq(card['border-top-color'], BORDER) && card['border-top-width'] === '1px' &&
    card['border-top-style'] === 'solid' && card['border-top-left-radius'] === '3px' && card['border-top-right-radius'] === '3px' &&
    (card['box-shadow'] === 'none' || card['box-shadow'] === ''), card);
check('card sigue siendo columna flex (imagen arriba / panel abajo)',
    card.display === 'flex' && card['flex-direction'] === 'column', card);

const plate = await css('[data-product="tee-black"] .product-img-wrap', ['background-color', 'border-top-left-radius', 'border-top-right-radius']);
check('plato de imagen #F7F7F7 con esquinas superiores 3px',
    eq(plate['background-color'], PLATE) && plate['border-top-left-radius'] === '3px' && plate['border-top-right-radius'] === '3px', plate);

const info = await css('[data-product="tee-black"] .product-info-rich', ['background-color', 'padding-top', 'padding-left', 'gap', 'border-top-width']);
check('panel info: blanco, padding 16px, gap 12px, sin borde superior',
    eq(info['background-color'], WHITE) && info['padding-top'] === '16px' && info['padding-left'] === '16px' &&
    info.gap === '12px' && (info['border-top-width'] === '0px' || info['border-top-style'] === 'none'), info);

const header = await css('[data-product="tee-black"] .product-header', ['justify-content', 'align-items', 'gap']);
check('header producto: nombre/price a los extremos con gap 8px',
    header['justify-content'] === 'space-between' && /^(flex|flow)-start$/.test(header['align-items']) && header.gap === '8px', header);

/* ================= Tipografía ================= */
const name = await css('[data-product="tee-black"] .product-name', ['font-family', 'font-size', 'font-weight', 'line-height', 'color', 'text-transform', 'letter-spacing']);
check('nombre: Inter 13px/600 #000 uppercase',
    /Inter/.test(name['font-family']) && name['font-size'] === '13px' && name['font-weight'] === '600' &&
    eq(name.color, BLACK) && name['text-transform'] === 'uppercase' && name['letter-spacing'] === '0.26px', name);

const price = await css('[data-product="tee-black"] .product-price', ['font-family', 'font-size', 'font-weight', 'color']);
check('precio: Inter 13px/600 negro (no fucsia)',
    /Inter/.test(price['font-family']) && price['font-size'] === '13px' && price['font-weight'] === '600' && eq(price.color, BLACK), price);

/* ================= Badges ================= */
const badge = await css('[data-product="tee-black"] .product-badge', ['background-color', 'color', 'font-family', 'font-size', 'font-weight', 'border-top-color', 'border-top-left-radius', 'top', 'right', 'padding-top', 'padding-left']);
check('badge normal: #F7F7F7, texto negro, borde #E1E1E1, radio 3px, Inter 10px',
    eq(badge['background-color'], PLATE) && eq(badge.color, BLACK) && /Inter/.test(badge['font-family']) &&
    badge['font-size'] === '10px' && badge['font-weight'] === '600' && eq(badge['border-top-color'], BORDER) &&
    badge['border-top-left-radius'] === '3px' && badge.top === '8px' && badge.right === '8px', badge);

const neon = await css('[data-product="tee-06"] .product-badge', ['background-color', 'color', 'border-top-color']);
check('neon badge conserva fucsia con texto negro',
    eq(neon['background-color'], ACCENT) && eq(neon.color, BLACK) && eq(neon['border-top-color'], ACCENT), neon);

/* ================= Tallas ================= */
const sizeIdle = await css('[data-product="tee-black"] .size-btn:not(.active)', ['width', 'height', 'background-color', 'border-top-color', 'border-top-left-radius', 'color', 'font-family', 'font-size', 'font-weight', 'padding-left']);
check('talla inactiva: 32x32, transparente, borde #E1E1E1, radio 3px, Inter 12px',
    sizeIdle.width === '32px' && sizeIdle.height === '32px' && eq(sizeIdle['background-color'], 'rgba(0, 0, 0, 0)') &&
    eq(sizeIdle['border-top-color'], BORDER) && sizeIdle['border-top-left-radius'] === '3px' && eq(sizeIdle.color, BLACK) &&
    /Inter/.test(sizeIdle['font-family']) && sizeIdle['font-size'] === '12px' && sizeIdle['font-weight'] === '600' &&
    sizeIdle['padding-left'] === '0px', sizeIdle);

const sizeActive = await css('[data-product="tee-black"] .size-btn.active', ['background-color', 'color', 'border-top-color']);
check('talla activa: fondo negro, texto blanco, borde negro',
    eq(sizeActive['background-color'], BLACK) && eq(sizeActive.color, WHITE) && eq(sizeActive['border-top-color'], BLACK), sizeActive);

await hoverPoint('[data-product="tee-black"] .size-btn:not(.active)');
const sizeHover = await css('[data-product="tee-black"] .size-btn:not(.active)', ['border-top-color']);
check('hover talla: borde negro',
    eq(sizeHover['border-top-color'], BLACK), sizeHover);

const sizeLabel = await css('[data-product="tee-black"] .size-label', ['font-family', 'font-size', 'color', 'font-weight', 'letter-spacing']);
check('etiqueta SIZE: Inter 11px/600 gris #888',
    /Inter/.test(sizeLabel['font-family']) && sizeLabel['font-size'] === '11px' && sizeLabel['font-weight'] === '600' &&
    eq(sizeLabel.color, 'rgb(136, 136, 136)') && sizeLabel['letter-spacing'] === '0.55px', sizeLabel);

/* ================= Quick Add ================= */
const cta = await css('[data-product="tee-black"] .quick-add-btn', ['background-color', 'color', 'border-top-color', 'border-top-left-radius', 'font-family', 'font-size', 'font-weight', 'padding-top', 'padding-left', 'letter-spacing']);
check('Quick Add: negro/blanco, radio 3px, Inter 12px/600, padding 10x16',
    eq(cta['background-color'], BLACK) && eq(cta.color, WHITE) && eq(cta['border-top-color'], BLACK) &&
    cta['border-top-left-radius'] === '3px' && /Inter/.test(cta['font-family']) && cta['font-size'] === '12px' &&
    cta['font-weight'] === '600' && cta['padding-top'] === '10px' && cta['padding-left'] === '16px', cta);

await hoverPoint('[data-product="tee-black"] .quick-add-btn');
const ctaHover = await css('[data-product="tee-black"] .quick-add-btn', ['background-color', 'color', 'border-top-color']);
check('hover Quick Add: fucsia con texto negro',
    eq(ctaHover['background-color'], ACCENT) && eq(ctaHover.color, BLACK) && eq(ctaHover['border-top-color'], ACCENT), ctaHover);

/* ================= Hover card ================= */
await unhover();
await hoverPoint('[data-product="tee-black"] .product-img-wrap');
const cardHover = await css('[data-product="tee-black"]', ['box-shadow', 'border-top-color']);
check('hover card: sombra suave 0 3px 8px y borde se mantiene #E1E1E1',
    cardHover['box-shadow'].includes('rgba(0, 0, 0, 0.17)') && cardHover['box-shadow'].includes('3px 8px') &&
    eq(cardHover['border-top-color'], BORDER), cardHover);
await unhover();
/* ================= Next Drop ================= */
const nextCard = await css('[data-product="next-01"]', ['background-color', 'border-top-color']);
check('Next Drop card: blanca, borde #E1E1E1',
    eq(nextCard['background-color'], WHITE) && eq(nextCard['border-top-color'], BORDER), nextCard);

const notifyIdle = await css('[data-product="next-01"] .notify-btn', ['background-color', 'color', 'border-top-color']);
check('Notify Me: transparente, borde/texto negros',
    eq(notifyIdle['background-color'], 'rgba(0, 0, 0, 0)') && eq(notifyIdle.color, BLACK) &&
    eq(notifyIdle['border-top-color'], BLACK), notifyIdle);

await hoverPoint('[data-product="next-01"] .notify-btn');
const notifyHover = await css('[data-product="next-01"] .notify-btn', ['background-color', 'color']);
check('hover Notify Me: fondo negro, texto blanco',
    eq(notifyHover['background-color'], BLACK) && eq(notifyHover.color, WHITE), notifyHover);
await unhover();

const nextSpan = await css('[data-product="next-01"]', ['grid-column-start']);
check('Next Drop conserva 4 columnas (span 3)', nextSpan['grid-column-start'] === 'span 3', nextSpan);

/* ================= Grid Drop 01 uniforme ================= */
const dropCards = await evaluate(`(() => [...document.querySelectorAll('.grid-section .product-item')].map((el) => {
    const r = el.getBoundingClientRect();
    return {
        id: el.dataset.product,
        x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
        span: getComputedStyle(el).gridColumnStart,
        row: getComputedStyle(el).gridRowStart
    };
}))()`);
const firstRow = dropCards.slice(0, 3);
const secondRow = dropCards.slice(3);
const sameRow = (row) => Math.max(...row.map((c) => c.y)) - Math.min(...row.map((c) => c.y)) < 2;
const sameWidth = Math.max(...dropCards.map((c) => c.w)) - Math.min(...dropCards.map((c) => c.w)) < 2;
check('Drop 01: 6 cards iguales, span 4, en 2 filas de 3',
    dropCards.length === 6 && dropCards.every((c) => c.span === 'span 4' && c.row === 'auto') &&
    sameWidth && sameRow(firstRow) && sameRow(secondRow) && secondRow[0].y > firstRow[0].y + 10,
    { count: dropCards.length, sameWidth, firstRow, secondRow });
check('Drop 01: la primera card ya no es más ancha ni más alta que el resto',
    Math.abs(firstRow[0].w - firstRow[1].w) < 2 && Math.abs(firstRow[0].h - firstRow[1].h) < 2,
    { first: firstRow[0], second: firstRow[1] });

const overflow = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
check('sin scroll horizontal', overflow === 0, `${overflow}px`);

/* ================= Interacciones JS ================= */
const interaction = await evaluate(`(async () => {
    const card = document.querySelector('[data-product="tee-black"]');
    const xl = card.querySelector('.size-btn[data-size="XL"]');
    xl.click();
    await new Promise((r) => setTimeout(r, 80));
    const activeSize = card.querySelector('.size-btn.active').textContent.trim();
    const add = card.querySelector('.quick-add-btn');
    add.click();
    await new Promise((r) => setTimeout(r, 80));
    const addedText = add.querySelector('.btn-text').textContent.trim();
    const addedClass = add.classList.contains('added');
    const toastVisible = document.getElementById('cart-toast').classList.contains('visible');
    const notify = document.querySelector('[data-product="next-01"] .notify-btn');
    notify.click();
    await new Promise((r) => setTimeout(r, 80));
    const notifyText = notify.querySelector('.btn-text').textContent.trim();
    const notifyClass = notify.classList.contains('registered');
    return { activeSize, addedText, addedClass, toastVisible, notifyText, notifyClass };
})()`);
check('JS: talla XL activa y Quick Add responde con ADDED + toast',
    interaction.activeSize === 'XL' && /ADDED \[XL\]/.test(interaction.addedText) && interaction.addedClass && interaction.toastVisible, interaction);
check('JS: Notify Me entra en estado REGISTERED',
    interaction.notifyText.includes('REGISTERED') && interaction.notifyClass, interaction);

/* ================= Capturas ================= */
await evaluate("document.getElementById('cart-toast').style.visibility = 'hidden'");
const dropsShot = await screenshot('fa-cards-drop01.png', await clipOf('#drops'));
const nextShot = await screenshot('fa-cards-nextdrop.png', await clipOf('#next-drop'));
await evaluate("document.getElementById('cart-toast').style.visibility = ''");

/* ================= Responsive (Drop 01 scopeado) ================= */
async function setViewport(width) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
}
const spansOf = (selector) => evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => getComputedStyle(el).gridColumnStart)`);
const overflowOf = () => evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');

await setViewport(1000);
const tabletDrop = await spansOf('.grid-section .product-item');
const tabletNext = await spansOf('.next-drop-grid .product-item');
check('tablet (1000px): Drop 01 span 6 (2 por fila)',
    tabletDrop.length === 6 && tabletDrop.every((s) => s === 'span 6'), tabletDrop);
check('tablet (1000px): Next Drop span 6 sin cambios',
    tabletNext.length === 4 && tabletNext.every((s) => s === 'span 6'), tabletNext);
const overflowTablet = await overflowOf();
check('tablet: sin scroll horizontal', overflowTablet === 0, `${overflowTablet}px`);

await setViewport(390);
const mobileDrop = await spansOf('.grid-section .product-item');
const mobileNext = await spansOf('.next-drop-grid .product-item');
const mobileRects = await evaluate(`[...document.querySelectorAll('.grid-section .product-item')].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1) };
})`);
const singleColumn = mobileRects.every((r, i) =>
    Math.abs(r.w - mobileRects[0].w) < 2 && (i === 0 || r.y > mobileRects[i - 1].y));
check('móvil (390px): Drop 01 span 12 (1 por fila)',
    mobileDrop.length === 6 && mobileDrop.every((s) => s === 'span 12') && singleColumn, { mobileDrop, mobileRects });
check('móvil (390px): Next Drop span 12 sin cambios',
    mobileNext.length === 4 && mobileNext.every((s) => s === 'span 12'), mobileNext);
const overflowMobile = await overflowOf();
check('móvil: sin scroll horizontal', overflowMobile === 0, `${overflowMobile}px`);

await setViewport(1600);

const report = { checks, screenshots: [dropsShot, nextShot] };
writeFileSync(path.join(OUT, 'fa-cards-report.json'), JSON.stringify(report, null, 2));

let failed = 0;
for (const c of checks) {
    if (!c.ok) failed++;
    console.log(`${c.ok ? 'PASS' : 'FAIL'} · ${c.name}${c.ok ? '' : ' :: ' + JSON.stringify(c.detail)}`);
}
console.log(`\n${checks.length - failed}/${checks.length} checks OK`);
console.log(`Screenshots: ${dropsShot} | ${nextShot}`);
ws.close();
process.exit(failed ? 1 : 0);

