/* ============================================================================
 * Optional Local TradingView Webhook Bridge (Zero Dependency — Node.js)
 * Jalankan: node webhook-server.js
 * Endpoint:
 *   POST http://localhost:3344/webhook   -> Terima bar OHLC dari TradingView Alert
 *   GET  http://localhost:3344/bars?symbol=XAUUSD&tf=15m -> Dibaca aplikasi chart
 * ============================================================================ */

const http = require('http');
const url = require('url');

const PORT = 3344;
const store = new Map(); // key: "SYMBOL:TF" -> array of bars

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
        console.log(`[WEBHOOK] ${key} C=${bar.close} (total ${store.get(key).length} bars)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, key, count: store.get(key).length }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return;
  }

  if (req.method === 'GET' && parsed.pathname === '/bars') {
    const key = getKey(parsed.query.symbol, parsed.query.tf);
    const bars = store.get(key) || [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ key, bars }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found. Use POST /webhook or GET /bars' }));
});

server.listen(PORT, () => {
  console.log(`TradingView Webhook Bridge listening on http://localhost:${PORT}`);
  console.log(`  POST /webhook  -> receive OHLC JSON from TradingView`);
  console.log(`  GET  /bars?symbol=XAUUSD&tf=15m`);
});
