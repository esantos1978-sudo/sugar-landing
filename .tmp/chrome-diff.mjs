import { readFileSync } from 'node:fs';

const idx = readFileSync('index.html', 'utf8');
const craft = readFileSync('craft.html', 'utf8');
const grab = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b));
const headerA = grab(idx, '<div class="marquee-container"', '<main');
const headerB = grab(craft, '<div class="marquee-container"', '<main');
const tailA = idx.slice(idx.lastIndexOf('</main>'));
const tailB = craft.slice(craft.lastIndexOf('</main>'));

console.log('HEADER identico:', headerA.trim() === headerB.trim(), `(${headerA.split('\n').length} lineas)`);
console.log('FOOTER identico:', tailA.trim() === tailB.trim(), `(${tailA.split('\n').length} lineas)`);
if (tailA.trim() !== tailB.trim()) {
    const a = tailA.split('\n'), b = tailB.split('\n');
    for (let k = 0; k < Math.max(a.length, b.length); k++) {
        if (a[k] !== b[k]) console.log(`  L${k} idx:${a[k] ?? '<none>'} | craft:${b[k] ?? '<none>'}`);
    }
}
if (headerA.trim() !== headerB.trim()) {
    const a = headerA.split('\n'), b = headerB.split('\n');
    for (let k = 0; k < Math.max(a.length, b.length); k++) {
        if (a[k] !== b[k]) console.log(`  H${k} idx:${a[k] ?? '<none>'} | craft:${b[k] ?? '<none>'}`);
    }
}
