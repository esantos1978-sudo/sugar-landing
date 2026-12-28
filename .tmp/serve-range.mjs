/**
 * Servidor estático mínimo con soporte de HTTP Range (206 Partial Content).
 * `python -m http.server` no soporta Range, así que `video.seekable` queda vacío
 * y no se puede validar el reset por 'ended'. Uso: node .tmp/serve-range.mjs [puerto]
 */
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('.');
const PORT = Number(process.argv[2] ?? 8124);

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.mp4': 'video/mp4',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
};

createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);

    if (!file.startsWith(ROOT)) {
        res.writeHead(403).end('forbidden');
        return;
    }

    let stat;
    try {
        stat = statSync(file);
    } catch {
        res.writeHead(404).end('not found');
        return;
    }
    if (stat.isDirectory()) {
        res.writeHead(404).end('not found');
        return;
    }

    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const size = stat.size;
    const range = req.headers.range;

    if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
            return;
        }
        let start = match[1] === '' ? null : Number(match[1]);
        let end = match[2] === '' ? null : Number(match[2]);
        if (start === null && end === null) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
            return;
        }
        if (start === null) {
            // sufijo: últimos N bytes
            start = Math.max(0, size - end);
            end = size - 1;
        } else {
            end = end === null ? size - 1 : Math.min(end, size - 1);
        }
        if (start > end || start >= size) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
            return;
        }
        res.writeHead(206, {
            'Content-Type': type,
            'Content-Length': end - start + 1,
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
        });
        createReadStream(file, { start, end }).pipe(res);
        return;
    }

    res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
    });
    createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
    console.log(`range server -> http://127.0.0.1:${PORT}/  (root: ${ROOT})`);
});
