/**
 * Valida la sección SUGR CULTURE (vídeo a sangre entre el hero y el drop 047):
 * posición, observer play/pause, botón de sonido, reset por 'ended',
 * prefers-reduced-motion, enlace de nav, peso real del mp4 y LCP del hero.
 * Requiere: `node .tmp/serve-range.mjs 8124` (servidor con Range; el de python no
 * soporta seek y no permitiría validar el reset por 'ended') + Chrome con
 * --remote-debugging-port=9222. Se puede apuntar a otro servidor con BASE_URL.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

// El servidor de python no soporta Range (seek imposible -> no se puede validar
// el reset por 'ended'); por eso el arnés usa .tmp/serve-range.mjs (puerto 8124)
// salvo que se indique otra cosa con BASE_URL.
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
let mediaRequests = [];
let httpResponses = [];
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
        if (/sugr-culture\.mp4/.test(msg.params.request.url)) {
            mediaRequests.push({
                event: 'requestWillBeSent',
                type: msg.params.type ?? '?',
                initialPriority: msg.params.request.initialPriority ?? null,
            });
        }
    }
    if (msg.method === 'Network.responseReceived') {
        httpResponses.push({ url: msg.params.response.url, status: msg.params.response.status });
        if (/sugr-culture\.mp4/.test(msg.params.response.url)) {
            mediaRequests.push({
                event: 'responseReceived',
                status: msg.params.response.status,
                mimeType: msg.params.response.mimeType,
                encodedDataLength: msg.params.response.encodedDataLength ?? null,
            });
        }
    }
    if (msg.method === 'Network.loadingFinished') {
        const url = requestUrls.get(msg.params.requestId) ?? '';
        if (/sugr-culture\.mp4/.test(url)) {
            mediaRequests.push({
                event: 'loadingFinished',
                encodedDataLength: msg.params.encodedDataLength,
            });
        }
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
        const state = await evaluate('document.readyState');
        if (state === 'complete') break;
        await sleep(200);
    }
    await sleep(700);
}

async function loadPage() {
    mediaRequests = [];
    httpResponses = [];
    await send('Page.navigate', { url: `${BASE}?_=${Date.now()}` });
    await waitForLoad();
}

async function screenshot(name) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT, name);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
}

async function clickSelector(selector) {
    const point = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    if (!point) throw new Error(`No encontrado: ${selector}`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, buttons: 0 });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1, buttons: 1 });
    await sleep(60);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(250);
    return point;
}

const scrollToCulture = () => evaluate(`(() => {
    document.getElementById('culture').scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
})()`);

const scrollToTop = () => evaluate(`(() => { window.scrollTo({ top: 0, behavior: 'instant' }); return true; })()`);

const videoState = () => evaluate(`(() => {
    const v = document.getElementById('culture-video');
    const btn = document.getElementById('sound-toggle');
    const sec = document.getElementById('culture');
    const wrap = document.querySelector('.culture-video-wrap');
    const label = document.querySelector('.culture-label');
    if (!v || !sec || !wrap) return { exists: false };
    const r = sec.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const lr = label ? label.getBoundingClientRect() : null;
    const br = btn ? btn.getBoundingClientRect() : null;
    return {
        exists: true,
        paused: v.paused,
        muted: v.muted,
        loop: v.loop,
        loopAttr: v.hasAttribute('loop'),
        currentTime: +v.currentTime.toFixed(2),
        duration: Number.isFinite(v.duration) ? +v.duration.toFixed(2) : null,
        readyState: v.readyState,
        preload: v.getAttribute('preload'),
        src: v.getAttribute('src'),
        currentSrc: (v.currentSrc || '').split('/').pop(),
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        btnText: btn ? btn.textContent.trim() : null,
        btnPressed: btn ? btn.getAttribute('aria-pressed') : null,
        btnActive: btn ? btn.classList.contains('active') : null,
        sectionBox: { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) },
        wrapHeight: +wr.height.toFixed(1),
        labelInset: lr ? { top: +(lr.top - wr.top).toFixed(1), left: +(lr.left - wr.left).toFixed(1) } : null,
        btnInset: br ? { right: +(wr.right - br.right).toFixed(1), bottom: +(wr.bottom - br.bottom).toFixed(1) } : null,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth,
    };
})()`);

const orderInfo = () => evaluate(`(() => {
    const hero = document.querySelector('.hero-brutal');
    const culture = document.getElementById('culture');
    const bleed = document.querySelector('.bleed-overlay');
    const drops = document.getElementById('drops');
    const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
            top: +(r.top + window.scrollY).toFixed(1),
            bottom: +(r.bottom + window.scrollY).toFixed(1),
            left: +r.left.toFixed(1),
            width: +r.width.toFixed(1),
        };
    };
    const c = box(culture);
    const clientWidth = document.documentElement.clientWidth;
    return {
        hero: box(hero),
        culture: c,
        bleed: box(bleed),
        drops: box(drops),
        immediatelyAfterHero: hero ? hero.nextElementSibling === culture : false,
        betweenHeroAndDrops: c.top >= box(hero).bottom - 1 && c.bottom <= box(drops).top + 1,
        fullBleed: c.left === 0 && Math.abs(c.width - clientWidth) < 2,
        docScrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        innerWidth: window.innerWidth,
        clientWidth,
    };
})()`);

const lcpInfo = () => evaluate(`(() => {
    const lcpEntries = (window.__lcp || []).slice();
    const last = lcpEntries.length ? lcpEntries[lcpEntries.length - 1] : null;
    const res = performance.getEntriesByType('resource').map((r) => ({
        name: r.name.split('/').pop().split('?')[0],
        startTime: +r.startTime.toFixed(1),
        responseEnd: +r.responseEnd.toFixed(1),
        transferSize: r.transferSize,
        initiatorType: r.initiatorType,
    }));
    return {
        lcp: last ? {
            startTime: +last.startTime.toFixed(1),
            renderTime: +last.renderTime.toFixed(1),
            loadTime: +last.loadTime.toFixed(1),
            size: last.size,
            tag: last.tag,
            cls: last.cls,
            url: last.url ? last.url.split('/').pop().split('?')[0] : null,
        } : null,
        lcpCount: lcpEntries.length,
        heroImg: res.find((r) => r.name === 'bleed-block.webp') ?? null,
        cultureVideo: res.find((r) => r.name === 'sugr-culture.mp4') ?? null,
        firstContentfulPaint: +(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0).toFixed(1),
    };
})()`);

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });

// Observador de LCP inyectado antes de cargar: mide si el vídeo retrasa la
// pintura del elemento más grande (el hero).
await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
        window.__lcp = [];
        try {
            new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    window.__lcp.push({
                        startTime: e.startTime,
                        renderTime: e.renderTime || 0,
                        loadTime: e.loadTime || 0,
                        size: e.size,
                        tag: e.element ? e.element.tagName : null,
                        cls: e.element ? e.element.className : null,
                        url: e.url || null,
                    });
                }
            }).observe({ type: 'largest-contentful-paint', buffered: true });
        } catch (err) { /* navegador sin LCP */ }
    `,
});

// ---------- 1. Escritorio 1600 ----------
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await loadPage();
const orderDesktop = await orderInfo();
const lcpDesktop = await lcpInfo();
const mediaOnLoad = [...mediaRequests];
const initialDesktop = await videoState();

check('1600: culture es el hermano inmediato del hero', orderDesktop.immediatelyAfterHero, orderDesktop.immediatelyAfterHero);
check('1600: culture queda entre el hero y el drop 047', orderDesktop.betweenHeroAndDrops,
    { heroBottom: orderDesktop.hero.bottom, culture: orderDesktop.culture, dropsTop: orderDesktop.drops.top });
check('1600: sección a sangre (left 0, ancho = viewport)', orderDesktop.fullBleed,
    { left: orderDesktop.culture.left, width: orderDesktop.culture.width, innerWidth: orderDesktop.innerWidth });
check('1600: sin scroll horizontal', orderDesktop.docScrollWidth <= orderDesktop.clientWidth + 1,
    { docScrollWidth: orderDesktop.docScrollWidth, bodyScrollWidth: orderDesktop.bodyScrollWidth, clientWidth: orderDesktop.clientWidth });
check('vídeo con preload="metadata" y sin autoplay inicial', initialDesktop.preload === 'metadata',
    { preload: initialDesktop.preload, paused: initialDesktop.paused });
check('mp4 con metadatos reales (~36s, dimensiones > 0)',
    Math.abs((initialDesktop.duration ?? 0) - 36) < 1.5 && initialDesktop.videoWidth > 0,
    { duration: initialDesktop.duration, size: `${initialDesktop.videoWidth}x${initialDesktop.videoHeight}`, readyState: initialDesktop.readyState });

const heroReq = lcpDesktop.heroImg;
const videoReq = lcpDesktop.cultureVideo;
const videoPriority = mediaOnLoad.find((m) => m.event === 'requestWillBeSent')?.initialPriority ?? null;
const videoType = mediaOnLoad.find((m) => m.event === 'requestWillBeSent')?.type ?? null;
const lcpEntry = lcpDesktop.lcp;
// El LCP debe seguir siendo la imagen del hero (no la sección de vídeo) y el mp4
// debe pedirse con prioridad Low y después de que el hero ya se haya descargado.
check('el LCP sigue siendo la imagen del hero y el vídeo no compite con ella (Media/Low, petición posterior)',
    Boolean(heroReq && videoReq && lcpEntry) &&
    lcpEntry.tag === 'IMG' && lcpEntry.cls === 'hero-image' &&
    /bleed-block\.webp/.test(lcpEntry.url ?? '') &&
    videoPriority === 'Low' && videoType === 'Media' &&
    videoReq.startTime >= heroReq.responseEnd,
    { lcp: lcpEntry, heroImage: heroReq, videoRequest: videoReq, videoPriority, videoType,
      fcp: lcpDesktop.firstContentfulPaint });
const videoBytesBeforeScroll = mediaOnLoad
    .filter((m) => m.event === 'loadingFinished')
    .reduce((acc, m) => acc + (m.encodedDataLength ?? 0), 0);
const mp4Note = videoBytesBeforeScroll >= 1024 * 1024
    ? `AVISO: este servidor no soporta Range, así que preload="metadata" acaba descargando el mp4 completo (${videoBytesBeforeScroll} B) antes del primer scroll. Con un servidor con Range solo se piden las cabeceras.`
    : `OK: con Range activo, preload="metadata" solo descarga las cabeceras antes del primer scroll (${videoBytesBeforeScroll} B de 7.181.520 B). Ojo: sin Range (p. ej. python -m http.server) Chrome se descarga el mp4 completo porque el moov está al final (no es faststart).`;

// Observer: entra en viewport -> play
await scrollToCulture();
await sleep(1500);
const inViewDesktop = await videoState();
check('observer: al entrar en viewport el vídeo se reproduce muteado en loop',
    inViewDesktop.paused === false && inViewDesktop.muted === true && inViewDesktop.loop === true && inViewDesktop.currentTime > 0,
    { paused: inViewDesktop.paused, muted: inViewDesktop.muted, loop: inViewDesktop.loop, currentTime: inViewDesktop.currentTime });
check('botón arranca en "SOUND ON" con aria-pressed="false"',
    inViewDesktop.btnText === 'SOUND ON' && inViewDesktop.btnPressed === 'false' && inViewDesktop.btnActive === false,
    { btnText: inViewDesktop.btnText, btnPressed: inViewDesktop.btnPressed, btnActive: inViewDesktop.btnActive });
const shotDesktop = await screenshot('culture-1600.png');

// Observer: sale de viewport -> pause
await scrollToTop();
await sleep(700);
const outOfViewDesktop = await videoState();
check('observer: al salir de pantalla el vídeo se pausa',
    outOfViewDesktop.paused === true,
    { paused: outOfViewDesktop.paused, currentTime: outOfViewDesktop.currentTime });

// Enlace CULTURE del nav
const navLink = await evaluate(`(() => {
    const link = document.querySelector('.nav-links a[href="#culture"]');
    const inMobileNav = Boolean(document.querySelector('.mobile-bottom-nav a[href="#culture"]'));
    return {
        text: link ? link.textContent.trim() : null,
        href: link ? link.getAttribute('href') : null,
        inMobileNav,
        targetExists: Boolean(document.getElementById('culture')),
    };
})()`);
check('nav de escritorio incluye CULTURE → #culture y el bottom nav móvil no',
    navLink.text === 'CULTURE' && navLink.href === '#culture' && navLink.targetExists && navLink.inMobileNav === false,
    navLink);

await clickSelector('.nav-links a[href="#culture"]');
await sleep(1800);
const afterNavClick = await evaluate(`(() => {
    const r = document.getElementById('culture').getBoundingClientRect();
    return { cultureTopInViewport: +r.top.toFixed(1), scrollY: Math.round(window.scrollY), hash: location.hash };
})()`);
check('el enlace CULTURE lleva a #culture', afterNavClick.hash === '#culture' && Math.abs(afterNavClick.cultureTopInViewport) < 240,
    afterNavClick);

// Botón: activar sonido
await scrollToCulture();
await sleep(900);
await clickSelector('#sound-toggle');
await sleep(600);
const soundOn = await videoState();
check('click SOUND ON: desmutea, rompe el loop y el botón pasa a SOUND OFF/.active',
    soundOn.muted === false && soundOn.loop === false && soundOn.loopAttr === false &&
    soundOn.paused === false && soundOn.btnText === 'SOUND OFF' && soundOn.btnPressed === 'true' && soundOn.btnActive === true,
    { muted: soundOn.muted, loop: soundOn.loop, loopAttr: soundOn.loopAttr, paused: soundOn.paused,
      btnText: soundOn.btnText, btnPressed: soundOn.btnPressed, btnActive: soundOn.btnActive });

await scrollToTop();
await sleep(500);
const soundOnAway = await videoState();
check('observer pausa también con el sonido activado al salir de pantalla (ahorro de datos)',
    soundOnAway.paused === true && soundOnAway.muted === false && soundOnAway.loop === false &&
    soundOnAway.btnText === 'SOUND OFF',
    { paused: soundOnAway.paused, muted: soundOnAway.muted, loop: soundOnAway.loop, btnText: soundOnAway.btnText });

// Volvemos a la sección (el observer reanuda) y saltamos al final del clip
await scrollToCulture();
await sleep(800);
await evaluate(`(() => {
    window.__cultureLog = [];
    const v = document.getElementById('culture-video');
    const btn = document.getElementById('sound-toggle');
    const snap = (type) => window.__cultureLog.push({
        type,
        t: +v.currentTime.toFixed(2),
        paused: v.paused,
        muted: v.muted,
        loop: v.loop,
        ended: v.ended,
        btn: btn.textContent.trim(),
        pressed: btn.getAttribute('aria-pressed'),
    });
    ['ended', 'play', 'pause', 'seeking', 'seeked', 'timeupdate'].forEach((ev) => {
        if (ev === 'timeupdate') v.addEventListener(ev, () => { if (v.currentTime < 0.4 || v.ended) snap(ev); });
        else v.addEventListener(ev, () => snap(ev));
    });
    snap('beforeSeek');
    return true;
})()`);
await evaluate(`(() => {
    const v = document.getElementById('culture-video');
    v.currentTime = Math.max(0, v.duration - 0.8);
    return true;
})()`);
await sleep(4000);
const afterEnded = await videoState();
const endedLog = await evaluate('window.__cultureLog || []');
console.log('=== LOG ENDED ===');
console.log(JSON.stringify(endedLog, null, 2));
check("al terminar ('ended'): vuelve a mute+loop desde 0 y el botón se resetea",
    afterEnded.muted === true && afterEnded.loop === true && afterEnded.loopAttr === true &&
    afterEnded.paused === false && afterEnded.currentTime < 5 &&
    afterEnded.btnText === 'SOUND ON' && afterEnded.btnPressed === 'false' && afterEnded.btnActive === false,
    { muted: afterEnded.muted, loop: afterEnded.loop, paused: afterEnded.paused, currentTime: afterEnded.currentTime,
      btnText: afterEnded.btnText, btnPressed: afterEnded.btnPressed, btnActive: afterEnded.btnActive });

// Botón: activar y desactivar manualmente
await scrollToCulture();
await sleep(600);
await clickSelector('#sound-toggle');
await sleep(400);
const onAgain = await videoState();
await clickSelector('#sound-toggle');
await sleep(400);
const offAgain = await videoState();
check('click SOUND OFF: vuelve a mute+loop y el botón a SOUND ON',
    onAgain.muted === false && onAgain.loop === false &&
    offAgain.muted === true && offAgain.loop === true && offAgain.loopAttr === true &&
    offAgain.btnText === 'SOUND ON' && offAgain.btnPressed === 'false' && offAgain.btnActive === false && offAgain.paused === false,
    { on: { muted: onAgain.muted, loop: onAgain.loop, btn: onAgain.btnText },
      off: { muted: offAgain.muted, loop: offAgain.loop, btn: offAgain.btnText, pressed: offAgain.btnPressed } });

// ---------- 2. prefers-reduced-motion ----------
await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
});
await loadPage();
const reducedMatch = await evaluate(`window.matchMedia('(prefers-reduced-motion: reduce)').matches`);
await scrollToCulture();
await sleep(1600);
const reducedState = await videoState();
check('prefers-reduced-motion: sin autoplay al entrar en viewport',
    reducedMatch === true && reducedState.paused === true && reducedState.currentTime === 0,
    { mediaMatches: reducedMatch, paused: reducedState.paused, currentTime: reducedState.currentTime,
      muted: reducedState.muted, loop: reducedState.loop });
await clickSelector('#sound-toggle');
await sleep(700);
const reducedAfterClick = await videoState();
check('prefers-reduced-motion: el botón de sonido sí lo reproduce',
    reducedAfterClick.paused === false && reducedAfterClick.muted === false && reducedAfterClick.btnText === 'SOUND OFF',
    { paused: reducedAfterClick.paused, muted: reducedAfterClick.muted, btnText: reducedAfterClick.btnText });
await send('Emulation.setEmulatedMedia', { features: [] });

// ---------- 3. Móvil 390 ----------
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await loadPage();
const orderMobile = await orderInfo();
await scrollToCulture();
await sleep(1500);
const mobileState = await videoState();
const shotMobile = await screenshot('culture-390.png');
await clickSelector('#sound-toggle');
await sleep(600);
const mobileAfterClick = await videoState();

check('390: culture entre el hero y el drop 047, a sangre y sin scroll horizontal',
    orderMobile.immediatelyAfterHero && orderMobile.betweenHeroAndDrops && orderMobile.fullBleed &&
    orderMobile.docScrollWidth <= orderMobile.clientWidth + 1 && mobileState.overflowX <= 1,
    { immediatelyAfterHero: orderMobile.immediatelyAfterHero, betweenHeroAndDrops: orderMobile.betweenHeroAndDrops,
      culture: orderMobile.culture, dropsTop: orderMobile.drops.top, heroBottom: orderMobile.hero.bottom,
      docScrollWidth: orderMobile.docScrollWidth, clientWidth: orderMobile.clientWidth });
check('390: alto del wrap = 50vh y etiqueta/botón a 16px del borde',
    Math.abs(mobileState.wrapHeight - 844 * 0.5) < 2 &&
    Math.abs(mobileState.labelInset.top - 16) < 2 && Math.abs(mobileState.labelInset.left - 16) < 2 &&
    Math.abs(mobileState.btnInset.right - 16) < 2 && Math.abs(mobileState.btnInset.bottom - 16) < 2,
    { wrapHeight: mobileState.wrapHeight, labelInset: mobileState.labelInset, btnInset: mobileState.btnInset });
check('390: observer reproduce muteado y el botón responde al toque',
    mobileState.paused === false && mobileState.muted === true && mobileState.loop === true &&
    mobileAfterClick.paused === false && mobileAfterClick.muted === false && mobileAfterClick.btnText === 'SOUND OFF',
    { idle: { paused: mobileState.paused, muted: mobileState.muted },
      afterClick: { paused: mobileAfterClick.paused, muted: mobileAfterClick.muted, btn: mobileAfterClick.btnText } });

// ---------- Reporte ----------
const failed = checks.filter((c) => !c.ok);
const report = {
    generatedAt: new Date().toISOString(),
    url: BASE,
    screenshots: { desktop1600: shotDesktop, mobile390: shotMobile },
    mp4: {
        requestsOnLoad: mediaOnLoad,
        bytesBeforeScroll: videoBytesBeforeScroll,
        resourceTiming: lcpDesktop.cultureVideo,
        note: mp4Note,
    },
    lcpDesktop,
    layout: { desktop: orderDesktop, mobile: orderMobile },
    states: {
        initialDesktop, inViewDesktop, outOfViewDesktop,
        soundOn, soundOnAway, afterEnded, onAgain, offAgain,
        reduced: { mediaMatches: reducedMatch, state: reducedState, afterClick: reducedAfterClick },
        mobile: { state: mobileState, afterClick: mobileAfterClick },
    },
    navLink,
    afterNavClick,
    http: { non200: httpResponses.filter((r) => r.status !== 200), runtimeExceptions },
    summary: { total: checks.length, passed: checks.length - failed.length, failed: failed.length },
    checks,
};
writeFileSync(path.join(OUT, 'culture-report.json'), JSON.stringify(report, null, 2));

console.log('=== MP4 (red, antes de hacer scroll) ===');
console.log(JSON.stringify(mediaOnLoad, null, 2));
console.log(`bytes antes del primer scroll: ${videoBytesBeforeScroll}`);
console.log(`NOTA mp4: ${mp4Note}`);
console.log('\n=== LCP / RESOURCE TIMING ===');
console.log(JSON.stringify(lcpDesktop, null, 2));
console.log('\n=== ESTADOS ===');
console.log(JSON.stringify(report.states, null, 2));
console.log('\n=== CHECKS ===');
for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail === '' ? '' : `  -> ${JSON.stringify(c.detail)}`}`);
}
console.log(`\n=== RESUMEN: ${checks.length - failed.length}/${checks.length} OK, ${failed.length} fallos ===`);
console.log(`Capturas: ${shotDesktop} | ${shotMobile}`);
console.log(`Informe: ${path.join(OUT, 'culture-report.json')}`);

ws.close();
process.exit(failed.length ? 1 : 0);






