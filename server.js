/* ============================================================================
 * ICT x Alchemist — All-in-One App Server (Zero Dependency)
 * Melayani:
 *   - Aplikasi Grafik Real-Time : http://localhost:8080
 *   - TradingView Webhook POST  : http://localhost:8080/webhook
 *   - TradingView Bars GET      : http://localhost:8080/bars?symbol=XAUUSD&tf=15m
 * ============================================================================ */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = 8080;
const ROOT = __dirname;
const store = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getKey(sym, tf) {
  return `${String(sym || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '')}:${String(tf || '15m').toLowerCase()}`;
}

function upsertBar(key, bar) {
  if (!store.has(key)) store.set(key, []);
  const arr = store.get(key);
  const last = arr[arr.length - 1];
  if (!last || bar.time > last.time) {
    arr.push(bar);
    if (arr.length > 400) arr.shift();
  } else if (bar.time === last.time) {
    arr[arr.length - 1] = bar;
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsed = url.parse(req.url, true);

  // TradingView Webhook Endpoint
  if (req.method === 'POST' && parsed.pathname === '/webhook') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const key = getKey(data.symbol, data.tf);
        const rawTime = Number(data.time) || Date.now();
        const unixSec = rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
        const bar = {
          time: unixSec,
          open: Number(data.open),
          high: Number(data.high),
          low: Number(data.low),
          close: Number(data.close),
          volume: Number(data.volume) || 0,
        };
        if ([bar.open, bar.high, bar.low, bar.close].some((n) => !Number.isFinite(n))) {
          throw new Error('Invalid OHLC values');
        }
        upsertBar(key, bar);
        console.log(`[WEBHOOK] ${key} C=${bar.close} (${store.get(key).length} bars)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, key, count: store.get(key).length }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  // Webhook Bars Read Endpoint
  if (req.method === 'GET' && parsed.pathname === '/bars') {
    const key = getKey(parsed.query.symbol, parsed.query.tf);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ key, bars: store.get(key) || [] }));
    return;
  }

  // Gemini Cloud AI Ultra Proxy Endpoint
  if (req.method === 'POST' && parsed.pathname === '/api/ai') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const { apiKey, model, prompt } = JSON.parse(body || '{}');
        if (!apiKey || !prompt) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'apiKey and prompt required' }));
          return;
        }
        const safeModel = encodeURIComponent(model || 'gemini-2.5-flash');
        const payload = JSON.stringify({
          contents: [{ parts: [{ text: String(prompt) }] }],
          generationConfig: { temperature: 0.35, maxOutputTokens: 512 },
        });

        const proxyReq = https.request(
          {
            hostname: 'generativelanguage.googleapis.com',
            path: `/v1beta/models/${safeModel}:generateContent?key=${encodeURIComponent(apiKey)}`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            },
          },
          (proxyRes) => {
            let resp = '';
            proxyRes.on('data', (c) => (resp += c));
            proxyRes.on('end', () => {
              try {
                const json = JSON.parse(resp);
                if (proxyRes.statusCode >= 400) {
                  res.writeHead(proxyRes.statusCode, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ error: (json.error && json.error.message) || `HTTP ${proxyRes.statusCode}` }));
                  return;
                }
                const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ text }));
              } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: e.message }));
              }
            });
          }
        );

        proxyReq.on('error', (err) => {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message }));
        });
        proxyReq.write(payload);
        proxyReq.end();
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Static Files
  let reqPath = parsed.pathname === '/' ? '/index.html' : parsed.pathname;
  const safePath = path.normalize(path.join(ROOT, reqPath));
  if (!safePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(safePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

function startServer(port = PORT) {
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      console.log('');
      console.log('======================================================');
      console.log('  ICT x ALCHEMIST — Real-Time Chart App AKTIF');
      console.log(`  Buka di browser : http://localhost:${port}`);
      console.log(`  Webhook TV      : POST http://localhost:${port}/webhook`);
      console.log('======================================================');
      console.log('');
      resolve(server);
    });
  });
}

if (require.main === module) {
  startServer(PORT);
} else {
  module.exports = { startServer, server, PORT };
}
