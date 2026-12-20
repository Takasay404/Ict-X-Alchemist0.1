/* ============================================================================
 * Real-Time Market Data Feed
 *  - Live Binance REST + WebSocket (Crypto & PAXGUSDT as Gold proxy)
 *  - Live Twelve Data REST + WebSocket (Forex, Gold XAU/USD, Indices via user API key)
 *  - Optional Local Webhook Bridge Polling (for TradingView alerts via webhook-server.js)
 *  - Built-in Realistic Simulated Live Market Fallback (always works offline)
 * ============================================================================ */

(function (global) {
  'use strict';

  const SYMBOLS = [
    { id: 'BTCUSDT', label: 'BTC / USDT (Live Binance)', source: 'binance', decimals: 2, basePrice: 96500, vol: 0.0028 },
    { id: 'ETHUSDT', label: 'ETH / USDT (Live Binance)', source: 'binance', decimals: 2, basePrice: 3420, vol: 0.0034 },
    { id: 'PAXGUSDT', label: 'PAXG / USDT (Gold Live)', source: 'binance', decimals: 2, basePrice: 2740, vol: 0.0014 },
    { id: 'SOLUSDT', label: 'SOL / USDT (Live Binance)', source: 'binance', decimals: 2, basePrice: 218, vol: 0.0042 },
    { id: 'XAUUSD', label: 'XAU / USD (Gold Forex)', source: 'forex', tdSymbol: 'XAU/USD', decimals: 2, basePrice: 2738.50, vol: 0.0015 },
    { id: 'EURUSD', label: 'EUR / USD (Forex)', source: 'forex', tdSymbol: 'EUR/USD', decimals: 5, basePrice: 1.08420, vol: 0.0008 },
    { id: 'GBPUSD', label: 'GBP / USD (Forex)', source: 'forex', tdSymbol: 'GBP/USD', decimals: 5, basePrice: 1.26840, vol: 0.0009 },
    { id: 'USDJPY', label: 'USD / JPY (Forex)', source: 'forex', tdSymbol: 'USD/JPY', decimals: 3, basePrice: 154.200, vol: 0.0010 },
    { id: 'NAS100', label: 'NAS100 / NDX (Index)', source: 'forex', tdSymbol: 'NDX', decimals: 1, basePrice: 21450.0, vol: 0.0018 },
  ];

  const TIMEFRAMES = [
    { id: '1m', label: 'M1', sec: 60, tdInterval: '1min' },
    { id: '5m', label: 'M5', sec: 300, tdInterval: '5min' },
    { id: '15m', label: 'M15', sec: 900, tdInterval: '15min' },
    { id: '1h', label: 'H1', sec: 3600, tdInterval: '1h' },
    { id: '4h', label: 'H4', sec: 14400, tdInterval: '4h' },
    { id: '1d', label: 'D1', sec: 86400, tdInterval: '1day' },
  ];

  const STORAGE_KEY = 'ict_alchemist_connectors_v1';

  function loadConnectorConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      twelveDataKey: '',
      webhookUrl: 'http://localhost:8080',
      useWebhook: false,
    };
  }

  function saveConnectorConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch (_) {}
  }

  class DataFeed {
    constructor({ onHistory, onTick, onStatus }) {
      this.onHistory = onHistory;
      this.onTick = onTick;
      this.onStatus = onStatus;
      this.ws = null;
      this.simTimer = null;
      this.pollTimer = null;
      this.candles = [];
      this.symbolMeta = SYMBOLS[0];
      this.tfMeta = TIMEFRAMES[2];
      this.mode = 'idle'; // 'binance' | 'twelvedata' | 'webhook' | 'sim'
      this.phaseTicks = 0;
      this.simDrift = 1;
      this.abortCtrl = null;
    }

    getSymbolMeta(id) {
      return SYMBOLS.find((s) => s.id === id) || SYMBOLS[0];
    }

    getTfMeta(id) {
      return TIMEFRAMES.find((t) => t.id === id) || TIMEFRAMES[2];
    }

    stop() {
      if (this.abortCtrl) {
        this.abortCtrl.abort();
        this.abortCtrl = null;
      }
      if (this.ws) {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        try {
          this.ws.close();
        } catch (_) {}
        this.ws = null;
      }
      if (this.simTimer) {
        clearInterval(this.simTimer);
        this.simTimer = null;
      }
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }

    async connect(symbolId, tfId) {
      this.stop();
      this.symbolMeta = this.getSymbolMeta(symbolId);
      this.tfMeta = this.getTfMeta(tfId);

      const cfg = loadConnectorConfig();

      // 1) Optional TradingView Webhook Bridge mode for Forex/Gold
      if (this.symbolMeta.source === 'forex' && cfg.useWebhook && cfg.webhookUrl) {
        const ok = await this.tryConnectWebhook(cfg.webhookUrl);
        if (ok) return;
      }

      // 2) Live Twelve Data API Key mode for Forex/Gold/Index
      if (this.symbolMeta.source === 'forex') {
        if (cfg.twelveDataKey && cfg.twelveDataKey.trim().length > 6) {
          const ok = await this.tryConnectTwelveData(cfg.twelveDataKey.trim());
          if (ok) return;
        }
        this.startSimulated('SIMULATED LIVE (Set API Key)');
        return;
      }

      // 3) Live Binance REST + WebSocket for Crypto & PAXGUSDT (Gold)
      await this.tryConnectBinance();
    }

    async tryConnectBinance() {
      this.onStatus({ state: 'connecting', text: `Connecting ${this.symbolMeta.id}...` });
      try {
        this.abortCtrl = new AbortController();
        const timeoutId = setTimeout(() => this.abortCtrl && this.abortCtrl.abort(), 5000);
        const url = `https://api.binance.com/api/v3/klines?symbol=${this.symbolMeta.id}&interval=${this.tfMeta.id}&limit=260`;
        const res = await fetch(url, { signal: this.abortCtrl.signal });
        clearTimeout(timeoutId);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const raw = await res.json();
        this.candles = raw.map((k) => ({
          time: Math.floor(k[0] / 1000),
          open: parseFloat(k[1]),
          high: parseFloat(k[2]),
          low: parseFloat(k[3]),
          close: parseFloat(k[4]),
          volume: parseFloat(k[5]),
        }));

        this.mode = 'binance';
        this.onHistory(this.candles, this.symbolMeta, this.tfMeta);
        this.openBinanceWS();
        return true;
      } catch (_) {
        this.startSimulated('SIM FALLBACK (Offline)');
        return false;
      }
    }

    openBinanceWS() {
      const stream = `${this.symbolMeta.id.toLowerCase()}@kline_${this.tfMeta.id}`;
      const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${stream}`);
      this.ws = ws;

      ws.onopen = () => {
        this.onStatus({ state: 'live', text: 'LIVE BINANCE WS' });
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (!msg.k) return;
          const k = msg.k;
          this.applyTick({
            time: Math.floor(k.t / 1000),
            open: parseFloat(k.o),
            high: parseFloat(k.h),
            low: parseFloat(k.l),
            close: parseFloat(k.c),
            volume: parseFloat(k.v),
          });
        } catch (_) {}
      };

      ws.onerror = () => this.onStatus({ state: 'warn', text: 'Binance WS err' });
      ws.onclose = () => {
        if (this.ws === ws && this.mode === 'binance') {
          this.onStatus({ state: 'warn', text: 'WS terputus' });
        }
      };
    }

    async tryConnectTwelveData(apiKey) {
      const tdSym = this.symbolMeta.tdSymbol || this.symbolMeta.id;
      const tdInt = this.tfMeta.tdInterval || '15min';
      this.onStatus({ state: 'connecting', text: `Twelve Data ${tdSym}...` });

      try {
        this.abortCtrl = new AbortController();
        const timeoutId = setTimeout(() => this.abortCtrl && this.abortCtrl.abort(), 7000);
        const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSym)}&interval=${encodeURIComponent(tdInt)}&outputsize=220&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, { signal: this.abortCtrl.signal });
        clearTimeout(timeoutId);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.status === 'error' || !Array.isArray(data.values) || !data.values.length) {
          throw new Error(data.message || 'Invalid Twelve Data response');
        }

        // Twelve Data returns newest first -> reverse to chronological
        this.candles = data.values
          .slice()
          .reverse()
          .map((v) => {
            const iso = v.datetime.includes('T') ? v.datetime : `${v.datetime.replace(' ', 'T')}Z`;
            const ts = Math.floor(Date.parse(iso) / 1000);
            return {
              time: isFinite(ts) ? ts : Math.floor(Date.now() / 1000),
              open: parseFloat(v.open),
              high: parseFloat(v.high),
              low: parseFloat(v.low),
              close: parseFloat(v.close),
              volume: v.volume ? parseFloat(v.volume) : 0,
            };
          });

        this.mode = 'twelvedata';
        this.onHistory(this.candles, this.symbolMeta, this.tfMeta);
        this.onStatus({ state: 'live', text: `LIVE TD (${tdSym})` });
        this.openTwelveDataWS(apiKey, tdSym);
        return true;
      } catch (err) {
        this.onStatus({ state: 'warn', text: `TD error -> Sim` });
        return false;
      }
    }

    openTwelveDataWS(apiKey, tdSym) {
      try {
        const ws = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(apiKey)}`);
        this.ws = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: tdSym } }));
          this.onStatus({ state: 'live', text: `LIVE TD WS` });
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.event === 'price' && msg.price != null) {
              const p = parseFloat(msg.price);
              const ts = msg.timestamp ? Number(msg.timestamp) : Math.floor(Date.now() / 1000);
              const bucket = Math.floor(ts / this.tfMeta.sec) * this.tfMeta.sec;
              const last = this.candles[this.candles.length - 1];
              if (!last || bucket > last.time) {
                this.applyTick({ time: bucket, open: p, high: p, low: p, close: p, volume: 0 });
              } else {
                this.applyTick({
                  time: last.time,
                  open: last.open,
                  high: Math.max(last.high, p),
                  low: Math.min(last.low, p),
                  close: p,
                  volume: last.volume,
                });
              }
            }
          } catch (_) {}
        };

        ws.onclose = () => {
          if (this.ws === ws && this.mode === 'twelvedata') {
            this.onStatus({ state: 'warn', text: 'TD WS closed (poll)' });
            this.startTwelveDataPoll(apiKey, tdSym);
          }
        };
      } catch (_) {
        this.startTwelveDataPoll(apiKey, tdSym);
      }
    }

    startTwelveDataPoll(apiKey, tdSym) {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = setInterval(async () => {
        try {
          const url = `https://api.twelvedata.com/price?symbol=${encodeURIComponent(tdSym)}&apikey=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url);
          const data = await res.json();
          if (data.price != null) {
            const p = parseFloat(data.price);
            const bucket = Math.floor(Date.now() / 1000 / this.tfMeta.sec) * this.tfMeta.sec;
            const last = this.candles[this.candles.length - 1];
            if (!last || bucket > last.time) {
              this.applyTick({ time: bucket, open: p, high: p, low: p, close: p, volume: 0 });
            } else {
              this.applyTick({
                time: last.time,
                open: last.open,
                high: Math.max(last.high, p),
                low: Math.min(last.low, p),
                close: p,
                volume: last.volume,
              });
            }
          }
        } catch (_) {}
      }, 15000); // conservative polling to protect free-tier quota
    }

    async tryConnectWebhook(baseUrl) {
      const cleanBase = baseUrl.replace(/\/+$/, '');
      const url = `${cleanBase}/bars?symbol=${encodeURIComponent(this.symbolMeta.id)}&tf=${encodeURIComponent(this.tfMeta.id)}`;
      this.onStatus({ state: 'connecting', text: 'Checking Webhook...' });
      try {
        this.abortCtrl = new AbortController();
        const timeoutId = setTimeout(() => this.abortCtrl && this.abortCtrl.abort(), 3000);
        const res = await fetch(url, { signal: this.abortCtrl.signal });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error('no webhook');
        const data = await res.json();
        if (!Array.isArray(data.bars) || data.bars.length < 5) throw new Error('few bars');

        this.candles = data.bars;
        this.mode = 'webhook';
        this.onHistory(this.candles, this.symbolMeta, this.tfMeta);
        this.onStatus({ state: 'live', text: 'LIVE TV WEBHOOK' });

        this.pollTimer = setInterval(async () => {
          try {
            const r = await fetch(url);
            const j = await r.json();
            if (Array.isArray(j.bars) && j.bars.length) {
              const latest = j.bars[j.bars.length - 1];
              this.applyTick(latest);
            }
          } catch (_) {}
        }, 2000);
        return true;
      } catch (_) {
        return false;
      }
    }

    applyTick(bar) {
      const last = this.candles[this.candles.length - 1];
      let isNew = false;
      if (!last || bar.time > last.time) {
        this.candles.push(bar);
        if (this.candles.length > 420) this.candles.shift();
        isNew = true;
      } else if (bar.time === last.time) {
        this.candles[this.candles.length - 1] = bar;
      }
      this.onTick(bar, isNew, this.candles);
    }

    generateSimHistory(count = 240) {
      const meta = this.symbolMeta;
      const step = this.tfMeta.sec;
      const now = Math.floor(Date.now() / 1000);
      const alignedNow = Math.floor(now / step) * step;
      const candles = [];
      let price = meta.basePrice * (0.985 + Math.random() * 0.03);
      let drift = Math.random() > 0.5 ? 1 : -1;
      let regimeLen = 18;
      let impulseLeft = 0;

      for (let i = count - 1; i >= 0; i--) {
        const time = alignedNow - i * step;
        regimeLen--;
        if (regimeLen <= 0) {
          drift = Math.random() > 0.35 ? -drift : drift;
          regimeLen = 16 + Math.floor(Math.random() * 24);
          if (Math.random() > 0.4) impulseLeft = 3 + Math.floor(Math.random() * 2);
        }

        const isImp = impulseLeft > 0;
        if (isImp) impulseLeft--;

        const vol = meta.vol * (isImp ? 2.1 : 1.0);
        const move = (drift * (isImp ? 0.55 : 0.14) + (Math.random() - 0.5) * 1.1) * price * vol;
        const open = price;
        const close = Math.max(meta.basePrice * 0.5, open + move);
        const bodyHigh = Math.max(open, close);
        const bodyLow = Math.min(open, close);

        const sweepWick = !isImp && Math.random() > 0.86 ? 2.4 : 0.85;
        const high = bodyHigh + Math.random() * price * vol * sweepWick;
        const low = bodyLow - Math.random() * price * vol * sweepWick;

        candles.push({
          time,
          open: this.round(open),
          high: this.round(high),
          low: this.round(low),
          close: this.round(close),
          volume: Math.round(120 + Math.random() * 880 * (isImp ? 2.4 : 1)),
        });

        price = close;
      }

      this.simDrift = drift;
      return candles;
    }

    round(val) {
      const p = Math.pow(10, this.symbolMeta.decimals);
      return Math.round(val * p) / p;
    }

    startSimulated(statusLabel) {
      this.mode = 'sim';
      this.candles = this.generateSimHistory(240);
      this.phaseTicks = 0;
      this.onHistory(this.candles, this.symbolMeta, this.tfMeta);
      this.onStatus({ state: 'sim', text: statusLabel });

      this.simTimer = setInterval(() => {
        const last = this.candles[this.candles.length - 1];
        if (!last) return;
        this.phaseTicks++;

        if (this.phaseTicks >= 10) {
          this.phaseTicks = 0;
          if (Math.random() > 0.88) this.simDrift = -this.simDrift;
          const open = last.close;
          this.applyTick({
            time: last.time + this.tfMeta.sec,
            open,
            high: open,
            low: open,
            close: open,
            volume: Math.round(50 + Math.random() * 150),
          });
          return;
        }

        const vol = this.symbolMeta.vol * 0.24;
        const delta = (this.simDrift * 0.12 + (Math.random() - 0.5) * 1.4) * last.close * vol;
        const nextClose = this.round(Math.max(this.symbolMeta.basePrice * 0.5, last.close + delta));
        this.applyTick({
          time: last.time,
          open: last.open,
          high: Math.max(last.high, nextClose),
          low: Math.min(last.low, nextClose),
          close: nextClose,
          volume: last.volume + Math.round(Math.random() * 45),
        });
      }, 600);
    }
  }

  global.MarketDataFeed = {
    DataFeed,
    SYMBOLS,
    TIMEFRAMES,
    loadConnectorConfig,
    saveConnectorConfig,
  };
})(window);
