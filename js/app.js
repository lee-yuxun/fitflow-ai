/* ============================================================
   FitFlow AI — iPhone 17 長期記錄與迭代回饋核心引擎 (app.js)
   ============================================================ */

(function () {
  'use strict';

  const DATA = window.FITFLOW_DATA;
  const STORAGE_KEY = 'fitflow_iphone17_state_v1';
  const IDB_NAME = 'FitFlowIPhone17DB';
  const IDB_STORE = 'kv';

  function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function createDefaultState() {
    return {
      schemaVersion: 2,
      lastActiveDate: getTodayStr(),
      activeTab: 'workout',
      telemetrySubTab: 'readiness', // 'readiness' | 'feedback'
      historyChartMode: 'volume',   // 'volume' | 'weight'
      desktopFrame: true,
      goal: 'hypertrophy',
      oneRM: { squat: 120, bench: 90, deadlift: 145, ohp: 60, bodyweight: 72 },
      telemetry: { bodyBattery: 84, hrv: 72, sleepHours: 7.6, rhr: 53, doms: 3, autoRegulate: true },
      nutrition: {
        sex: 'male',
        age: 29,
        height: 175,
        weight: 72,
        waterMl: 0,
        dietMode: 'fatloss',
        meals: {
          breakfast: { kcal: 0, protein: 0 },
          lunch: { kcal: 0, protein: 0 },
          dinner: { kcal: 0, protein: 0 },
          peri: { kcal: 0, protein: 0 }
        }
      },
      periodization: { totalWeeks: 12, currentWeek: 5 },
      customExercises: null,     // Today's custom workout exercise ID list
      userExercises: [],         // User-created custom exercises added to library
      exerciseMemos: {},         // { [exId]: "椅墊高度3、握距..." }
      todayExFeel: {},           // { [exId]: 'smooth'|'pump'|'heavy'|'joint' }
      warmupDone: [],
      setLogs: {},
      history: [],               // Saved workout sessions
      nutritionHistory: [],      // Saved daily weight & kcal/protein logs
      feedbackLogs: []           // User feedback & feature backlog for iterative updates
    };
  }

  let appState = createDefaultState();

  // Transient UI state
  let libCategory = '全部';
  let libFilterMemoOnly = false;
  let pickerTargetIndex = null;
  let modalExId = null;
  let modalPlaying = true;
  let modalShowFault = false;
  let modalSpeed = 1.0;
  let modalRAF = null;
  let modalAnimPhase = 0;

  // Wall-clock accurate Rest Timer
  let restEndTime = 0;
  let restRemainingWhenPaused = 90;
  let restRunning = false;
  let restInterval = null;

  // Screen Wake Lock
  let wakeLockSentinel = null;

  // Pending workout summary draft
  let pendingBreakthroughs = [];
  let selectedJointTags = ['無不適'];
  let sessionRating = 5;

  // Feedback filter
  let feedbackFilter = 'open'; // 'all' | 'open' | 'resolved'

  /* ============================================================
     1. DUAL-LAYER PERSISTENT STORAGE (IndexedDB + localStorage)
     ============================================================ */
  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSet(key, val) {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function mergeState(target, source) {
    const out = Object.assign({}, target);
    if (!source || typeof source !== 'object') return out;
    Object.keys(source).forEach((k) => {
      const sv = source[k];
      const tv = target[k];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
        out[k] = mergeState(tv, sv);
      } else if (sv !== undefined) {
        out[k] = sv;
      }
    });
    return out;
  }

  async function persistState() {
    appState.lastUpdatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (e) {
      // Ignore quota issue if IDB succeeds
    }
    try {
      await idbSet(STORAGE_KEY, appState);
    } catch (e) {
      // Fallback handled by localStorage
    }
    updateFeedbackBadgeDot();
  }

  async function loadPersistedState() {
    let loaded = null;
    try {
      loaded = await idbGet(STORAGE_KEY);
    } catch (e) {
      // Fallback to localStorage
    }
    if (!loaded) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) loaded = JSON.parse(raw);
      } catch (e) {
        loaded = null;
      }
    }
    if (loaded && typeof loaded === 'object') {
      appState = mergeState(createDefaultState(), loaded);
      // Preserve explicit dynamic maps like setLogs & exerciseMemos
      if (loaded.setLogs) appState.setLogs = loaded.setLogs;
      if (loaded.exerciseMemos) appState.exerciseMemos = loaded.exerciseMemos;
      if (loaded.todayExFeel) appState.todayExFeel = loaded.todayExFeel;
    }

    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      try {
        const granted = await navigator.storage.persist();
        const storageEl = document.getElementById('storage-status-chip');
        if (storageEl) {
          storageEl.textContent = granted ? 'iOS 永久儲存已鎖定' : '本機雙層儲存啟用';
        }
      } catch (e) {
        // Ignore
      }
    }
  }

  function checkDailyRollover() {
    const today = getTodayStr();
    if (appState.lastActiveDate && appState.lastActiveDate !== today) {
      const prevDate = appState.lastActiveDate;
      // Auto-archive yesterday's nutrition if meals were logged and not yet saved
      const m = appState.nutrition.meals;
      const sumKcal = (m.breakfast.kcal || 0) + (m.lunch.kcal || 0) + (m.dinner.kcal || 0) + (m.peri.kcal || 0);
      const sumPro = (m.breakfast.protein || 0) + (m.lunch.protein || 0) + (m.dinner.protein || 0) + (m.peri.protein || 0);
      const alreadyLogged = appState.nutritionHistory.some((nh) => nh.date === prevDate);
      if (sumKcal > 0 && !alreadyLogged) {
        appState.nutritionHistory.push({
          date: prevDate,
          weight: appState.nutrition.weight,
          kcal: sumKcal,
          protein: sumPro,
          waterMl: appState.nutrition.waterMl || 0
        });
      }

      // Reset daily checkboxes while keeping weights/reps ready for progressive overload
      appState.warmupDone = [];
      appState.todayExFeel = {};
      Object.keys(appState.setLogs).forEach((exId) => {
        const l = appState.setLogs[exId];
        if (l && Array.isArray(l.ramp)) l.ramp.forEach((r) => { r.done = false; });
        if (l && Array.isArray(l.work)) l.work.forEach((w) => { w.done = false; });
      });
      appState.nutrition.waterMl = 0;
      appState.nutrition.meals = {
        breakfast: { kcal: 0, protein: 0 },
        lunch: { kcal: 0, protein: 0 },
        dinner: { kcal: 0, protein: 0 },
        peri: { kcal: 0, protein: 0 }
      };
      appState.lastActiveDate = today;
      persistState();
    }
  }

  /* ============================================================
     2. COMBINED EXERCISE CATALOG (Built-in 30 + User Custom)
     ============================================================ */
  function getAllExercises() {
    const customList = (appState.userExercises || []).map((u) => {
      const tpl = DATA.CATEGORY_POSE_TEMPLATES[u.cat] || DATA.CATEGORY_POSE_TEMPLATES['下肢腿臀'];
      return Object.assign({}, u, {
        isCustom: true,
        poseStart: u.poseStart || tpl.poseStart,
        poseEnd: u.poseEnd || tpl.poseEnd
      });
    });
    return DATA.EXERCISES.concat(customList);
  }

  function findExercise(exId) {
    return getAllExercises().find((e) => e.id === exId);
  }

  function getExerciseLastPerformance(exId) {
    for (let i = appState.history.length - 1; i >= 0; i--) {
      const session = appState.history[i];
      if (Array.isArray(session.exercises)) {
        const found = session.exercises.find((x) => x.id === exId && Array.isArray(x.sets) && x.sets.length > 0);
        if (found) {
          let topSet = found.sets[0];
          found.sets.forEach((s) => {
            if (s.kg * (1 + s.reps / 30) > topSet.kg * (1 + topSet.reps / 30)) {
              topSet = s;
            }
          });
          const e1rm = topSet.kg > 0 ? Math.round(topSet.kg * (1 + topSet.reps / 30)) : 0;
          return {
            date: session.date,
            kg: topSet.kg,
            reps: topSet.reps,
            rpe: topSet.rpe || 8,
            e1rm: e1rm,
            feel: found.feel || null
          };
        }
      }
    }
    return null;
  }

  /* ============================================================
     3. NAVIGATION, DESKTOP PREVIEW & TOAST
     ============================================================ */
  function switchTab(tabId, skipSave) {
    appState.activeTab = tabId;
    document.querySelectorAll('.tab-view').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `tab-${tabId}`);
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    if (tabId === 'history') {
      requestAnimationFrame(renderHistoryTrendChart);
    } else if (tabId === 'telemetry') {
      requestAnimationFrame(renderTelemetryChart);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!skipSave) persistState();
  }

  function switchTelemetrySubTab(sub) {
    appState.telemetrySubTab = sub;
    document.querySelectorAll('[data-tel-sub]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.telSub === sub);
    });
    const readSec = document.getElementById('subtab-readiness');
    const fbSec = document.getElementById('subtab-feedback');
    if (readSec) readSec.style.display = sub === 'readiness' ? 'grid' : 'none';
    if (fbSec) fbSec.style.display = sub === 'feedback' ? 'grid' : 'none';
    if (sub === 'readiness') requestAnimationFrame(renderTelemetryChart);
    persistState();
  }

  function toggleDesktopFrame() {
    appState.desktopFrame = !appState.desktopFrame;
    applyDesktopFrameClass();
    persistState();
  }

  function applyDesktopFrameClass() {
    document.body.classList.toggle('iphone17-frame-mode', !!appState.desktopFrame);
    const btn = document.getElementById('toggle-frame-btn');
    if (btn) {
      btn.textContent = appState.desktopFrame ? '切換全寬檢視' : '切換 iPhone 17 機身模擬';
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const banner = document.getElementById('toast-banner');
    const text = document.getElementById('toast-msg');
    if (!banner || !text) return;
    text.textContent = msg;
    banner.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => banner.classList.remove('show'), 2500);
  }

  /* ============================================================
     4. SCREEN WAKE LOCK (Keep iPhone 17 OLED Awake in Gym)
     ============================================================ */
  async function toggleWakeLock() {
    const btn = document.getElementById('wakelock-btn');
    if (!('wakeLock' in navigator)) {
      showToast('此瀏覽器環境不支援螢幕常亮 API，建議加入主畫面後使用');
      return;
    }
    try {
      if (wakeLockSentinel) {
        await wakeLockSentinel.release();
        wakeLockSentinel = null;
        if (btn) {
          btn.classList.remove('btn-primary');
          btn.textContent = '螢幕常亮：關';
        }
        showToast('已關閉螢幕常亮');
      } else {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
          if (btn) {
            btn.classList.remove('btn-primary');
            btn.textContent = '螢幕常亮：關';
          }
        });
        if (btn) {
          btn.classList.add('btn-primary');
          btn.textContent = '螢幕常亮：開';
        }
        showToast('已開啟螢幕常亮，組間看圖解不暗屏');
      }
    } catch (e) {
      showToast('無法啟用螢幕常亮（低耗電模式下可能受限）');
    }
  }

  /* ============================================================
     5. READINESS SCORE & WEARABLE TELEMETRY
     ============================================================ */
  function computeReadiness() {
    const t = appState.telemetry;
    const bbScore = (t.bodyBattery / 100) * 35;
    const hrvRatio = Math.min(1.2, Math.max(0.4, t.hrv / 68));
    const hrvScore = (hrvRatio / 1.15) * 28;
    const sleepRatio = Math.min(1.1, Math.max(0.4, t.sleepHours / 7.5));
    const sleepScore = (sleepRatio / 1.05) * 20;
    const rhrPenalty = Math.max(0, (t.rhr - 55) * 0.6);
    const domsScore = ((11 - t.doms) / 10) * 17;
    return Math.round(Math.min(100, Math.max(15, bbScore + hrvScore + sleepScore + domsScore - rhrPenalty)));
  }

  function getRegulationMode(score) {
    if (!appState.telemetry.autoRegulate) {
      return { mode: 'normal', factor: 1.0, label: '手動 100%', chipClass: 'cyan', title: '手動模式 — 維持原定 100% 課表' };
    }
    if (score >= 75) {
      return { mode: 'normal', factor: 1.0, label: '100% 正常執行', chipClass: 'sage', title: '生理準備度極佳 — 執行 100% 課表容量' };
    }
    if (score >= 50) {
      return { mode: 'deload', factor: 0.8, label: '自動降容量 20%', chipClass: 'amber', title: '中度疲勞警示 — 自動縮減 20% 組數與訓練容量' };
    }
    return { mode: 'recovery', factor: 0.5, label: '切換活動度修復', chipClass: 'error', title: '高壓疲勞警戒 — 自動切換關節活動度與筋膜修復' };
  }

  function updateTelemetryDisplays() {
    const score = computeReadiness();
    const reg = getRegulationMode(score);
    const t = appState.telemetry;

    const hdrVal = document.getElementById('header-readiness-val');
    if (hdrVal) {
      hdrVal.textContent = `${score} 分`;
      hdrVal.style.color = score >= 75 ? 'var(--tertiary)' : score >= 50 ? 'var(--warning)' : 'var(--error)';
    }

    const telBadge = document.getElementById('telemetry-readiness-badge');
    if (telBadge) {
      telBadge.textContent = `${score} / 100`;
      telBadge.className = `status-chip ${reg.chipClass}`;
    }

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('val-bb', `${t.bodyBattery} / 100`);
    setTxt('val-hrv', `${t.hrv} ms`);
    setTxt('val-doms', `${t.doms} / 10`);

    const totalMins = Math.round(t.sleepHours * 60);
    const deepMins = Math.round(totalMins * (score >= 70 ? 0.23 : 0.14));
    const remMins = Math.round(totalMins * (score >= 65 ? 0.25 : 0.18));
    const lightMins = Math.max(0, totalMins - deepMins - remMins);
    const fmtMin = (m) => `${Math.floor(m / 60)}h ${m % 60}m`;
    setTxt('stage-deep', fmtMin(deepMins));
    setTxt('stage-rem', fmtMin(remMins));
    setTxt('stage-light', fmtMin(lightMins));

    const toggleEl = document.getElementById('auto-reg-toggle');
    const boxEl = document.getElementById('auto-reg-box');
    if (toggleEl && boxEl) {
      toggleEl.classList.toggle('done', !!t.autoRegulate);
      boxEl.textContent = t.autoRegulate ? '✓' : '';
    }

    setTxt('reg-status-title', reg.title);
    const chip = document.getElementById('reg-status-chip');
    if (chip) {
      chip.textContent = reg.label;
      chip.className = `status-chip ${reg.chipClass}`;
    }
    setTxt('reg-status-desc', `Body Battery ${t.bodyBattery} · HRV ${t.hrv} ms · 睡眠 ${t.sleepHours} hr · RHR ${t.rhr} bpm · 痠痛 ${t.doms}/10`);
  }

  function syncTelemetrySlider(key, val) {
    const n = Number(val);
    if (key === 'bb') appState.telemetry.bodyBattery = n;
    if (key === 'hrv') appState.telemetry.hrv = n;
    if (key === 'doms') appState.telemetry.doms = n;
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    persistState();
  }

  function syncTelemetryNumber(key, val) {
    const n = Number(val);
    if (Number.isNaN(n)) return;
    if (key === 'sleep') appState.telemetry.sleepHours = Math.min(12, Math.max(3, n));
    if (key === 'rhr') appState.telemetry.rhr = Math.min(95, Math.max(38, n));
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    persistState();
  }

  function toggleAutoRegulate() {
    appState.telemetry.autoRegulate = !appState.telemetry.autoRegulate;
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
  }

  function applyTelemetryPreset(preset) {
    if (preset === 'optimal') {
      Object.assign(appState.telemetry, { bodyBattery: 88, hrv: 76, sleepHours: 7.8, rhr: 52, doms: 2 });
    } else if (preset === 'fatigued') {
      Object.assign(appState.telemetry, { bodyBattery: 52, hrv: 50, sleepHours: 6.1, rhr: 61, doms: 6 });
    } else {
      Object.assign(appState.telemetry, { bodyBattery: 26, hrv: 34, sleepHours: 4.8, rhr: 68, doms: 8 });
    }
    syncControlsFromState();
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    persistState();
    showToast('已更新今日穿戴裝置生理指標');
  }

  /* ============================================================
     6. ZERO-CDN RETINA CANVAS CHART ENGINE (100% Offline Ready)
     ============================================================ */
  function drawDualLineChart(canvas, labels, seriesA, seriesB) {
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(260, rect.width || 340);
    const height = Math.max(170, rect.height || 200);
    const dpr = window.devicePixelRatio || 2;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 28, right: 14, bottom: 28, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const allVals = seriesA.data.concat(seriesB ? seriesB.data : []).filter((v) => Number.isFinite(v));
    let minV = allVals.length ? Math.min(...allVals) : 0;
    let maxV = allVals.length ? Math.max(...allVals) : 100;
    if (maxV === minV) {
      minV = Math.max(0, minV - 10);
      maxV = maxV + 10;
    } else {
      const span = maxV - minV;
      minV = Math.max(0, Math.floor(minV - span * 0.12));
      maxV = Math.ceil(maxV + span * 0.12);
    }

    // Horizontal grid lines
    ctx.strokeStyle = '#213138';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a8b0';
    ctx.font = '11px ui-monospace, SF Mono, monospace';
    ctx.textAlign = 'right';

    for (let i = 0; i <= 3; i++) {
      const ratio = i / 3;
      const y = pad.top + plotH - ratio * plotH;
      const val = Math.round(minV + ratio * (maxV - minV));
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillText(String(val), pad.left - 6, y + 4);
    }

    const xFor = (idx) => {
      if (labels.length <= 1) return pad.left + plotW / 2;
      return pad.left + (idx / (labels.length - 1)) * plotW;
    };
    const yFor = (val) => pad.top + plotH - ((val - minV) / (maxV - minV)) * plotH;

    // X-axis labels
    ctx.textAlign = 'center';
    labels.forEach((lbl, idx) => {
      if (labels.length > 7 && idx % 2 !== 0 && idx !== labels.length - 1) return;
      ctx.fillText(lbl, xFor(idx), height - 8);
    });

    function plotSeries(s, fillArea) {
      if (!s || !s.data.length) return;
      const pts = s.data.map((v, i) => [xFor(i), yFor(v)]);

      if (fillArea && pts.length > 1) {
        const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
        grad.addColorStop(0, 'rgba(99, 199, 214, 0.28)');
        grad.addColorStop(1, 'rgba(99, 199, 214, 0.01)');
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pad.top + plotH);
        pts.forEach((p) => ctx.lineTo(p[0], p[1]));
        ctx.lineTo(pts[pts.length - 1][0], pad.top + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      ctx.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      });
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      pts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0c1214';
        ctx.fill();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }

    plotSeries(seriesA, true);
    if (seriesB) plotSeries(seriesB, false);

    // Legend top-left
    ctx.textAlign = 'left';
    ctx.font = '600 11px -apple-system, Noto Sans TC, sans-serif';
    ctx.fillStyle = seriesA.color;
    ctx.fillText(`● ${seriesA.label}`, pad.left, 15);
    if (seriesB) {
      ctx.fillStyle = seriesB.color;
      ctx.fillText(`● ${seriesB.label}`, pad.left + 128, 15);
    }
  }

  function renderTelemetryChart() {
    const canvas = document.getElementById('telemetryChart');
    if (!canvas) return;
    const score = computeReadiness();
    const hrv = appState.telemetry.hrv;
    const recent = appState.history.slice(-6);

    let labels = ['D-6', 'D-5', 'D-4', 'D-3', 'D-2', '昨日', '今日'];
    let readinessData = [78, 82, 74, 69, 75, 81, score];
    let hrvData = [66, 70, 63, 58, 64, 69, hrv];

    if (recent.length >= 2) {
      labels = recent.map((h) => h.date.slice(5)).concat(['今日']);
      readinessData = recent.map((h) => h.readiness || 78).concat([score]);
      hrvData = recent.map((h) => h.hrv || 68).concat([hrv]);
    }

    drawDualLineChart(
      canvas,
      labels,
      { label: 'Readiness 準備度', data: readinessData, color: '#63c7d6' },
      { label: 'HRV (ms)', data: hrvData, color: '#87d69b' }
    );
  }

  function setHistoryChartMode(mode) {
    appState.historyChartMode = mode;
    document.querySelectorAll('[data-hchart]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hchart === mode);
    });
    renderHistoryTrendChart();
    persistState();
  }

  function renderHistoryTrendChart() {
    const canvas = document.getElementById('historyTrendChart');
    const emptyHint = document.getElementById('history-chart-hint');
    if (!canvas) return;

    if (appState.historyChartMode === 'weight') {
      const entries = appState.nutritionHistory.slice(-10);
      const labels = entries.length
        ? entries.map((e) => e.date.slice(5)).concat(['目前'])
        : ['基準', '目前'];
      const weights = entries.length
        ? entries.map((e) => e.weight).concat([appState.nutrition.weight])
        : [appState.nutrition.weight, appState.nutrition.weight];
      if (emptyHint) {
        emptyHint.textContent = entries.length
          ? `已累積 ${entries.length} 筆每日體重與營養快照`
          : '於「三餐營養」點擊「儲存今日體重與飲食紀錄」即可累積長期曲線';
      }
      drawDualLineChart(canvas, labels, { label: '體重 (kg)', data: weights, color: '#87d69b' }, null);
      return;
    }

    const sessions = appState.history.slice(-10);
    if (sessions.length === 0) {
      if (emptyHint) emptyHint.textContent = '儲存第一筆訓練後，此處將自動繪製真實訓練容量進步曲線';
      drawDualLineChart(
        canvas,
        ['尚未記錄'],
        { label: '訓練容量 (kg)', data: [0], color: '#63c7d6' },
        null
      );
      return;
    }
    if (emptyHint) emptyHint.textContent = `顯示最近 ${sessions.length} 次訓練總容量變化`;
    const labels = sessions.map((s) => s.date.slice(5));
    const vols = sessions.map((s) => s.totalVolume || 0);
    drawDualLineChart(canvas, labels, { label: '訓練總容量 (kg)', data: vols, color: '#63c7d6' }, null);
  }

  /* ============================================================
     7. BIOMECHANICAL PROCEDURAL SVG RENDERER
     ============================================================ */
  function interpolatePose(p1, p2, t) {
    const lerp = (a, b) => a + (b - a) * t;
    const lerpPt = (pt1, pt2) => [lerp(pt1[0], pt2[0]), lerp(pt1[1], pt2[1])];
    return {
      head: lerpPt(p1.head, p2.head),
      sh: lerpPt(p1.sh, p2.sh),
      el: lerpPt(p1.el, p2.el),
      wr: lerpPt(p1.wr, p2.wr),
      hip: lerpPt(p1.hip, p2.hip),
      knee: lerpPt(p1.knee, p2.knee),
      ank: lerpPt(p1.ank, p2.ank),
      eq: p1.eq,
      eqPos: [lerp(p1.eqPos[0], p2.eqPos[0]), lerp(p1.eqPos[1], p2.eqPos[1]), lerp(p1.eqPos[2], p2.eqPos[2]), lerp(p1.eqPos[3], p2.eqPos[3])],
      arrow: p1.arrow,
      muscle: [lerp(p1.muscle[0], p2.muscle[0]), lerp(p1.muscle[1], p2.muscle[1]), lerp(p1.muscle[2], p2.muscle[2]), lerp(p1.muscle[3], p2.muscle[3]), lerp(p1.muscle[4], p2.muscle[4])],
      fault: p2.fault
    };
  }

  let svgMarkerSeq = 0;
  function buildPoseSVG(pose, opts) {
    const width = (opts && opts.width) || 132;
    const height = (opts && opts.height) || 108;
    const showArrow = !opts || opts.showArrow !== false;
    const showFault = opts && opts.showFault;
    const markerId = `vec-arrow-${++svgMarkerSeq}`;

    const m = pose.muscle;
    const eq = pose.eqPos;
    let eqMarkup = '';
    if (pose.eq === 'barbell') {
      eqMarkup = `<line x1="${eq[0]}" y1="${eq[1]}" x2="${eq[2]}" y2="${eq[3]}" stroke="var(--data-3)" stroke-width="3.5" stroke-linecap="round" />
                  <circle cx="${eq[0]}" cy="${eq[1]}" r="4.5" fill="var(--data-3)" />
                  <circle cx="${eq[2]}" cy="${eq[3]}" r="4.5" fill="var(--data-3)" />`;
    } else if (pose.eq === 'db') {
      eqMarkup = `<line x1="${eq[0]}" y1="${eq[1]}" x2="${eq[2]}" y2="${eq[3]}" stroke="var(--data-3)" stroke-width="5" stroke-linecap="round" />`;
    } else if (pose.eq === 'cable') {
      eqMarkup = `<line x1="${eq[0]}" y1="${eq[1]}" x2="${eq[2]}" y2="${eq[3]}" stroke="var(--data-3)" stroke-width="2" stroke-dasharray="3 3" />
                  <circle cx="${eq[0]}" cy="${eq[1]}" r="3" fill="var(--data-3)" />`;
    } else if (pose.eq === 'wheel') {
      const cx = (eq[0] + eq[2]) / 2;
      const cy = (eq[1] + eq[3]) / 2;
      eqMarkup = `<circle cx="${cx}" cy="${cy}" r="6" fill="none" stroke="var(--data-3)" stroke-width="3" />`;
    } else {
      eqMarkup = `<line x1="${eq[0]}" y1="${eq[1]}" x2="${eq[2]}" y2="${eq[3]}" stroke="var(--outline)" stroke-width="2" stroke-linecap="round" />`;
    }

    let arrowMarkup = '';
    if (showArrow && pose.arrow) {
      const a = pose.arrow;
      arrowMarkup = `<defs><marker id="${markerId}" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="var(--primary)" /></marker></defs>
        <line x1="${a[0]}" y1="${a[1]}" x2="${a[2]}" y2="${a[3]}" stroke="var(--primary)" stroke-width="1.8" stroke-dasharray="3 2" marker-end="url(#${markerId})" />`;
    }

    let faultMarkup = '';
    if (showFault && pose.fault && pose[pose.fault.joint]) {
      const fj = pose[pose.fault.joint];
      const fx = fj[0] + pose.fault.dx;
      const fy = fj[1] + pose.fault.dy;
      faultMarkup = `<line x1="${fj[0]}" y1="${fj[1]}" x2="${fx}" y2="${fy}" stroke="var(--error)" stroke-width="3" stroke-dasharray="3 2" />
                     <circle cx="${fx}" cy="${fy}" r="4.5" fill="var(--error)" />
                     <text x="80" y="126" text-anchor="middle" fill="var(--error)" font-size="8.5" font-weight="600">${escapeHtml(pose.fault.label)}</text>`;
    }

    return `<svg viewBox="0 0 160 130" width="${width}" height="${height}" aria-hidden="true">
      <line x1="16" y1="118" x2="144" y2="118" stroke="var(--outline-variant)" stroke-width="1.5" />
      <ellipse cx="${m[0]}" cy="${m[1]}" rx="${m[2]}" ry="${m[3]}" transform="rotate(${m[4]} ${m[0]} ${m[1]})" fill="var(--cyan-tint)" stroke="var(--primary)" stroke-width="1" stroke-dasharray="2 2" />
      ${arrowMarkup}
      <g stroke="var(--on-surface)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <line x1="${pose.hip[0]}" y1="${pose.hip[1]}" x2="${pose.knee[0]}" y2="${pose.knee[1]}" />
        <line x1="${pose.knee[0]}" y1="${pose.knee[1]}" x2="${pose.ank[0]}" y2="${pose.ank[1]}" />
        <line x1="${pose.sh[0]}" y1="${pose.sh[1]}" x2="${pose.hip[0]}" y2="${pose.hip[1]}" />
        <line x1="${pose.sh[0]}" y1="${pose.sh[1]}" x2="${pose.el[0]}" y2="${pose.el[1]}" />
        <line x1="${pose.el[0]}" y1="${pose.el[1]}" x2="${pose.wr[0]}" y2="${pose.wr[1]}" />
      </g>
      <circle cx="${pose.head[0]}" cy="${pose.head[1]}" r="6.5" fill="var(--surface-container-high)" stroke="var(--on-surface)" stroke-width="2.2" />
      <circle cx="${pose.sh[0]}" cy="${pose.sh[1]}" r="2.5" fill="var(--tertiary)" />
      <circle cx="${pose.hip[0]}" cy="${pose.hip[1]}" r="2.5" fill="var(--tertiary)" />
      <circle cx="${pose.knee[0]}" cy="${pose.knee[1]}" r="2.5" fill="var(--tertiary)" />
      ${eqMarkup}
      ${faultMarkup}
    </svg>`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ============================================================
     8. WORKOUT TAB (Progressive Overload, Thumb Steppers, Memos)
     ============================================================ */
  function getActiveExerciseIds() {
    if (Array.isArray(appState.customExercises) && appState.customExercises.length > 0) {
      return appState.customExercises;
    }
    const reg = getRegulationMode(computeReadiness());
    if (reg.mode === 'recovery') {
      return DATA.GOALS.mobility.exercises;
    }
    return DATA.GOALS[appState.goal].exercises;
  }

  function calcWorkingWeight(ex) {
    const goalObj = DATA.GOALS[appState.goal];
    if (!ex.oneRMKey || ex.oneRMKey === 'bodyweight' || goalObj.pct === 0 || ex.oneRMFactor === 0) {
      return 0;
    }
    const baseRM = appState.oneRM[ex.oneRMKey] || 60;
    const rawKg = baseRM * ex.oneRMFactor * goalObj.pct;
    return Math.max(10, Math.round(rawKg / 2.5) * 2.5);
  }

  function ensureExerciseSetLogs(ex) {
    const goalObj = DATA.GOALS[appState.goal];
    const reg = getRegulationMode(computeReadiness());
    let targetSets = goalObj.sets;
    if (reg.mode === 'deload') {
      targetSets = Math.max(2, Math.round(goalObj.sets * 0.8));
    }

    const lastPerf = getExerciseLastPerformance(ex.id);
    const defaultKg = calcWorkingWeight(ex);
    const workKg = lastPerf && lastPerf.kg > 0 && appState.goal !== 'mobility' ? lastPerf.kg : defaultKg;
    const isCompoundBarbell = ex.oneRMKey && ex.oneRMKey !== 'bodyweight' && ex.oneRMFactor >= 0.5 && workKg >= 30;
    const targetRepsNum = parseInt(goalObj.reps, 10) || 8;

    if (!appState.setLogs[ex.id] || appState.setLogs[ex.id].goal !== appState.goal) {
      const ramp = isCompoundBarbell ? [
        { label: '空槓', kg: 20, reps: 10, done: false },
        { label: '50%', kg: Math.max(20, Math.round((workKg * 0.5) / 2.5) * 2.5), reps: 5, done: false },
        { label: '75%', kg: Math.max(20, Math.round((workKg * 0.75) / 2.5) * 2.5), reps: 3, done: false }
      ] : [];

      const work = [];
      for (let i = 0; i < targetSets; i++) {
        work.push({ kg: workKg, reps: targetRepsNum, rpe: 8, done: false });
      }
      appState.setLogs[ex.id] = { goal: appState.goal, ramp: ramp, work: work };
    }
    return appState.setLogs[ex.id];
  }

  function setGoal(goalKey) {
    appState.goal = goalKey;
    appState.customExercises = null;
    appState.setLogs = {};
    renderWorkoutTab();
    renderNutritionTab();
    persistState();
    showToast(`已切換目標：${DATA.GOALS[goalKey].name}`);
  }

  function toggleWarmup(wuId) {
    const idx = appState.warmupDone.indexOf(wuId);
    if (idx >= 0) appState.warmupDone.splice(idx, 1);
    else appState.warmupDone.push(wuId);
    renderWorkoutTab();
    persistState();
  }

  function renderWorkoutTab() {
    const goalObj = DATA.GOALS[appState.goal];
    document.querySelectorAll('.goal-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.goal === appState.goal);
    });
    const tagEl = document.getElementById('goal-spec-tag');
    if (tagEl) tagEl.textContent = goalObj.tag;

    const wuList = document.getElementById('warmup-list');
    if (wuList) {
      wuList.innerHTML = DATA.WARMUPS.map((wu) => {
        const isDone = appState.warmupDone.indexOf(wu.id) >= 0;
        return `<button type="button" class="check-item ${isDone ? 'done' : ''}" onclick="FitFlow.toggleWarmup('${wu.id}')">
          <span class="check-box">${isDone ? '✓' : ''}</span>
          <div>
            <div style="font-weight:600; font-size:0.875rem;">${escapeHtml(wu.name)}</div>
            <div class="data-label">${escapeHtml(wu.desc)}</div>
          </div>
        </button>`;
      }).join('');
    }
    const wuChip = document.getElementById('warmup-count-chip');
    if (wuChip) wuChip.textContent = `${appState.warmupDone.length} / ${DATA.WARMUPS.length} 完成`;

    const exIds = getActiveExerciseIds();
    const container = document.getElementById('workout-exercises-container');
    if (!container) return;

    let totalSets = 0;
    let doneSets = 0;
    let totalVol = 0;

    container.innerHTML = exIds.map((id, exIdx) => {
      const ex = findExercise(id);
      if (!ex) return '';
      const logs = ensureExerciseSetLogs(ex);
      const lastPerf = getExerciseLastPerformance(ex.id);
      const memoVal = appState.exerciseMemos[ex.id] || '';
      const curFeel = appState.todayExFeel[ex.id] || '';

      logs.work.forEach((s) => {
        totalSets++;
        if (s.done) {
          doneSets++;
          const effectiveKg = s.kg > 0 ? s.kg : appState.oneRM.bodyweight;
          totalVol += effectiveKg * s.reps;
        }
      });

      const lastBanner = lastPerf
        ? `<div class="well" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px;">
             <span class="data-label" style="color:var(--tertiary);">上次最佳 (${lastPerf.date.slice(5)})：${lastPerf.kg > 0 ? `${lastPerf.kg}kg` : '自重'} × ${lastPerf.reps} @RPE${lastPerf.rpe}${lastPerf.e1rm ? ` · e1RM ${lastPerf.e1rm}` : ''}</span>
             <button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px;" onclick="FitFlow.applyLastWeight('${ex.id}')">帶入+2.5kg</button>
           </div>`
        : '';

      const rampHtml = logs.ramp.length > 0 ? `<div class="well" style="padding:6px 10px;">
        <div class="data-label" style="margin-bottom:4px;">漸進熱身組 (Ramp-up)</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${logs.ramp.map((r, rIdx) => `<button type="button" class="btn btn-sm ${r.done ? 'btn-primary' : ''}" onclick="FitFlow.toggleRampSet('${ex.id}', ${rIdx})">
            ${r.label} ${r.kg}kg×${r.reps} ${r.done ? '✓' : ''}
          </button>`).join('')}
        </div>
      </div>` : '';

      const workRowsHtml = logs.work.map((s, sIdx) => `
        <div class="set-row ${s.done ? 'completed-row' : ''}">
          <span class="mono-num data-label" style="text-align:center;">W${sIdx + 1}</span>
          <div class="stepper-box">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'kg', -2.5)" aria-label="減 2.5kg">−</button>
            <input type="number" inputmode="decimal" class="set-input" value="${s.kg}" step="2.5" min="0" aria-label="重量 kg" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'kg', this.value)">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'kg', 2.5)" aria-label="加 2.5kg">+</button>
          </div>
          <div class="stepper-box">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'reps', -1)" aria-label="減 1 次">−</button>
            <input type="number" inputmode="numeric" class="set-input" value="${s.reps}" min="1" max="99" aria-label="次數" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'reps', this.value)">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'reps', 1)" aria-label="加 1 次">+</button>
          </div>
          <input type="number" inputmode="decimal" class="set-input-standalone" value="${s.rpe}" min="5" max="10" step="0.5" aria-label="RPE" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'rpe', this.value)">
          <button type="button" class="set-done-btn ${s.done ? 'completed' : ''}" onclick="FitFlow.toggleWorkSet('${ex.id}', ${sIdx})" aria-label="完成此組">✓</button>
        </div>
      `).join('');

      const feelChipsHtml = DATA.FEEL_TAGS.map((ft) => {
        const active = curFeel === ft.id;
        return `<button type="button" class="filter-chip ${active ? 'active' : ''}" style="min-height:30px; padding:2px 10px; font-size:0.72rem;" onclick="FitFlow.setExerciseFeel('${ex.id}', '${ft.id}')">${ft.label}</button>`;
      }).join('');

      return `<article class="ex-card">
        <div class="panel-header">
          <div>
            <div class="data-label">${escapeHtml(ex.cat)} · ${escapeHtml(ex.muscles)}</div>
            <h3 class="subhead">${exIdx + 1}. ${escapeHtml(ex.name)} <span class="data-label">(${escapeHtml(ex.en)})</span></h3>
          </div>
          <span class="status-chip cyan">${logs.work[0] && logs.work[0].kg > 0 ? `${logs.work[0].kg} kg` : '自重/活動度'}</span>
        </div>

        ${lastBanner}

        <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')" title="點擊開啟完整動態解析">
          <div class="pose-box">
            ${buildPoseSVG(ex.poseStart, { width: 112, height: 92, showArrow: true })}
            <span class="pose-caption">起始 Setup</span>
          </div>
          <span class="data-label" style="color:var(--primary);">▶ 動態圖解</span>
          <div class="pose-box">
            ${buildPoseSVG(ex.poseEnd, { width: 112, height: 92, showArrow: true })}
            <span class="pose-caption">終點 End</span>
          </div>
        </div>

        <input type="text" class="memo-input" placeholder="器材設定/個人備忘（例：椅背第3格、握距食指壓環…）" value="${escapeHtml(memoVal)}" onchange="FitFlow.saveExerciseMemo('${ex.id}', this.value)">

        ${rampHtml}

        <div class="set-header-row">
          <span style="text-align:center;">組</span>
          <span style="text-align:center;">重量 (kg)</span>
          <span style="text-align:center;">次數</span>
          <span style="text-align:center;">RPE</span>
          <span style="text-align:center;">完成</span>
        </div>
        <div class="set-list">${workRowsHtml}</div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div class="action-row">
            <button type="button" class="btn btn-sm" onclick="FitFlow.addSetRow('${ex.id}')">+ 加一組</button>
            <button type="button" class="btn btn-sm" onclick="FitFlow.removeSetRow('${ex.id}')">− 減一組</button>
          </div>
          <div class="action-row">
            <button type="button" class="btn btn-sm" onclick="FitFlow.openSwapExercisePicker(${exIdx})">替換</button>
            <button type="button" class="btn btn-sm" onclick="FitFlow.removeExerciseAt(${exIdx})">移除</button>
          </div>
        </div>

        <div>
          <div class="data-label" style="margin-bottom:4px;">今日動作體感回饋（供後續調整參考）：</div>
          <div class="filter-scroll">${feelChipsHtml}</div>
        </div>
      </article>`;
    }).join('');

    updateTodaySummaryMetrics(doneSets, totalSets, totalVol);
  }

  function updateTodaySummaryMetrics(doneSets, totalSets, totalVol) {
    const setsDoneEl = document.getElementById('today-sets-done');
    const volEl = document.getElementById('today-volume-val');
    if (setsDoneEl) setsDoneEl.textContent = `${doneSets} / ${totalSets}`;
    if (volEl) volEl.textContent = `${Math.round(totalVol).toLocaleString()} kg`;
  }

  function recalcSummaryOnly() {
    let totalSets = 0;
    let doneSets = 0;
    let totalVol = 0;
    getActiveExerciseIds().forEach((id) => {
      const l = appState.setLogs[id];
      if (!l) return;
      l.work.forEach((s) => {
        totalSets++;
        if (s.done) {
          doneSets++;
          totalVol += (s.kg > 0 ? s.kg : appState.oneRM.bodyweight) * s.reps;
        }
      });
    });
    updateTodaySummaryMetrics(doneSets, totalSets, totalVol);
  }

  function saveExerciseMemo(exId, val) {
    appState.exerciseMemos[exId] = String(val || '').trim();
    persistState();
    showToast('已儲存個人器材與動作備忘');
  }

  function setExerciseFeel(exId, feelId) {
    if (appState.todayExFeel[exId] === feelId) {
      delete appState.todayExFeel[exId];
    } else {
      appState.todayExFeel[exId] = feelId;
    }
    renderWorkoutTab();
    persistState();
  }

  function applyLastWeight(exId) {
    const last = getExerciseLastPerformance(exId);
    const log = appState.setLogs[exId];
    if (!last || !log) return;
    const nextKg = last.kg > 0 ? last.kg + 2.5 : 0;
    log.work.forEach((w) => {
      w.kg = nextKg;
      w.reps = last.reps;
    });
    renderWorkoutTab();
    persistState();
    showToast(`已依漸進超負荷帶入 ${nextKg} kg × ${last.reps}`);
  }

  function toggleRampSet(exId, rIdx) {
    const log = appState.setLogs[exId];
    if (!log || !log.ramp[rIdx]) return;
    log.ramp[rIdx].done = !log.ramp[rIdx].done;
    renderWorkoutTab();
    persistState();
    if (log.ramp[rIdx].done) startRestTimer(60);
  }

  function stepWorkSet(exId, sIdx, field, delta) {
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx]) return;
    if (field === 'kg') {
      log.work[sIdx].kg = Math.max(0, Math.round((log.work[sIdx].kg + delta) * 10) / 10);
    } else if (field === 'reps') {
      log.work[sIdx].reps = Math.max(1, Math.min(99, log.work[sIdx].reps + delta));
    }
    renderWorkoutTab();
    persistState();
  }

  function updateWorkSet(exId, sIdx, field, val) {
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx]) return;
    const n = Number(val);
    if (Number.isNaN(n)) return;
    log.work[sIdx][field] = Math.max(0, n);
    recalcSummaryOnly();
    persistState();
  }

  function addSetRow(exId) {
    const log = appState.setLogs[exId];
    if (!log || !log.work.length) return;
    const prev = log.work[log.work.length - 1];
    log.work.push({ kg: prev.kg, reps: prev.reps, rpe: prev.rpe, done: false });
    renderWorkoutTab();
    persistState();
  }

  function removeSetRow(exId) {
    const log = appState.setLogs[exId];
    if (!log || log.work.length <= 1) {
      showToast('每個動作至少保留 1 組');
      return;
    }
    log.work.pop();
    renderWorkoutTab();
    persistState();
  }

  function toggleWorkSet(exId, sIdx) {
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx]) return;
    const nowDone = !log.work[sIdx].done;
    log.work[sIdx].done = nowDone;
    renderWorkoutTab();
    persistState();
    if (nowDone) {
      const rest = DATA.GOALS[appState.goal].rest || 90;
      startRestTimer(rest);
    }
  }

  function removeExerciseAt(idx) {
    const current = getActiveExerciseIds().slice();
    if (current.length <= 1) {
      showToast('至少保留一項訓練動作');
      return;
    }
    current.splice(idx, 1);
    appState.customExercises = current;
    renderWorkoutTab();
    persistState();
  }

  function resetWorkoutPlan() {
    appState.customExercises = null;
    appState.setLogs = {};
    appState.warmupDone = [];
    appState.todayExFeel = {};
    renderWorkoutTab();
    persistState();
    showToast('已重設為預設課表');
  }

  /* ============================================================
     9. POST-WORKOUT SAVE & FEEDBACK SHEET (With e1RM Auto-Detect)
     ============================================================ */
  function openSaveWorkoutSheet() {
    const exIds = getActiveExerciseIds();
    let doneSets = 0;
    let totalVol = 0;
    pendingBreakthroughs = [];

    exIds.forEach((id) => {
      const ex = findExercise(id);
      const log = appState.setLogs[id];
      if (!ex || !log) return;
      const completed = log.work.filter((s) => s.done);
      doneSets += completed.length;
      completed.forEach((s) => {
        totalVol += (s.kg > 0 ? s.kg : appState.oneRM.bodyweight) * s.reps;
        // Check 1RM breakthrough for core lifts
        if (ex.oneRMKey && ex.oneRMKey !== 'bodyweight' && ex.oneRMFactor === 1.0 && s.kg > 0 && s.reps >= 1 && s.reps <= 12) {
          const e1rm = Math.round((s.kg * (1 + s.reps / 30)) / 2.5) * 2.5;
          const curRM = appState.oneRM[ex.oneRMKey] || 0;
          if (e1rm > curRM) {
            const existing = pendingBreakthroughs.find((b) => b.key === ex.oneRMKey);
            if (!existing || e1rm > existing.newRM) {
              if (existing) existing.newRM = e1rm;
              else pendingBreakthroughs.push({ key: ex.oneRMKey, exName: ex.name, oldRM: curRM, newRM: e1rm });
            }
          }
        }
      });
    });

    if (doneSets === 0) {
      showToast('請先勾選至少一組已完成的工作組 (✓)');
      return;
    }

    sessionRating = 5;
    selectedJointTags = ['無不適'];
    const noteInput = document.getElementById('post-workout-note');
    if (noteInput) noteInput.value = '';
    const syncFbCheck = document.getElementById('post-sync-feedback');
    if (syncFbCheck) syncFbCheck.checked = false;

    const sumEl = document.getElementById('post-workout-summary-line');
    if (sumEl) {
      sumEl.textContent = `今日完成 ${doneSets} 組 · 總容量 ${Math.round(totalVol).toLocaleString()} kg · Readiness ${computeReadiness()} 分`;
    }

    const prBox = document.getElementById('post-pr-box');
    if (prBox) {
      if (pendingBreakthroughs.length > 0) {
        prBox.style.display = 'grid';
        prBox.innerHTML = `<div style="font-weight:700; color:var(--tertiary);">偵測到 1RM 突破潛力 (Epley 公式估算)！</div>` +
          pendingBreakthroughs.map((b) => `<label style="display:flex; align-items:center; gap:8px; font-size:0.875rem;">
            <input type="checkbox" class="pr-upgrade-check" data-rmkey="${b.key}" data-newrm="${b.newRM}" checked>
            <span>將「${escapeHtml(b.exName)}」1RM 由 ${b.oldRM}kg 更新為 <strong>${b.newRM}kg</strong></span>
          </label>`).join('');
      } else {
        prBox.style.display = 'none';
        prBox.innerHTML = '';
      }
    }

    renderPostWorkoutControls();
    const modal = document.getElementById('save-workout-modal');
    if (modal) modal.classList.add('open');
  }

  function renderPostWorkoutControls() {
    const ratingWrap = document.getElementById('post-rating-row');
    if (ratingWrap) {
      const labels = ['1 過勞', '2 偏累', '3 適中', '4 充實', '5 巔峰'];
      ratingWrap.innerHTML = labels.map((lbl, idx) => {
        const val = idx + 1;
        return `<button type="button" class="filter-chip ${sessionRating === val ? 'active' : ''}" onclick="FitFlow.setSessionRating(${val})">${lbl}</button>`;
      }).join('');
    }

    const jointWrap = document.getElementById('post-joint-tags');
    if (jointWrap) {
      jointWrap.innerHTML = DATA.JOINT_TAGS.map((tag) => {
        const active = selectedJointTags.indexOf(tag) >= 0;
        return `<button type="button" class="filter-chip ${active ? 'active' : ''}" onclick="FitFlow.toggleJointTag('${tag}')">${tag}</button>`;
      }).join('');
    }
  }

  function setSessionRating(val) {
    sessionRating = val;
    renderPostWorkoutControls();
  }

  function toggleJointTag(tag) {
    if (tag === '無不適') {
      selectedJointTags = ['無不適'];
    } else {
      selectedJointTags = selectedJointTags.filter((t) => t !== '無不適');
      const idx = selectedJointTags.indexOf(tag);
      if (idx >= 0) selectedJointTags.splice(idx, 1);
      else selectedJointTags.push(tag);
      if (selectedJointTags.length === 0) selectedJointTags = ['無不適'];
    }
    renderPostWorkoutControls();
  }

  function closeSaveWorkoutSheet() {
    const modal = document.getElementById('save-workout-modal');
    if (modal) modal.classList.remove('open');
  }

  function confirmSaveWorkout() {
    const exIds = getActiveExerciseIds();
    let doneSets = 0;
    let totalVol = 0;
    const parts = [];
    const detailedExercises = [];

    exIds.forEach((id) => {
      const ex = findExercise(id);
      const log = appState.setLogs[id];
      if (!ex || !log) return;
      const completed = log.work.filter((s) => s.done).map((s) => ({ kg: s.kg, reps: s.reps, rpe: s.rpe }));
      if (completed.length > 0) {
        doneSets += completed.length;
        completed.forEach((s) => {
          totalVol += (s.kg > 0 ? s.kg : appState.oneRM.bodyweight) * s.reps;
        });
        const topKg = Math.max(...completed.map((c) => c.kg));
        const feelId = appState.todayExFeel[id] || null;
        const feelObj = DATA.FEEL_TAGS.find((f) => f.id === feelId);
        parts.push(`${ex.name}(${completed.length}組${topKg > 0 ? `/${topKg}kg` : ''}${feelObj ? `·${feelObj.label}` : ''})`);
        detailedExercises.push({
          id: ex.id,
          name: ex.name,
          feel: feelId,
          sets: completed
        });
      }
    });

    // Apply checked 1RM breakthroughs
    document.querySelectorAll('.pr-upgrade-check:checked').forEach((chk) => {
      const k = chk.dataset.rmkey;
      const v = Number(chk.dataset.newrm);
      if (k && v > 0) appState.oneRM[k] = v;
    });

    const noteVal = (document.getElementById('post-workout-note')?.value || '').trim();
    const syncFb = document.getElementById('post-sync-feedback')?.checked;
    const dateStr = getTodayStr();

    const record = {
      id: Date.now(),
      date: dateStr,
      goalKey: appState.goal,
      goalName: DATA.GOALS[appState.goal].name,
      readiness: computeReadiness(),
      hrv: appState.telemetry.hrv,
      doneSets: doneSets,
      totalVolume: Math.round(totalVol),
      rating: sessionRating,
      joints: selectedJointTags.slice(),
      note: noteVal,
      summary: parts.join('、'),
      exercises: detailedExercises
    };
    appState.history.push(record);

    // Auto-create feedback entry if user requested or reported joint discomfort
    const hasPain = selectedJointTags.some((t) => t !== '無不適');
    if (syncFb || hasPain) {
      const autoText = [
        hasPain ? `關節不適標記：${selectedJointTags.join('、')}` : '',
        noteVal ? `訓練筆記：${noteVal}` : '',
        `對應課表：${record.goalName} (${record.summary})`
      ].filter(Boolean).join(' ｜ ');

      appState.feedbackLogs.push({
        id: Date.now() + 1,
        date: dateStr,
        cat: hasPain ? 'body_pain' : 'program_logic',
        priority: hasPain ? '高' : '中',
        exName: detailedExercises.map((d) => d.name).join('、'),
        content: autoText,
        status: 'open'
      });
    }

    closeSaveWorkoutSheet();
    syncControlsFromState();
    renderAll();
    persistState();
    showToast(`已儲存今日訓練與體感回饋（共 ${doneSets} 組）`);
  }

  /* ============================================================
     10. WALL-CLOCK REST TIMER (Accurate across iOS Lock Screen)
     ============================================================ */
  function playChime() {
    try {
      if (navigator.vibrate) navigator.vibrate([180, 100, 220]);
    } catch (e) {}
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.22);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.55);
    } catch (e) {}
  }

  function getRemainingRestSeconds() {
    if (!restRunning) return Math.max(0, restRemainingWhenPaused);
    return Math.max(0, Math.ceil((restEndTime - Date.now()) / 1000));
  }

  function renderRestDisplay() {
    const secsLeft = getRemainingRestSeconds();
    const mins = String(Math.floor(secsLeft / 60)).padStart(2, '0');
    const secs = String(secsLeft % 60).padStart(2, '0');
    const formatted = `${mins}:${secs}`;
    const el = document.getElementById('rest-timer-display');
    if (el) el.textContent = formatted;
    const diTimer = document.getElementById('di-timer-text');
    if (diTimer) diTimer.textContent = restRunning ? `⏱ ${formatted}` : 'FitFlow';
  }

  function tickRestTimer() {
    if (!restRunning) return;
    const left = getRemainingRestSeconds();
    renderRestDisplay();
    if (left <= 0) {
      playChime();
      showToast('組間休息結束，準備開始下一組！');
      stopRestTimer();
    }
  }

  function startRestTimer(seconds) {
    restRemainingWhenPaused = seconds;
    restEndTime = Date.now() + seconds * 1000;
    restRunning = true;
    const dock = document.getElementById('rest-dock');
    const pauseBtn = document.getElementById('rest-pause-btn');
    if (dock) dock.classList.add('visible');
    if (pauseBtn) pauseBtn.textContent = '暫停';
    renderRestDisplay();
    clearInterval(restInterval);
    restInterval = setInterval(tickRestTimer, 400);
  }

  function adjustRestTimer(delta) {
    if (restRunning) {
      restEndTime = Math.max(Date.now() + 3000, restEndTime + delta * 1000);
    } else {
      restRemainingWhenPaused = Math.max(5, restRemainingWhenPaused + delta);
    }
    renderRestDisplay();
  }

  function toggleRestPause() {
    if (restRunning) {
      restRemainingWhenPaused = getRemainingRestSeconds();
      restRunning = false;
    } else {
      restEndTime = Date.now() + restRemainingWhenPaused * 1000;
      restRunning = true;
    }
    const pauseBtn = document.getElementById('rest-pause-btn');
    if (pauseBtn) pauseBtn.textContent = restRunning ? '暫停' : '繼續';
    renderRestDisplay();
  }

  function stopRestTimer() {
    clearInterval(restInterval);
    restRunning = false;
    const dock = document.getElementById('rest-dock');
    if (dock) dock.classList.remove('visible');
    const diTimer = document.getElementById('di-timer-text');
    if (diTimer) diTimer.textContent = 'FitFlow';
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && restRunning) {
      tickRestTimer();
    }
  });

  /* ============================================================
     11. EXERCISE LIBRARY, CUSTOM EXERCISE CREATOR & PICKER
     ============================================================ */
  function setLibCategory(cat) {
    libCategory = cat;
    renderLibrary();
  }

  function toggleLibMemoFilter() {
    libFilterMemoOnly = !libFilterMemoOnly;
    renderLibrary();
  }

  function renderLibrary() {
    const allEx = getAllExercises();
    const chipsWrap = document.getElementById('lib-category-chips');
    if (chipsWrap) {
      chipsWrap.innerHTML = DATA.CATEGORIES.map((c) => `<button type="button" class="filter-chip ${libCategory === c ? 'active' : ''}" onclick="FitFlow.setLibCategory('${c}')">${c}</button>`).join('');
    }

    const memoBtn = document.getElementById('lib-memo-filter-btn');
    if (memoBtn) memoBtn.classList.toggle('btn-primary', libFilterMemoOnly);

    const qInput = document.getElementById('lib-search-input');
    const query = qInput ? qInput.value.trim().toLowerCase() : '';

    const filtered = allEx.filter((ex) => {
      const matchCat = libCategory === '全部' || ex.cat === libCategory;
      const matchQ = !query || ex.name.toLowerCase().includes(query) || ex.en.toLowerCase().includes(query) || ex.muscles.toLowerCase().includes(query) || ex.cat.toLowerCase().includes(query);
      const matchMemo = !libFilterMemoOnly || Boolean(appState.exerciseMemos[ex.id]);
      return matchCat && matchQ && matchMemo;
    });

    const countLbl = document.getElementById('library-count-label');
    if (countLbl) {
      countLbl.textContent = `顯示 ${filtered.length} / 共 ${allEx.length} 項動作（含自訂 ${appState.userExercises.length} 項）`;
    }

    const grid = document.getElementById('library-grid');
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="panel">
        <p style="margin:0;">找不到符合條件的動作。您可以直接點擊上方「+ 新增自訂動作」擴充專屬圖庫！</p>
      </div>`;
      return;
    }

    grid.innerHTML = filtered.map((ex) => {
      const memo = appState.exerciseMemos[ex.id];
      const last = getExerciseLastPerformance(ex.id);
      return `<article class="ex-card">
        <div class="panel-header">
          <div>
            <span class="status-chip ${ex.isCustom ? 'amber' : 'cyan'}">${escapeHtml(ex.cat)}${ex.isCustom ? ' · 自訂' : ''}</span>
            <h3 class="subhead" style="margin-top:4px;">${escapeHtml(ex.name)} <span class="data-label">(${escapeHtml(ex.en)})</span></h3>
          </div>
          <span class="data-label">${escapeHtml(ex.tempo)}</span>
        </div>
        <div class="data-label">目標肌群：${escapeHtml(ex.muscles)}</div>
        ${last ? `<div class="data-label" style="color:var(--tertiary);">最近紀錄 (${last.date})：${last.kg > 0 ? `${last.kg}kg` : '自重'} × ${last.reps}</div>` : ''}
        ${memo ? `<div class="well" style="font-size:0.8125rem; color:var(--warning);">備忘：${escapeHtml(memo)}</div>` : ''}
        <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')">
          <div class="pose-box">
            ${buildPoseSVG(ex.poseStart, { width: 108, height: 88 })}
            <span class="pose-caption">起始 Setup</span>
          </div>
          <span class="data-label" style="color:var(--primary);">▶ 動態示範</span>
          <div class="pose-box">
            ${buildPoseSVG(ex.poseEnd, { width: 108, height: 88 })}
            <span class="pose-caption">終點 End</span>
          </div>
        </div>
        <div class="action-row">
          <button type="button" class="btn btn-sm btn-primary" onclick="FitFlow.openExerciseModal('${ex.id}')">動作解析 / 備忘</button>
          <button type="button" class="btn btn-sm" onclick="FitFlow.addExerciseToWorkout('${ex.id}')">+ 加入今日課表</button>
          ${ex.isCustom ? `<button type="button" class="btn btn-sm btn-danger" onclick="FitFlow.deleteCustomExercise('${ex.id}')">刪除</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  function openCustomExerciseModal() {
    const modal = document.getElementById('custom-ex-modal');
    if (modal) modal.classList.add('open');
  }

  function closeCustomExerciseModal() {
    const modal = document.getElementById('custom-ex-modal');
    if (modal) modal.classList.remove('open');
  }

  function saveCustomExercise() {
    const name = (document.getElementById('cx-name')?.value || '').trim();
    const en = (document.getElementById('cx-en')?.value || '').trim() || 'Custom Exercise';
    const cat = document.getElementById('cx-cat')?.value || '下肢腿臀';
    const muscles = (document.getElementById('cx-muscles')?.value || '').trim() || cat;
    const rmKey = document.getElementById('cx-rmkey')?.value || 'bodyweight';
    const factor = Number(document.getElementById('cx-factor')?.value) || 0.5;
    const cues = (document.getElementById('cx-cues')?.value || '').trim() || '保持核心穩定與全幅度控制。';

    if (!name) {
      showToast('請輸入自訂動作中文名稱');
      return;
    }

    const newEx = {
      id: `custom_${Date.now()}`,
      name: name,
      en: en,
      cat: cat,
      muscles: muscles,
      oneRMKey: rmKey,
      oneRMFactor: rmKey === 'bodyweight' ? 1.0 : factor,
      tempo: '3-1-1-0',
      breathing: '離心吸氣維持張力，向心發力吐氣',
      setup: '調整合適器材高度與站姿，確保關節對齊力線並收緊核心。',
      execution: '全程維持目標肌群張力完成向心與離心控制，不借力甩動。',
      errors: '聳肩、腰椎過度代償或動作幅度縮水。',
      cues: cues
    };

    appState.userExercises.push(newEx);
    closeCustomExerciseModal();
    document.getElementById('cx-name').value = '';
    document.getElementById('cx-en').value = '';
    document.getElementById('cx-muscles').value = '';
    document.getElementById('cx-cues').value = '';
    renderLibrary();
    persistState();
    showToast(`已新增自訂動作「${name}」至動作圖庫！`);
  }

  function deleteCustomExercise(exId) {
    appState.userExercises = appState.userExercises.filter((u) => u.id !== exId);
    if (Array.isArray(appState.customExercises)) {
      appState.customExercises = appState.customExercises.filter((id) => id !== exId);
    }
    renderLibrary();
    renderWorkoutTab();
    persistState();
    showToast('已刪除自訂動作');
  }

  function addExerciseToWorkout(exId) {
    const current = getActiveExerciseIds().slice();
    if (current.indexOf(exId) >= 0) {
      showToast('今日課表已包含此動作');
      return;
    }
    current.push(exId);
    appState.customExercises = current;
    renderWorkoutTab();
    persistState();
    const ex = findExercise(exId);
    showToast(`已將「${ex ? ex.name : exId}」加入今日課表`);
  }

  function openAddExercisePicker() {
    pickerTargetIndex = null;
    const titleEl = document.getElementById('picker-title');
    if (titleEl) titleEl.textContent = '新增動作至今日課表';
    const modal = document.getElementById('picker-modal');
    if (modal) modal.classList.add('open');
    renderPickerList();
  }

  function openSwapExercisePicker(idx) {
    pickerTargetIndex = idx;
    const titleEl = document.getElementById('picker-title');
    if (titleEl) titleEl.textContent = '選擇替換動作';
    const modal = document.getElementById('picker-modal');
    if (modal) modal.classList.add('open');
    renderPickerList();
  }

  function closePickerModal() {
    const modal = document.getElementById('picker-modal');
    if (modal) modal.classList.remove('open');
  }

  function renderPickerList() {
    const q = (document.getElementById('picker-search')?.value || '').trim().toLowerCase();
    const listEl = document.getElementById('picker-list');
    if (!listEl) return;

    const matches = getAllExercises().filter((ex) => {
      return !q || ex.name.toLowerCase().includes(q) || ex.cat.toLowerCase().includes(q) || ex.muscles.toLowerCase().includes(q);
    });

    listEl.innerHTML = matches.map((ex) => `<button type="button" class="check-item" onclick="FitFlow.confirmPickerChoice('${ex.id}')">
      <div style="flex:1;">
        <div style="font-weight:600; font-size:0.875rem;">${escapeHtml(ex.name)} <span class="data-label">(${escapeHtml(ex.cat)})</span></div>
        <div class="data-label">${escapeHtml(ex.muscles)}</div>
      </div>
      <span class="data-label" style="color:var(--primary);">${pickerTargetIndex === null ? '加入' : '替換'}</span>
    </button>`).join('');
  }

  function confirmPickerChoice(exId) {
    const current = getActiveExerciseIds().slice();
    if (pickerTargetIndex === null) {
      if (current.indexOf(exId) < 0) current.push(exId);
    } else {
      current[pickerTargetIndex] = exId;
    }
    appState.customExercises = current;
    closePickerModal();
    renderWorkoutTab();
    persistState();
    showToast('今日課表動作已更新');
  }

  /* ============================================================
     12. INTERACTIVE EXERCISE DETAIL & ANIMATION MODAL
     ============================================================ */
  function openExerciseModal(exId) {
    const ex = findExercise(exId);
    if (!ex) return;
    modalExId = exId;
    modalPlaying = true;
    modalShowFault = false;
    modalSpeed = 1.0;
    modalAnimPhase = 0;

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('modal-ex-cat', `${ex.cat} · ${ex.en}`);
    setTxt('modal-ex-title', ex.name);
    setTxt('modal-muscles-label', `主導肌群：${ex.muscles}`);
    setTxt('modal-tempo', ex.tempo);
    setTxt('modal-breathing', ex.breathing);
    setTxt('modal-setup', `【起始姿勢】${ex.setup}`);
    setTxt('modal-execution', `【發力軌跡】${ex.execution}`);
    setTxt('modal-errors', ex.errors);
    setTxt('modal-cues', ex.cues);

    const memoEl = document.getElementById('modal-ex-memo');
    if (memoEl) memoEl.value = appState.exerciseMemos[ex.id] || '';

    const playBtn = document.getElementById('modal-play-btn');
    const faultBtn = document.getElementById('modal-fault-btn');
    const speedBtn = document.getElementById('modal-speed-btn');
    if (playBtn) playBtn.textContent = '暫停動畫';
    if (faultBtn) faultBtn.classList.remove('btn-primary');
    if (speedBtn) speedBtn.textContent = '速度：1.0x';

    const footer = document.getElementById('modal-footer-actions');
    if (footer) {
      footer.innerHTML = `
        <button type="button" class="btn btn-primary" onclick="FitFlow.addExerciseToWorkout('${ex.id}'); FitFlow.closeExerciseModal();">+ 加入今日課表</button>
        <button type="button" class="btn btn-amber" onclick="FitFlow.closeExerciseModal(); FitFlow.openFeedbackQuickModal('${escapeHtml(ex.name)}');">回報此動作調整建議</button>
      `;
    }

    const modal = document.getElementById('exercise-modal');
    if (modal) modal.classList.add('open');
    startModalAnimation();
  }

  function saveModalMemo() {
    if (!modalExId) return;
    const val = document.getElementById('modal-ex-memo')?.value || '';
    appState.exerciseMemos[modalExId] = val.trim();
    renderWorkoutTab();
    renderLibrary();
    persistState();
    showToast('已更新此動作的個人設定備忘');
  }

  function closeExerciseModal() {
    cancelAnimationFrame(modalRAF);
    modalRAF = null;
    const modal = document.getElementById('exercise-modal');
    if (modal) modal.classList.remove('open');
  }

  function toggleModalPlay() {
    modalPlaying = !modalPlaying;
    const playBtn = document.getElementById('modal-play-btn');
    if (playBtn) playBtn.textContent = modalPlaying ? '暫停動畫' : '播放動畫';
    if (modalPlaying) startModalAnimation();
  }

  function toggleModalFault() {
    modalShowFault = !modalShowFault;
    const faultBtn = document.getElementById('modal-fault-btn');
    if (faultBtn) faultBtn.classList.toggle('btn-primary', modalShowFault);
    renderModalFrame();
  }

  function toggleModalSpeed() {
    modalSpeed = modalSpeed === 1.0 ? 0.5 : 1.0;
    const speedBtn = document.getElementById('modal-speed-btn');
    if (speedBtn) speedBtn.textContent = `速度：${modalSpeed.toFixed(1)}x`;
  }

  function renderModalFrame() {
    const ex = findExercise(modalExId);
    const stage = document.getElementById('modal-svg-stage');
    const phaseEl = document.getElementById('modal-anim-phase');
    if (!ex || !stage) return;

    const cycle = (Math.sin(modalAnimPhase - Math.PI / 2) + 1) / 2;
    const pose = interpolatePose(ex.poseStart, ex.poseEnd, cycle);
    stage.innerHTML = buildPoseSVG(pose, { width: 215, height: 180, showArrow: true, showFault: modalShowFault });

    if (phaseEl) {
      if (cycle < 0.15) phaseEl.textContent = '起始姿勢 Setup';
      else if (cycle > 0.85) phaseEl.textContent = '頂峰收縮 / 底部停頓';
      else if (Math.cos(modalAnimPhase - Math.PI / 2) >= 0) phaseEl.textContent = '離心控制 Eccentric';
      else phaseEl.textContent = '向心發力 Concentric';
    }
  }

  function startModalAnimation() {
    cancelAnimationFrame(modalRAF);
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      modalAnimPhase = Math.PI;
      renderModalFrame();
      return;
    }
    let lastTime = performance.now();
    function step(now) {
      if (!modalPlaying) return;
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      modalAnimPhase += dt * 1.8 * modalSpeed;
      renderModalFrame();
      modalRAF = requestAnimationFrame(step);
    }
    modalRAF = requestAnimationFrame(step);
  }

  /* ============================================================
     13. 1RM, PERIODIZATION & HISTORY LOGS
     ============================================================ */
  function updateOneRM() {
    const getN = (id, def) => {
      const el = document.getElementById(id);
      return el ? Math.max(15, Number(el.value) || def) : def;
    };
    appState.oneRM.squat = getN('rm-squat', 120);
    appState.oneRM.bench = getN('rm-bench', 90);
    appState.oneRM.deadlift = getN('rm-deadlift', 145);
    appState.oneRM.ohp = getN('rm-ohp', 60);
    appState.setLogs = {};

    renderPeriodizationAndHistory();
    renderWorkoutTab();
    persistState();
  }

  function updatePeriodization() {
    const tot = Number(document.getElementById('input-total-weeks')?.value) || 12;
    const cur = Math.min(tot, Math.max(1, Number(document.getElementById('input-current-week')?.value) || 1));
    appState.periodization = { totalWeeks: tot, currentWeek: cur };
    renderPeriodizationAndHistory();
    persistState();
  }

  function deleteHistoryItem(itemId) {
    appState.history = appState.history.filter((h) => h.id !== itemId);
    renderPeriodizationAndHistory();
    renderWorkoutTab();
    persistState();
    showToast('已刪除此筆訓練紀錄');
  }

  function renderPeriodizationAndHistory() {
    const p = appState.periodization;
    const pct = Math.round((p.currentWeek / p.totalWeeks) * 100);
    const nextBlock = Math.ceil(p.currentWeek / 4) * 4;
    const targetWeek = Math.min(p.totalWeeks, nextBlock);
    const daysToTest = Math.max(1, (targetWeek - p.currentWeek) * 7 + 7);
    const phaseName = p.currentWeek <= Math.floor(p.totalWeeks * 0.45)
      ? '肌肥大累積期'
      : p.currentWeek <= Math.floor(p.totalWeeks * 0.8)
        ? '力量轉換期'
        : '巔峰與 1RM 檢驗週';

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('header-cycle-info', `W${p.currentWeek}/${p.totalWeeks} · 檢驗倒數 ${daysToTest} 天 · 累積 ${appState.history.length} 練`);
    setTxt('cycle-phase-badge', phaseName);
    setTxt('cycle-week-display', `W${p.currentWeek} / ${p.totalWeeks}`);
    setTxt('cycle-countdown-display', `${daysToTest} 天`);
    setTxt('cycle-pct-display', `${pct}%`);

    const bar = document.getElementById('cycle-progress-bar');
    if (bar) bar.style.width = `${pct}%`;

    const sbd = appState.oneRM.squat + appState.oneRM.bench + appState.oneRM.deadlift;
    setTxt('rm-ratio-summary', `三大項總和 (SBD)：${sbd} kg · 課表依目標百分比自動四捨五入至 2.5 kg`);

    renderHistoryTrendChart();

    const histList = document.getElementById('history-list');
    if (!histList) return;
    if (!appState.history || appState.history.length === 0) {
      histList.innerHTML = `<div class="well">
        <div style="font-weight:600; margin-bottom:4px;">尚無已儲存的訓練紀錄</div>
        <p class="data-label" style="margin:0;">於「今日課表」勾選完成的工作組並點擊「完成訓練並記錄體感」，所有紀錄將永久保存在本機並支援匯出備份。</p>
      </div>`;
      return;
    }

    histList.innerHTML = appState.history.slice().reverse().map((item) => {
      const painAlert = Array.isArray(item.joints) && item.joints.some((j) => j !== '無不適')
        ? `<span class="status-chip error">注意：${escapeHtml(item.joints.join('、'))}</span>`
        : '';
      return `<div class="well" style="display:grid; gap:6px;">
        <div class="panel-header">
          <span style="font-weight:700;">${escapeHtml(item.date)} · ${escapeHtml(item.goalName)}</span>
          <div class="action-row">
            <span class="status-chip sage">體感 ${item.rating || 5}/5</span>
            <span class="status-chip cyan">R:${item.readiness}</span>
          </div>
        </div>
        <div class="data-label">完成 ${item.doneSets} 組 · 累積容量 ${(item.totalVolume || 0).toLocaleString()} kg</div>
        <div style="font-size:0.84rem; color:var(--on-surface);">${escapeHtml(item.summary)}</div>
        ${painAlert}
        ${item.note ? `<div style="font-size:0.8125rem; color:var(--warning);">心得：${escapeHtml(item.note)}</div>` : ''}
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px; color:var(--on-surface-variant);" onclick="FitFlow.deleteHistoryItem(${item.id})">刪除此筆</button>
        </div>
      </div>`;
    }).join('');
  }

  /* ============================================================
     14. NUTRITION, QUICK TAIWAN FOODS, HYDRATION & DAILY LOG
     ============================================================ */
  function calcBMR() {
    const n = appState.nutrition;
    if (n.sex === 'female') {
      return Math.round(661 + 9.6 * n.weight + 1.72 * n.height - 4.7 * n.age);
    }
    return Math.round(67 + 13.73 * n.weight + 5 * n.height - 6.9 * n.age);
  }

  function calcNutritionTargets() {
    const bmr = calcBMR();
    const tdee = Math.round(bmr / 0.7);
    const goalObj = DATA.GOALS[appState.goal];
    const targetKcal = goalObj.kcalDelta === 'BMR' ? bmr : tdee + (Number(goalObj.kcalDelta) || 0);
    const targetProtein = Math.round(appState.nutrition.weight * goalObj.proteinPerKg);
    const targetWater = Math.round(appState.nutrition.weight * 35);
    return { bmr, tdee, targetKcal, targetProtein, targetWater };
  }

  function updateNutrition() {
    const getVal = (id, def) => document.getElementById(id)?.value ?? def;
    appState.nutrition.sex = getVal('nutri-sex', 'male');
    appState.nutrition.age = Math.min(85, Math.max(15, Number(getVal('nutri-age', 29)) || 29));
    appState.nutrition.height = Math.min(220, Math.max(135, Number(getVal('nutri-height', 175)) || 175));
    appState.nutrition.weight = Math.min(180, Math.max(35, Number(getVal('nutri-weight', 72)) || 72));
    appState.oneRM.bodyweight = appState.nutrition.weight;
    renderNutritionTab();
    persistState();
  }

  function setDietMode(mode) {
    appState.nutrition.dietMode = mode;
    renderNutritionTab();
    persistState();
  }

  function addQuickFood(idx) {
    const item = DATA.QUICK_FOOD_ITEMS[idx];
    if (!item) return;
    const bucket = appState.nutrition.meals[item.meal] || { kcal: 0, protein: 0 };
    bucket.kcal = (bucket.kcal || 0) + item.kcal;
    bucket.protein = (bucket.protein || 0) + item.p;
    appState.nutrition.meals[item.meal] = bucket;
    renderNutritionTab();
    persistState();
    showToast(`${item.label} (${item.kcal}kcal / ${item.p}g 蛋白質)`);
  }

  function addWater(ml) {
    appState.nutrition.waterMl = Math.max(0, (appState.nutrition.waterMl || 0) + ml);
    renderNutritionTab();
    persistState();
  }

  function saveDailyNutritionSnapshot() {
    const today = getTodayStr();
    const m = appState.nutrition.meals;
    const sumKcal = (m.breakfast.kcal || 0) + (m.lunch.kcal || 0) + (m.dinner.kcal || 0) + (m.peri.kcal || 0);
    const sumPro = (m.breakfast.protein || 0) + (m.lunch.protein || 0) + (m.dinner.protein || 0) + (m.peri.protein || 0);

    const existingIdx = appState.nutritionHistory.findIndex((x) => x.date === today);
    const entry = {
      date: today,
      weight: appState.nutrition.weight,
      kcal: sumKcal,
      protein: sumPro,
      waterMl: appState.nutrition.waterMl || 0
    };
    if (existingIdx >= 0) appState.nutritionHistory[existingIdx] = entry;
    else appState.nutritionHistory.push(entry);

    renderNutritionTab();
    renderPeriodizationAndHistory();
    persistState();
    showToast(`已保存 ${today} 體重 (${entry.weight}kg) 與營養紀錄`);
  }

  function renderNutritionTab() {
    const targets = calcNutritionTargets();
    const goalObj = DATA.GOALS[appState.goal];
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('nutri-goal-badge', `${goalObj.name}目標`);
    setTxt('bmr-val', `${targets.bmr} kcal`);
    setTxt('tdee-val', `${targets.tdee} kcal`);
    setTxt('target-kcal-val', `${targets.targetKcal} kcal`);

    document.querySelectorAll('[data-diet]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.diet === appState.nutrition.dietMode);
    });

    const diet = DATA.DIET_MODES[appState.nutrition.dietMode] || DATA.DIET_MODES.fatloss;
    const planWrap = document.getElementById('diet-plan-cards');
    if (planWrap) {
      planWrap.innerHTML = diet.meals.map((m) => `<div class="well" style="display:grid; gap:4px;">
        <div class="panel-header">
          <span style="font-weight:600; font-size:0.9375rem;">${escapeHtml(m.title)}</span>
          <span class="status-chip sage">${m.kcal} kcal</span>
        </div>
        <div style="font-size:0.875rem;">${escapeHtml(m.foods)}</div>
        <div class="data-label">蛋白質 ${m.p}g · 碳水 ${m.c}g · 脂肪 ${m.f}g</div>
      </div>`).join('');
    }
    setTxt('peri-workout-timing', diet.timing);

    const quickFoodWrap = document.getElementById('quick-food-chips');
    if (quickFoodWrap) {
      quickFoodWrap.innerHTML = DATA.QUICK_FOOD_ITEMS.map((qf, idx) =>
        `<button type="button" class="filter-chip" onclick="FitFlow.addQuickFood(${idx})">${escapeHtml(qf.label)}</button>`
      ).join('');
    }

    const meals = appState.nutrition.meals;
    const mealDefs = [
      { key: 'breakfast', label: '早餐實攝' },
      { key: 'lunch', label: '午餐實攝' },
      { key: 'dinner', label: '晚餐實攝' },
      { key: 'peri', label: '訓練前後加餐' }
    ];

    const loggerWrap = document.getElementById('meal-logger-inputs');
    if (loggerWrap) {
      loggerWrap.innerHTML = mealDefs.map((md) => {
        const cur = meals[md.key] || { kcal: 0, protein: 0 };
        return `<div class="form-row">
          <div class="field-group">
            <label class="field-label" for="meal-kcal-${md.key}">${md.label} 熱量 (kcal)</label>
            <input type="number" inputmode="numeric" id="meal-kcal-${md.key}" class="input-ctrl" min="0" max="4000" value="${cur.kcal}" oninput="FitFlow.updateMealIntake('${md.key}', 'kcal', this.value)">
          </div>
          <div class="field-group">
            <label class="field-label" for="meal-pro-${md.key}">${md.label} 蛋白質 (g)</label>
            <input type="number" inputmode="numeric" id="meal-pro-${md.key}" class="input-ctrl" min="0" max="400" value="${cur.protein}" oninput="FitFlow.updateMealIntake('${md.key}', 'protein', this.value)">
          </div>
        </div>`;
      }).join('');
    }

    updateNutritionProgressBars();
  }

  function updateMealIntake(mealKey, field, val) {
    if (!appState.nutrition.meals[mealKey]) {
      appState.nutrition.meals[mealKey] = { kcal: 0, protein: 0 };
    }
    appState.nutrition.meals[mealKey][field] = Math.max(0, Number(val) || 0);
    updateNutritionProgressBars();
    persistState();
  }

  function updateNutritionProgressBars() {
    const targets = calcNutritionTargets();
    const m = appState.nutrition.meals;
    const sumKcal = (m.breakfast.kcal || 0) + (m.lunch.kcal || 0) + (m.dinner.kcal || 0) + (m.peri.kcal || 0);
    const sumPro = (m.breakfast.protein || 0) + (m.lunch.protein || 0) + (m.dinner.protein || 0) + (m.peri.protein || 0);
    const water = appState.nutrition.waterMl || 0;

    const kcalPct = Math.min(100, Math.round((sumKcal / Math.max(1, targets.targetKcal)) * 100));
    const proPct = Math.min(100, Math.round((sumPro / Math.max(1, targets.targetProtein)) * 100));
    const waterPct = Math.min(100, Math.round((water / Math.max(1, targets.targetWater)) * 100));

    const kt = document.getElementById('kcal-progress-text');
    const kb = document.getElementById('kcal-progress-bar');
    const pt = document.getElementById('protein-progress-text');
    const pb = document.getElementById('protein-progress-bar');
    const wt = document.getElementById('water-progress-text');
    const wb = document.getElementById('water-progress-bar');

    if (kt) kt.textContent = `${sumKcal} / ${targets.targetKcal} kcal (${kcalPct}%)`;
    if (kb) {
      kb.style.width = `${kcalPct}%`;
      kb.className = `progress-fill ${sumKcal > targets.targetKcal * 1.1 ? 'error' : ''}`;
    }
    if (pt) pt.textContent = `${sumPro} / ${targets.targetProtein} g (${proPct}%)`;
    if (pb) pb.style.width = `${proPct}%`;
    if (wt) wt.textContent = `${water} / ${targets.targetWater} ml (${waterPct}%)`;
    if (wb) wb.style.width = `${waterPct}%`;
  }

  function applyRecommendedMeals() {
    const diet = DATA.DIET_MODES[appState.nutrition.dietMode] || DATA.DIET_MODES.fatloss;
    diet.meals.forEach((m) => {
      appState.nutrition.meals[m.key] = { kcal: m.kcal, protein: m.p };
    });
    appState.nutrition.meals.peri = { kcal: 210, protein: 22 };
    renderNutritionTab();
    persistState();
    showToast(`已帶入「${diet.name}」份量`);
  }

  /* ============================================================
     15. LONG-TERM FEEDBACK HUB, AI UPDATE PROMPT & FULL BACKUP
     ============================================================ */
  function openFeedbackQuickModal(prefillExercise) {
    const exInput = document.getElementById('fb-modal-ex');
    if (exInput) exInput.value = prefillExercise || '';
    const contentEl = document.getElementById('fb-modal-content');
    if (contentEl) contentEl.value = '';
    updateFeedbackHint();
    const modal = document.getElementById('feedback-modal');
    if (modal) modal.classList.add('open');
  }

  function closeFeedbackQuickModal() {
    const modal = document.getElementById('feedback-modal');
    if (modal) modal.classList.remove('open');
  }

  function updateFeedbackHint() {
    const catId = document.getElementById('fb-modal-cat')?.value || 'ux_iphone';
    const found = DATA.FEEDBACK_CATEGORIES.find((c) => c.id === catId);
    const hintEl = document.getElementById('fb-modal-hint');
    if (hintEl && found) hintEl.textContent = found.hint;
  }

  function submitFeedbackEntry() {
    const cat = document.getElementById('fb-modal-cat')?.value || 'ux_iphone';
    const priority = document.getElementById('fb-modal-priority')?.value || '中';
    const exName = (document.getElementById('fb-modal-ex')?.value || '').trim();
    const content = (document.getElementById('fb-modal-content')?.value || '').trim();

    if (!content) {
      showToast('請輸入具體的使用回饋或待更新內容');
      return;
    }

    appState.feedbackLogs.push({
      id: Date.now(),
      date: getTodayStr(),
      cat: cat,
      priority: priority,
      exName: exName,
      content: content,
      status: 'open'
    });

    closeFeedbackQuickModal();
    renderFeedbackHub();
    persistState();
    showToast('已寫入回饋紀錄！後續可一鍵匯出供 AI 升級 App');
  }

  function setFeedbackFilter(f) {
    feedbackFilter = f;
    renderFeedbackHub();
  }

  function toggleFeedbackStatus(id) {
    const item = appState.feedbackLogs.find((x) => x.id === id);
    if (!item) return;
    item.status = item.status === 'open' ? 'resolved' : 'open';
    renderFeedbackHub();
    persistState();
  }

  function deleteFeedbackItem(id) {
    appState.feedbackLogs = appState.feedbackLogs.filter((x) => x.id !== id);
    renderFeedbackHub();
    persistState();
  }

  function updateFeedbackBadgeDot() {
    const openCount = (appState.feedbackLogs || []).filter((x) => x.status === 'open').length;
    const dot = document.getElementById('feedback-tab-dot');
    if (dot) dot.style.display = openCount > 0 ? 'block' : 'none';
    const countChip = document.getElementById('fb-open-count-chip');
    if (countChip) countChip.textContent = `${openCount} 項待更新`;
  }

  function renderFeedbackHub() {
    updateFeedbackBadgeDot();
    document.querySelectorAll('[data-fbfilter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.fbfilter === feedbackFilter);
    });

    const listEl = document.getElementById('feedback-list-container');
    if (!listEl) return;

    const filtered = (appState.feedbackLogs || []).filter((f) => {
      if (feedbackFilter === 'open') return f.status === 'open';
      if (feedbackFilter === 'resolved') return f.status === 'resolved';
      return true;
    }).slice().reverse();

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="well">
        <div style="font-weight:600; margin-bottom:4px;">目前沒有符合條件的回饋紀錄</div>
        <p class="data-label" style="margin:0;">平常訓練時若想到「想加某個新動作」、「某按鈕單手不好按」或「某動作關節卡卡」，隨時點右上角「💡 回饋」記下來，累積後即可一鍵產出下次更新規格書！</p>
      </div>`;
      return;
    }

    listEl.innerHTML = filtered.map((item) => {
      const catObj = DATA.FEEDBACK_CATEGORIES.find((c) => c.id === item.cat);
      const catLabel = catObj ? catObj.label : item.cat;
      const priClass = item.priority === '高' ? 'error' : item.priority === '中' ? 'amber' : 'cyan';
      return `<div class="well" style="display:grid; gap:6px; opacity:${item.status === 'resolved' ? '0.65' : '1'};">
        <div class="panel-header">
          <div class="action-row">
            <span class="status-chip ${priClass}">${escapeHtml(item.priority)}優先</span>
            <span class="status-chip cyan">${escapeHtml(catLabel)}</span>
          </div>
          <span class="data-label">${escapeHtml(item.date)}</span>
        </div>
        ${item.exName ? `<div class="data-label" style="color:var(--primary);">關聯動作：${escapeHtml(item.exName)}</div>` : ''}
        <div style="font-size:0.9rem;">${escapeHtml(item.content)}</div>
        <div class="action-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-sm ${item.status === 'resolved' ? '' : 'btn-primary'}" style="min-height:30px;" onclick="FitFlow.toggleFeedbackStatus(${item.id})">
            ${item.status === 'resolved' ? '重開待辦' : '✓ 標記已更新'}
          </button>
          <button type="button" class="btn btn-sm" style="min-height:30px;" onclick="FitFlow.deleteFeedbackItem(${item.id})">刪除</button>
        </div>
      </div>`;
    }).join('');
  }

  function buildAIUpdateReportMarkdown() {
    const openFb = (appState.feedbackLogs || []).filter((f) => f.status === 'open');
    const recentWorkouts = appState.history.slice(-8);

    // Aggregate joint discomfort & heavy/joint exercise feel tags
    const jointCounts = {};
    const feelAlerts = [];
    appState.history.forEach((h) => {
      (h.joints || []).forEach((j) => {
        if (j !== '無不適') jointCounts[j] = (jointCounts[j] || 0) + 1;
      });
      (h.exercises || []).forEach((ex) => {
        if (ex.feel === 'joint' || ex.feel === 'heavy') {
          const fl = DATA.FEEL_TAGS.find((t) => t.id === ex.feel)?.label || ex.feel;
          feelAlerts.push(`[${h.date}] ${ex.name}：${fl}`);
        }
      });
    });

    const lines = [
      `# FitFlow AI (iPhone 17 版) 長期使用回饋與迭代更新需求書`,
      `- 匯出日期：${getTodayStr()}`,
      `- 目前版本：${DATA.APP_VERSION}`,
      `- 累積完成訓練：${appState.history.length} 次｜營養體重紀錄：${appState.nutritionHistory.length} 筆`,
      `- 目前週期設定：第 ${appState.periodization.currentWeek} / ${appState.periodization.totalWeeks} 週（目前目標：${DATA.GOALS[appState.goal].name}）`,
      `- 目前 1RM 基準：深蹲 ${appState.oneRM.squat}kg / 臥推 ${appState.oneRM.bench}kg / 硬舉 ${appState.oneRM.deadlift}kg / 肩推 ${appState.oneRM.ohp}kg / 體重 ${appState.nutrition.weight}kg`,
      ``,
      `## 一、待更新功能與體驗回饋清單（共 ${openFb.length} 項）`
    ];

    if (openFb.length === 0) {
      lines.push(`- （目前無未處理的手動回饋項目）`);
    } else {
      openFb.forEach((f, idx) => {
        const catLabel = DATA.FEEDBACK_CATEGORIES.find((c) => c.id === f.cat)?.label || f.cat;
        lines.push(`${idx + 1}. **[${f.priority}優先｜${catLabel}]** (${f.date})${f.exName ? ` [關聯：${f.exName}]` : ''}：${f.content}`);
      });
    }

    lines.push(``, `## 二、身體關節不適與動作體感警示統計`);
    const jointKeys = Object.keys(jointCounts);
    if (jointKeys.length === 0 && feelAlerts.length === 0) {
      lines.push(`- 近期訓練皆無標記關節不適或代償警示。`);
    } else {
      if (jointKeys.length > 0) {
        lines.push(`- 曾出現不適部位次數：` + jointKeys.map((k) => `${k} (${jointCounts[k]}次)`).join('、'));
      }
      if (feelAlerts.length > 0) {
        lines.push(`- 動作吃力/關節卡頓紀錄：` + feelAlerts.slice(-10).join('；'));
      }
    }

    lines.push(``, `## 三、使用者自訂擴充動作（共 ${appState.userExercises.length} 項，可於下版補齊專屬精細 SVG 力線）`);
    if (appState.userExercises.length === 0) {
      lines.push(`- 尚無新增自訂動作`);
    } else {
      appState.userExercises.forEach((u) => {
        lines.push(`- ${u.name} (${u.en})｜分類：${u.cat}｜肌群：${u.muscles}｜提示：${u.cues}`);
      });
    }

    lines.push(``, `## 四、最近 8 次訓練摘要`);
    if (recentWorkouts.length === 0) {
      lines.push(`- 尚無訓練紀錄`);
    } else {
      recentWorkouts.forEach((w) => {
        lines.push(`- [${w.date}] ${w.goalName}｜${w.doneSets}組｜容量 ${w.totalVolume}kg｜體感 ${w.rating || 5}/5｜${w.summary}${w.note ? `（筆記：${w.note}）` : ''}`);
      });
    }

    lines.push(``, `---`, `請根據以上真實長期使用數據與回饋清單，協助我升級下一版 FitFlow iPhone 17 App（保留 JSON 備份相容性）。`);
    return lines.join('\n');
  }

  async function shareOrDownloadFile(content, filename, mimeType) {
    // 1. Try iOS native Web Share Sheet with File if triggered on mobile
    try {
      const file = new File([content], filename, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: filename,
          files: [file]
        });
        return true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return true;
    }

    // 2. Standard Blob <a download> fallback
    try {
      const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 400);
      return true;
    } catch (e) {
      return false;
    }
  }

  function generateAIUpdateReport(shareNow) {
    const md = buildAIUpdateReportMarkdown();
    const box = document.getElementById('ai-report-preview-box');
    const ta = document.getElementById('ai-report-textarea');
    if (box && ta) {
      box.style.display = 'grid';
      ta.value = md;
    }
    if (shareNow) {
      shareOrDownloadFile(md, `FitFlow_AI更新回饋包_${getTodayStr()}.md`, 'text/markdown');
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).then(() => {
        showToast('已複製「AI 後續更新回饋包」！可直接貼給 AI 進行改版');
      }).catch(() => {
        showToast('已產出回饋報告，請於下方預覽框複製');
      });
    }
  }

  function exportLogs(fmt) {
    if (!appState.history || appState.history.length === 0) {
      showToast('目前尚無訓練紀錄可匯出，請先儲存一次訓練');
      return;
    }
    let content = '';
    let filename = '';
    let mime = 'text/plain';

    if (fmt === 'csv') {
      mime = 'text/csv';
      filename = `fitflow_logs_${getTodayStr()}.csv`;
      const rows = ['\uFEFF日期,訓練目標,Readiness,完成組數,累積容量(kg),體感評分,關節不適,課表摘要,訓練筆記'];
      appState.history.forEach((h) => {
        const joints = (h.joints || ['無不適']).join('/');
        const note = (h.note || '').replace(/"/g, '""');
        const sum = (h.summary || '').replace(/"/g, '""');
        rows.push(`"${h.date}","${h.goalName}",${h.readiness},${h.doneSets},${h.totalVolume},${h.rating || 5},"${joints}","${sum}","${note}"`);
      });
      content = rows.join('\n');
    } else {
      filename = `fitflow_logs_${getTodayStr()}.txt`;
      content = appState.history.map((h) =>
        `[${h.date}] 目標:${h.goalName} | R:${h.readiness} | 組數:${h.doneSets} | 容量:${h.totalVolume}kg | 體感:${h.rating || 5}/5\n動作:${h.summary}${h.note ? `\n筆記:${h.note}` : ''}`
      ).join('\n\n');
    }

    const box = document.getElementById('export-preview-box');
    const ta = document.getElementById('export-textarea');
    if (box && ta) {
      box.style.display = 'grid';
      ta.value = content;
    }
    shareOrDownloadFile(content, filename, mime);
    showToast(`已匯出 ${fmt.toUpperCase()} 訓練紀錄`);
  }

  function copyTextareaById(id) {
    const ta = document.getElementById(id);
    if (!ta) return;
    ta.select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value);
    }
    showToast('已複製內容至剪貼簿');
  }

  function exportFullBackupJSON() {
    const payload = JSON.stringify(appState, null, 2);
    const filename = `FitFlow_完整備份_${getTodayStr()}.json`;
    shareOrDownloadFile(payload, filename, 'application/json');
    showToast('已匯出 JSON 完整備份（可存至 iPhone 檔案 / iCloud）');
  }

  function importFullBackupJSON(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target.result || ''));
        if (!parsed || typeof parsed !== 'object' || !parsed.oneRM) {
          showToast('備份檔案格式不正確');
          return;
        }
        appState = mergeState(createDefaultState(), parsed);
        if (parsed.setLogs) appState.setLogs = parsed.setLogs;
        if (parsed.exerciseMemos) appState.exerciseMemos = parsed.exerciseMemos;
        syncControlsFromState();
        renderAll();
        await persistState();
        showToast(`成功還原備份！（含 ${appState.history.length} 筆訓練與 ${appState.feedbackLogs.length} 筆回饋）`);
      } catch (err) {
        showToast('解析備份 JSON 失敗，請確認檔案完整性');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  /* ============================================================
     16. iOS STANDALONE CHECK & APP INITIALIZATION
     ============================================================ */
  function updateInstallGuideStatus() {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const badge = document.getElementById('pwa-install-status');
    const banner = document.getElementById('ios-install-card');
    if (badge) {
      badge.textContent = isStandalone ? '已安裝於主畫面 (全螢幕離線就緒)' : '瀏覽器模式 (可加入 iPhone 主畫面)';
      badge.className = `status-chip ${isStandalone ? 'sage' : 'cyan'}`;
    }
    if (banner && isStandalone) {
      banner.style.display = 'none';
    }
  }

  function syncControlsFromState() {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    setVal('rm-squat', appState.oneRM.squat);
    setVal('rm-bench', appState.oneRM.bench);
    setVal('rm-deadlift', appState.oneRM.deadlift);
    setVal('rm-ohp', appState.oneRM.ohp);

    setVal('input-total-weeks', appState.periodization.totalWeeks);
    setVal('input-current-week', appState.periodization.currentWeek);

    setVal('nutri-sex', appState.nutrition.sex);
    setVal('nutri-age', appState.nutrition.age);
    setVal('nutri-height', appState.nutrition.height);
    setVal('nutri-weight', appState.nutrition.weight);

    setVal('sl-bb', appState.telemetry.bodyBattery);
    setVal('sl-hrv', appState.telemetry.hrv);
    setVal('num-sleep', appState.telemetry.sleepHours);
    setVal('num-rhr', appState.telemetry.rhr);
    setVal('sl-doms', appState.telemetry.doms);

    applyDesktopFrameClass();
    switchTelemetrySubTab(appState.telemetrySubTab || 'readiness');
    switchTab(appState.activeTab || 'workout', true);
  }

  function renderAll() {
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderLibrary();
    renderPeriodizationAndHistory();
    renderNutritionTab();
    renderFeedbackHub();
    updateInstallGuideStatus();
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        reg.update().catch(() => {});
      }).catch(() => {});
    }
  }

  async function checkAppUpdate() {
    if (!navigator.onLine) {
      showToast('目前處於離線狀態，請連線網路後再同步新版');
      return;
    }
    showToast('正在向 GitHub Pages 檢查最新版本…');
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) {
          await r.update();
          if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      await persistState();
      showToast('同步完成，正在載入最新版本（訓練紀錄完整保留）…');
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      window.location.reload();
    }
  }

  async function initApp() {
    await loadPersistedState();
    checkDailyRollover();

    // Support URL shortcut params (?tab=nutrition or ?action=feedback)
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam && ['workout', 'library', 'history', 'nutrition', 'telemetry'].includes(tabParam)) {
      appState.activeTab = tabParam;
    }

    syncControlsFromState();
    renderAll();
    registerServiceWorker();

    if (params.get('action') === 'feedback') {
      openFeedbackQuickModal('');
    }

    window.addEventListener('resize', () => {
      if (appState.activeTab === 'history') renderHistoryTrendChart();
      if (appState.activeTab === 'telemetry' && appState.telemetrySubTab === 'readiness') renderTelemetryChart();
    });
  }

  // Expose public API for inline handlers
  window.FitFlow = {
    switchTab,
    switchTelemetrySubTab,
    toggleDesktopFrame,
    toggleWakeLock,
    setGoal,
    toggleWarmup,
    saveExerciseMemo,
    setExerciseFeel,
    applyLastWeight,
    toggleRampSet,
    stepWorkSet,
    updateWorkSet,
    addSetRow,
    removeSetRow,
    toggleWorkSet,
    removeExerciseAt,
    resetWorkoutPlan,
    openSaveWorkoutSheet,
    closeSaveWorkoutSheet,
    setSessionRating,
    toggleJointTag,
    confirmSaveWorkout,
    startRestTimer,
    adjustRestTimer,
    toggleRestPause,
    stopRestTimer,
    setLibCategory,
    toggleLibMemoFilter,
    renderLibrary,
    openCustomExerciseModal,
    closeCustomExerciseModal,
    saveCustomExercise,
    deleteCustomExercise,
    addExerciseToWorkout,
    openAddExercisePicker,
    openSwapExercisePicker,
    closePickerModal,
    renderPickerList,
    confirmPickerChoice,
    openExerciseModal,
    saveModalMemo,
    closeExerciseModal,
    toggleModalPlay,
    toggleModalFault,
    toggleModalSpeed,
    updateOneRM,
    updatePeriodization,
    setHistoryChartMode,
    deleteHistoryItem,
    updateNutrition,
    setDietMode,
    addQuickFood,
    addWater,
    saveDailyNutritionSnapshot,
    updateMealIntake,
    applyRecommendedMeals,
    syncTelemetrySlider,
    syncTelemetryNumber,
    toggleAutoRegulate,
    applyTelemetryPreset,
    openFeedbackQuickModal,
    closeFeedbackQuickModal,
    updateFeedbackHint,
    submitFeedbackEntry,
    setFeedbackFilter,
    toggleFeedbackStatus,
    deleteFeedbackItem,
    generateAIUpdateReport,
    exportLogs,
    copyTextareaById,
    exportFullBackupJSON,
    importFullBackupJSON,
    checkAppUpdate
  };

  document.addEventListener('DOMContentLoaded', initApp);
})();
