/**
 * Verifica la narrativa "QUALITY LIKE QUALITY":
 * etiqueta tejida en el hero, teaser y página craft.html (contenido + chrome + responsive).
 * Requiere: `python -m http.server 8123` + Chrome con --remote-debugging-port=9222
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:8123';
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
const consoleErrors = [];
let currentPage = 'index.html';

ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        consoleErrors.push(`${currentPage} exception: ${d.text} ${d.exception?.description ?? ''}`);
        return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(`${currentPage} console.error: ${text}`);
        return;
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        consoleErrors.push(`${currentPage} log: ${msg.params.entry.text}`);
        return;
    }
    if (!msg.id) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
    else p.resolve(msg.result);
});

const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId;
    const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timeout CDP ${method}`));
    }, 15000);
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

async function goto(page) {
    currentPage = page;
    await send('Page.navigate', { url: `${BASE}/${page}` });
    for (let i = 0; i < 60; i++) {
        if (await evaluate('document.readyState') === 'complete') break;
        await sleep(200);
    }
    await evaluate(`(async () => {
        await Promise.race([
            (document.fonts?.ready ?? Promise.resolve()),
            new Promise((r) => setTimeout(r, 5000))
        ]);
        return true;
    })()`);
    await evaluate('window.scrollTo(0, 0)');
    await sleep(350);
}

async function shotRegion(name, selector, before = 0, after = 0) {
    // Los elementos fixed (#cart-toast) se cuelan en clips con captureBeyondViewport
    // aunque estén fuera de pantalla por transform. Los ocultamos solo para la toma.
    await evaluate(`(() => {
        if (document.getElementById('shot-hide-fixed')) return;
        const s = document.createElement('style');
        s.id = 'shot-hide-fixed';
        s.textContent = '.cart-toast, .mobile-bottom-nav { display: none !important; }';
        document.head.appendChild(s);
    })()`);
    const clip = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const r = el.getBoundingClientRect();
        return {
            x: Math.max(0, r.left + window.scrollX),
            y: Math.max(0, r.top + window.scrollY - ${before}),
            width: r.width,
            height: r.height + ${before} + ${after},
            scale: 1
        };
    })()`);
    const { data } = await send('Page.captureScreenshot', {
        format: 'png', clip, captureBeyondViewport: true
    });
    writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
    return name;
}

// Recorte a todo el ancho del lienzo (para piezas estrechas como un botón).
async function shotSpan(name, selector, before = 0, after = 0) {
    await evaluate(`(() => {
        if (document.getElementById('shot-hide-fixed')) return;
        const s = document.createElement('style');
        s.id = 'shot-hide-fixed';
        s.textContent = '.cart-toast, .mobile-bottom-nav { display: none !important; }';
        document.head.appendChild(s);
    })()`);
    const clip = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        const r = el.getBoundingClientRect();
        return {
            x: 0,
            y: Math.max(0, r.top + window.scrollY - ${before}),
            width: document.documentElement.clientWidth,
            height: r.height + ${before} + ${after},
            scale: 1
        };
    })()`);
    const { data } = await send('Page.captureScreenshot', {
        format: 'png', clip, captureBeyondViewport: true
    });
    writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
    return name;
}

// Captura fiel de lo que ve el usuario (fixed en su sitio, sin stitching).
async function shotViewport(name) {
    await evaluate(`(() => {
        const s = document.getElementById('shot-hide-fixed');
        if (s) s.remove();
    })()`);
    await sleep(200);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
    return name;
}

const results = [];
function check(label, ok, detail = '') {
    results.push({ label, ok: !!ok, detail });
    console.log(`${ok ? 'OK  ' : 'FAIL'} · ${label}${detail ? ` â€” ${detail}` : ''}`);
}

const ACCENT = 'rgb(255, 0, 153)'; // --accent
const INK = 'rgb(10, 10, 10)';     // --text / --border
const WHITE = 'rgb(255, 255, 255)';
const BODY = 'rgb(51, 51, 51)';    // #333 del artículo

// ---------- índice: etiqueta + teaser ----------
const indexSnapshot = () => evaluate(`(() => {
    const tag = document.querySelector('.quality-tag');
    const hero = document.querySelector('.hero-brutal');
    const title = document.querySelector('.hero-title');
    const img = document.querySelector('.hero-image-container');
    const cs = tag ? getComputedStyle(tag) : null;
    const rect = tag ? tag.getBoundingClientRect() : null;
    const titleRect = title.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const heroRect = hero.getBoundingClientRect();
    const stitches = [...document.querySelectorAll('.quality-tag .tag-stitch')].map((s) => {
        const r = s.getBoundingClientRect();
        const c = getComputedStyle(s);
        return { w: +r.width.toFixed(2), h: +r.height.toFixed(2), bg: c.backgroundColor, radius: c.borderTopLeftRadius };
    });
    const teaser = document.querySelector('.craft-teaser-section');
    const btn = teaser ? teaser.querySelector('.craft-button') : null;
    const btnCs = btn ? getComputedStyle(btn) : null;
    const btnRect = btn ? btn.getBoundingClientRect() : null;
    return {
        viewport: innerWidth + 'x' + innerHeight,
        tag: cs ? {
            inHero: hero.contains(tag),
            text: tag.textContent.replace(/\s+/g, ' ').trim(),
            bg: cs.backgroundColor, color: cs.color,
            borderStyle: cs.borderTopStyle, borderColor: cs.borderTopColor, borderWidth: cs.borderTopWidth,
            fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
            letterSpacing: cs.letterSpacing, transform: cs.transform, zIndex: cs.zIndex, padding: cs.padding,
            width: +rect.width.toFixed(1), height: +rect.height.toFixed(1),
            left: +rect.left.toFixed(1), right: +rect.right.toFixed(1), top: +rect.top.toFixed(1),
            titleBottom: +titleRect.bottom.toFixed(1),
            belowTitle: rect.top >= titleRect.bottom - 1,
            overlapsPhoto: rect.right > imgRect.left && rect.bottom > imgRect.top && rect.top < imgRect.bottom,
            heroWidth: +heroRect.width.toFixed(1)
        } : null,
        stitchCount: stitches.length,
        stitches,
        fonts: {
            spaceMono: document.fonts.check('700 10.4px "Space Mono"'),
            unbounded: document.fonts.check('900 32px "Unbounded"')
        },
        teaser: teaser ? {
            isLastInMain: document.querySelector('main').lastElementChild === teaser,
            label: teaser.querySelector('.section-label') ? teaser.querySelector('.section-label').textContent.trim() : null,
            title: teaser.querySelector('.section-title') ? teaser.querySelector('.section-title').textContent.trim() : null,
            subtitle: teaser.querySelector('.section-subtitle') ? teaser.querySelector('.section-subtitle').textContent.trim() : null,
            buttonText: btn ? btn.textContent.trim() : null,
            buttonHref: btn ? btn.getAttribute('href') : null,
            buttonBg: btnCs ? btnCs.backgroundColor : null,
            buttonColor: btnCs ? btnCs.color : null,
            buttonDisplay: btnCs ? btnCs.display : null,
            buttonWidth: btnRect ? +btnRect.width.toFixed(1) : null
        } : null,
        // clientWidth excluye la scrollbar clásica: comparar contra innerWidth da -15px
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    };
})()`);


// ---------- craft.html ----------
const craftSnapshot = () => evaluate(`(() => {
    const article = document.querySelector('.craft-article');
    const cs = getComputedStyle(article);
    const rect = article.getBoundingClientRect();
    const h1 = article.querySelector('h1');
    const h2s = [...article.querySelectorAll('h2')];
    const backs = [...article.querySelectorAll('.back-button')];
    const firstBack = backs[0] ? backs[0].getBoundingClientRect() : null;
    const lastBack = backs[backs.length - 1] ? backs[backs.length - 1].getBoundingClientRect() : null;
    const lastUlEl = article.querySelector('ul:last-of-type');
    const lastUl = lastUlEl ? lastUlEl.getBoundingClientRect() : null;
    const p = article.querySelector('h2 + p');
    const pCs = getComputedStyle(p);
    const leadCs = getComputedStyle(article.querySelector('.craft-lead'));
    const ulCs = getComputedStyle(article.querySelector('ul'));
    const h2Cs = getComputedStyle(h2s[0]);
    return {
        viewport: innerWidth + 'x' + innerHeight,
        article: {
            maxWidth: cs.maxWidth, padding: cs.padding, color: cs.color,
            width: +rect.width.toFixed(1), left: +rect.left.toFixed(1), height: Math.round(rect.height),
            label: article.querySelector('.section-label') ? article.querySelector('.section-label').textContent.trim() : null,
            title: h1.textContent.trim(),
            subtitle: article.querySelector('.craft-subtitle') ? article.querySelector('.craft-subtitle').textContent.trim() : null,
            h2Count: h2s.length,
            h2Texts: h2s.map((h) => h.textContent.trim()),
            h2Border: [h2Cs.borderBottomWidth, h2Cs.borderBottomStyle, h2Cs.borderBottomColor].join(' '),
            pColor: pCs.color, pFontFamily: pCs.fontFamily, fontSize: pCs.fontSize, lineHeight: pCs.lineHeight,
            leadColor: leadCs.color, leadFontSize: leadCs.fontSize,
            ulCount: article.querySelectorAll('ul').length,
            liCount: article.querySelectorAll('li').length,
            ulPaddingLeft: ulCs.paddingLeft, ulListStyle: ulCs.listStyleType,
            backCount: backs.length,
            backTexts: backs.map((b) => b.textContent.trim()),
            backHrefs: backs.map((b) => b.getAttribute('href')),
            backTopBeforeTitle: !!firstBack && firstBack.bottom < h1.getBoundingClientRect().top,
            backBottomAfterContent: !!lastBack && !!lastUl && lastBack.top > lastUl.bottom,
            backFont: getComputedStyle(backs[0]).fontFamily
        },
        chrome: {
            nav: !!document.querySelector('.nav-brutal'),
            logoLink: document.querySelector('.logo-link') ? document.querySelector('.logo-link').getAttribute('href') : null,
            footer: !!document.querySelector('footer'),
            ticker: !!document.querySelector('.marquee-container'),
            bottomMarquee: !!document.querySelector('.bottom-marquee'),
            toast: !!document.querySelector('#cart-toast'),
            bottomNav: [...document.querySelectorAll('.mobile-bottom-nav .nav-item')].map((a) => a.getAttribute('href'))
        },
        fonts: {
            inter: document.fonts.check('400 16.8px "Inter"'),
            spaceMono: document.fonts.check('700 12.8px "Space Mono"'),
            unbounded: document.fonts.check('900 32px "Unbounded"')
        },
        overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
    };
})()`);

const localLinks = () => evaluate(`(async () => {
    const hrefs = [...document.querySelectorAll('a[href]')]
        .map((a) => a.getAttribute('href'))
        .filter((h) => h && !h.startsWith('#') && !/^(https?|mailto|tel):/.test(h));
    const unique = [...new Set(hrefs)];
    const out = [];
    for (const href of unique) {
        const file = href.split('#')[0];
        if (!file) continue;
        const res = await fetch(file, { method: 'HEAD' });
        out.push({ href, status: res.status });
    }
    return out;
})()`);


// =====================================================================
// Desktop 1600x900
// =====================================================================
console.log('\n== index.html @ 1600x900 ==');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
await goto('index.html');
const ixD = await indexSnapshot();
const tagD = ixD.tag;

check('La etiqueta existe dentro del hero', !!tagD && tagD.inHero);
check('Texto de la etiqueta', tagD && tagD.text === 'QUALITY LIKE QUALITY', tagD && tagD.text);
check('Fondo negro + texto blanco', tagD && tagD.bg === INK && tagD.color === WHITE, tagD && `${tagD.bg} / ${tagD.color}`);
check('Borde punteado fucsia de 1px', tagD && tagD.borderStyle === 'dashed' && tagD.borderColor === ACCENT && tagD.borderWidth === '1px',
    tagD && `${tagD.borderWidth} ${tagD.borderStyle} ${tagD.borderColor}`);
check('Space Mono 700 cargada', ixD.fonts.spaceMono && /Space Mono/.test(tagD.fontFamily), tagD && tagD.fontFamily);
check('Rotación orgánica -1deg', tagD && /-0\.0174/.test(tagD.transform), tagD && tagD.transform);
check('Dos puntos de costura fucsia de 4x4', ixD.stitchCount === 2 && ixD.stitches.every((s) => Math.abs(s.w - 4) < 0.15 && Math.abs(s.h - 4) < 0.15 && s.bg === ACCENT),
    JSON.stringify(ixD.stitches));
check('Se asienta justo debajo del título', tagD && tagD.belowTitle, tagD && `hueco ${(tagD.top - tagD.titleBottom).toFixed(1)}px`);
check('No se estira a lo ancho del hero', tagD && tagD.width < tagD.heroWidth * 0.5, tagD && `${tagD.width}px de ${tagD.heroWidth}px`);
check('No invade la foto del hero en desktop', tagD && !tagD.overlapsPhoto, tagD && `tag.right ${tagD.right}px`);
check('Sin scroll horizontal', ixD.overflowX === 0, `${ixD.overflowX}px`);

const tD = ixD.teaser;
check('Sección teaser presente y última del main', !!tD && tD.isLastInMain);
check('Teaser con label, título y copy', !!tD && tD.label === '[ THE CRAFT ]' && tD.title === 'QUALITY LIKE QUALITY.' && tD.subtitle.length > 60,
    tD && tD.title);
check('El botón apunta a craft.html', tD && tD.buttonHref === 'craft.html', tD && tD.buttonHref);
check('Botón negro con texto blanco', tD && tD.buttonBg === INK && tD.buttonColor === WHITE, tD && `${tD.buttonBg} / ${tD.buttonColor}`);

const linksIndex = await localLinks();
check('Todos los enlaces locales de la home resuelven', linksIndex.every((l) => l.status === 200), JSON.stringify(linksIndex));

console.log(`shots: ${await shotRegion('craft-hero-tag-1600.png', '.hero-brutal')}, ` +
    `${await shotRegion('craft-teaser-1600.png', '.craft-teaser-section', 80, 700)}`);

// Hover del botón teaser: debe pasar a fucsia
// Ojo: html{scroll-behavior:smooth} hace que scrollTo() anime; con 'instant' la
// posición del botón ya es final cuando calculamos las coordenadas del cursor.
const btnPos = await evaluate(`(async () => {
    const first = document.querySelector('.craft-button').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + first.top - window.innerHeight / 2, behavior: 'instant' });
    await new Promise((res) => setTimeout(res, 400));
    const r = document.querySelector('.craft-button').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btnPos.x, y: btnPos.y });
await sleep(150);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btnPos.x + 1, y: btnPos.y + 1 });
await sleep(350);
const hoverState = await evaluate(`(() => {
    const btn = document.querySelector('.craft-button');
    return { hovered: btn.matches(':hover'), bg: getComputedStyle(btn).backgroundColor };
})()`);
check('Hover del botón teaser -> fucsia', hoverState.bg === ACCENT, `${hoverState.bg} (hover=${hoverState.hovered})`);
writeFileSync(path.join(OUT, 'craft-teaser-hover-1600.png'),
    Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });


// =====================================================================
// craft.html @ 1600x900
// =====================================================================
console.log('\n== craft.html @ 1600x900 ==');
await goto('craft.html');
const cfD = await craftSnapshot();
const aD = cfD.article;

check('Articulo con max-width 720px', aD.maxWidth === '720px' && aD.width === 720, `${aD.maxWidth} -> ${aD.width}px`);
check('Columna centrada en el viewport', Math.abs(aD.left - 432.5) <= 1, `left ${aD.left}px (1585 - 720) / 2`);
check('Titulo principal correcto', aD.title === 'QUALITY LIKE QUALITY.', aD.title);
check('Subtitulo presente', aD.subtitle === 'More than a good design.', aD.subtitle);
check('8 apartados (h2) numerados', aD.h2Count === 8 && aD.h2Texts.every((t, i) => t.startsWith(`${i + 1}.`)),
    aD.h2Texts.map((t) => t.slice(0, 3)).join(' '));
check('h2 con borde inferior negro de 2px', aD.h2Border === '2px solid rgb(10, 10, 10)', aD.h2Border);
check('8 listas y >= 30 items', aD.ulCount === 8 && aD.liCount >= 30, `${aD.ulCount} ul / ${aD.liCount} li`);
check('Listas con marca cuadrada y sangria', aD.ulListStyle === 'square' && aD.ulPaddingLeft === '24px', `${aD.ulListStyle} / ${aD.ulPaddingLeft}`);
check('Cuerpo legible: #333 Inter 1.05rem/1.7', aD.pColor === BODY && /Inter/.test(aD.pFontFamily) && aD.fontSize === '16.8px' && aD.lineHeight === '28.56px',
    `${aD.pColor} · ${aD.fontSize} · ${aD.lineHeight}`);
check('Dos botones BACK TO STORE', aD.backCount === 2 && aD.backTexts.every((t) => t.includes('BACK TO STORE')) && aD.backHrefs.every((h) => h === 'index.html'),
    aD.backHrefs.join(' '));
check('Boton superior antes del titulo', aD.backTopBeforeTitle);
check('Boton inferior despues del contenido', aD.backBottomAfterContent);
check('Chrome identico al de la home', cfD.chrome.nav && cfD.chrome.footer && cfD.chrome.ticker && cfD.chrome.bottomMarquee && cfD.chrome.toast);
check('Logo enlaza a la home', cfD.chrome.logoLink === 'index.html');
check('Fuentes cargadas (Inter/Space Mono/Unbounded)', cfD.fonts.inter && cfD.fonts.spaceMono && cfD.fonts.unbounded, JSON.stringify(cfD.fonts));
check('Sin scroll horizontal', cfD.overflowX === 0, `${cfD.overflowX}px`);

const linksCraft = await localLinks();
check('Todos los enlaces locales de craft resuelven', linksCraft.every((l) => l.status === 200), JSON.stringify(linksCraft));

console.log(`shots: ${await shotRegion('craft-top-1600.png', '.craft-article', 0, 1180 - aD.height)}, ` +
    `${await shotRegion('craft-mid-1600.png', '.craft-article h2:nth-of-type(6)', 140, 620)}, ` +
    `${await shotSpan('craft-end-1600.png', '.craft-article .back-button:last-of-type', 560, 110)}, ` +
    `${await shotViewport('craft-viewport-1600.png')}`);


// =====================================================================
// Movil 390x844
// =====================================================================
console.log('\n== index.html @ 390x844 ==');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await goto('index.html');
const ixM = await indexSnapshot();
const tagM = ixM.tag;

check('[movil] Etiqueta dentro del hero', !!tagM && tagM.inHero);
check('[movil] Ajuste tipografico 0.6rem', tagM && tagM.fontSize === '9.6px', tagM && `${tagM.fontSize} / ${tagM.padding}`);
check('[movil] No se sale del viewport', tagM && tagM.left >= 0 && tagM.right <= 390, tagM && `${tagM.left}..${tagM.right}`);
check('[movil] Sin scroll horizontal', ixM.overflowX === 0, `${ixM.overflowX}px`);
check('[movil] Teaser con boton a ancho completo', !!ixM.teaser && ixM.teaser.buttonDisplay === 'block' && ixM.teaser.buttonHref === 'craft.html',
    ixM.teaser && `${ixM.teaser.buttonDisplay} / ${ixM.teaser.buttonWidth}px`);

console.log(`shots: ${await shotRegion('craft-hero-tag-390.png', '.hero-brutal')}, ` +
    `${await shotRegion('craft-teaser-390.png', '.craft-teaser-section')}, ` +
    `${await shotViewport('home-viewport-390.png')}`);

console.log('\n== craft.html @ 390x844 ==');
await goto('craft.html');
const cfM = await craftSnapshot();
const aM = cfM.article;

check('[movil] Padding reducido del articulo', aM.padding === '48px 24px', aM.padding);
check('[movil] Articulo a ancho completo', aM.width === 390 && aM.left === 0, `${aM.left} / ${aM.width}`);
check('[movil] Sin scroll horizontal', cfM.overflowX === 0, `${cfM.overflowX}px`);
const h2SizeMobile = await evaluate(`getComputedStyle(document.querySelector('.craft-article h2')).fontSize`);
check('[movil] h2 a 1.2rem', h2SizeMobile === '19.2px', h2SizeMobile);
const backMobile = await evaluate(`(() => {
    return [...document.querySelectorAll('.back-button')].map((el) => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right) };
    });
})()`);
check('[movil] Botones BACK dentro del viewport', backMobile.every((b) => b.left >= 0 && b.right <= 390), JSON.stringify(backMobile));
const wide = await evaluate(`(() => {
    const over = [];
    document.querySelectorAll('.craft-article *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > 390.5 || r.left < -0.5)) over.push(el.tagName + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    });
    return over.slice(0, 8);
})()`);
check('[movil] Ningun bloque del articulo desborda', wide.length === 0, JSON.stringify(wide));

console.log(`shots: ${await shotRegion('craft-top-390.png', '.craft-article', 0, 1120 - aM.height)}, ` +
    `${await shotRegion('craft-mid-390.png', '.craft-article h2:nth-of-type(5)', 120, 520)}, ` +
    `${await shotSpan('craft-end-390.png', '.craft-article .back-button:last-of-type', 480, 90)}, ` +
    `${await shotViewport('craft-viewport-390.png')}`);

// =====================================================================
// Errores de consola + resumen
// =====================================================================
const realErrors = consoleErrors.filter((e) => !/favicon/i.test(e));
check('Sin errores de consola en ninguna pagina', realErrors.length === 0, realErrors.slice(0, 4).join(' | '));

const failed = results.filter((r) => !r.ok);
const summary = {
    checkedAt: new Date().toISOString(),
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.map((f) => ({ label: f.label, detail: f.detail })),
    index: { desktop: ixD, mobile: ixM },
    craft: { desktop: cfD, mobile: cfM },
    links: { index: linksIndex, craft: linksCraft },
    consoleErrors: realErrors
};
writeFileSync(path.join(OUT, 'craft-report.json'), JSON.stringify(summary, null, 2));

console.log(`\n${summary.passed}/${summary.total} OK`);
ws.close();
if (failed.length) {
    console.log('FALLOS:');
    failed.forEach((f) => console.log(` - ${f.label} :: ${f.detail}`));
    process.exitCode = 1;
}

