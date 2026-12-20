/* ============================================================================
 * ICT x Alchemist — Indicator Analysis Engine (Pure JS)
 * Implements:
 *  - Swing High/Low & Market Structure (BOS / MSS / CHoCH)
 *  - MSNR / Alchemist Key Levels (Body Open/Close, Fresh vs Tested)
 *  - BSL / SSL Liquidity Pools & EQH / EQL
 *  - Liquidity Sweep Detection (wick grab + close inside)
 *  - Displacement Candle & Fair Value Gap (FVG + 50% CE + Mitigation)
 *  - Order Block (OB) Detection
 *  - Dealing Range: Premium / Discount / Equilibrium (0.5) / OTE (0.618-0.786)
 *  - ICT Killzone & Silver Bullet Session Evaluator (UTC & WIB / UTC+7)
 *  - Auto Storyline, 8-Point Checklist & Setup Generator (Entry/SL/TP1/TP2)
 * ============================================================================ */

(function (global) {
  'use strict';

  function computeATR(candles, period = 14) {
    if (candles.length < 2) return 0;
    const trs = [];
    for (let i = 1; i < candles.length; i++) {
      const c = candles[i];
      const p = candles[i - 1];
      trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
    }
    const slice = trs.slice(-period);
    return slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
  }

  function detectSwings(candles, left = 3, right = 3) {
    const highs = [];
    const lows = [];
    for (let i = left; i < candles.length - right; i++) {
      const c = candles[i];
      let isHigh = true;
      let isLow = true;
      for (let j = i - left; j <= i + right; j++) {
        if (j === i) continue;
        if (candles[j].high >= c.high) isHigh = false;
        if (candles[j].low <= c.low) isLow = false;
      }
      if (isHigh) {
        const bodyTop = Math.max(c.open, c.close);
        highs.push({
          index: i,
          time: c.time,
          price: c.high,
          bodyPrice: bodyTop,
          candle: c,
        });
      }
      if (isLow) {
        const bodyBottom = Math.min(c.open, c.close);
        lows.push({
          index: i,
          time: c.time,
          price: c.low,
          bodyPrice: bodyBottom,
          candle: c,
        });
      }
    }
    return { highs, lows };
  }

  function isDisplacement(candles, index, atr, mult = 1.15) {
    if (index < 0 || index >= candles.length || atr <= 0) return false;
    const c = candles[index];
    const body = Math.abs(c.close - c.open);
    const range = c.high - c.low;
    if (range === 0) return false;
    return body >= atr * mult && body / range >= 0.52;
  }

  /**
   * Detect ICT Market Structure (BOS / MSS) using body closes beyond confirmed swings
   */
  function detectStructure(candles, swings, atr) {
    const events = [];
    let trend = 'neutral'; // 'bullish' | 'bearish' | 'neutral'
    let lastHigh = null;
    let lastLow = null;

    const highByIdx = new Map();
    const lowByIdx = new Map();
    swings.highs.forEach((h) => highByIdx.set(h.index, h));
    swings.lows.forEach((l) => lowByIdx.set(l.index, l));

    let brokenHighIdx = -1;
    let brokenLowIdx = -1;

    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];

      // A swing becomes confirmed slightly after it prints (we use offset 2 to avoid lookahead bias)
      const hConfirm = highByIdx.get(i - 2);
      if (hConfirm) lastHigh = hConfirm;
      const lConfirm = lowByIdx.get(i - 2);
      if (lConfirm) lastLow = lConfirm;

      if (lastHigh && lastHigh.index !== brokenHighIdx && c.close > lastHigh.price) {
        const isMSS = trend === 'bearish';
        const disp = isDisplacement(candles, i, atr, 0.95) || isDisplacement(candles, i - 1, atr, 1.0);
        events.push({
          type: isMSS ? 'MSS' : 'BOS',
          direction: 'bullish',
          fromIndex: lastHigh.index,
          toIndex: i,
          time: c.time,
          price: lastHigh.price,
          displacement: disp,
        });
        trend = 'bullish';
        brokenHighIdx = lastHigh.index;
      }

      if (lastLow && lastLow.index !== brokenLowIdx && c.close < lastLow.price) {
        const isMSS = trend === 'bullish';
        const disp = isDisplacement(candles, i, atr, 0.95) || isDisplacement(candles, i - 1, atr, 1.0);
        events.push({
          type: isMSS ? 'MSS' : 'BOS',
          direction: 'bearish',
          fromIndex: lastLow.index,
          toIndex: i,
          time: c.time,
          price: lastLow.price,
          displacement: disp,
        });
        trend = 'bearish';
        brokenLowIdx = lastLow.index;
      }
    }

    return { trend, events: events.slice(-14) };
  }

  /**
   * Detect MSNR / Alchemist Key Levels (body open/close rejections at major swings)
   */
  function detectMSNRLevels(candles, swings, atr, freshOnly = false) {
    const tolerance = Math.max(atr * 0.25, 1e-8);
    const levels = [];

    function tryAdd(swing, kind) {
      const price = swing.bodyPrice;
      const existing = levels.find((l) => l.kind === kind && Math.abs(l.price - price) <= tolerance);
      if (existing) {
        existing.touches += 1;
        existing.index = Math.max(existing.index, swing.index);
        return;
      }
      levels.push({
        kind, // 'R' | 'S'
        price,
        wickPrice: swing.price,
        index: swing.index,
        time: swing.time,
        touches: 1,
        mitigated: false,
      });
    }

    swings.highs.slice(-16).forEach((h) => tryAdd(h, 'R'));
    swings.lows.slice(-16).forEach((l) => tryAdd(l, 'S'));

    // Check freshness: has price revisited and reacted after swing formed?
    for (const lvl of levels) {
      let retests = 0;
      let broken = false;
      for (let i = lvl.index + 3; i < candles.length; i++) {
        const c = candles[i];
        if (lvl.kind === 'R') {
          if (c.close > lvl.price + tolerance * 1.1) {
            broken = true;
            break;
          }
          if (c.high >= lvl.price - tolerance * 0.35) retests++;
        } else {
          if (c.close < lvl.price - tolerance * 1.1) {
            broken = true;
            break;
          }
          if (c.low <= lvl.price + tolerance * 0.35) retests++;
        }
      }
      lvl.broken = broken;
      lvl.fresh = !broken && retests === 0;
      lvl.retests = retests;
    }

    const active = levels.filter((l) => !l.broken && (!freshOnly || l.fresh));
    const currentPrice = candles.length ? candles[candles.length - 1].close : 0;

    // Sort by proximity to current price and keep cleanest ones
    active.sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice));
    return active.slice(0, 8);
  }

  /**
   * Detect Liquidity Pools (BSL / SSL) & Equal Highs / Equal Lows (EQH / EQL)
   */
  function detectLiquidity(candles, swings, atr) {
    const eqTol = Math.max(atr * 0.18, 1e-8);
    const pools = [];

    const recentHighs = swings.highs.slice(-12);
    const recentLows = swings.lows.slice(-12);

    // Detect Equal Highs (EQH)
    for (let i = 0; i < recentHighs.length; i++) {
      for (let j = i + 1; j < recentHighs.length; j++) {
        if (Math.abs(recentHighs[i].price - recentHighs[j].price) <= eqTol) {
          pools.push({
            type: 'EQH',
            side: 'BSL',
            price: Math.max(recentHighs[i].price, recentHighs[j].price),
            fromIndex: recentHighs[i].index,
            toIndex: recentHighs[j].index,
            swept: false,
          });
        }
      }
    }

    // Detect Equal Lows (EQL)
    for (let i = 0; i < recentLows.length; i++) {
      for (let j = i + 1; j < recentLows.length; j++) {
        if (Math.abs(recentLows[i].price - recentLows[j].price) <= eqTol) {
          pools.push({
            type: 'EQL',
            side: 'SSL',
            price: Math.min(recentLows[i].price, recentLows[j].price),
            fromIndex: recentLows[i].index,
            toIndex: recentLows[j].index,
            swept: false,
          });
        }
      }
    }

    // Add major resting BSL / SSL
    const topBSL = recentHighs.slice(-5).sort((a, b) => b.price - a.price)[0];
    if (topBSL) {
      pools.push({
        type: 'BSL',
        side: 'BSL',
        price: topBSL.price,
        fromIndex: topBSL.index,
        toIndex: candles.length - 1,
        swept: false,
      });
    }
    const botSSL = recentLows.slice(-5).sort((a, b) => a.price - b.price)[0];
    if (botSSL) {
      pools.push({
        type: 'SSL',
        side: 'SSL',
        price: botSSL.price,
        fromIndex: botSSL.index,
        toIndex: candles.length - 1,
        swept: false,
      });
    }

    // Mark swept pools
    for (const p of pools) {
      for (let i = p.toIndex + 1; i < candles.length; i++) {
        if (p.side === 'BSL' && candles[i].high > p.price) p.swept = true;
        if (p.side === 'SSL' && candles[i].low < p.price) p.swept = true;
      }
    }

    return pools.slice(-8);
  }

  /**
   * Detect Liquidity Sweeps: wick pierces a prior swing high/low, candle closes back inside
   */
  function detectSweeps(candles, swings) {
    const sweeps = [];
    const lookback = Math.max(0, candles.length - 90);

    for (let i = lookback; i < candles.length; i++) {
      const c = candles[i];

      // Check BSL Sweep (wick above recent swing high, close below it)
      for (let h = swings.highs.length - 1; h >= 0; h--) {
        const sh = swings.highs[h];
        if (sh.index >= i - 1 || i - sh.index > 55) continue;
        if (c.high > sh.price && c.close < sh.price && c.open <= sh.price) {
          sweeps.push({
            type: 'BSL',
            index: i,
            time: c.time,
            price: c.high,
            level: sh.price,
            label: 'SWEEP BSL',
          });
          break;
        }
      }

      // Check SSL Sweep (wick below recent swing low, close above it)
      for (let l = swings.lows.length - 1; l >= 0; l--) {
        const sl = swings.lows[l];
        if (sl.index >= i - 1 || i - sl.index > 55) continue;
        if (c.low < sl.price && c.close > sl.price && c.open >= sl.price) {
          sweeps.push({
            type: 'SSL',
            index: i,
            time: c.time,
            price: c.low,
            level: sl.price,
            label: 'SWEEP SSL',
          });
          break;
        }
      }
    }

    // Deduplicate nearby same-direction sweeps
    const filtered = [];
    for (const sw of sweeps) {
      const prev = filtered[filtered.length - 1];
      if (prev && prev.type === sw.type && sw.index - prev.index <= 3) {
        if ((sw.type === 'BSL' && sw.price > prev.price) || (sw.type === 'SSL' && sw.price < prev.price)) {
          filtered[filtered.length - 1] = sw;
        }
        continue;
      }
      filtered.push(sw);
    }

    return filtered.slice(-10);
  }

  /**
   * Detect ICT Fair Value Gaps (FVG) + 50% Consequent Encroachment (CE)
   */
  function detectFVGs(candles, atr, minAtrFactor = 0.22) {
    const fvgs = [];
    const minSize = atr * minAtrFactor;

    for (let i = 2; i < candles.length; i++) {
      const c1 = candles[i - 2];
      const c2 = candles[i - 1];
      const c3 = candles[i];

      // Bullish FVG: c1.high < c3.low
      if (c3.low > c1.high && c3.low - c1.high >= minSize && c2.close > c2.open) {
        const top = c3.low;
        const bottom = c1.high;
        const ce = (top + bottom) / 2;
        let mitigated = false;
        let filled = false;
        for (let k = i + 1; k < candles.length; k++) {
          if (candles[k].low <= ce) mitigated = true;
          if (candles[k].low <= bottom) {
            filled = true;
            break;
          }
        }
        fvgs.push({
          direction: 'bullish',
          index: i - 1,
          startIndex: i - 2,
          time: c2.time,
          top,
          bottom,
          ce,
          mitigated,
          filled,
        });
      }

      // Bearish FVG: c1.low > c3.high
      if (c1.low > c3.high && c1.low - c3.high >= minSize && c2.close < c2.open) {
        const top = c1.low;
        const bottom = c3.high;
        const ce = (top + bottom) / 2;
        let mitigated = false;
        let filled = false;
        for (let k = i + 1; k < candles.length; k++) {
          if (candles[k].high >= ce) mitigated = true;
          if (candles[k].high >= top) {
            filled = true;
            break;
          }
        }
        fvgs.push({
          direction: 'bearish',
          index: i - 1,
          startIndex: i - 2,
          time: c2.time,
          top,
          bottom,
          ce,
          mitigated,
          filled,
        });
      }
    }

    return fvgs.filter((f) => !f.filled).slice(-8);
  }

  /**
   * Detect Order Blocks (last opposite candle before an MSS/BOS displacement)
   */
  function detectOrderBlocks(candles, structureEvents) {
    const obs = [];
    for (const ev of structureEvents) {
      if (!ev.displacement) continue;
      // Search backward up to 8 candles from the break for the last opposing candle
      for (let i = ev.toIndex - 1; i >= Math.max(0, ev.toIndex - 8); i--) {
        const c = candles[i];
        const isBearishCandle = c.close < c.open;
        const isBullishCandle = c.close > c.open;

        if (ev.direction === 'bullish' && isBearishCandle) {
          let mitigated = false;
          for (let k = ev.toIndex + 1; k < candles.length; k++) {
            if (candles[k].close < c.low) {
              mitigated = true;
              break;
            }
          }
          if (!mitigated) {
            obs.push({
              direction: 'bullish',
              index: i,
              time: c.time,
              top: c.open,
              bottom: c.low,
              mid: (c.open + c.low) / 2,
              source: ev.type,
            });
          }
          break;
        }

        if (ev.direction === 'bearish' && isBullishCandle) {
          let mitigated = false;
          for (let k = ev.toIndex + 1; k < candles.length; k++) {
            if (candles[k].close > c.high) {
              mitigated = true;
              break;
            }
          }
          if (!mitigated) {
            obs.push({
              direction: 'bearish',
              index: i,
              time: c.time,
              top: c.high,
              bottom: c.open,
              mid: (c.high + c.open) / 2,
              source: ev.type,
            });
          }
          break;
        }
      }
    }
    return obs.slice(-6);
  }

  /**
   * Compute Dealing Range (Premium / Discount / Equilibrium 0.5 / OTE 0.618-0.786)
   */
  function computeDealingRange(candles, lookback = 80) {
    const slice = candles.slice(-lookback);
    if (!slice.length) return null;
    let high = -Infinity;
    let low = Infinity;
    let highIdx = 0;
    let lowIdx = 0;
    const baseIdx = candles.length - slice.length;

    slice.forEach((c, idx) => {
      if (c.high > high) {
        high = c.high;
        highIdx = baseIdx + idx;
      }
      if (c.low < low) {
        low = c.low;
        lowIdx = baseIdx + idx;
      }
    });

    const span = high - low;
    if (span <= 0) return null;

    const eq = low + span * 0.5;
    const lastPrice = candles[candles.length - 1].close;
    const zone = lastPrice <= eq ? 'DISCOUNT' : 'PREMIUM';
    const pct = Math.max(0, Math.min(100, ((lastPrice - low) / span) * 100));

    return {
      high,
      low,
      eq,
      highIdx,
      lowIdx,
      startIdx: baseIdx,
      zone,
      pct,
      // Bullish OTE (retracement down from high)
      bullOteTop: high - span * 0.618,
      bullOteBot: high - span * 0.786,
      // Bearish OTE (retracement up from low)
      bearOteBot: low + span * 0.618,
      bearOteTop: low + span * 0.786,
    };
  }

  /**
   * ICT Killzones (defined in UTC hours)
   * Note: WIB = UTC + 7
   */
  const KILLZONES = [
    { id: 'asian', name: 'Asian Range', startH: 0, endH: 4, color: 'rgba(100, 116, 139, 0.08)', border: '#64748b' },
    { id: 'london', name: 'London Killzone', startH: 7, endH: 10, color: 'rgba(56, 189, 248, 0.09)', border: '#38bdf8' },
    { id: 'ny_am', name: 'NY AM Killzone', startH: 12, endH: 15, color: 'rgba(168, 85, 247, 0.11)', border: '#a855f7' },
    { id: 'ny_sb', name: 'NY Silver Bullet', startH: 14, endH: 15, color: 'rgba(245, 158, 11, 0.14)', border: '#f59e0b' },
    { id: 'ny_pm', name: 'NY PM Killzone', startH: 18, endH: 20, color: 'rgba(34, 197, 94, 0.08)', border: '#22c55e' },
  ];

  function getKillzoneForTimestamp(unixSec) {
    const d = new Date(unixSec * 1000);
    const h = d.getUTCHours();
    // Silver Bullet takes priority label over NY AM during 14:00-15:00 UTC (21:00-22:00 WIB)
    const sb = KILLZONES.find((k) => k.id === 'ny_sb');
    if (h >= sb.startH && h < sb.endH) return sb;
    return KILLZONES.find((k) => k.id !== 'ny_sb' && h >= k.startH && h < k.endH) || null;
  }

  /**
   * Build Auto Storyline, 8-Point Checklist, Confidence Score & Active Setup Box
   */
  function evaluateSetup(candles, analysis, atr) {
    const last = candles[candles.length - 1];
    if (!last) return null;
    const price = last.close;
    const { trend, structureEvents, msnr, liquidity, sweeps, fvgs, obs, range, currentKillzone } = analysis;

    const recentSweep = sweeps[sweeps.length - 1] || null;
    const sweepIsFresh = recentSweep && candles.length - 1 - recentSweep.index <= 22;

    const recentShift = [...structureEvents].reverse().find((e) => e.type === 'MSS' || e.type === 'BOS') || null;
    const shiftIsFresh = recentShift && candles.length - 1 - recentShift.toIndex <= 26;

    // Direction bias
    let direction = 'WAIT';
    if (trend === 'bullish') direction = 'BUY';
    else if (trend === 'bearish') direction = 'SELL';
    else if (recentSweep && sweepIsFresh) direction = recentSweep.type === 'SSL' ? 'BUY' : 'SELL';

    const wantBull = direction === 'BUY';

    // Find closest POI (MSNR, FVG, OB) matching bias
    const targetFVG = [...fvgs]
      .reverse()
      .find((f) => (wantBull ? f.direction === 'bullish' : f.direction === 'bearish'));

    const targetOB = [...obs]
      .reverse()
      .find((o) => (wantBull ? o.direction === 'bullish' : o.direction === 'bearish'));

    const nearMSNR = msnr.find((l) => {
      const dist = Math.abs(l.price - price);
      return dist <= atr * 3.5 && (wantBull ? l.kind === 'S' : l.kind === 'R');
    });

    // Draw on Liquidity (DOL)
    const dolPool = wantBull
      ? liquidity.filter((p) => p.side === 'BSL' && p.price > price).sort((a, b) => a.price - b.price)[0]
      : liquidity.filter((p) => p.side === 'SSL' && p.price < price).sort((a, b) => b.price - a.price)[0];

    const opposingMSNR = wantBull
      ? msnr.filter((l) => l.kind === 'R' && l.price > price).sort((a, b) => a.price - b.price)[0]
      : msnr.filter((l) => l.kind === 'S' && l.price < price).sort((a, b) => b.price - a.price)[0];

    const zoneAligned = range ? (wantBull ? range.zone === 'DISCOUNT' : range.zone === 'PREMIUM') : false;
    const sweepAligned = Boolean(sweepIsFresh && (wantBull ? recentSweep.type === 'SSL' : recentSweep.type === 'BSL'));
    const mssAligned = Boolean(
      shiftIsFresh && (wantBull ? recentShift.direction === 'bullish' : recentShift.direction === 'bearish')
    );
    const hasDisplacement = Boolean(recentShift && recentShift.displacement && shiftIsFresh);
    const inKillzone = Boolean(currentKillzone && currentKillzone.id !== 'asian');
    const hasPOI = Boolean(nearMSNR || targetOB || targetFVG);

    // 8-Point ICT x Alchemist Checklist
    const checklist = [
      { id: 'bias', label: 'Bias & DOL HTF jelas', ok: trend !== 'neutral' && Boolean(dolPool || opposingMSNR) },
      { id: 'poi', label: 'Di POI Alchemist (MSNR / OB / FVG)', ok: hasPOI },
      { id: 'zone', label: wantBull ? 'Harga di zona Discount (< 50%)' : 'Harga di zona Premium (> 50%)', ok: zoneAligned },
      { id: 'kz', label: 'Sesi aktif / Killzone', ok: inKillzone },
      { id: 'sweep', label: wantBull ? 'Sweep SSL (Stop Hunt)' : 'Sweep BSL (Stop Hunt)', ok: sweepAligned },
      { id: 'mss', label: 'Konfirmasi MSS / BOS', ok: mssAligned },
      { id: 'disp', label: 'Displacement + FVG terbentuk', ok: hasDisplacement && Boolean(targetFVG) },
      { id: 'rr', label: 'Target R:R ≥ 1:2 tersedia', ok: true }, // recalculated below
    ];

    // Calculate Entry / SL / TP1 / TP2
    let entry = price;
    let sl = wantBull ? price - atr * 1.5 : price + atr * 1.5;

    if (targetFVG) {
      entry = targetFVG.ce;
    } else if (targetOB) {
      entry = targetOB.mid;
    }

    if (sweepAligned) {
      sl = wantBull ? Math.min(recentSweep.price - atr * 0.2, entry - atr * 0.7) : Math.max(recentSweep.price + atr * 0.2, entry + atr * 0.7);
    } else if (targetOB) {
      sl = wantBull ? targetOB.bottom - atr * 0.25 : targetOB.top + atr * 0.25;
    } else if (targetFVG) {
      sl = wantBull ? targetFVG.bottom - atr * 0.45 : targetFVG.top + atr * 0.45;
    }

    const risk = Math.max(Math.abs(entry - sl), atr * 0.35);
    if (wantBull) sl = entry - risk;
    else sl = entry + risk;

    const tp1 = wantBull ? entry + risk * 2 : entry - risk * 2;
    let tp2 = wantBull ? entry + risk * 3.5 : entry - risk * 3.5;

    if (dolPool && Math.abs(dolPool.price - entry) >= risk * 2.1) {
      tp2 = dolPool.price;
    } else if (opposingMSNR && Math.abs(opposingMSNR.price - entry) >= risk * 2.1) {
      tp2 = opposingMSNR.price;
    }

    const rr2 = Math.abs(tp2 - entry) / risk;
    checklist[7].ok = rr2 >= 2.0;

    const passed = checklist.filter((c) => c.ok).length;
    const score = Math.round((passed / checklist.length) * 100);

    let action = 'WAIT';
    if (direction !== 'WAIT' && passed >= 5) {
      action = direction;
    }

    // Build Indonesian storyline summary
    const zoneText = range ? `${range.zone} (${range.pct.toFixed(0)}%)` : '—';
    const dolText = dolPool ? `${dolPool.type} @ ${dolPool.price.toFixed(2)}` : opposingMSNR ? `MSNR ${opposingMSNR.kind} @ ${opposingMSNR.price.toFixed(2)}` : 'Belum terdeteksi';
    const sweepText = sweepIsFresh ? `${recentSweep.label} (${candles.length - 1 - recentSweep.index} bar lalu)` : 'Menunggu sweep';
    const shiftText = shiftIsFresh ? `${recentShift.direction.toUpperCase()} ${recentShift.type}` : 'Belum ada shift baru';

    const storyline = {
      bias: trend.toUpperCase(),
      zone: zoneText,
      dol: dolText,
      sweep: sweepText,
      structure: shiftText,
      session: currentKillzone ? currentKillzone.name : 'Off-Session (Sepi)',
      summary:
        action === 'WAIT'
          ? `Pasar berada di ${zoneText}. ${sweepText}. Tunggu konfluensi MSS + Displacement + FVG sebelum entry.`
          : `Setup ${action} aktif (${score}%). Harga ${sweepAligned ? 'sudah sweep likuiditas, ' : ''}konfirmasi ${shiftText} menuju ${dolText}.`,
    };

    return {
      action,
      direction,
      score,
      passed,
      total: checklist.length,
      entry,
      sl,
      tp1,
      tp2,
      risk,
      rr1: 2.0,
      rr2,
      startIndex: Math.max(0, candles.length - 18),
      endIndex: candles.length + 14,
      checklist,
      storyline,
      poiLabel: targetFVG ? 'FVG CE (50%)' : targetOB ? 'Order Block Mid' : nearMSNR ? `MSNR ${nearMSNR.kind}` : 'Market Price',
    };
  }

  /**
   * Main analyze function
   */
  function analyze(candles, options = {}) {
    const swingLen = options.swingLen || 3;
    const freshMsnrOnly = Boolean(options.freshMsnrOnly);
    const fvgMinAtr = options.fvgMinAtr != null ? options.fvgMinAtr : 0.22;

    if (!candles || candles.length < 25) {
      return {
        atr: 0,
        swings: { highs: [], lows: [] },
        trend: 'neutral',
        structureEvents: [],
        msnr: [],
        liquidity: [],
        sweeps: [],
        fvgs: [],
        obs: [],
        range: null,
        currentKillzone: null,
        setup: null,
      };
    }

    const atr = computeATR(candles, 14);
    const swings = detectSwings(candles, swingLen, swingLen);
    const struct = detectStructure(candles, swings, atr);
    const msnr = detectMSNRLevels(candles, swings, atr, freshMsnrOnly);
    const liquidity = detectLiquidity(candles, swings, atr);
    const sweeps = detectSweeps(candles, swings);
    const fvgs = detectFVGs(candles, atr, fvgMinAtr);
    const obs = detectOrderBlocks(candles, struct.events);
    const range = computeDealingRange(candles, 80);
    const lastCandle = candles[candles.length - 1];
    const currentKillzone = getKillzoneForTimestamp(lastCandle.time);

    const analysis = {
      atr,
      swings,
      trend: struct.trend,
      structureEvents: struct.events,
      msnr,
      liquidity,
      sweeps,
      fvgs,
      obs,
      range,
      currentKillzone,
      killzoneDefs: KILLZONES,
    };

    analysis.setup = evaluateSetup(candles, analysis, atr);
    return analysis;
  }

  global.ICTAlchemist = {
    analyze,
    getKillzoneForTimestamp,
    KILLZONES,
  };
})(window);
