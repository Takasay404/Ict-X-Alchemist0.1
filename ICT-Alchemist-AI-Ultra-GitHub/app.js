/* ============================================================================
 * ICT x Alchemist — Main Application Controller
 * Supports: Single Chart & Side-by-Side MTF (HTF + LTF), Twelve Data Live
 *           Forex/Gold Connector, TradingView Webhook Bridge
 * ============================================================================ */

(function () {
  'use strict';

  const { DataFeed, SYMBOLS, TIMEFRAMES, loadConnectorConfig, saveConnectorConfig } = window.MarketDataFeed;
  const ICTChart = window.ICTChart;
  const ICTAlchemist = window.ICTAlchemist;
  const AIUltra = window.AIUltra;

  // DOM References
  const symbolSelect = document.getElementById('symbolSelect');
  const tfGroup = document.getElementById('tfGroup');
  const mtfToggle = document.getElementById('mtfToggle');
  const htfPane = document.getElementById('htfPane');
  const htfSelect = document.getElementById('htfSelect');
  const htfOHLC = document.getElementById('htfOHLC');
  const htfBiasBadge = document.getElementById('htfBiasBadge');
  const mtfAlignBadge = document.getElementById('mtfAlignBadge');

  const connectorBtn = document.getElementById('connectorBtn');
  const connectorModal = document.getElementById('connectorModal');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const saveConnectorBtn = document.getElementById('saveConnectorBtn');
  const clearConnectorBtn = document.getElementById('clearConnectorBtn');
  const tdKeyInput = document.getElementById('tdKeyInput');
  const useWebhookInput = document.getElementById('useWebhookInput');
  const webhookUrlInput = document.getElementById('webhookUrlInput');

  const feedBadge = document.getElementById('feedBadge');
  const feedText = document.getElementById('feedText');
  const tzToggle = document.getElementById('tzToggle');
  const soundToggle = document.getElementById('soundToggle');
  const resetViewBtn = document.getElementById('resetViewBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const layerBar = document.getElementById('layerBar');
  const swingLenInput = document.getElementById('swingLenInput');
  const freshMsnrInput = document.getElementById('freshMsnrInput');
  const hudSymbol = document.getElementById('hudSymbol');
  const hudOHLC = document.getElementById('hudOHLC');
  const hudSession = document.getElementById('hudSession');

  const signalBadge = document.getElementById('signalBadge');
  const signalScore = document.getElementById('signalScore');
  const poiLabel = document.getElementById('poiLabel');
  const rrLabel = document.getElementById('rrLabel');
  const valEntry = document.getElementById('valEntry');
  const valSL = document.getElementById('valSL');
  const valTP1 = document.getElementById('valTP1');
  const valTP2 = document.getElementById('valTP2');

  const stBias = document.getElementById('stBias');
  const stZone = document.getElementById('stZone');
  const stDol = document.getElementById('stDol');
  const stSession = document.getElementById('stSession');
  const stSummary = document.getElementById('stSummary');
  const checkCount = document.getElementById('checkCount');
  const checklistEl = document.getElementById('checklistEl');

  const balInput = document.getElementById('balInput');
  const riskPctInput = document.getElementById('riskPctInput');
  const riskUsd = document.getElementById('riskUsd');
  const posSize = document.getElementById('posSize');
  const profitTp2 = document.getElementById('profitTp2');
  const eventLogEl = document.getElementById('eventLog');

  // AI Ultra DOM
  const aiGrade = document.getElementById('aiGrade');
  const aiVerdict = document.getElementById('aiVerdict');
  const aiProb = document.getElementById('aiProb');
  const aiPlan = document.getElementById('aiPlan');
  const aiBullets = document.getElementById('aiBullets');
  const aiQuestionInput = document.getElementById('aiQuestionInput');
  const aiAskBtn = document.getElementById('aiAskBtn');
  const aiCloudResp = document.getElementById('aiCloudResp');
  const aiCfgBtn = document.getElementById('aiCfgBtn');
  const aiModal = document.getElementById('aiModal');
  const closeAiModalBtn = document.getElementById('closeAiModalBtn');
  const geminiKeyInput = document.getElementById('geminiKeyInput');
  const geminiModelSelect = document.getElementById('geminiModelSelect');
  const saveAiBtn = document.getElementById('saveAiBtn');
  const clearAiBtn = document.getElementById('clearAiBtn');

  // App State
  let currentSymbol = SYMBOLS[0].id;
  let currentTf = '15m';
  let htfTf = '1h';
  let mtfEnabled = false;

  let currentCandles = [];
  let currentAnalysis = null;
  let currentMeta = SYMBOLS[0];
  let currentTfMeta = TIMEFRAMES[2];

  let htfCandles = [];
  let htfAnalysis = null;
  let htfTfMeta = TIMEFRAMES[3];

  let soundEnabled = false;
  let lastSignalKey = '';
  let lastLogFingerprint = '';
  const eventLogs = [];

  // Initialize Primary Chart (LTF / Main) & Secondary Chart (HTF)
  const chart = new ICTChart(
    document.getElementById('chartCanvas'),
    document.getElementById('canvasWrap'),
    updateHud
  );

  const htfChart = new ICTChart(
    document.getElementById('htfCanvas'),
    document.getElementById('htfCanvasWrap'),
    updateHtfHud
  );
  // Keep HTF view cleaner (hide setup box on HTF pane by default)
  htfChart.setLayers({ setupBox: false, sweeps: false });

  function fmt(p) {
    if (p == null || !isFinite(p)) return '—';
    return p.toFixed(currentMeta.decimals != null ? currentMeta.decimals : 2);
  }

  function updateHud(bar) {
    if (!bar) return;
    hudSymbol.textContent = `${mtfEnabled ? 'LTF · ' : ''}${currentMeta.id} · ${currentTfMeta.label}`;
    hudOHLC.textContent = `O ${fmt(bar.open)}  H ${fmt(bar.high)}  L ${fmt(bar.low)}  C ${fmt(bar.close)}`;
    const kz = currentAnalysis && currentAnalysis.currentKillzone;
    hudSession.textContent = kz ? kz.name.toUpperCase() : 'OFF-SESSION';
  }

  function updateHtfHud(bar) {
    if (!bar) return;
    htfOHLC.textContent = `O ${fmt(bar.open)}  H ${fmt(bar.high)}  L ${fmt(bar.low)}  C ${fmt(bar.close)}`;
    if (htfAnalysis) {
      const b = htfAnalysis.trend.toUpperCase();
      htfBiasBadge.textContent = `BIAS: ${b}`;
      htfBiasBadge.style.color = b === 'BULLISH' ? '#22c55e' : b === 'BEARISH' ? '#ef4444' : '#94a3b8';
    }
  }

  function playAlertBeep(isBull) {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = isBull ? 740 : 440;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } catch (_) {}
  }

  function pushLog(kind, text) {
    const now = new Date();
    const shift = chart.timezone === 'WIB' ? 7 : 0;
    const hh = String((now.getUTCHours() + shift) % 24).padStart(2, '0');
    const mm = String(now.getUTCMinutes()).padStart(2, '0');
    const ss = String(now.getUTCSeconds()).padStart(2, '0');
    eventLogs.unshift({ kind, text, time: `${hh}:${mm}:${ss}` });
    if (eventLogs.length > 18) eventLogs.pop();

    eventLogEl.innerHTML = eventLogs
      .map((l) => `<li class="${l.kind}"><span>${l.text}</span><small>${l.time}</small></li>`)
      .join('');
  }

  function updateRiskCalc() {
    const bal = parseFloat(balInput.value) || 0;
    const pct = parseFloat(riskPctInput.value) || 0;
    const riskMoney = (bal * pct) / 100;
    riskUsd.textContent = `$${riskMoney.toFixed(2)}`;

    const setup = currentAnalysis && currentAnalysis.setup;
    if (!setup || !setup.risk || setup.risk <= 0) {
      posSize.textContent = '—';
      profitTp2.textContent = '—';
      return;
    }

    const units = riskMoney / setup.risk;
    posSize.textContent = units >= 100 ? units.toFixed(0) : units.toFixed(units >= 1 ? 2 : 4);
    profitTp2.textContent = `+$${(riskMoney * setup.rr2).toFixed(2)}`;
  }

  function renderMtfAlignment() {
    if (!mtfEnabled || !htfAnalysis || !currentAnalysis) {
      mtfAlignBadge.classList.add('hidden');
      return;
    }
    const ht = htfAnalysis.trend;
    const lt = currentAnalysis.trend;
    mtfAlignBadge.classList.remove('hidden');

    if (ht !== 'neutral' && ht === lt) {
      mtfAlignBadge.textContent = `${htfTfMeta.label} ${ht.toUpperCase()} ✓ ALIGNED`;
      mtfAlignBadge.className = 'align-pill aligned';
    } else if (ht !== 'neutral' && lt !== 'neutral' && ht !== lt) {
      mtfAlignBadge.textContent = `${htfTfMeta.label} ${ht.toUpperCase()} ⚠ COUNTER`;
      mtfAlignBadge.className = 'align-pill counter';
    } else {
      mtfAlignBadge.textContent = `${htfTfMeta.label}: ${ht.toUpperCase()}`;
      mtfAlignBadge.className = 'align-pill';
    }
  }

  function renderAIUltra() {
    if (!AIUltra || !currentCandles.length || !currentAnalysis) return;
    const res = AIUltra.analyzeLocal({
      candles: currentCandles,
      analysis: currentAnalysis,
      htfAnalysis: mtfEnabled ? htfAnalysis : null,
      symbolMeta: currentMeta,
      tfMeta: currentTfMeta,
      htfTfMeta: mtfEnabled ? htfTfMeta : null,
    });
    if (!res) return;

    aiGrade.textContent = res.grade;
    aiGrade.className = `grade-pill ${res.grade === 'A+' || res.grade === 'A' ? 'aplus' : res.grade === 'C' ? 'warn' : ''}`;
    aiVerdict.textContent = res.verdict;
    aiVerdict.className = `ai-verdict ${res.verdict.includes('BUY') ? 'bull' : res.verdict.includes('SELL') ? 'bear' : ''}`;
    aiProb.textContent = `${res.score}% Konfluensi`;
    aiPlan.textContent = res.plan;

    const items = [
      ...res.reasons.map((r) => `<li class="reason">• ${r}</li>`),
      ...res.warnings.map((w) => `<li class="warn">⚠ ${w}</li>`),
    ];
    aiBullets.innerHTML = items.join('');
  }

  function renderSidebar() {
    const setup = currentAnalysis && currentAnalysis.setup;
    if (!setup) return;

    const act = setup.action;
    signalBadge.textContent = act;
    signalBadge.className = `signal-badge ${act.toLowerCase()}`;
    signalScore.textContent = `${setup.score}%`;
    poiLabel.textContent = `POI: ${setup.poiLabel}`;
    rrLabel.textContent = `R:R 1:2 / 1:${setup.rr2.toFixed(1)}`;

    valEntry.textContent = fmt(setup.entry);
    valSL.textContent = fmt(setup.sl);
    valTP1.textContent = fmt(setup.tp1);
    valTP2.textContent = fmt(setup.tp2);

    const st = setup.storyline;
    stBias.textContent = st.bias;
    stBias.className = st.bias === 'BULLISH' ? 'text-bull' : st.bias === 'BEARISH' ? 'text-bear' : '';
    stZone.textContent = st.zone;
    stDol.textContent = st.dol;
    stSession.textContent = st.session;
    stSummary.textContent = st.summary;

    checkCount.textContent = `${setup.passed}/${setup.total}`;
    checklistEl.innerHTML = setup.checklist
      .map(
        (item) =>
          `<li class="${item.ok ? 'ok' : ''}"><span class="check-icon">${item.ok ? '✓' : ''}</span><span>${item.label}</span></li>`
      )
      .join('');

    renderMtfAlignment();
    renderAIUltra();
    updateRiskCalc();

    const sigKey = `${currentMeta.id}-${currentTfMeta.id}-${act}-${Math.round(setup.entry * 10)}`;
    if (act !== 'WAIT' && sigKey !== lastSignalKey) {
      lastSignalKey = sigKey;
      pushLog('signal', `Setup ${act} (${setup.score}%) @ ${fmt(setup.entry)}`);
      playAlertBeep(act === 'BUY');
    }

    const lastSweep = currentAnalysis.sweeps[currentAnalysis.sweeps.length - 1];
    const lastStruct = currentAnalysis.structureEvents[currentAnalysis.structureEvents.length - 1];
    const fp = `${lastSweep ? lastSweep.index : '-'}:${lastStruct ? lastStruct.toIndex : '-'}`;
    if (fp !== lastLogFingerprint) {
      lastLogFingerprint = fp;
      if (lastSweep && currentCandles.length - 1 - lastSweep.index <= 4) {
        pushLog('sweep', `${lastSweep.label} @ ${fmt(lastSweep.level)}`);
      }
      if (lastStruct && currentCandles.length - 1 - lastStruct.toIndex <= 4) {
        pushLog('mss', `${lastStruct.direction.toUpperCase()} ${lastStruct.type} @ ${fmt(lastStruct.price)}`);
      }
    }
  }

  function getAnalysisOptions() {
    return {
      swingLen: Math.max(2, Math.min(8, parseInt(swingLenInput.value, 10) || 3)),
      freshMsnrOnly: freshMsnrInput.checked,
    };
  }

  function runAnalysisAndRender() {
    if (currentCandles.length) {
      currentAnalysis = ICTAlchemist.analyze(currentCandles, getAnalysisOptions());
      chart.setData(currentCandles, currentAnalysis, currentMeta, currentTfMeta);
      renderSidebar();
    }
    if (mtfEnabled && htfCandles.length) {
      htfAnalysis = ICTAlchemist.analyze(htfCandles, getAnalysisOptions());
      htfChart.setData(htfCandles, htfAnalysis, currentMeta, htfTfMeta);
      renderMtfAlignment();
    }
  }

  // Primary DataFeed (LTF / Main)
  const feed = new DataFeed({
    onHistory(candles, symMeta, tfMeta) {
      currentCandles = candles;
      currentMeta = symMeta;
      currentTfMeta = tfMeta;
      lastSignalKey = '';
      lastLogFingerprint = '';
      pushLog('signal', `Feed aktif: ${symMeta.id} (${tfMeta.label})`);
      chart.resetView();
      runAnalysisAndRender();
    },
    onTick(_bar, _isNew, candles) {
      currentCandles = candles;
      runAnalysisAndRender();
    },
    onStatus({ state, text }) {
      feedBadge.className = `feed-badge ${state}`;
      feedText.textContent = text;
    },
  });

  // Secondary DataFeed (HTF when MTF split view is ON)
  const htfFeed = new DataFeed({
    onHistory(candles, _symMeta, tfMeta) {
      htfCandles = candles;
      htfTfMeta = tfMeta;
      htfChart.resetView();
      runAnalysisAndRender();
    },
    onTick(_bar, _isNew, candles) {
      htfCandles = candles;
      runAnalysisAndRender();
    },
    onStatus() {},
  });

  function reconnectAll() {
    feed.connect(currentSymbol, currentTf);
    if (mtfEnabled) {
      htfFeed.connect(currentSymbol, htfTf);
    } else {
      htfFeed.stop();
    }
  }

  function updateMtfButtonText() {
    const hLabel = TIMEFRAMES.find((t) => t.id === htfTf)?.label || 'H1';
    const lLabel = TIMEFRAMES.find((t) => t.id === currentTf)?.label || 'M15';
    mtfToggle.textContent = `MTF: ${hLabel}+${lLabel}`;
  }

  // Populate Pair Selector
  SYMBOLS.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.label;
    symbolSelect.appendChild(opt);
  });

  // Populate Timeframe Buttons
  TIMEFRAMES.forEach((tf) => {
    const btn = document.createElement('button');
    btn.className = `tf-btn ${tf.id === currentTf ? 'active' : ''}`;
    btn.textContent = tf.label;
    btn.addEventListener('click', () => {
      if (currentTf === tf.id) return;
      currentTf = tf.id;
      tfGroup.querySelectorAll('.tf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      updateMtfButtonText();
      feed.connect(currentSymbol, currentTf);
    });
    tfGroup.appendChild(btn);
  });

  symbolSelect.addEventListener('change', () => {
    currentSymbol = symbolSelect.value;
    reconnectAll();
  });

  // MTF Split Toggle
  mtfToggle.addEventListener('click', () => {
    mtfEnabled = !mtfEnabled;
    mtfToggle.classList.toggle('on', mtfEnabled);
    htfPane.classList.toggle('hidden', !mtfEnabled);
    setTimeout(() => {
      chart.resize();
      if (mtfEnabled) htfChart.resize();
    }, 30);
    if (mtfEnabled) {
      htfFeed.connect(currentSymbol, htfTf);
      pushLog('signal', `Mode MTF aktif (${htfTf.toUpperCase()} + ${currentTf.toUpperCase()})`);
    } else {
      htfFeed.stop();
      renderMtfAlignment();
    }
  });

  htfSelect.addEventListener('change', () => {
    htfTf = htfSelect.value;
    updateMtfButtonText();
    if (mtfEnabled) htfFeed.connect(currentSymbol, htfTf);
  });

  // Connector Modal (Twelve Data API Key & TradingView Webhook)
  function openConnectorModal() {
    const cfg = loadConnectorConfig();
    tdKeyInput.value = cfg.twelveDataKey || '';
    useWebhookInput.checked = Boolean(cfg.useWebhook);
    webhookUrlInput.value = cfg.webhookUrl || 'http://localhost:8080';
    connectorModal.classList.remove('hidden');
  }

  function closeConnectorModal() {
    connectorModal.classList.add('hidden');
  }

  connectorBtn.addEventListener('click', openConnectorModal);
  closeModalBtn.addEventListener('click', closeConnectorModal);
  connectorModal.addEventListener('click', (e) => {
    if (e.target === connectorModal) closeConnectorModal();
  });

  saveConnectorBtn.addEventListener('click', () => {
    saveConnectorConfig({
      twelveDataKey: tdKeyInput.value.trim(),
      useWebhook: useWebhookInput.checked,
      webhookUrl: webhookUrlInput.value.trim() || 'http://localhost:8080',
    });
    closeConnectorModal();
    pushLog('signal', 'Konektor disimpan — menyambung ulang...');
    reconnectAll();
  });

  clearConnectorBtn.addEventListener('click', () => {
    tdKeyInput.value = '';
    useWebhookInput.checked = false;
    saveConnectorConfig({ twelveDataKey: '', useWebhook: false, webhookUrl: 'http://localhost:8080' });
    pushLog('signal', 'API Key dihapus (mode Simulasi)');
    reconnectAll();
  });

  // Layer Toggle Buttons (syncs to both HTF & LTF charts)
  layerBar.querySelectorAll('.layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('active');
      const key = btn.dataset.layer;
      const val = btn.classList.contains('active');
      chart.setLayers({ [key]: val });
      if (key !== 'setupBox' && key !== 'sweeps') {
        htfChart.setLayers({ [key]: val });
      }
    });
  });

  swingLenInput.addEventListener('change', runAnalysisAndRender);
  freshMsnrInput.addEventListener('change', runAnalysisAndRender);
  balInput.addEventListener('input', updateRiskCalc);
  riskPctInput.addEventListener('input', updateRiskCalc);

  tzToggle.addEventListener('click', () => {
    const next = chart.timezone === 'WIB' ? 'UTC' : 'WIB';
    chart.setTimezone(next);
    htfChart.setTimezone(next);
    tzToggle.textContent = next === 'WIB' ? 'WIB (UTC+7)' : 'UTC+0';
  });

  soundToggle.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundToggle.textContent = soundEnabled ? 'Suara: ON' : 'Suara: OFF';
    soundToggle.classList.toggle('on', soundEnabled);
    if (soundEnabled) playAlertBeep(true);
  });

  resetViewBtn.addEventListener('click', () => {
    chart.resetView();
    if (mtfEnabled) htfChart.resetView();
  });
  zoomInBtn.addEventListener('click', () => chart.zoom(0.8));
  zoomOutBtn.addEventListener('click', () => chart.zoom(1.25));

  // AI Ultra Cloud Modal & Ask Action
  function openAiModal() {
    const cfg = AIUltra.loadAIConfig();
    geminiKeyInput.value = cfg.geminiKey || '';
    geminiModelSelect.value = cfg.model || 'gemini-2.5-flash';
    aiModal.classList.remove('hidden');
  }
  function closeAiModal() {
    aiModal.classList.add('hidden');
  }
  aiCfgBtn.addEventListener('click', openAiModal);
  closeAiModalBtn.addEventListener('click', closeAiModal);
  aiModal.addEventListener('click', (e) => {
    if (e.target === aiModal) closeAiModal();
  });
  saveAiBtn.addEventListener('click', () => {
    AIUltra.saveAIConfig({
      geminiKey: geminiKeyInput.value.trim(),
      model: geminiModelSelect.value,
    });
    closeAiModal();
    pushLog('signal', `AI Ultra diset: ${geminiModelSelect.value}`);
  });
  clearAiBtn.addEventListener('click', () => {
    geminiKeyInput.value = '';
    AIUltra.saveAIConfig({ geminiKey: '', model: 'gemini-2.5-flash' });
    pushLog('signal', 'API Key Gemini dihapus');
  });

  async function runGeminiAsk() {
    if (!currentCandles.length || !currentAnalysis) return;
    aiAskBtn.disabled = true;
    aiAskBtn.textContent = '...';
    aiCloudResp.classList.remove('hidden');
    aiCloudResp.textContent = 'AI Ultra sedang menganalisis chart & struktur pasar...';
    try {
      const text = await AIUltra.askGemini({
        candles: currentCandles,
        analysis: currentAnalysis,
        htfAnalysis: mtfEnabled ? htfAnalysis : null,
        symbolMeta: currentMeta,
        tfMeta: currentTfMeta,
        htfTfMeta: mtfEnabled ? htfTfMeta : null,
        question: aiQuestionInput.value,
      });
      aiCloudResp.textContent = text;
      pushLog('signal', 'Analisis Gemini AI Ultra selesai');
    } catch (err) {
      aiCloudResp.textContent = `⚠ ${err.message}`;
    } finally {
      aiAskBtn.disabled = false;
      aiAskBtn.textContent = 'Analisis';
    }
  }
  aiAskBtn.addEventListener('click', runGeminiAsk);
  aiQuestionInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runGeminiAsk();
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'Escape') {
      closeConnectorModal();
      closeAiModal();
    }
    if (e.key === 'r' || e.key === 'R') {
      chart.resetView();
      if (mtfEnabled) htfChart.resetView();
    }
    if (e.key === '+' || e.key === '=') chart.zoom(0.85);
    if (e.key === '-') chart.zoom(1.18);
  });

  setInterval(() => {
    if (currentCandles.length) chart.render();
    if (mtfEnabled && htfCandles.length) htfChart.render();
  }, 1000);

  updateMtfButtonText();
  feed.connect(currentSymbol, currentTf);
})();
