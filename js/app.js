/* ============================================================
   FitFlow AI — iPhone 17 長期記錄與迭代回饋核心引擎 (v1.3.0)
   新增四大升級：
   1. 智慧排課與漸進負荷引擎（依前次訓練表現自動增重/維持/保護，涵蓋重訓分化、有氧日、休息日）
   2. iPhone 17 橫放雙欄分割畫面 (Landscape Split-View + 桌面橫放模擬)
   3. 餐食熱量＆蛋白質內建加減乘除計算機（含直接算式解析）
   4. 每日睡眠自動抓取（Apple 健康捷徑 URL 智慧單位換算、剪貼簿解析、批次匯入聯動排課）
   ============================================================ */

(function () {
  'use strict';

  const DATA = window.FITFLOW_DATA;
  const STORAGE_KEY = 'fitflow_iphone17_state_v1';
  const LEGACY_V2_KEY = 'fitflow.state.v2';
  const IDB_NAME = 'FitFlowIPhone17DB';
  const IDB_STORE = 'kv';
  const BARBELL_SET = new Set(DATA.BARBELL_LIFTS || []);

  const clamp = (val, min, max) => Math.max(min, Math.min(max, Number(val)));

  function getTodayStr(date) {
    const d = date || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isValidDateStr(val) {
    return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val) &&
      getTodayStr(new Date(`${val}T12:00:00`)) === val;
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function createDefaultMeals() {
    return {
      breakfast: { kcal: 0, protein: 0 },
      lunch: { kcal: 0, protein: 0 },
      dinner: { kcal: 0, protein: 0 },
      peri: { kcal: 0, protein: 0 }
    };
  }

  function createDefaultState() {
    const today = getTodayStr();
    return {
      schemaVersion: 4,
      lastActiveDate: today,
      activeTab: 'workout',
      telemetrySubTab: 'readiness',
      historyChartMode: 'volume',
      desktopFrame: true,
      desktopLandscape: false,
      splitMode: 'ppl_cardio_7',
      manualSlotId: null,
      manualSlotDate: null,
      ignoreSleepDeferral: false,
      cardioDraft: { protocol: 'zone2', minutes: 40, avgHr: 135 },
      goal: 'hypertrophy',
      oneRM: { squat: 120, bench: 90, deadlift: 145, ohp: 60, bodyweight: 72 },
      telemetry: {
        bodyBattery: 84,
        hrv: 72,
        sleepHours: 7.6,
        rhr: 53,
        doms: 3,
        autoRegulate: true,
        syncSource: '預設基準'
      },
      telemetryDate: null,
      telemetryHistory: {},
      nutrition: {
        sex: 'male',
        age: 29,
        height: 175,
        weight: 72,
        activity: 1.4,
        waterMl: 0,
        dietMode: 'fatloss',
        meals: createDefaultMeals()
      },
      mealDate: today,
      mealHistory: {},
      periodization: { totalWeeks: 12, currentWeek: 5 },
      session: null,
      customExercises: null,
      userExercises: [],
      exerciseMemos: {},
      todayExFeel: {},
      warmupDone: [],
      setLogs: {},
      history: [],
      nutritionHistory: [],
      feedbackLogs: []
    };
  }

  let appState = createDefaultState();

  // Transient UI state
  let simulatedTelemetry = null;
  let selectedMealDate = null;
  let libCategory = '全部';
  let libFilterMemoOnly = false;
  let pickerTargetIndex = null;
  let modalExId = null;
  let modalPlaying = true;
  let modalShowFault = false;
  let modalSpeed = 1.0;
  let modalRAF = null;
  let modalAnimPhase = 0;

  // Calculator state
  let calcMealKey = 'breakfast';
  let calcFieldKey = 'kcal'; // 'kcal' | 'protein'
  let calcExpression = '0';

  // Wall-clock accurate Rest Timer
  let restEndTime = 0;
  let restRemainingWhenPaused = 90;
  let restRunning = false;
  let restInterval = null;

  // Screen Wake Lock
  let wakeLockSentinel = null;

  // Post-workout feedback draft
  let pendingBreakthroughs = [];
  let selectedJointTags = ['無不適'];
  let sessionRating = 5;
  let feedbackFilter = 'open';

  /* ============================================================
     1. DUAL-LAYER PERSISTENT STORAGE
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

  function hydrateLoadedObject(loaded) {
    const base = createDefaultState();
    const merged = mergeState(base, loaded);
    if (loaded.setLogs && typeof loaded.setLogs === 'object') merged.setLogs = loaded.setLogs;
    if (loaded.exerciseMemos && typeof loaded.exerciseMemos === 'object') merged.exerciseMemos = loaded.exerciseMemos;
    if (loaded.todayExFeel && typeof loaded.todayExFeel === 'object') merged.todayExFeel = loaded.todayExFeel;
    if (loaded.mealHistory && typeof loaded.mealHistory === 'object') merged.mealHistory = loaded.mealHistory;
    if (loaded.telemetryHistory && typeof loaded.telemetryHistory === 'object') merged.telemetryHistory = loaded.telemetryHistory;
    if (loaded.session && isValidDateStr(loaded.session.date)) merged.session = loaded.session;
    if (!DATA.SPLIT_MODES[merged.splitMode]) merged.splitMode = 'ppl_cardio_7';
    if (![1.2, 1.4, 1.6, 1.8].includes(Number(merged.nutrition.activity))) {
      merged.nutrition.activity = 1.4;
    } else {
      merged.nutrition.activity = Number(merged.nutrition.activity);
    }
    if (!isValidDateStr(merged.mealDate)) merged.mealDate = getTodayStr();
    return merged;
  }

  async function persistState() {
    appState.lastUpdatedAt = new Date().toISOString();
    const serialized = JSON.stringify(appState);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      localStorage.setItem(LEGACY_V2_KEY, serialized);
    } catch (e) {}
    try {
      await idbSet(STORAGE_KEY, appState);
    } catch (e) {}
    updateFeedbackBadgeDot();
  }

  async function loadPersistedState() {
    let loaded = null;
    try {
      loaded = await idbGet(STORAGE_KEY);
    } catch (e) {}
    if (!loaded) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_V2_KEY);
        if (raw) loaded = JSON.parse(raw);
      } catch (e) {
        loaded = null;
      }
    }
    if (loaded && typeof loaded === 'object') {
      appState = hydrateLoadedObject(loaded);
      if (!appState.session && (appState.warmupDone.length || Object.keys(appState.setLogs).some(hasCompletedWork))) {
        lockWorkout();
      }
    }

    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      try {
        const granted = await navigator.storage.persist();
        const storageEl = document.getElementById('storage-status-chip');
        if (storageEl) {
          storageEl.textContent = granted ? 'iOS 永久儲存已鎖定' : '本機雙層儲存啟用';
        }
      } catch (e) {}
    }
  }

  function syncMealDates() {
    const today = getTodayStr();
    if (appState.mealDate === today) return;
    if (appState.mealDate && Object.values(appState.nutrition.meals || {}).some((m) => m && (m.kcal || m.protein))) {
      appState.mealHistory[appState.mealDate] = JSON.parse(JSON.stringify(appState.nutrition.meals));
    }
    appState.mealDate = today;
    appState.nutrition.meals = appState.mealHistory[today]
      ? JSON.parse(JSON.stringify(appState.mealHistory[today]))
      : createDefaultMeals();
    delete appState.mealHistory[today];
  }

  function checkDailyRollover() {
    const today = getTodayStr();
    syncMealDates();
    if (appState.manualSlotDate && appState.manualSlotDate !== today) {
      appState.manualSlotId = null;
      appState.manualSlotDate = null;
      appState.ignoreSleepDeferral = false;
    }
    if (appState.lastActiveDate && appState.lastActiveDate !== today) {
      appState.nutrition.waterMl = 0;
      appState.ignoreSleepDeferral = false;
      if (!appState.session) {
        appState.setLogs = {};
        appState.warmupDone = [];
        appState.todayExFeel = {};
      }
      appState.lastActiveDate = today;
      persistState();
    }
  }

  /* ============================================================
     2. DIRECT-TO-PHONE SLEEP DATA INGESTION (Clipboard / Local File / App Launch)
     ============================================================ */
  function isStandaloneAppMode() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true || window.location.protocol === 'file:';
  }

  function isIOSMobileBrowser() {
    const ua = String(navigator.userAgent || '');
    const isiOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return isiOS && !isStandaloneAppMode();
  }

  function normalizeSleepValue(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const str = String(raw).trim();
    // Format "07:25:30" (HH:MM:SS from Apple Health Duration)
    const hmsColon = str.match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})\s*[:：]\s*(\d{1,2}(?:\.\d+)?)$/);
    if (hmsColon) {
      const totalH = Number(hmsColon[1]) + Number(hmsColon[2]) / 60 + Number(hmsColon[3]) / 3600;
      return totalH >= 1.5 && totalH <= 18 ? Math.round(totalH * 10) / 10 : null;
    }
    // Format "7:30" (HH:MM)
    const hmColon = str.match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
    if (hmColon) {
      const h = Number(hmColon[1]);
      const m = Number(hmColon[2]);
      if (h >= 2 && h <= 16 && m < 60) {
        return Math.round((h + m / 60) * 10) / 10;
      }
    }
    // Format "7h30m" or "7小時30分"
    const hmWords = str.match(/(\d{1,2})\s*(?:小時|hr|hrs|h)\s*(\d{1,2})?\s*(?:分鐘|分|mins|min|m)?/i);
    if (hmWords) {
      const h = Number(hmWords[1]) || 0;
      const m = Number(hmWords[2]) || 0;
      return Math.round((h + m / 60) * 10) / 10;
    }
    const num = Number(str.replace(/,/g, ''));
    if (!Number.isFinite(num) || num <= 0) return null;
    // iOS Shortcuts "Calculate Statistics -> Sum of Duration" outputs total SECONDS (e.g. 27000s = 7.5h)
    if (num >= 3600 && num <= 64800) {
      return Math.round((num / 3600) * 10) / 10;
    }
    // Total MINUTES (e.g. 450 mins = 7.5h)
    if (num >= 90 && num <= 960) {
      return Math.round((num / 60) * 10) / 10;
    }
    // Total HOURS (e.g. 7.5)
    if (num >= 2 && num <= 16) {
      return Math.round(num * 10) / 10;
    }
    return null;
  }

  function sumMultiLineAppleHealthSegments(raw) {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;

    // Check if every line is a duration token (HH:MM:SS, MM:SS, or raw seconds/minutes)
    let totalSeconds = 0;
    let validCount = 0;
    for (const ln of lines) {
      const cleaned = ln.replace(/^FITFLOW_SLEEP\s*[:：]\s*/i, '').trim();
      if (!cleaned) continue;
      const hms = cleaned.match(/^(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)$/);
      if (hms) {
        totalSeconds += Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
        validCount++;
        continue;
      }
      const ms = cleaned.match(/^(\d{1,2}):(\d{2})$/);
      if (ms) {
        // In multi-segment Apple Health Duration output, 2-part "42:15" is MM:SS
        totalSeconds += Number(ms[1]) * 60 + Number(ms[2]);
        validCount++;
        continue;
      }
      if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
        const val = Number(cleaned);
        // Individual sleep stage segment in seconds (30s to 18000s) vs minutes
        totalSeconds += val > 180 ? val : val * 60;
        validCount++;
        continue;
      }
      return null;
    }

    if (validCount >= 2) {
      const hrs = Math.round((totalSeconds / 3600) * 10) / 10;
      if (hrs >= 2 && hrs <= 16) return hrs;
    }
    return null;
  }

  function applyImportedSleepMetrics(metrics, sourceLabel) {
    let changed = false;
    if (Number.isFinite(metrics.sleepHours)) {
      appState.telemetry.sleepHours = clamp(metrics.sleepHours, 3, 12);
      changed = true;
    }
    if (Number.isFinite(metrics.hrv)) {
      appState.telemetry.hrv = Math.round(clamp(metrics.hrv, 10, 150));
      changed = true;
    }
    if (Number.isFinite(metrics.rhr)) {
      appState.telemetry.rhr = Math.round(clamp(metrics.rhr, 38, 95));
      changed = true;
    }
    if (Number.isFinite(metrics.bodyBattery)) {
      appState.telemetry.bodyBattery = Math.round(clamp(metrics.bodyBattery, 5, 100));
      changed = true;
    } else if (Number.isFinite(metrics.sleepHours)) {
      // Estimate morning Body Battery dynamically from sleep quality if not explicitly supplied
      const estBB = Math.round(clamp((metrics.sleepHours / 8.0) * 86 + ((appState.telemetry.hrv - 65) * 0.4), 22, 98));
      appState.telemetry.bodyBattery = estBB;
    }
    if (Number.isFinite(metrics.doms)) {
      appState.telemetry.doms = Math.round(clamp(metrics.doms, 1, 10));
      changed = true;
    }

    if (!changed) return false;

    simulatedTelemetry = null;
    const today = getTodayStr();
    appState.telemetryDate = today;
    appState.telemetry.syncSource = sourceLabel || '本機直傳';
    appState.ignoreSleepDeferral = false;
    const score = computeReadiness(appState.telemetry);
    appState.telemetryHistory[today] = {
      score,
      hrv: appState.telemetry.hrv,
      sleepHours: appState.telemetry.sleepHours,
      source: appState.telemetry.syncSource
    };

    // Reset unlocked setLogs so today's weights & schedule immediately adapt to new sleep!
    if (!appState.session) {
      appState.setLogs = {};
      appState.manualSlotId = null;
    }
    return true;
  }

  function ingestSleepFromUrlParams() {
    const searchParams = new URLSearchParams(window.location.search);
    const hashStr = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    const hashParams = new URLSearchParams(hashStr);
    const getP = (k) => searchParams.get(k) ?? hashParams.get(k);

    const rawSleep = getP('sleep') ?? getP('sleepHours') ?? getP('sleep_min');
    const rawHrv = getP('hrv');
    const rawRhr = getP('rhr');
    const rawBb = getP('bb') ?? getP('battery');

    if (rawSleep === null && rawHrv === null && rawRhr === null && rawBb === null) {
      return false;
    }

    const sleepVal = getP('sleep_min') !== null && Number.isFinite(Number(getP('sleep_min')))
      ? Math.round((Number(getP('sleep_min')) / 60) * 10) / 10
      : normalizeSleepValue(rawSleep);

    const ok = applyImportedSleepMetrics({
      sleepHours: sleepVal !== null ? sleepVal : NaN,
      hrv: rawHrv !== null && rawHrv !== '' ? Number(rawHrv) : NaN,
      rhr: rawRhr !== null && rawRhr !== '' ? Number(rawRhr) : NaN,
      bodyBattery: rawBb !== null && rawBb !== '' ? Number(rawBb) : NaN
    }, '捷徑同步');

    if (ok) {
      ['sleep', 'sleepHours', 'sleep_min', 'hrv', 'rhr', 'bb', 'battery'].forEach((k) => searchParams.delete(k));
      const cleanQuery = searchParams.toString();
      const newUrl = window.location.pathname + (cleanQuery ? `?${cleanQuery}` : '');
      try {
        window.history.replaceState({}, '', newUrl);
      } catch (e) {}
    }
    return ok;
  }

  function parseFreeformSleepString(text) {
    const raw = String(text || '').trim();
    if (!raw || raw.length > 8000) return null;

    // 1. JSON payload
    if (raw.startsWith('{')) {
      try {
        const obj = JSON.parse(raw);
        const sh = normalizeSleepValue(obj.sleep ?? obj.sleepHours ?? obj.duration);
        const hrv = Number(obj.hrv ?? NaN);
        const rhr = Number(obj.rhr ?? obj.restingHeartRate ?? NaN);
        const bb = Number(obj.bodyBattery ?? obj.bb ?? NaN);
        if (sh === null && [hrv, rhr, bb].every(Number.isNaN)) return null;
        return { sleepHours: sh ?? NaN, hrv, rhr, bodyBattery: bb };
      } catch (e) {}
    }

    // 2. Tagged FITFLOW_SLEEP:[value] (supports seconds, minutes, hours, HH:MM:SS, or multi-line segments)
    const tagMatch = raw.match(/FITFLOW_SLEEP\s*[:：=]\s*([^\s,;，；]+)/i);
    let sleepHours = NaN;
    if (tagMatch) {
      const restAfterTag = raw.replace(/^.*FITFLOW_SLEEP\s*[:：=]\s*/i, '').trim();
      const multiTagSum = sumMultiLineAppleHealthSegments(restAfterTag);
      sleepHours = multiTagSum !== null ? multiTagSum : (normalizeSleepValue(tagMatch[1]) ?? NaN);
    }

    // 3. Multi-line raw Apple Health Duration segments
    if (Number.isNaN(sleepHours)) {
      const multiSum = sumMultiLineAppleHealthSegments(raw);
      if (multiSum !== null) sleepHours = multiSum;
    }

    // 4. Single-line or natural language formats
    if (Number.isNaN(sleepHours)) {
      const hmsSingle = raw.match(/^(\d{1,2}:\d{2}(?::\d{2})?)$/);
      const numSingle = raw.match(/^\d{1,5}(?:\.\d+)?$/);
      const hmMatch = raw.match(/(\d{1,2})\s*(?:小時|hr|hrs|h)\s*(\d{1,2})?\s*(?:分鐘|分|mins|min|m)?/i);
      const kwSleepMatch = raw.match(/(?:睡眠|sleep|duration|持續時間)\s*[:：=]?\s*(\d{1,2}:\d{2}(?::\d{2})?|\d{1,5}(?:\.\d+)?)/i);

      if (hmsSingle) {
        sleepHours = normalizeSleepValue(hmsSingle[1]) ?? NaN;
      } else if (numSingle) {
        sleepHours = normalizeSleepValue(raw) ?? NaN;
      } else if (kwSleepMatch) {
        sleepHours = normalizeSleepValue(kwSleepMatch[1]) ?? NaN;
      } else if (hmMatch) {
        sleepHours = Math.round(((Number(hmMatch[1]) || 0) + (Number(hmMatch[2]) || 0) / 60) * 10) / 10;
      }
    }

    const hrvMatch = raw.match(/hrv\s*[:：=]?\s*(\d{2,3})/i) || raw.match(/心率變異[^\d]*(\d{2,3})/);
    const rhrMatch = raw.match(/(?:rhr|靜息心率|安靜心率)\s*[:：=]?\s*(\d{2,3})/i);
    const bbMatch = raw.match(/(?:battery|bb|身體電量|電量)\s*[:：=]?\s*(\d{1,3})/i);

    const result = {
      sleepHours,
      hrv: hrvMatch ? Number(hrvMatch[1]) : NaN,
      rhr: rhrMatch ? Number(rhrMatch[1]) : NaN,
      bodyBattery: bbMatch ? Number(bbMatch[1]) : NaN
    };

    if ([result.sleepHours, result.hrv, result.rhr, result.bodyBattery].every(Number.isNaN)) {
      return null;
    }
    return result;
  }

  let pendingShortcutReturn = false;

  function markPendingShortcutReturn() {
    pendingShortcutReturn = true;
    try {
      sessionStorage.setItem('fitflow_pending_shortcut', '1');
    } catch (e) {}
  }

  function clearPendingShortcutReturn() {
    pendingShortcutReturn = false;
    try {
      sessionStorage.removeItem('fitflow_pending_shortcut');
    } catch (e) {}
    const retBanner = document.getElementById('shortcut-return-banner');
    if (retBanner) retBanner.style.display = 'none';
  }

  function updateShortcutReturnUI() {
    let isPending = pendingShortcutReturn;
    try {
      if (sessionStorage.getItem('fitflow_pending_shortcut') === '1') isPending = true;
    } catch (e) {}
    if (!isPending) return;

    const retBanner = document.getElementById('shortcut-return-banner');
    if (retBanner) retBanner.style.display = 'grid';

    const promptEl = document.getElementById('morning-sleep-prompt');
    const promptLbl = document.getElementById('morning-sleep-prompt-label');
    if (promptEl && promptLbl) {
      promptEl.style.display = 'flex';
      promptEl.style.background = 'rgba(48, 209, 88, 0.18)';
      promptLbl.style.color = 'var(--primary)';
      promptLbl.textContent = '✅ 捷徑已抓好睡眠，點右側套用';
    }
  }

  async function quickGrabPhoneSleep(fromModal) {
    // Direct in-page clipboard grab — stays 100% inside the phone's current page without any App install!
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        const clipText = (await navigator.clipboard.readText()).trim();
        const parsed = parseFreeformSleepString(clipText);
        if (parsed) {
          clearPendingShortcutReturn();
          applyImportedSleepMetrics(parsed, '手機剪貼簿直載');
          closeSleepSyncModal();
          syncControlsFromState(true);
          renderAll();
          await persistState();
          const rec = computeScheduleDecision();
          showToast(`🌙 已載入睡眠 ${appState.telemetry.sleepHours}h · 今日排定：${rec.activeDay.short.replace(/^D\d+\s*/, '')}`);
          return true;
        }
        if (fromModal) {
          showToast('剪貼簿尚無睡眠數據，可點「🚀 呼叫捷徑抓睡眠」或直接輸入時數');
          return false;
        }
      } catch (e) {
        if (fromModal) {
          showToast('請在下方輸入框點一下「貼上」或直接輸入睡眠時數');
          return false;
        }
      }
    }
    // If clipboard was empty or permission needed, open the local sleep sheet right inside this page
    openSleepSyncModal(false);
    return false;
  }

  function copyCurrentSleepToBridge() {
    const t = appState.telemetry;
    const payload = `FITFLOW_SLEEP:${t.sleepHours},HRV:${t.hrv},RHR:${t.rhr}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(payload);
    }
    showToast('已複製睡眠數據！回到您手機常用的 FitFlow 頁面點「⚡ 套用」即可');
  }

  function copyShortcutName() {
    const name = 'FitFlow睡眠';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(name);
    }
    showToast('已複製捷徑名稱「FitFlow睡眠」！請將捷徑改為此名稱');
  }

  async function parseSleepFromClipboardOrInput() {
    const inputEl = document.getElementById('sleep-paste-input');
    let text = (inputEl?.value || '').trim();

    if (!text && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      try {
        text = (await navigator.clipboard.readText()).trim();
        if (inputEl && text) inputEl.value = text;
      } catch (e) {
        showToast('請在輸入框貼上或輸入睡眠時數（例：7.5）');
        return;
      }
    }

    const parsed = parseFreeformSleepString(text);
    if (!parsed) {
      showToast('請輸入有效睡眠時數（例：7.5 或 7小時20分）');
      return;
    }

    clearPendingShortcutReturn();
    applyImportedSleepMetrics(parsed, '手機頁面直載');
    if (inputEl) inputEl.value = '';
    closeSleepSyncModal();
    syncControlsFromState(true);
    renderAll();
    persistState();
    const rec = computeScheduleDecision();
    showToast(`🌙 已載入睡眠 ${appState.telemetry.sleepHours}h · 今日排課：${rec.activeDay.short.replace(/^D\d+\s*/, '')}`);
  }

  function testAutoSleepIngest(sleepH, hrvVal, rhrVal) {
    applyImportedSleepMetrics({
      sleepHours: sleepH,
      hrv: hrvVal,
      rhr: rhrVal
    }, '睡眠排課預覽');
    closeSleepSyncModal();
    syncControlsFromState(true);
    renderAll();
    persistState();
    switchTab('workout');
    const rec = computeScheduleDecision();
    showToast(`🌙 已預覽睡眠 ${sleepH}h（準備度 ${computeReadiness()}）→ ${rec.activeDay.title}`);
  }

  function importSleepDataFile(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const text = String(ev.target.result || '').trim();
        let count = 0;
        if (text.startsWith('{') || text.startsWith('[')) {
          const data = JSON.parse(text);
          const arr = Array.isArray(data) ? data : (data.sleepHistory || [data]);
          arr.forEach((row) => {
            const d = row.date || getTodayStr();
            const sh = normalizeSleepValue(row.sleep ?? row.sleepHours ?? row.duration);
            if (isValidDateStr(d) && sh !== null) {
              const hrv = Number(row.hrv) || appState.telemetry.hrv;
              const fakeTel = Object.assign({}, appState.telemetry, { sleepHours: sh, hrv });
              appState.telemetryHistory[d] = {
                score: computeReadiness(fakeTel),
                hrv,
                sleepHours: sh,
                source: '手機檔案'
              };
              if (d === getTodayStr() || count === arr.length - 1) {
                applyImportedSleepMetrics({ sleepHours: sh, hrv, rhr: Number(row.rhr) || NaN }, '手機睡眠檔直載');
              }
              count++;
            }
          });
        } else {
          // Try CSV lines: date,sleepHours,hrv,rhr
          const lines = text.split(/\r?\n/).filter(Boolean);
          lines.forEach((ln) => {
            const cols = ln.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
            if (isValidDateStr(cols[0])) {
              const sh = normalizeSleepValue(cols[1]);
              if (sh !== null) {
                const hrv = Number(cols[2]) || appState.telemetry.hrv;
                const fakeTel = Object.assign({}, appState.telemetry, { sleepHours: sh, hrv });
                appState.telemetryHistory[cols[0]] = {
                  score: computeReadiness(fakeTel),
                  hrv,
                  sleepHours: sh,
                  source: 'CSV直載'
                };
                applyImportedSleepMetrics({ sleepHours: sh, hrv, rhr: Number(cols[3]) || NaN }, '手機睡眠檔直載');
                count++;
              }
            }
          });

          // Also support plain text FitFlow_Sleep.txt saved by iPhone Shortcuts!
          if (count === 0) {
            const parsedPlain = parseFreeformSleepString(text);
            if (parsedPlain && applyImportedSleepMetrics(parsedPlain, '手機睡眠檔直載')) {
              count = 1;
            }
          }
        }

        if (count === 0) {
          showToast('檔案中未找到有效的睡眠時數');
          return;
        }
        closeSleepSyncModal();
        syncControlsFromState(true);
        renderAll();
        await persistState();
        const rec = computeScheduleDecision();
        showToast(`🌙 已從手機檔案載入睡眠 (${appState.telemetry.sleepHours}h) → ${rec.activeDay.short.replace(/^D\d+\s*/, '')}`);
      } catch (err) {
        showToast('讀取睡眠檔案失敗，請確認格式');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  function openSleepSyncModal(showSafariRescue) {
    const urlBox = document.getElementById('sleep-shortcut-url-box');
    if (urlBox) {
      urlBox.textContent = 'FITFLOW_SLEEP:[健康睡眠持續時間總和]';
    }
    const rescueEl = document.getElementById('safari-redirect-rescue');
    if (rescueEl) {
      rescueEl.style.display = showSafariRescue ? 'grid' : 'none';
    }
    updateShortcutReturnUI();
    const modal = document.getElementById('sleep-sync-modal');
    if (modal) modal.classList.add('open');
  }

  function closeSleepSyncModal() {
    const modal = document.getElementById('sleep-sync-modal');
    if (modal) modal.classList.remove('open');
  }

  function copySleepShortcutUrl() {
    const template = 'FITFLOW_SLEEP:';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(template);
    }
    showToast('已複製「FITFLOW_SLEEP:」！於捷徑接上持續時間並拷貝至剪貼簿即可（不需加打開 App）');
  }

  /* ============================================================
     3. SMART SCHEDULE PLANNER (Strength Split + Cardio + Rest + Auto-Progression)
     ============================================================ */
  function getSplitConfig() {
    return DATA.SPLIT_MODES[appState.splitMode] || DATA.SPLIT_MODES.ppl_cardio_7;
  }

  function inferNextSlotIndexFromHistory(days) {
    if (!appState.history || appState.history.length === 0) return { idx: 0, lastRecord: null, completedToday: false };
    const last = appState.history[appState.history.length - 1];
    const completedToday = last.date === getTodayStr();

    if (last.slotId) {
      const foundIdx = days.findIndex((d) => d.slotId === last.slotId);
      if (foundIdx >= 0) {
        return {
          idx: (foundIdx + 1) % days.length,
          lastRecord: last,
          completedToday
        };
      }
    }

    // Infer from exercise categories if legacy history entry had no slotId
    const exIds = (last.exercises || []).map((e) => e.id);
    if (last.sessionType === 'cardio') {
      const cIdx = days.findIndex((d) => d.type === 'cardio');
      if (cIdx >= 0) return { idx: (cIdx + 1) % days.length, lastRecord: last, completedToday };
    }
    if (last.sessionType === 'rest') {
      return { idx: 0, lastRecord: last, completedToday };
    }
    if (exIds.includes('bench_press') && !exIds.includes('back_squat')) {
      const pullIdx = days.findIndex((d) => d.slotId === 'pull' || d.slotId === 'lower_a');
      if (pullIdx >= 0) return { idx: pullIdx, lastRecord: last, completedToday };
    }
    return { idx: appState.history.length % days.length, lastRecord: last, completedToday };
  }

  function computeScheduleDecision() {
    const split = getSplitConfig();
    const days = split.days;
    const { idx: nextIdx, lastRecord, completedToday } = inferNextSlotIndexFromHistory(days);
    const plannedDay = days[nextIdx] || days[0];

    const t = currentTelemetry();
    const score = computeReadiness(t);
    const lowSleep = t.sleepHours < 6.0;
    const poorReadiness = score < 50;

    let aiRecommendedDay = plannedDay;
    let deferredStrengthDay = null;
    let reasonText = '';

    const prevNote = lastRecord
      ? (completedToday ? '今日已完成打卡，以下為下一輪課表預覽。' : `接續前次「${(lastRecord.slotTitle || lastRecord.goalName).replace(/^D\d+\s*/, '')}」。`)
      : '從週期第 1 日開始建立訓練基準。';

    // Sleep & Readiness protective intervention
    const isPlannedStrength = plannedDay.type === 'strength' || plannedDay.type === 'goal_strength';
    if (appState.telemetry.autoRegulate && isPlannedStrength && (lowSleep || poorReadiness) && !appState.ignoreSleepDeferral && !appState.session) {
      const recoveryCandidate = days.find((d) => d.type === 'rest') || days.find((d) => d.type === 'cardio') || plannedDay;
      aiRecommendedDay = recoveryCandidate;
      deferredStrengthDay = plannedDay;
      reasonText = `昨晚睡眠 ${t.sleepHours}h 偏少，先改排「${recoveryCandidate.short.replace(/^D\d+\s*/, '')}」幫助恢復，原定重訓自動順延。`;
    } else if (isPlannedStrength) {
      if (t.sleepHours >= 7.0 && score >= 75) {
        reasonText = `${prevNote}睡眠與恢復充足，達標動作已自動建議 +2.5 kg。`;
      } else {
        reasonText = `${prevNote}今日建議維持前次重量，專注動作控制。`;
      }
    } else if (plannedDay.type === 'cardio') {
      reasonText = `${prevNote}今日安排有氧心肺，促進燃脂與主動恢復。`;
    } else {
      reasonText = `${prevNote}今日安排休息與營養補充，讓肌肉超量恢復。`;
    }

    // Check if user manually tapped a day pill today (or locked an active workout session)
    let activeDay = aiRecommendedDay;
    let isManualOverride = false;
    if (appState.session && appState.session.slotId) {
      const locked = days.find((d) => d.slotId === appState.session.slotId);
      if (locked) activeDay = locked;
    } else if (appState.manualSlotId && appState.manualSlotDate === getTodayStr()) {
      const manual = days.find((d) => d.slotId === appState.manualSlotId);
      if (manual) {
        activeDay = manual;
        isManualOverride = manual.slotId !== aiRecommendedDay.slotId;
      }
    }

    return {
      days,
      plannedDay,
      aiRecommendedDay,
      activeDay,
      deferredStrengthDay,
      isManualOverride,
      reasonText
    };
  }

  function changeSplitMode(modeKey) {
    if (!DATA.SPLIT_MODES[modeKey]) return;
    if (appState.session && !confirm('切換排課循環將重設目前尚未儲存的當次勾選，確定切換？')) {
      document.getElementById('split-mode-select').value = appState.splitMode;
      return;
    }
    clearWorkout();
    appState.splitMode = modeKey;
    appState.manualSlotId = null;
    appState.customExercises = null;
    renderWorkoutTab();
    persistState();
    showToast(`已切換排課模式：${DATA.SPLIT_MODES[modeKey].name}`);
  }

  function selectScheduleSlot(slotId) {
    if (appState.session && appState.session.slotId !== slotId) {
      if (!confirm('目前已有勾選進行中的組數，切換日程將清空本次未儲存勾選，確定切換？')) return;
      clearWorkout();
    }
    appState.manualSlotId = slotId;
    appState.manualSlotDate = getTodayStr();
    appState.customExercises = null;
    appState.setLogs = {};

    const split = getSplitConfig();
    const chosen = split.days.find((d) => d.slotId === slotId);
    if (chosen && chosen.type === 'cardio' && chosen.cardioProtocol) {
      setCardioProtocol(chosen.cardioProtocol, true);
    }
    renderWorkoutTab();
    persistState();
  }

  function toggleForcePlannedStrength() {
    appState.ignoreSleepDeferral = !appState.ignoreSleepDeferral;
    appState.manualSlotId = null;
    if (!appState.session) appState.setLogs = {};
    renderWorkoutTab();
    persistState();
    showToast(appState.ignoreSleepDeferral ? '已恢復原定重訓日（系統將自動適度保護組數與重量）' : '已交由 AI 依睡眠保護排課');
  }

  // Per-Exercise Auto-Progression Engine (Increase Weight vs Maintain Weight vs Protect Joint)
  function findLastDetailedExerciseEntry(exId) {
    for (let i = appState.history.length - 1; i >= 0; i--) {
      const h = appState.history[i];
      if (Array.isArray(h.exercises)) {
        const found = h.exercises.find((e) => e.id === exId && Array.isArray(e.sets) && e.sets.length > 0);
        if (found) {
          return { session: h, exLog: found };
        }
      }
    }
    return null;
  }

  function hasRelatedJointWarning(ex, joints) {
    if (!Array.isArray(joints) || joints.includes('無不適')) return false;
    if (['胸部', '肩部', '手臂'].includes(ex.cat)) {
      return joints.some((j) => ['前肩/肩袖', '手肘', '手腕', '上背/頸椎'].includes(j));
    }
    if (['背部'].includes(ex.cat)) {
      return joints.some((j) => ['手肘', '手腕', '下背/腰椎', '前肩/肩袖'].includes(j));
    }
    if (['下肢腿臀'].includes(ex.cat)) {
      return joints.some((j) => ['下背/腰椎', '髖關節/鼠蹊', '膝蓋', '腳踝'].includes(j));
    }
    return false;
  }

  function computeExerciseProgression(ex, plan) {
    const goalObj = DATA.GOALS[plan.goal];
    const baseReps = ex.seconds || (plan.goal === 'mobility' ? 8 : (parseInt(goalObj.reps, 10) || 8));
    const baseKg = calcWorkingWeight(ex, goalObj);
    const prev = findLastDetailedExerciseEntry(ex.id);

    if (!prev) {
      return {
        action: 'init',
        kg: baseKg,
        reps: baseReps,
        lastKg: null,
        lastReps: null,
        lastDate: null,
        badgeClass: 'hold',
        headline: baseKg > 0 ? `首次基準 ${baseKg} kg` : '自重／活動度基準',
        detail: baseKg > 0 ? '尚無此動作歷史紀錄，依 1RM 與目標百分比換算起始重量' : '專注全程核心張力與關節控制'
      };
    }

    const sets = prev.exLog.sets;
    let topSet = sets[0];
    let rpeSum = 0;
    sets.forEach((s) => {
      rpeSum += (Number(s.rpe) || 8);
      if ((s.kg || 0) * (1 + (s.reps || 1) / 30) >= (topSet.kg || 0) * (1 + (topSet.reps || 1) / 30)) {
        topSet = s;
      }
    });
    const avgRpe = Math.round((rpeSum / sets.length) * 10) / 10;
    const lastKg = Number(topSet.kg) || 0;
    const lastReps = Number(topSet.reps) || baseReps;
    const lastFeel = prev.exLog.feel;
    const jointWarn = lastFeel === 'joint' || hasRelatedJointWarning(ex, prev.session.joints);

    const t = currentTelemetry();
    const score = computeReadiness(t);

    // Timed or pure bodyweight exercise progression
    if (ex.seconds || lastKg === 0) {
      const canAddRep = !ex.seconds && !jointWarn && avgRpe <= 8.2 && score >= 70 && t.sleepHours >= 6.8;
      const nextReps = canAddRep ? Math.min(50, lastReps + 1) : lastReps;
      return {
        action: canAddRep ? 'up' : 'hold',
        kg: 0,
        reps: nextReps,
        lastKg: 0,
        lastReps,
        lastDate: prev.session.date,
        badgeClass: canAddRep ? 'up' : 'hold',
        headline: canAddRep ? `漸進 +1 次（${lastReps} → ${nextReps}）` : `維持 ${lastReps} ${ex.seconds ? '秒' : '次'}`,
        detail: `前次 ${prev.session.date.slice(5)} · RPE ${avgRpe}`
      };
    }

    // Weighted exercise progression: Protect/Deload vs Increase (+2.5kg) vs Maintain
    if (jointWarn || avgRpe >= 9.5 || t.sleepHours < 6.0 || score < 52) {
      const reducedKg = Math.max(10, Math.min(lastKg - 2.5, Math.round((lastKg * 0.925) / 2.5) * 2.5));
      return {
        action: 'deload',
        kg: reducedKg,
        reps: lastReps,
        lastKg,
        lastReps,
        lastDate: prev.session.date,
        badgeClass: 'deload',
        headline: `保護降載 ${reducedKg} kg（原 ${lastKg}）`,
        detail: jointWarn ? '前次標記關節緊繃，微降重量保護力線' : '依疲勞與睡眠適度降載'
      };
    }

    const targetSetsMin = Math.max(2, goalObj.sets - 1);
    const readyToProgress = !plan.deload &&
      sets.length >= targetSetsMin &&
      avgRpe <= 8.2 &&
      lastFeel !== 'heavy' &&
      t.sleepHours >= 6.8 &&
      score >= 72;

    if (readyToProgress) {
      const nextKg = Math.round((lastKg + 2.5) * 10) / 10;
      return {
        action: 'up',
        kg: nextKg,
        reps: lastReps,
        lastKg,
        lastReps,
        lastDate: prev.session.date,
        badgeClass: 'up',
        headline: `建議 +2.5 kg（${lastKg} → ${nextKg} kg）`,
        detail: `前次 ${sets.length}×${lastReps} @RPE ${avgRpe}`
      };
    }

    return {
      action: 'hold',
      kg: lastKg,
      reps: lastReps,
      lastKg,
      lastReps,
      lastDate: prev.session.date,
      badgeClass: 'hold',
      headline: `建議維持 ${lastKg} kg × ${lastReps}`,
      detail: `前次 ${prev.session.date.slice(5)} @RPE ${avgRpe}`
    };
  }

  function applyProgressionChoice(exId, targetKg, targetReps) {
    const log = appState.setLogs[exId];
    if (!log) return;
    lockWorkout();
    log.work.forEach((w) => {
      w.kg = targetKg;
      if (targetReps) w.reps = targetReps;
    });
    // Recompute ramp sets if barbell >= 30kg
    let previousKg = 0;
    log.ramp = targetKg >= 30 ? [20, targetKg * 0.5, targetKg * 0.75].flatMap((weight, index) => {
      const rounded = Math.max(20, Math.round(weight / 2.5) * 2.5);
      if (rounded <= previousKg || rounded >= targetKg) return [];
      previousKg = rounded;
      return [{ label: ['空槓', '50%', '75%'][index], kg: rounded, reps: [10, 5, 3][index], done: false }];
    }) : [];
    renderWorkoutTab();
    persistState();
    showToast(`已套用 ${targetKg} kg 至工作組`);
  }

  /* ============================================================
     4. CARDIO DAY & REST DAY WORKFLOWS
     ============================================================ */
  function setCardioProtocol(protoId, skipRender) {
    const p = DATA.CARDIO_PROTOCOLS[protoId];
    if (!p) return;
    appState.cardioDraft = {
      protocol: p.id,
      minutes: p.minutes,
      avgHr: p.targetHr
    };
    if (!skipRender) {
      renderWorkoutTab();
      persistState();
    }
  }

  function stepCardioField(field, delta) {
    if (field === 'minutes') {
      appState.cardioDraft.minutes = clamp((appState.cardioDraft.minutes || 35) + delta, 5, 180);
    } else if (field === 'avgHr') {
      appState.cardioDraft.avgHr = clamp((appState.cardioDraft.avgHr || 135) + delta, 80, 205);
    }
    renderWorkoutTab();
    persistState();
  }

  function updateCardioField(field, val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    if (field === 'minutes') appState.cardioDraft.minutes = clamp(Math.round(n), 5, 180);
    if (field === 'avgHr') appState.cardioDraft.avgHr = clamp(Math.round(n), 80, 205);
    renderWorkoutTab();
    persistState();
  }

  function estimateCardioKcal() {
    const p = DATA.CARDIO_PROTOCOLS[appState.cardioDraft.protocol] || DATA.CARDIO_PROTOCOLS.zone2;
    const weightFactor = (appState.nutrition.weight || 72) / 70;
    const hrFactor = clamp((appState.cardioDraft.avgHr || p.targetHr) / p.targetHr, 0.8, 1.25);
    return Math.round(appState.cardioDraft.minutes * p.kcalPerMin * weightFactor * hrFactor);
  }

  function completeCardioSession() {
    const dec = computeScheduleDecision();
    const p = DATA.CARDIO_PROTOCOLS[appState.cardioDraft.protocol] || DATA.CARDIO_PROTOCOLS.zone2;
    const kcal = estimateCardioKcal();
    const today = getTodayStr();

    // Also include any completed optional core/mobility sets if user checked them off
    const extraEx = getActiveExerciseIds().flatMap((id) => {
      const ex = findExercise(id);
      const sets = (appState.setLogs[id]?.work || []).filter((s) => s.done);
      if (!ex || !sets.length) return [];
      return [{ id: ex.id, name: ex.name, unit: ex.seconds ? '秒' : '次', sets }];
    });

    const extraSummary = extraEx.length
      ? ' ＋ 輔助：' + extraEx.map((e) => `${e.name}(${e.sets.length}組)`).join('、')
      : '';

    appState.history.push({
      id: Date.now(),
      date: today,
      sessionType: 'cardio',
      slotId: dec.activeDay.slotId,
      slotTitle: dec.activeDay.short,
      goalName: `有氧日 · ${p.name}`,
      readiness: computeReadiness(),
      hrv: appState.telemetry.hrv,
      doneSets: 1 + extraEx.reduce((s, e) => s + e.sets.length, 0),
      totalVolume: 0,
      volumeType: 'external',
      rating: 5,
      joints: ['無不適'],
      note: `時長 ${appState.cardioDraft.minutes} 分鐘 · 平均心率 ${appState.cardioDraft.avgHr} bpm · 預估消耗 ${kcal} kcal`,
      summary: `${p.name} ${appState.cardioDraft.minutes} 分鐘 (HR ${appState.cardioDraft.avgHr} bpm / 約 ${kcal} kcal)${extraSummary}`,
      exercises: extraEx
    });

    clearWorkout();
    appState.manualSlotId = null;
    renderAll();
    persistState();
    showToast(`✓ 已完成今日有氧紀錄（約消耗 ${kcal} kcal），明日將自動推進至下一訓練日！`);
  }

  function completeRestDayCheckIn() {
    const dec = computeScheduleDecision();
    const today = getTodayStr();

    appState.history.push({
      id: Date.now(),
      date: today,
      sessionType: 'rest',
      slotId: dec.activeDay.slotId,
      slotTitle: dec.activeDay.short,
      goalName: '休息與超量恢復日',
      readiness: computeReadiness(),
      hrv: appState.telemetry.hrv,
      doneSets: 0,
      totalVolume: 0,
      volumeType: 'external',
      rating: 5,
      joints: ['無不適'],
      note: `昨晚睡眠 ${appState.telemetry.sleepHours} hr · 完成神經與肌肉超量恢復打卡`,
      summary: '執行完全休息／輕度筋膜放鬆與營養回充',
      exercises: []
    });

    clearWorkout();
    appState.manualSlotId = null;
    renderAll();
    persistState();
    showToast('✓ 已完成休息日打卡！明日將依恢復狀態自動排入下一主項訓練');
  }

  /* ============================================================
     5. BUILT-IN NUTRITION ARITHMETIC CALCULATOR (+ / - / * / /)
     ============================================================ */
  function evaluateMathExpr(rawExpr) {
    const cleaned = String(rawExpr ?? '')
      .replace(/[＋]/g, '+')
      .replace(/[－−–]/g, '-')
      .replace(/[×✕xX]/g, '*')
      .replace(/[÷]/g, '/')
      .replace(/[^0-9.+\-*/]/g, '');

    if (!cleaned) return 0;

    // Tokenize numbers and operators (+, -, *, /) safely without eval()
    const tokens = [];
    let numBuf = '';
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if ((ch >= '0' && ch <= '9') || ch === '.') {
        if (ch === '.' && numBuf.includes('.')) continue;
        numBuf += ch;
      } else if ('+-*/'.includes(ch)) {
        if (numBuf === '' && (ch === '+' || ch === '-') && (tokens.length === 0 || typeof tokens[tokens.length - 1] === 'string')) {
          numBuf = ch;
        } else {
          if (numBuf !== '' && numBuf !== '+' && numBuf !== '-') {
            tokens.push(Number(numBuf));
          }
          numBuf = '';
          if (tokens.length > 0 && typeof tokens[tokens.length - 1] === 'number') {
            tokens.push(ch);
          }
        }
      }
    }
    if (numBuf !== '' && numBuf !== '+' && numBuf !== '-') {
      tokens.push(Number(numBuf));
    }
    while (tokens.length > 0 && typeof tokens[tokens.length - 1] === 'string') {
      tokens.pop();
    }
    if (tokens.length === 0) return 0;

    // Pass 1: * and /
    const pass1 = [tokens[0]];
    for (let i = 1; i < tokens.length; i += 2) {
      const op = tokens[i];
      const nextVal = tokens[i + 1];
      if (!Number.isFinite(nextVal)) break;
      if (op === '*') {
        pass1[pass1.length - 1] = pass1[pass1.length - 1] * nextVal;
      } else if (op === '/') {
        pass1[pass1.length - 1] = nextVal === 0 ? pass1[pass1.length - 1] : pass1[pass1.length - 1] / nextVal;
      } else {
        pass1.push(op, nextVal);
      }
    }

    // Pass 2: + and -
    let acc = pass1[0];
    for (let i = 1; i < pass1.length; i += 2) {
      const op = pass1[i];
      const nextVal = pass1[i + 1];
      if (op === '+') acc += nextVal;
      if (op === '-') acc -= nextVal;
    }

    if (!Number.isFinite(acc)) return 0;
    return Math.max(0, Math.round(acc * 10) / 10);
  }

  const MEAL_NAMES = {
    breakfast: '早餐實攝',
    lunch: '午餐實攝',
    dinner: '晚餐實攝',
    peri: '訓練前後加餐'
  };

  function openCalcModal(mealKey, fieldKey) {
    calcMealKey = MEAL_NAMES[mealKey] ? mealKey : 'breakfast';
    calcFieldKey = fieldKey === 'protein' ? 'protein' : 'kcal';
    const curMeals = mealsForDate();
    const startVal = curMeals[calcMealKey]?.[calcFieldKey] || 0;
    calcExpression = String(startVal);
    renderCalcModalUI();
    const modal = document.getElementById('calc-modal');
    if (modal) modal.classList.add('open');
  }

  function closeCalcModal() {
    const modal = document.getElementById('calc-modal');
    if (modal) modal.classList.remove('open');
  }

  function switchCalcTarget(mealKey, fieldKey) {
    // Auto-save current expression before switching if user had something evaluated
    calcMealKey = mealKey;
    calcFieldKey = fieldKey;
    const curMeals = mealsForDate();
    calcExpression = String(curMeals[calcMealKey]?.[calcFieldKey] || 0);
    renderCalcModalUI();
  }

  function pressCalcKey(key) {
    if (key === 'CLEAR') {
      calcExpression = '0';
    } else if (key === 'BACK') {
      calcExpression = calcExpression.length > 1 ? calcExpression.slice(0, -1) : '0';
    } else if ('+-*/'.includes(key)) {
      if ('+-*/'.includes(calcExpression.slice(-1))) {
        calcExpression = calcExpression.slice(0, -1) + key;
      } else {
        calcExpression += key;
      }
    } else if (key === '.') {
      const parts = calcExpression.split(/[+\-*/]/);
      const lastNum = parts[parts.length - 1];
      if (!lastNum.includes('.')) calcExpression += '.';
    } else {
      if (calcExpression === '0') calcExpression = key;
      else calcExpression += key;
    }
    renderCalcModalUI();
  }

  function addCalcQuickDelta(deltaStr) {
    if (calcExpression === '0' && deltaStr.startsWith('+')) {
      calcExpression = deltaStr.slice(1);
    } else {
      calcExpression += deltaStr;
    }
    renderCalcModalUI();
  }

  function renderCalcModalUI() {
    const unit = calcFieldKey === 'kcal' ? 'kcal' : 'g';
    const fieldTitle = calcFieldKey === 'kcal' ? '熱量 (kcal)' : '蛋白質 (g)';
    const titleEl = document.getElementById('calc-target-title');
    if (titleEl) titleEl.textContent = `${MEAL_NAMES[calcMealKey]} · ${fieldTitle}`;

    const targetsWrap = document.getElementById('calc-target-chips');
    if (targetsWrap) {
      const items = [];
      ['breakfast', 'lunch', 'dinner', 'peri'].forEach((mk) => {
        const shortM = MEAL_NAMES[mk].slice(0, 2);
        items.push({ mk, fk: 'kcal', lbl: `${shortM}熱量` });
        items.push({ mk, fk: 'protein', lbl: `${shortM}蛋白` });
      });
      targetsWrap.innerHTML = items.map((it) => {
        const active = it.mk === calcMealKey && it.fk === calcFieldKey;
        return `<button type="button" class="filter-chip ${active ? 'active' : ''}" onclick="FitFlow.switchCalcTarget('${it.mk}', '${it.fk}')">${it.lbl}</button>`;
      }).join('');
    }

    const quickWrap = document.getElementById('calc-quick-deltas');
    if (quickWrap) {
      const deltas = calcFieldKey === 'kcal'
        ? [
            { lbl: '+50 kcal', d: '+50' },
            { lbl: '+100 kcal', d: '+100' },
            { lbl: '+165 雞胸', d: '+165' },
            { lbl: '+280 白飯', d: '+280' },
            { lbl: '−50 少吃', d: '-50' },
            { lbl: '−100 少飯', d: '-100' }
          ]
        : [
            { lbl: '+7g (1顆蛋)', d: '+7' },
            { lbl: '+14g (豆漿)', d: '+14' },
            { lbl: '+25g (乳清)', d: '+25' },
            { lbl: '+33g (雞胸)', d: '+33' },
            { lbl: '−5g', d: '-5' }
          ];
      quickWrap.innerHTML = deltas.map((x) =>
        `<button type="button" class="filter-chip" onclick="FitFlow.addCalcQuickDelta('${x.d}')">${x.lbl}</button>`
      ).join('');
    }

    const prettyExpr = calcExpression
      .replace(/\*/g, ' × ')
      .replace(/\//g, ' ÷ ')
      .replace(/\+/g, ' + ')
      .replace(/-/g, ' − ');
    const val = evaluateMathExpr(calcExpression);

    const fEl = document.getElementById('calc-formula-display');
    const rEl = document.getElementById('calc-result-display');
    if (fEl) fEl.textContent = prettyExpr || '0';
    if (rEl) rEl.textContent = `= ${Math.round(val)} ${unit}`;
  }

  function applyCalcResult(closeAfter) {
    const val = Math.round(evaluateMathExpr(calcExpression));
    const maxBound = calcFieldKey === 'kcal' ? 4000 : 400;
    const clamped = clamp(val, 0, maxBound);
    const meals = mealsForDate(true);
    if (!meals[calcMealKey]) meals[calcMealKey] = { kcal: 0, protein: 0 };
    meals[calcMealKey][calcFieldKey] = clamped;
    calcExpression = String(clamped);

    renderNutritionTab();
    renderCalcModalUI();
    persistState();

    if (closeAfter) {
      closeCalcModal();
      showToast(`已寫入 ${MEAL_NAMES[calcMealKey]}：${clamped} ${calcFieldKey === 'kcal' ? 'kcal' : 'g'}`);
    } else {
      showToast(`已更新為 ${clamped}，可點上方標籤切換下一餐繼續算！`);
    }
  }

  /* ============================================================
     6. COMBINED EXERCISE CATALOG & BIOMECHANICAL IK RENDERER
     ============================================================ */
  function getAllExercises() {
    const customList = (appState.userExercises || []).map((u) => {
      const tplId = DATA.CATEGORY_TEMPLATE_MAP[u.cat] || 'back_squat';
      const tplEx = DATA.EXERCISES.find((e) => e.id === tplId) || DATA.EXERCISES[0];
      return Object.assign({}, u, {
        isCustom: true,
        modelRefId: tplEx.id,
        poseStart: u.poseStart || tplEx.poseStart,
        poseEnd: u.poseEnd || tplEx.poseEnd
      });
    });
    return DATA.EXERCISES.concat(customList);
  }

  function findExercise(exId) {
    return getAllExercises().find((e) => e.id === exId);
  }

  function getModelDetail(ex) {
    return DATA.MODEL_DETAILS[ex.id] || DATA.MODEL_DETAILS[ex.modelRefId] || DATA.MODEL_DETAILS.back_squat;
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const pointAt = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  function movementLabels(ex) {
    const model = getModelDetail(ex);
    return model.phase || (model.lowering ? ['控制下放', '發力回到起點'] : ['向終點移動', '控制回到起點']);
  }

  function solveLimb(root, tip, guide, firstLength, secondLength) {
    const raw = distance(root, tip);
    const span = clamp(raw, Math.abs(firstLength - secondLength) + 0.01, firstLength + secondLength - 0.01);
    const x = raw ? (tip[0] - root[0]) / raw : 1;
    const y = raw ? (tip[1] - root[1]) / raw : 0;
    const along = (firstLength ** 2 - secondLength ** 2 + span ** 2) / (2 * span);
    const side = (guide[1] - root[1]) * x - (guide[0] - root[0]) * y < 0 ? -1 : 1;
    const bend = Math.sqrt(Math.max(0, firstLength ** 2 - along ** 2)) * side;
    return [
      [root[0] + x * along - y * bend, root[1] + y * along + x * bend],
      [root[0] + x * span, root[1] + y * span]
    ];
  }

  function limbLengths(a, b, root, mid, tip) {
    const first = (distance(a[root], a[mid]) + distance(b[root], b[mid])) / 2;
    const second = (distance(a[mid], a[tip]) + distance(b[mid], b[tip])) / 2;
    const reach = Math.max(distance(a[root], a[tip]), distance(b[root], b[tip]));
    const scale = Math.max(1, (reach + 0.1) / (first + second));
    return [first * scale, second * scale];
  }

  function buildModelPose(exercise, t) {
    const a = exercise.poseStart;
    const b = exercise.poseEnd;
    const model = getModelDetail(exercise);
    const pose = Object.fromEntries(
      ['head', 'sh', 'el', 'wr', 'hip', 'knee', 'ank'].map((key) => [key, pointAt(a[key], b[key], t)])
    );
    if (model.fixedGrip) pose.wr = a.wr.slice();

    const arm = limbLengths(a, b, 'sh', 'el', 'wr');
    const leg = model.leg || limbLengths(a, b, 'hip', 'knee', 'ank');

    if (model.fixedGrip) [pose.el, pose.sh] = solveLimb(pose.wr, pose.sh, pose.el, arm[1], arm[0]);
    else [pose.el, pose.wr] = solveLimb(pose.sh, pose.wr, pose.el, ...arm);

    if (model.kneeSupport) {
      pose.knee = a.knee.slice();
      pose.ank = a.ank.slice();
      const dx = pose.hip[0] - pose.knee[0];
      const dy = pose.hip[1] - pose.knee[1];
      const scale = leg[0] / Math.hypot(dx, dy);
      pose.hip = [pose.knee[0] + dx * scale, pose.knee[1] + dy * scale];
    } else if (model.ground && distance(a.ank, b.ank) === 0) {
      [pose.knee, pose.hip] = solveLimb(pose.ank, pose.hip, pose.knee, leg[1], leg[0]);
    } else {
      [pose.knee, pose.ank] = solveLimb(pose.hip, pose.ank, pose.knee, ...leg);
    }

    pose.head = [
      pose.sh[0] + lerp(a.head[0] - a.sh[0], b.head[0] - b.sh[0], t),
      pose.sh[1] + lerp(a.head[1] - a.sh[1], b.head[1] - b.sh[1], t)
    ];

    if (model.rearFoot) {
      pose.otherAnkle = model.rearFoot;
      [pose.otherKnee] = solveLimb(model.rearFoot, pose.hip, [49, 111], leg[1], leg[0]);
    } else if (model.freeLeg) {
      const foot = pointAt(model.freeLeg[0], model.freeLeg[1], t);
      [pose.otherKnee, pose.otherAnkle] = solveLimb(pose.hip, foot, [pose.hip[0] + 22, foot[1] - 1], ...leg);
    } else if (exercise.id === 'one_arm_pushup' || exercise.modelRefId === 'one_arm_pushup') {
      pose.otherKnee = [pose.knee[0] - 7, pose.knee[1] + 3];
      pose.otherAnkle = [pose.ank[0] - 13, pose.ank[1]];
    }
    return pose;
  }

  let svgMarkerSeq = 0;
  function drawExercise(exercise, t, options = {}) {
    const model = getModelDetail(exercise);
    const refId = exercise.modelRefId || exercise.id;
    const pose = buildModelPose(exercise, t);
    const [head, shoulder, elbow, hand, hip, knee, ankle] = [pose.head, pose.sh, pose.el, pose.wr, pose.hip, pose.knee, pose.ank];
    const line = (p1, p2) => `<path d="M${p1.join(' ')}L${p2.join(' ')}"/>`;
    const path = (points) => `<path d="M${points.map((p) => p.join(' ')).join('L')}"/>`;
    const dot = (p, r) => `<circle cx="${p[0]}" cy="${p[1]}" r="${r}"/>`;
    const foot = (p, direction = model.wall ? -1 : 1) => path([[p[0] - 3 * direction, p[1]], p, [p[0] + 8 * direction, p[1]]]);
    const bench = {
      bench: [[[44, 83], [102, 83]], [[56, 83], [56, 115]], [[92, 83], [92, 115]]],
      incline: [[[49, 56], [82, 91], [99, 91]], [[81, 91], [81, 116]]],
      leg_press: [[[48, 88], [73, 104], [93, 105]], [[61, 101], [61, 117]], [[104, 83], [151, 40]]],
      pulldown: [[[70, 90], [90, 90]], [[79, 90], [79, 118]], [[91, 88], [103, 88]]],
      row: [[[42, 86], [112, 86]], [[54, 86], [54, 118]], [[105, 86], [105, 118]]],
      seated: [[[70, 77], [93, 77]], [[77, 77], [77, 112]], [[69, 46], [69, 77]]]
    };

    let supports = model.ground ? line([15, model.ground + 2], [145, model.ground + 2]) : '';
    supports += (bench[model.seat] || []).map(path).join('');
    if (model.rearFoot) supports += path([[30, 118], [30, 90], [54, 90], [54, 118]]);
    if (model.wall) supports += line([model.wall, 8], [model.wall, 116]);
    if (model.fixedGrip === 'hang') supports += path([[44, 12], [44, hand[1]], [116, hand[1]], [116, 12]]);
    if (model.fixedGrip === 'dips') supports += path([[65, 113], [65, hand[1]], [94, hand[1]], [94, 113]]);
    if (model.seat === 'roller') supports += dot([61, 103], 7);
    if (refId === 'one_arm_db_row') supports += path([shoulder, [103, 70], [103, 86]]);

    const kind = exercise.poseStart.eq;
    let equipment = '';
    if (model.anchor) {
      equipment = `<g stroke-dasharray="2.5 2">${line(model.anchor, refId === 'hip_capsule_mob' ? hip : hand)}</g>${dot(model.anchor, 2.4)}`;
      if (refId !== 'hip_capsule_mob') equipment += dot(hand, 2);
    } else if (kind === 'barbell') {
      const grip = model.rack ? [shoulder[0] + model.rack[0], shoulder[1] + model.rack[1]] : hand;
      equipment = line([grip[0] - 11, grip[1]], [grip[0] + 11, grip[1]]);
      const plate = refId === 'conv_deadlift' ? 8.5 : 3.6;
      equipment += dot([grip[0] - 9, grip[1]], plate) + dot([grip[0] + 9, grip[1]], plate);
    } else if (kind === 'db') {
      const dumbbell = ([x, y]) => line([x - 5, y], [x + 5, y]) + dot([x - 5, y], 2.3) + dot([x - 5 + 10, y], 2.3);
      equipment = dumbbell(hand);
      if (model.mirrorArms) equipment += dumbbell([2 * shoulder[0] - hand[0], hand[1]]);
    } else if (model.seat === 'leg_press') {
      equipment = line([ankle[0] - 8, ankle[1] - 9], [ankle[0] + 9, ankle[1] + 9]);
    } else if (refId === 'ab_wheel') {
      equipment = line(hand, [hand[0], 113]) + dot([hand[0], 113], 6);
    }

    const shadowArm = model.mirrorArms ? path([shoulder, [2 * shoulder[0] - elbow[0], elbow[1]], [2 * shoulder[0] - hand[0], hand[1]]]) : '';
    const shadowLeg = pose.otherAnkle ? path([hip, pose.otherKnee, pose.otherAnkle]) + foot(pose.otherAnkle) : '';
    const highlight = exercise.poseStart.muscle.map((value, index) => lerp(value, exercise.poseEnd.muscle[index], t));
    const arrow = exercise.poseStart.arrow;
    const marker = `motion-${++svgMarkerSeq}`;
    const from = options.reverse ? arrow.slice(2, 4) : arrow.slice(0, 2);
    const to = options.reverse ? arrow.slice(0, 2) : arrow.slice(2, 4);
    const direction = `<defs><marker id="${marker}" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="var(--primary)"/></marker></defs>
      <path d="M${from.join(' ')}L${to.join(' ')}" stroke="var(--primary)" stroke-width="1.3" stroke-dasharray="2 2" marker-end="url(#${marker})"/>`;

    const fault = exercise.poseEnd.fault;
    const faultMarkup = options.showFault && fault && pose[fault.joint] ? `<g stroke="var(--error)" fill="none" stroke-width="1.8">
      ${dot(pose[fault.joint], 6)}
      <path stroke-dasharray="2 2" d="M${pose[fault.joint].join(' ')}l${fault.dx} ${fault.dy}"/>
      </g><text x="80" y="137" text-anchor="middle" fill="var(--error)" font-size="8" font-weight="600">${escapeHtml(fault.label)}</text>` : '';
    const label = t === 0 ? '起始姿勢' : t === 1 ? '終點姿勢' : '動作示範';

    return `<svg viewBox="0 0 160 142" width="${options.width || 136}" height="${options.height || 112}"
      style="max-width:100%" role="img" aria-label="${escapeHtml(exercise.name)}：${label}">
      <g fill="none" stroke="var(--outline)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${supports}</g>
      <ellipse cx="${highlight[0]}" cy="${highlight[1]}" rx="${highlight[2]}" ry="${highlight[3]}"
        fill="var(--cyan-tint)" transform="rotate(${highlight[4]} ${highlight[0]} ${highlight[1]})"/>
      ${direction}
      <g fill="none" stroke="var(--on-surface)" stroke-linecap="round" stroke-linejoin="round">
        <g opacity=".44" stroke-width="3">${shadowLeg}${shadowArm}</g>
        <path d="M${shoulder.join(' ')}L${hip.join(' ')}" stroke-width="8"/>
        <g stroke-width="3.4">${path([hip, knee, ankle])}${path([shoulder, elbow, hand])}${line(shoulder, head)}${foot(ankle)}</g>
        <g fill="var(--surface-container-high)" stroke-width="1.7">${dot(head, 6.2)}</g>
      </g>
      <g fill="var(--tertiary)">${[shoulder, hip, knee, elbow].map((p) => dot(p, 1.8)).join('')}</g>
      <g fill="none" stroke="var(--data-3)" stroke-width="2.2" stroke-linecap="round">${equipment}</g>
      ${faultMarkup}
    </svg>`;
  }

  function getExerciseLastPerformance(exId) {
    const found = findLastDetailedExerciseEntry(exId);
    if (!found) return null;
    let topSet = found.exLog.sets[0];
    found.exLog.sets.forEach((s) => {
      if ((s.kg || 0) * (1 + (s.reps || 1) / 30) > (topSet.kg || 0) * (1 + (topSet.reps || 1) / 30)) {
        topSet = s;
      }
    });
    const e1rm = topSet.kg > 0 ? Math.round(topSet.kg * (1 + topSet.reps / 30)) : 0;
    return {
      date: found.session.date,
      kg: topSet.kg,
      reps: topSet.reps,
      rpe: topSet.rpe || 8,
      e1rm,
      feel: found.exLog.feel || null
    };
  }

  /* ============================================================
     7. NAVIGATION, LANDSCAPE SIMULATOR & TOAST
     ============================================================ */
  function switchTab(tabId, skipSave) {
    syncMealDates();
    appState.activeTab = tabId;
    if (tabId === 'nutrition') renderNutritionTab();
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
    if (!appState.desktopFrame) appState.desktopLandscape = false;
    applyDesktopFrameClass();
    requestAnimationFrame(() => {
      renderHistoryTrendChart();
      renderTelemetryChart();
    });
    persistState();
  }

  function toggleDesktopLandscape() {
    appState.desktopFrame = true;
    appState.desktopLandscape = !appState.desktopLandscape;
    applyDesktopFrameClass();
    requestAnimationFrame(() => {
      renderHistoryTrendChart();
      renderTelemetryChart();
    });
    persistState();
    showToast(appState.desktopLandscape ? '已切換為 iPhone 17 橫放雙欄分割顯示' : '已切換回 iPhone 17 直放單手顯示');
  }

  function applyDesktopFrameClass() {
    document.body.classList.toggle('iphone17-frame-mode', !!appState.desktopFrame);
    document.body.classList.toggle('desktop-landscape-sim', !!(appState.desktopFrame && appState.desktopLandscape));
    const btn = document.getElementById('toggle-frame-btn');
    if (btn) {
      btn.textContent = appState.desktopFrame ? '全寬檢視' : '機身預覽';
    }
    const orientBtn = document.getElementById('toggle-orient-btn');
    if (orientBtn) {
      orientBtn.textContent = appState.desktopLandscape ? '切換直放' : '切換橫放';
      orientBtn.classList.toggle('btn-primary', !!appState.desktopLandscape);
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
    toastTimer = setTimeout(() => banner.classList.remove('show'), 2700);
  }

  /* ============================================================
     8. SCREEN WAKE LOCK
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
        showToast('已開啟螢幕常亮，橫放看圖解或組間不暗屏');
      }
    } catch (e) {
      showToast('無法啟用螢幕常亮（低耗電模式下可能受限）');
    }
  }

  /* ============================================================
     9. READINESS SCORE & TELEMETRY DISPLAYS
     ============================================================ */
  function currentTelemetry() {
    return simulatedTelemetry || appState.telemetry;
  }

  function computeReadiness(t = currentTelemetry()) {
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
      return { mode: 'normal', factor: 1.0, label: '可漸進增重', chipClass: 'sage', title: '睡眠與準備度極佳 — 執行漸進超負荷' };
    }
    if (score >= 50) {
      return { mode: 'deload', factor: 0.8, label: '維持重量/微減組', chipClass: 'amber', title: '中度疲勞 — 維持原重量並減少 1 組工作組' };
    }
    return { mode: 'recovery', factor: 0.5, label: '保護改排恢復', chipClass: 'error', title: '睡眠或恢復不足 — AI 介入保護排課' };
  }

  function updateTelemetryDisplays() {
    const t = currentTelemetry();
    const score = computeReadiness(t);
    const reg = getRegulationMode(score);

    const hdrVal = document.getElementById('header-readiness-val');
    if (hdrVal) {
      hdrVal.textContent = String(score);
      hdrVal.style.color = score >= 75 ? 'var(--primary)' : score >= 50 ? 'var(--warning)' : 'var(--error)';
    }
    const hdrSleep = document.getElementById('header-sleep-mini');
    if (hdrSleep) {
      hdrSleep.textContent = `🌙 ${t.sleepHours}h`;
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

    const minutes = Math.round(t.sleepHours * 60);
    setTxt('stage-duration', `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分`);

    const srcText = simulatedTelemetry
      ? '模擬預覽'
      : appState.telemetryDate === getTodayStr()
        ? `${appState.telemetry.syncSource || '今日已載入'}`
        : '基準值';
    setTxt('telemetry-source', srcText);
    setTxt('sleep-sync-badge-line', `昨晚睡眠 ${t.sleepHours} 小時 · 準備度 ${score}`);

    const morningPrompt = document.getElementById('morning-sleep-prompt');
    const morningLbl = document.getElementById('morning-sleep-prompt-label');
    if (morningPrompt) {
      const needsTodaySleep = !simulatedTelemetry && appState.telemetryDate !== getTodayStr();
      morningPrompt.style.display = needsTodaySleep ? 'flex' : 'none';
      if (needsTodaySleep && morningLbl && !pendingShortcutReturn) {
        morningPrompt.style.background = 'rgba(10, 132, 255, 0.14)';
        morningLbl.style.color = 'var(--ios-blue)';
        morningLbl.textContent = '🌙 今日睡眠未載入';
      }
    }
    updateShortcutReturnUI();

    const toggleEl = document.getElementById('auto-reg-toggle');
    const boxEl = document.getElementById('auto-reg-box');
    if (toggleEl && boxEl) {
      toggleEl.classList.toggle('done', !!t.autoRegulate);
      toggleEl.setAttribute('aria-pressed', String(!!t.autoRegulate));
      boxEl.textContent = t.autoRegulate ? '✓' : '';
    }

    setTxt('reg-status-title', appState.session ? '本次訓練已開練鎖定，維持當次課表' : reg.title);
    const chip = document.getElementById('reg-status-chip');
    if (chip) {
      chip.textContent = appState.session ? '進行中鎖定' : reg.label;
      chip.className = `status-chip ${reg.chipClass}`;
    }
    setTxt('reg-status-desc', `生理指標：睡眠 ${t.sleepHours} hr · Body Battery ${t.bodyBattery} · HRV ${t.hrv} ms · RHR ${t.rhr} bpm · 痠痛 ${t.doms}/10`);

    // Render recent 5 days sleep mini log
    const miniSleep = document.getElementById('sleep-history-mini-list');
    if (miniSleep) {
      const entries = Object.entries(appState.telemetryHistory || {})
        .sort((a, b) => b[0].localeCompare(a[0]))
        .slice(0, 5);
      if (entries.length === 0) {
        miniSleep.innerHTML = `<span class="data-label">尚無跨日睡眠歷史紀錄；設定 Apple 健康捷徑或調整上方數值後將自動累積。</span>`;
      } else {
        miniSleep.innerHTML = `<div class="data-label" style="color:var(--primary);">最近睡眠與準備度紀錄：</div>` +
          entries.map(([d, e]) =>
            `<div class="data-label" style="display:flex; justify-content:space-between;">
              <span>${escapeHtml(d)} (${escapeHtml(e.source || '紀錄')})</span>
              <span class="mono-num">睡眠 ${e.sleepHours ?? '—'}h · HRV ${e.hrv}ms · R:${e.score}</span>
            </div>`
          ).join('');
      }
    }
  }

  function updateTelemetryValue(key, value) {
    if (value === '' || !Number.isFinite(Number(value))) return;
    const bounds = { bodyBattery: [5, 100], hrv: [10, 150], sleepHours: [3, 12], rhr: [38, 95], doms: [1, 10] };
    simulatedTelemetry = null;
    appState.telemetry[key] = clamp(value, ...bounds[key]);
    appState.telemetry.syncSource = '手動登記';
    appState.telemetryDate = getTodayStr();
    appState.telemetryHistory[appState.telemetryDate] = {
      score: computeReadiness(),
      hrv: appState.telemetry.hrv,
      sleepHours: appState.telemetry.sleepHours,
      source: '手動登記'
    };
    if (!appState.session) appState.setLogs = {};
    syncControlsFromState(true);
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    persistState();
  }

  function syncTelemetrySlider(key, val) {
    const map = { bb: 'bodyBattery', hrv: 'hrv', doms: 'doms' };
    if (map[key]) updateTelemetryValue(map[key], val);
  }

  function syncTelemetryNumber(key, val) {
    const map = { sleep: 'sleepHours', rhr: 'rhr' };
    if (map[key]) updateTelemetryValue(map[key], val);
  }

  function toggleAutoRegulate() {
    appState.telemetry.autoRegulate = !appState.telemetry.autoRegulate;
    if (simulatedTelemetry) simulatedTelemetry.autoRegulate = appState.telemetry.autoRegulate;
    if (!appState.session) appState.setLogs = {};
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
  }

  function applyTelemetryPreset(preset) {
    const values = {
      optimal: { bodyBattery: 88, hrv: 76, sleepHours: 7.8, rhr: 52, doms: 2 },
      fatigued: { bodyBattery: 52, hrv: 50, sleepHours: 6.1, rhr: 61, doms: 6 },
      recovery: { bodyBattery: 26, hrv: 34, sleepHours: 4.8, rhr: 68, doms: 8 }
    };
    simulatedTelemetry = Object.assign({}, appState.telemetry, values[preset] || values.optimal);
    if (!appState.session) appState.setLogs = {};
    syncControlsFromState(true);
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    showToast('已套用模擬預覽（課表與建議重量已即時聯動預覽）');
  }

  function clearTelemetryPreset() {
    simulatedTelemetry = null;
    if (!appState.session) appState.setLogs = {};
    syncControlsFromState(true);
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    showToast('已結束模擬，恢復真實睡眠與恢復設定');
  }

  /* ============================================================
     10. ZERO-CDN RETINA CANVAS CHART ENGINE
     ============================================================ */
  function drawDualLineChart(canvas, labels, seriesA, seriesB) {
    if (!canvas || !canvas.parentElement) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(250, rect.width || 340);
    const height = Math.max(170, rect.height || 200);
    const dpr = window.devicePixelRatio || 2;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 28, right: 14, bottom: 28, left: 42 };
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

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#8e8e93';
    ctx.font = '11px -apple-system, SF Pro Text, ui-monospace, sans-serif';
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

    ctx.textAlign = 'center';
    labels.forEach((lbl, idx) => {
      if (labels.length > 7 && idx % 2 !== 0 && idx !== labels.length - 1) return;
      ctx.fillText(lbl, xFor(idx), height - 8);
    });

    function plotSeries(s, fillArea) {
      if (!s || !s.data.length) return;
      const pts = s.data.map((v, i) => Number.isFinite(v) ? [xFor(i), yFor(v)] : null);
      const validPts = pts.filter(Boolean);
      if (!validPts.length) return;

      if (fillArea && validPts.length > 1) {
        const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
        const topTint = s.color === '#30d158' ? 'rgba(48, 209, 88, 0.24)' : 'rgba(50, 173, 230, 0.24)';
        grad.addColorStop(0, topTint);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.beginPath();
        ctx.moveTo(validPts[0][0], pad.top + plotH);
        validPts.forEach((p) => ctx.lineTo(p[0], p[1]));
        ctx.lineTo(validPts[validPts.length - 1][0], pad.top + plotH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      ctx.beginPath();
      let started = false;
      pts.forEach((p) => {
        if (!p) {
          started = false;
          return;
        }
        if (!started) {
          ctx.moveTo(p[0], p[1]);
          started = true;
        } else {
          ctx.lineTo(p[0], p[1]);
        }
      });
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      validPts.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#1c1c1e';
        ctx.fill();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }

    plotSeries(seriesA, true);
    if (seriesB) plotSeries(seriesB, false);

    ctx.textAlign = 'left';
    ctx.font = '600 11px -apple-system, SF Pro Text, Noto Sans TC, sans-serif';
    ctx.fillStyle = seriesA.color;
    ctx.fillText(`● ${seriesA.label}`, pad.left, 15);
    if (seriesB) {
      ctx.fillStyle = seriesB.color;
      ctx.fillText(`● ${seriesB.label}`, pad.left + 120, 15);
    }
  }

  function renderTelemetryChart() {
    const canvas = document.getElementById('telemetryChart');
    if (!canvas) return;

    const days = Array.from({ length: 7 }, (_, idx) => {
      const d = new Date();
      d.setDate(d.getDate() + idx - 6);
      const key = getTodayStr(d);
      return { key, entry: appState.telemetryHistory[key] };
    });

    if (days.some((d) => d.entry)) {
      const labels = days.map((d) => d.key.slice(5).replace('-', '/'));
      const scores = days.map((d) => d.entry ? d.entry.score : NaN);
      const hrvs = days.map((d) => d.entry ? d.entry.hrv : NaN);
      drawDualLineChart(
        canvas,
        labels,
        { label: '準備度', data: scores, color: '#30d158' },
        { label: 'HRV (ms)', data: hrvs, color: '#32ade6' }
      );
      return;
    }

    const score = computeReadiness();
    const hrv = currentTelemetry().hrv;
    drawDualLineChart(
      canvas,
      ['D-6', 'D-5', 'D-4', 'D-3', 'D-2', '昨日', '今日'],
      { label: '準備度', data: [78, 82, 74, 69, 75, 81, score], color: '#30d158' },
      { label: 'HRV (ms)', data: [66, 70, 63, 58, 64, 69, hrv], color: '#32ade6' }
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
          ? `已累積 ${entries.length} 筆體重紀錄`
          : '於「營養」分頁點擊「儲存今日體重與飲食」即可累積曲線';
      }
      drawDualLineChart(canvas, labels, { label: '體重 (kg)', data: weights, color: '#32ade6' }, null);
      return;
    }

    const strengthSessions = appState.history.filter((h) => h.sessionType !== 'rest' && h.sessionType !== 'cardio').slice(-10);
    if (strengthSessions.length === 0) {
      if (emptyHint) emptyHint.textContent = '完成首次訓練後將自動繪製總訓練量曲線';
      drawDualLineChart(canvas, ['尚未記錄'], { label: '總訓練量 (kg)', data: [0], color: '#30d158' }, null);
      return;
    }
    if (emptyHint) emptyHint.textContent = `最近 ${strengthSessions.length} 次重訓總量變化`;
    const labels = strengthSessions.map((s) => s.date.slice(5));
    const vols = strengthSessions.map((s) => s.totalVolume || 0);
    drawDualLineChart(canvas, labels, { label: '總訓練量 (kg)', data: vols, color: '#30d158' }, null);
  }

  /* ============================================================
     11. WORKOUT TAB RENDERER (Adaptive Schedule + Landscape Split Cards)
     ============================================================ */
  function workoutPlan() {
    if (appState.session) return appState.session;
    const dec = computeScheduleDecision();
    const activeDay = dec.activeDay;
    const mode = getRegulationMode(computeReadiness()).mode;

    let defaultExList = activeDay.exercises;
    if (activeDay.type === 'goal_strength' || !defaultExList || defaultExList.length === 0) {
      defaultExList = DATA.GOALS[appState.goal].exercises;
    }

    const goalKey = activeDay.type === 'rest' ? 'mobility' : appState.goal;

    return {
      goal: goalKey,
      slotId: activeDay.slotId,
      slotTitle: activeDay.short,
      dayType: activeDay.type === 'goal_strength' ? 'strength' : activeDay.type,
      deload: mode === 'deload' || (mode === 'recovery' && appState.ignoreSleepDeferral),
      exercises: (Array.isArray(appState.customExercises) && appState.customExercises.length > 0)
        ? appState.customExercises
        : defaultExList
    };
  }

  function getActiveExerciseIds() {
    return workoutPlan().exercises;
  }

  function lockWorkout() {
    if (appState.session) return;
    const plan = workoutPlan();
    appState.session = {
      goal: plan.goal,
      slotId: plan.slotId,
      slotTitle: plan.slotTitle,
      dayType: plan.dayType,
      deload: plan.deload,
      exercises: plan.exercises.slice(),
      date: getTodayStr(),
      readiness: computeReadiness(appState.telemetry)
    };
  }

  function clearWorkout() {
    appState.session = null;
    appState.setLogs = {};
    appState.warmupDone = [];
    appState.todayExFeel = {};
    stopRestTimer();
  }

  function hasCompletedWork(id) {
    return Boolean(appState.setLogs[id]?.work?.some((s) => s.done));
  }

  function setVolume(ex, set) {
    if (!ex || ex.seconds) return 0;
    return (Number(set.kg) || 0) * (Number(set.reps) || 0);
  }

  function calcWorkingWeight(ex, goalObj) {
    const isAutoScaled = BARBELL_SET.has(ex.id) || (ex.isCustom && ex.oneRMKey && ex.oneRMKey !== 'bodyweight');
    if (!isAutoScaled || !goalObj || goalObj.pct === 0 || !ex.oneRMFactor) return 0;
    const baseRM = appState.oneRM[ex.oneRMKey] || 60;
    const rawKg = baseRM * ex.oneRMFactor * goalObj.pct;
    return Math.max(0, Math.round(rawKg / 2.5) * 2.5);
  }

  function ensureExerciseSetLogs(ex) {
    const plan = workoutPlan();
    const goalObj = DATA.GOALS[plan.goal];
    const existing = appState.setLogs[ex.id];
    if (existing && existing.goal === plan.goal && existing.slotId === plan.slotId && existing.work && existing.work.length > 0) {
      return existing;
    }

    const targetSets = Math.max(1, (plan.dayType === 'rest' ? 2 : goalObj.sets) - Number(plan.deload));
    const prog = computeExerciseProgression(ex, plan);
    const kg = prog.kg;
    const reps = prog.reps;

    let previousKg = 0;
    const ramp = kg >= 30 ? [20, kg * 0.5, kg * 0.75].flatMap((weight, index) => {
      const rounded = Math.max(20, Math.round(weight / 2.5) * 2.5);
      if (rounded <= previousKg || rounded >= kg) return [];
      previousKg = rounded;
      return [{ label: ['空槓', '50%', '75%'][index], kg: rounded, reps: [10, 5, 3][index], done: false }];
    }) : [];

    const work = Array.from({ length: targetSets }, () => ({ kg, reps, rpe: 8, done: false }));
    appState.setLogs[ex.id] = { goal: plan.goal, slotId: plan.slotId, ramp, work };
    return appState.setLogs[ex.id];
  }

  function setGoal(goalKey) {
    if (!DATA.GOALS[goalKey] || appState.goal === goalKey) return;
    appState.goal = goalKey;
    appState.customExercises = null;
    if (!appState.session) appState.setLogs = {};
    renderWorkoutTab();
    renderNutritionTab();
    persistState();
    showToast(appState.session ? `下次訓練將採用「${DATA.GOALS[goalKey].name}」` : `已切換強度目標：${DATA.GOALS[goalKey].name}`);
  }

  function toggleWarmup(wuId) {
    lockWorkout();
    const idx = appState.warmupDone.indexOf(wuId);
    if (idx >= 0) appState.warmupDone.splice(idx, 1);
    else appState.warmupDone.push(wuId);
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
  }

  function changeExerciseList(ids) {
    appState.customExercises = ids;
    if (appState.session) appState.session.exercises = ids.slice();
  }

  function renderScheduleHeaderAndSpecialDays(dec, plan) {
    const splitSelect = document.getElementById('split-mode-select');
    if (splitSelect) splitSelect.value = appState.splitMode;

    const stripEl = document.getElementById('schedule-day-strip');
    if (stripEl) {
      stripEl.innerHTML = dec.days.map((d) => {
        const isActive = d.slotId === dec.activeDay.slotId;
        const isAiRec = d.slotId === dec.aiRecommendedDay.slotId;
        const tClass = d.type === 'cardio' ? 'cardio' : d.type === 'rest' ? 'rest' : 'strength';
        const cleanShort = d.short.replace(/^D\d+\s*/, '');
        return `<button type="button" class="sched-pill ${isActive ? 'active' : ''} ${isAiRec ? 'ai-recommended' : ''}" onclick="FitFlow.selectScheduleSlot('${d.slotId}')">
          <span class="sched-dot ${tClass}"></span>
          <span style="font-size:0.8rem; font-weight:600;">${escapeHtml(cleanShort)}</span>
        </button>`;
      }).join('');
    }

    const headEl = document.getElementById('ai-schedule-headline');
    if (headEl) {
      headEl.textContent = dec.isManualOverride ? `${dec.activeDay.title}（手動）` : dec.activeDay.title;
    }
    const reasonEl = document.getElementById('ai-schedule-reason');
    if (reasonEl) reasonEl.textContent = dec.reasonText;

    const overrideRow = document.getElementById('ai-schedule-override-row');
    if (overrideRow) {
      if (dec.deferredStrengthDay && !appState.session) {
        overrideRow.style.display = 'flex';
        overrideRow.innerHTML = `<button type="button" class="btn btn-sm" onclick="FitFlow.toggleForcePlannedStrength()">仍要練「${escapeHtml(dec.deferredStrengthDay.short.replace(/^D\d+\s*/, ''))}」（自動降載）</button>`;
      } else if (appState.ignoreSleepDeferral && !appState.session) {
        overrideRow.style.display = 'flex';
        overrideRow.innerHTML = `<button type="button" class="btn btn-sm btn-amber" onclick="FitFlow.toggleForcePlannedStrength()">切回睡眠保護日程</button>`;
      } else if (dec.isManualOverride && !appState.session) {
        overrideRow.style.display = 'flex';
        overrideRow.innerHTML = `<button type="button" class="btn btn-sm" onclick="FitFlow.selectScheduleSlot('${dec.aiRecommendedDay.slotId}')">切回推薦「${escapeHtml(dec.aiRecommendedDay.short.replace(/^D\d+\s*/, ''))}」</button>`;
      } else {
        overrideRow.style.display = 'none';
        overrideRow.innerHTML = '';
      }
    }

    // Cardio Section toggle
    const cardioSec = document.getElementById('cardio-day-section');
    const restSec = document.getElementById('rest-day-section');
    const warmupPanel = document.getElementById('warmup-panel');
    const exHeading = document.getElementById('exercises-section-heading');
    const finishPanel = document.getElementById('strength-finish-panel');

    if (plan.dayType === 'cardio') {
      if (cardioSec) cardioSec.style.display = 'grid';
      if (restSec) restSec.style.display = 'none';
      if (warmupPanel) warmupPanel.style.display = '';
      if (exHeading) exHeading.textContent = '選練核心與活動度';
      if (finishPanel) finishPanel.style.display = 'none';

      const curProto = DATA.CARDIO_PROTOCOLS[appState.cardioDraft.protocol] || DATA.CARDIO_PROTOCOLS.zone2;
      const chipsEl = document.getElementById('cardio-protocol-chips');
      if (chipsEl) {
        chipsEl.innerHTML = Object.values(DATA.CARDIO_PROTOCOLS).map((cp) =>
          `<button type="button" class="filter-chip ${cp.id === curProto.id ? 'active' : ''}" onclick="FitFlow.setCardioProtocol('${cp.id}')">${escapeHtml(cp.name)}</button>`
        ).join('');
      }
      const cTitle = document.getElementById('cardio-day-title');
      if (cTitle) cTitle.textContent = curProto.name;
      const cKcal = document.getElementById('cardio-kcal-est-chip');
      if (cKcal) cKcal.textContent = `約 ${estimateCardioKcal()} kcal`;
      const cEq = document.getElementById('cardio-equip-line');
      if (cEq) cEq.textContent = curProto.equipment;
      const cGuide = document.getElementById('cardio-guide-line');
      if (cGuide) cGuide.textContent = curProto.guide;
      const cMinIn = document.getElementById('cardio-mins-input');
      if (cMinIn) cMinIn.value = appState.cardioDraft.minutes;
      const cHrIn = document.getElementById('cardio-hr-input');
      if (cHrIn) cHrIn.value = appState.cardioDraft.avgHr;
    } else if (plan.dayType === 'rest') {
      if (cardioSec) cardioSec.style.display = 'none';
      if (restSec) restSec.style.display = 'grid';
      if (warmupPanel) warmupPanel.style.display = 'none';
      if (exHeading) exHeading.textContent = '選做伸展與放鬆';
      if (finishPanel) finishPanel.style.display = 'none';

      const targets = calcNutritionTargets();
      const nutTip = document.getElementById('rest-day-nutrition-tip');
      if (nutTip) {
        nutTip.innerHTML = `今日修復建議：蛋白質 <strong>${targets.targetProtein} g</strong> ・ 飲水 <strong>${targets.targetWater} ml</strong>`;
      }
    } else {
      if (cardioSec) cardioSec.style.display = 'none';
      if (restSec) restSec.style.display = 'none';
      if (warmupPanel) warmupPanel.style.display = '';
      if (exHeading) exHeading.textContent = '訓練動作';
      if (finishPanel) finishPanel.style.display = 'grid';
    }
  }

  function renderWorkoutTab() {
    const dec = computeScheduleDecision();
    const plan = workoutPlan();
    renderScheduleHeaderAndSpecialDays(dec, plan);

    const goalObj = DATA.GOALS[plan.goal];
    const sesDateEl = document.getElementById('session-date');
    if (sesDateEl) {
      sesDateEl.textContent = appState.session ? `進行中：${appState.session.date} · ${(appState.session.slotTitle || '').replace(/^D\d+\s*/, '')}` : '';
    }
    document.querySelectorAll('.goal-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.goal === appState.goal);
    });
    const tagEl = document.getElementById('goal-spec-tag');
    if (tagEl) tagEl.textContent = `${goalObj.name} · ${goalObj.reps}次`;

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
    if (wuChip) wuChip.textContent = `${appState.warmupDone.length} / ${DATA.WARMUPS.length}`;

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
      const prog = computeExerciseProgression(ex, plan);
      const memoVal = appState.exerciseMemos[ex.id] || '';
      const curFeel = appState.todayExFeel[ex.id] || '';
      const curFeelObj = DATA.FEEL_TAGS.find((ft) => ft.id === curFeel);
      const unitLabel = ex.seconds ? '秒' : '次';
      const stepRepDelta = ex.seconds ? 15 : 1;

      logs.work.forEach((s) => {
        totalSets++;
        if (s.done) {
          doneSets++;
          totalVol += setVolume(ex, s);
        }
      });

      const quickProgActions = prog.lastKg && prog.lastKg > 0
        ? `<div style="display:flex; gap:4px; flex-shrink:0;">
             <button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px;" onclick="FitFlow.applyProgressionChoice('${ex.id}', ${prog.lastKg + 2.5}, ${prog.lastReps})">+2.5</button>
             <button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px;" onclick="FitFlow.applyProgressionChoice('${ex.id}', ${prog.lastKg}, ${prog.lastReps})">維持</button>
           </div>`
        : '';

      const progBannerHtml = `<div class="prog-banner ${prog.badgeClass}">
        <span style="font-weight:600;">${escapeHtml(prog.headline)}</span>
        ${quickProgActions}
      </div>`;

      const rampHtml = logs.ramp.length > 0 ? `<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        <span class="data-label" style="font-size:0.75rem;">熱身</span>
        ${logs.ramp.map((r, rIdx) => `<button type="button" class="btn btn-sm ${r.done ? 'btn-primary' : ''}" style="min-height:30px; padding:2px 10px; font-size:0.75rem;" onclick="FitFlow.toggleRampSet('${ex.id}', ${rIdx})">
          ${r.kg}kg×${r.reps}${r.done ? ' ✓' : ''}
        </button>`).join('')}
      </div>` : '';

      const workRowsHtml = logs.work.map((s, sIdx) => `
        <div class="set-row ${s.done ? 'completed-row' : ''}">
          <span class="mono-num data-label" style="text-align:center; font-weight:600;">${sIdx + 1}</span>
          <div class="stepper-box">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'kg', -2.5)" aria-label="減 2.5kg">−</button>
            <input type="number" inputmode="decimal" class="set-input" value="${s.kg}" step="0.5" min="0" max="1000" aria-label="重量 kg" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'kg', this.value)">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'kg', 2.5)" aria-label="加 2.5kg">+</button>
          </div>
          <div class="stepper-box">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'reps', -${stepRepDelta})" aria-label="減少${unitLabel}">−</button>
            <input type="number" inputmode="numeric" class="set-input" value="${s.reps}" min="1" max="${ex.seconds ? 600 : 100}" aria-label="${unitLabel}" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'reps', this.value)">
            <button type="button" class="step-mini-btn" onclick="FitFlow.stepWorkSet('${ex.id}', ${sIdx}, 'reps', ${stepRepDelta})" aria-label="增加${unitLabel}">+</button>
          </div>
          <input type="number" inputmode="decimal" class="set-input-standalone" value="${s.rpe}" min="5" max="10" step="0.5" aria-label="RPE" onchange="FitFlow.updateWorkSet('${ex.id}', ${sIdx}, 'rpe', this.value)">
          <button type="button" class="set-done-btn ${s.done ? 'completed' : ''}" onclick="FitFlow.toggleWorkSet('${ex.id}', ${sIdx})" aria-label="完成此組" aria-pressed="${s.done}">✓</button>
        </div>
      `).join('');

      const feelChipsHtml = DATA.FEEL_TAGS.map((ft) => {
        const active = curFeel === ft.id;
        return `<button type="button" class="filter-chip ${active ? 'active' : ''}" style="min-height:30px; padding:2px 10px; font-size:0.75rem;" onclick="FitFlow.setExerciseFeel('${ex.id}', '${ft.id}')">${ft.label}</button>`;
      }).join('');

      const weightBadge = logs.work[0] && logs.work[0].kg > 0
        ? `${logs.work[0].kg} kg`
        : ex.oneRMKey === 'bodyweight'
          ? '自重'
          : '自填';

      const summaryPreview = [
        curFeelObj ? curFeelObj.label : '',
        memoVal ? `📝 ${memoVal}` : ''
      ].filter(Boolean).join(' · ') || '個人設定與體感';

      return `<article class="ex-card">
        <div class="panel-header">
          <div>
            <div class="data-label">${escapeHtml(ex.cat)} · ${escapeHtml(ex.muscles)}</div>
            <h3 class="subhead">${exIdx + 1}. ${escapeHtml(ex.name)}</h3>
          </div>
          <span class="status-chip cyan">${weightBadge}</span>
        </div>

        <div class="ex-card-split">
          <div class="ex-card-left">
            ${progBannerHtml}

            <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')" title="查看動作解析">
              <div class="pose-box">
                ${drawExercise(ex, 0, { width: 114, height: 92 })}
                <span class="pose-caption">起始</span>
              </div>
              <span class="data-label" style="color:var(--primary); font-weight:600;">▶ 要領</span>
              <div class="pose-box">
                ${drawExercise(ex, 1, { width: 114, height: 92 })}
                <span class="pose-caption">終點</span>
              </div>
            </div>
          </div>

          <div class="ex-card-right">
            ${rampHtml}

            <div class="set-header-row">
              <span style="text-align:center;">組</span>
              <span style="text-align:center;">kg</span>
              <span style="text-align:center;">${unitLabel}</span>
              <span style="text-align:center;">RPE</span>
              <span style="text-align:center;">完成</span>
            </div>
            <div class="set-list">${workRowsHtml}</div>

            <div class="action-row">
              <button type="button" class="btn btn-sm" onclick="FitFlow.addSetRow('${ex.id}')">+ 加組</button>
              <button type="button" class="btn btn-sm" onclick="FitFlow.removeSetRow('${ex.id}')">− 減組</button>
            </div>

            <details class="card-more">
              <summary><span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:190px;">${escapeHtml(summaryPreview)}</span></summary>
              <div class="card-more-body">
                <input type="text" class="memo-input" placeholder="器材備忘（例：椅背第 3 格、握距…）" value="${escapeHtml(memoVal)}" onchange="FitFlow.saveExerciseMemo('${ex.id}', this.value)">
                <div class="filter-scroll">${feelChipsHtml}</div>
                <div class="action-row">
                  <button type="button" class="btn btn-sm" onclick="FitFlow.openSwapExercisePicker(${exIdx})">替換動作</button>
                  <button type="button" class="btn btn-sm btn-danger" onclick="FitFlow.removeExerciseAt(${exIdx})">移除此項</button>
                </div>
              </div>
            </details>
          </div>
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
      const ex = findExercise(id);
      const l = appState.setLogs[id];
      if (!l || !ex) return;
      l.work.forEach((s) => {
        totalSets++;
        if (s.done) {
          doneSets++;
          totalVol += setVolume(ex, s);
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
    if (appState.todayExFeel[exId] === feelId) delete appState.todayExFeel[exId];
    else appState.todayExFeel[exId] = feelId;
    renderWorkoutTab();
    persistState();
  }

  function toggleRampSet(exId, rIdx) {
    const log = appState.setLogs[exId];
    if (!log || !log.ramp[rIdx]) return;
    lockWorkout();
    log.ramp[rIdx].done = !log.ramp[rIdx].done;
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
    if (log.ramp[rIdx].done) startRestTimer(60);
  }

  function stepWorkSet(exId, sIdx, field, delta) {
    const ex = findExercise(exId);
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx] || !ex) return;
    lockWorkout();
    if (field === 'kg') {
      log.work[sIdx].kg = clamp(Math.round((log.work[sIdx].kg + delta) * 10) / 10, 0, 1000);
    } else if (field === 'reps') {
      log.work[sIdx].reps = clamp(Math.round(log.work[sIdx].reps + delta), 1, ex.seconds ? 600 : 100);
    }
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
  }

  function updateWorkSet(exId, sIdx, field, val) {
    const ex = findExercise(exId);
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx] || !ex) return;
    if (val === '' || !Number.isFinite(Number(val))) return;
    const bounds = { kg: [0, 1000], reps: [1, ex.seconds ? 600 : 100], rpe: [5, 10] };
    if (!bounds[field]) return;
    lockWorkout();
    const n = clamp(val, bounds[field][0], bounds[field][1]);
    log.work[sIdx][field] = field === 'reps' ? Math.round(n) : n;
    updateTelemetryDisplays();
    recalcSummaryOnly();
    persistState();
  }

  function addSetRow(exId) {
    const log = appState.setLogs[exId];
    if (!log || !log.work.length || log.work.length >= 12) return;
    lockWorkout();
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
    if (log.work[log.work.length - 1].done) {
      showToast('最後一組已完成勾選，請先取消勾選或直接儲存');
      return;
    }
    log.work.pop();
    renderWorkoutTab();
    persistState();
  }

  function toggleWorkSet(exId, sIdx) {
    const log = appState.setLogs[exId];
    if (!log || !log.work[sIdx]) return;
    lockWorkout();
    const nowDone = !log.work[sIdx].done;
    log.work[sIdx].done = nowDone;
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
    if (nowDone) {
      const rest = DATA.GOALS[workoutPlan().goal].rest || 90;
      startRestTimer(rest);
    }
  }

  function removeExerciseAt(idx) {
    const current = getActiveExerciseIds().slice();
    if (current.length <= 1) {
      showToast('至少保留一項訓練動作');
      return;
    }
    if (hasCompletedWork(current[idx])) {
      showToast('請先儲存已完成的工作組');
      return;
    }
    current.splice(idx, 1);
    changeExerciseList(current);
    renderWorkoutTab();
    persistState();
  }

  function resetWorkoutPlan() {
    if (appState.session && !confirm('清除這次尚未儲存的訓練進度？')) return;
    clearWorkout();
    appState.customExercises = null;
    appState.manualSlotId = null;
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
    showToast('已重設為 AI 推薦課表');
  }

  /* ============================================================
     12. POST-WORKOUT SAVE & FEEDBACK SHEET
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
        totalVol += setVolume(ex, s);
        if (!ex.seconds && ex.oneRMKey && ex.oneRMKey !== 'bodyweight' && ex.oneRMFactor === 1.0 && s.kg > 0 && s.reps >= 1 && s.reps <= 12) {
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

    const dec = computeScheduleDecision();
    const sumEl = document.getElementById('post-workout-summary-line');
    if (sumEl) {
      sumEl.textContent = `${dec.activeDay.short} 完成 ${doneSets} 組 · 外加總量 ${Math.round(totalVol).toLocaleString()} kg · 睡眠 ${appState.telemetry.sleepHours}h`;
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
    lockWorkout();
    const session = appState.session;
    const exIds = getActiveExerciseIds();
    let doneSets = 0;
    let totalVol = 0;
    const detailedExercises = [];

    exIds.forEach((id) => {
      const ex = findExercise(id);
      const log = appState.setLogs[id];
      if (!ex || !log) return;
      const completed = log.work.filter((s) => s.done).map((s) => ({ kg: s.kg, reps: s.reps, rpe: s.rpe }));
      if (completed.length > 0) {
        doneSets += completed.length;
        completed.forEach((s) => {
          totalVol += setVolume(ex, s);
        });
        const unit = ex.seconds ? '秒' : '次';
        const feelId = appState.todayExFeel[id] || null;
        detailedExercises.push({
          id: ex.id,
          name: ex.name,
          unit,
          feel: feelId,
          sets: completed
        });
      }
    });

    document.querySelectorAll('.pr-upgrade-check:checked').forEach((chk) => {
      const k = chk.dataset.rmkey;
      const v = Number(chk.dataset.newrm);
      if (k && v > 0) appState.oneRM[k] = v;
    });

    const noteVal = (document.getElementById('post-workout-note')?.value || '').trim();
    const syncFb = document.getElementById('post-sync-feedback')?.checked;
    const dateStr = session ? session.date : getTodayStr();
    const slotTitle = session?.slotTitle || computeScheduleDecision().activeDay.short;
    const goalBaseName = DATA.GOALS[session ? session.goal : appState.goal].name;

    const summary = detailedExercises.map((ex) => {
      const feelObj = DATA.FEEL_TAGS.find((f) => f.id === ex.feel);
      const setsStr = ex.sets.map((s) => `${s.kg ? `${s.kg} kg × ` : ''}${s.reps}${ex.unit} @${s.rpe}`).join(' / ');
      return `${ex.name}${feelObj ? `[${feelObj.label}]` : ''} ${setsStr}`;
    }).join('；');

    const record = {
      id: Date.now(),
      date: dateStr,
      sessionType: 'strength',
      slotId: session?.slotId || null,
      slotTitle,
      goalName: `${slotTitle} · ${goalBaseName}`,
      readiness: session ? session.readiness : computeReadiness(),
      hrv: appState.telemetry.hrv,
      sleepHours: appState.telemetry.sleepHours,
      doneSets,
      totalVolume: Math.round(totalVol),
      volumeType: 'external',
      rating: sessionRating,
      joints: selectedJointTags.slice(),
      note: noteVal,
      summary,
      exercises: detailedExercises
    };
    appState.history.push(record);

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

    clearWorkout();
    appState.manualSlotId = null;
    appState.customExercises = null;
    closeSaveWorkoutSheet();
    syncControlsFromState(true);
    renderAll();
    persistState();
    const nextDec = computeScheduleDecision();
    showToast(`已儲存訓練！下次將自動推進至【${nextDec.aiRecommendedDay.short}】並依今日表現調整重量`);
  }

  /* ============================================================
     13. WALL-CLOCK REST TIMER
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
    restInterval = setInterval(tickRestTimer, 250);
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
    if (document.visibilityState === 'visible' && restRunning) tickRestTimer();
  });

  /* ============================================================
     14. EXERCISE LIBRARY, CUSTOM EXERCISES & PICKER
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
      countLbl.textContent = `${filtered.length} 項圖解動作`;
    }

    const grid = document.getElementById('library-grid');
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="panel">
        <p style="margin:0;">找不到符合「${escapeHtml(query)}」的動作，可點擊右上角「+ 自訂」新增。</p>
      </div>`;
      return;
    }

    grid.innerHTML = filtered.map((ex) => {
      const memo = appState.exerciseMemos[ex.id];
      const last = getExerciseLastPerformance(ex.id);
      return `<article class="ex-card">
        <div class="panel-header">
          <div>
            <div class="data-label">${escapeHtml(ex.cat)} · ${escapeHtml(ex.muscles)}</div>
            <h3 class="subhead" style="margin-top:2px;">${escapeHtml(ex.name)}</h3>
          </div>
          ${ex.isCustom
            ? `<span class="status-chip amber">自訂</span>`
            : last
              ? `<span class="status-chip sage">${last.kg > 0 ? `${last.kg}kg` : `${last.reps}${ex.seconds ? '秒' : '次'}`}</span>`
              : `<span class="data-label">${escapeHtml(ex.tempo)}</span>`}
        </div>
        ${memo ? `<div class="data-label" style="color:var(--warning);">📝 ${escapeHtml(memo)}</div>` : ''}
        <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')">
          <div class="pose-box">
            ${drawExercise(ex, 0, { width: 112, height: 90 })}
            <span class="pose-caption">起始</span>
          </div>
          <span class="data-label" style="color:var(--primary); font-weight:600;">▶ 動態</span>
          <div class="pose-box">
            ${drawExercise(ex, 1, { width: 112, height: 90 })}
            <span class="pose-caption">終點</span>
          </div>
        </div>
        <div class="action-row">
          <button type="button" class="btn btn-sm btn-blue" onclick="FitFlow.openExerciseModal('${ex.id}')">動作要領</button>
          <button type="button" class="btn btn-sm" onclick="FitFlow.addExerciseToWorkout('${ex.id}')">+ 加入課表</button>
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
    const factor = Number(document.getElementById('cx-factor')?.value) || 0.7;
    const cues = (document.getElementById('cx-cues')?.value || '').trim() || '保持核心穩定與全幅度控制。';

    if (!name) {
      showToast('請輸入自訂動作中文名稱');
      return;
    }

    const newEx = {
      id: `custom_${Date.now()}`,
      name,
      en,
      cat,
      muscles,
      oneRMKey: rmKey,
      oneRMFactor: rmKey === 'bodyweight' ? 1.0 : factor,
      tempo: '3-1-1-0',
      breathing: '離心吸氣維持張力，向心發力吐氣',
      setup: '調整合適器材高度與站姿，確保關節對齊力線並收緊核心。',
      execution: '全程維持目標肌群張力完成向心與離心控制，不借力甩動。',
      errors: '聳肩、腰椎過度代償或動作幅度縮水。',
      cues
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
    const ex = findExercise(exId);
    if (!ex) return;
    const current = getActiveExerciseIds().slice();
    if (current.indexOf(exId) >= 0) {
      showToast('今日課表已包含此動作');
      return;
    }
    current.push(exId);
    changeExerciseList(current);
    renderWorkoutTab();
    persistState();
    showToast(`已將「${ex.name}」加入今日課表`);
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
      return !q || ex.name.toLowerCase().includes(q) || ex.en.toLowerCase().includes(q) || ex.cat.toLowerCase().includes(q) || ex.muscles.toLowerCase().includes(q);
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
    if (!findExercise(exId)) return;
    const current = getActiveExerciseIds().slice();
    if (current.includes(exId)) {
      showToast('目前課表已包含此動作');
      return;
    }
    if (pickerTargetIndex === null) {
      current.push(exId);
    } else {
      if (hasCompletedWork(current[pickerTargetIndex])) {
        showToast('請先儲存已完成的工作組');
        return;
      }
      current[pickerTargetIndex] = exId;
    }
    changeExerciseList(current);
    closePickerModal();
    renderWorkoutTab();
    persistState();
    showToast('課表動作已更新');
  }

  /* ============================================================
     15. INTERACTIVE IK EXERCISE MODAL
     ============================================================ */
  function openExerciseModal(exId) {
    const ex = findExercise(exId);
    if (!ex) return;
    modalExId = exId;
    modalPlaying = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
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
    if (playBtn) playBtn.textContent = modalPlaying ? '暫停動畫' : '播放動畫';
    if (faultBtn) faultBtn.classList.remove('btn-primary');
    if (speedBtn) speedBtn.textContent = '速度：1.0x';

    const footer = document.getElementById('modal-footer-actions');
    if (footer) {
      footer.innerHTML = `
        <button type="button" class="btn btn-primary" onclick="FitFlow.addExerciseToWorkout('${ex.id}'); FitFlow.closeExerciseModal();">+ 加入今日課表</button>
        <button type="button" class="btn btn-amber" onclick="FitFlow.closeExerciseModal(); FitFlow.openFeedbackQuickModal('${escapeHtml(ex.name)}');">回報此動作建議</button>
      `;
    }

    const modal = document.getElementById('exercise-modal');
    if (modal) modal.classList.add('open');
    renderModalFrame();
    if (modalPlaying) startModalAnimation();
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
    modalExId = null;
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

  function showPoseEndpoint() {
    if (modalPlaying) toggleModalPlay();
    modalAnimPhase = Math.cos(modalAnimPhase) > 0 ? Math.PI : 0;
    renderModalFrame();
  }

  function renderModalFrame() {
    const ex = findExercise(modalExId);
    const stage = document.getElementById('modal-svg-stage');
    const phaseEl = document.getElementById('modal-anim-phase');
    if (!ex || !stage) return;

    const cycle = (1 - Math.cos(modalAnimPhase)) / 2;
    const forward = Math.sin(modalAnimPhase) >= 0;
    stage.innerHTML = drawExercise(ex, cycle, {
      width: 310,
      height: 215,
      reverse: !forward,
      showFault: modalShowFault
    });

    if (phaseEl) {
      const motion = movementLabels(ex);
      phaseEl.textContent = cycle < 0.04 ? '起始姿勢' : cycle > 0.96 ? '終點姿勢' : motion[forward ? 0 : 1];
    }
  }

  function startModalAnimation() {
    cancelAnimationFrame(modalRAF);
    let lastTime = performance.now();
    function step(now) {
      if (!modalPlaying || !modalExId) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      modalAnimPhase = (modalAnimPhase + dt * 1.8 * modalSpeed) % (2 * Math.PI);
      renderModalFrame();
      modalRAF = requestAnimationFrame(step);
    }
    modalRAF = requestAnimationFrame(step);
  }

  /* ============================================================
     16. 1RM, PERIODIZATION & HISTORY LOGS
     ============================================================ */
  function updateOneRM() {
    for (const key of ['squat', 'bench', 'deadlift', 'ohp']) {
      const input = document.getElementById(`rm-${key}`);
      if (!input) continue;
      appState.oneRM[key] = clamp(input.value || appState.oneRM[key], Number(input.min), Number(input.max));
      input.value = appState.oneRM[key];
    }
    if (!appState.session) appState.setLogs = {};
    renderPeriodizationAndHistory();
    renderWorkoutTab();
    persistState();
  }

  function updatePeriodization() {
    const total = document.getElementById('input-total-weeks');
    const current = document.getElementById('input-current-week');
    if (!total || !current) return;
    const tot = Number(total.value) || 12;
    const cur = Math.round(clamp(current.value || appState.periodization.currentWeek, 1, tot));
    appState.periodization = { totalWeeks: tot, currentWeek: cur };
    current.max = String(tot);
    current.value = cur;
    renderPeriodizationAndHistory();
    persistState();
  }

  function deleteHistoryItem(itemId) {
    appState.history = appState.history.filter((h) => h.id !== itemId);
    renderPeriodizationAndHistory();
    renderWorkoutTab();
    persistState();
    showToast('已刪除此筆紀錄（排課已自動重新計算）');
  }

  function renderPeriodizationAndHistory() {
    const p = appState.periodization;
    const pct = Math.round((p.currentWeek / p.totalWeeks) * 100);
    const nextBlock = Math.ceil(p.currentWeek / 4) * 4;
    const targetWeek = Math.min(p.totalWeeks, nextBlock);
    const testWeek = targetWeek === p.currentWeek ? '本週' : `第 ${targetWeek} 週`;
    const phaseName = p.currentWeek <= Math.floor(p.totalWeeks * 0.45)
      ? '肌肥大累積期'
      : p.currentWeek <= Math.floor(p.totalWeeks * 0.8)
        ? '力量轉換期'
        : '巔峰與 1RM 檢驗週';

    const dec = computeScheduleDecision();
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('header-cycle-info', `第 ${p.currentWeek}/${p.totalWeeks} 週 · ${dec.activeDay.short.replace(/^D\d+\s*/, '')}`);
    setTxt('cycle-phase-badge', phaseName);
    setTxt('cycle-week-display', `W${p.currentWeek}/${p.totalWeeks}`);
    setTxt('cycle-countdown-display', testWeek);
    setTxt('cycle-pct-display', `${pct}%`);

    const bar = document.getElementById('cycle-progress-bar');
    if (bar) bar.style.width = `${pct}%`;

    const sbd = appState.oneRM.squat + appState.oneRM.bench + appState.oneRM.deadlift;
    setTxt('rm-ratio-summary', `三大項總和 ${sbd} kg`);

    renderHistoryTrendChart();

    const histList = document.getElementById('history-list');
    if (!histList) return;
    if (!appState.history || appState.history.length === 0) {
      histList.innerHTML = `<div class="well">
        <div style="font-weight:600; margin-bottom:4px;">尚無已儲存的訓練／有氧／休息紀錄</div>
        <p class="data-label" style="margin:0;">完成今日課表、有氧日或休息日打卡後，系統將自動依據紀錄為您推進下一天的分化課表與建議重量。</p>
      </div>`;
      return;
    }

    histList.innerHTML = appState.history.slice().reverse().map((item) => {
      const painAlert = Array.isArray(item.joints) && item.joints.some((j) => j !== '無不適')
        ? `<span class="status-chip error">注意：${escapeHtml(item.joints.join('、'))}</span>`
        : '';
      const typeChip = item.sessionType === 'cardio'
        ? `<span class="status-chip amber">有氧日</span>`
        : item.sessionType === 'rest'
          ? `<span class="status-chip sage">休息日</span>`
          : `<span class="status-chip cyan">體感 ${item.rating || 5}/5</span>`;
      const volLine = item.sessionType === 'rest'
        ? '超量恢復與筋膜修復打卡'
        : item.sessionType === 'cardio'
          ? `心肺有氧紀錄 · Readiness ${item.readiness ?? '—'}`
          : `完成 ${item.doneSets} 組 · 外加重量總量 ${(item.totalVolume || 0).toLocaleString()} kg · Readiness ${item.readiness ?? '—'}`;

      return `<div class="well" style="display:grid; gap:6px;">
        <div class="panel-header">
          <span style="font-weight:700;">${escapeHtml(item.date)} · ${escapeHtml(item.goalName)}</span>
          <div class="action-row">${typeChip}</div>
        </div>
        <div class="data-label">${volLine}</div>
        <div style="font-size:0.84rem; color:var(--on-surface);">${escapeHtml(item.summary)}</div>
        ${painAlert}
        ${item.note ? `<div style="font-size:0.8125rem; color:var(--warning);">備註：${escapeHtml(item.note)}</div>` : ''}
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px; color:var(--on-surface-variant);" onclick="FitFlow.deleteHistoryItem(${item.id})">刪除此筆</button>
        </div>
      </div>`;
    }).join('');
  }

  /* ============================================================
     17. MIFFLIN-ST JEOR NUTRITION & CALCULATOR-ENHANCED MEAL LOGGER
     ============================================================ */
  function calcNutritionTargets() {
    const n = appState.nutrition;
    const bmr = Math.round(10 * n.weight + 6.25 * n.height - 5 * n.age + (n.sex === 'female' ? -161 : 5));
    const activity = Number(n.activity) || 1.4;
    const tdee = Math.round(bmr * activity);
    const goalObj = DATA.GOALS[appState.goal];
    const targetKcal = Math.max(bmr, tdee + (Number(goalObj.kcalDelta) || 0));
    const targetProtein = Math.round(n.weight * goalObj.proteinPerKg);
    const targetWater = Math.round(n.weight * 35);
    return { bmr, tdee, targetKcal, targetProtein, targetWater };
  }

  function selectMealDate(date) {
    if (!isValidDateStr(date)) return renderNutritionTab();
    syncMealDates();
    selectedMealDate = date === appState.mealDate ? null : date;
    renderNutritionTab();
  }

  function mealsForDate(create = false) {
    syncMealDates();
    if (!selectedMealDate || selectedMealDate === appState.mealDate) {
      return appState.nutrition.meals;
    }
    if (appState.mealHistory[selectedMealDate]) {
      return appState.mealHistory[selectedMealDate];
    }
    const blank = createDefaultMeals();
    if (create) appState.mealHistory[selectedMealDate] = blank;
    return blank;
  }

  function updateNutrition() {
    const getVal = (id, def) => document.getElementById(id)?.value ?? def;
    appState.nutrition.sex = getVal('nutri-sex', 'male');
    appState.nutrition.age = Math.round(clamp(getVal('nutri-age', 29) || appState.nutrition.age, 19, 85));
    appState.nutrition.activity = Number(getVal('nutri-activity', 1.4)) || 1.4;
    appState.nutrition.height = clamp(getVal('nutri-height', 175) || appState.nutrition.height, 135, 220);
    appState.nutrition.weight = clamp(getVal('nutri-weight', 72) || appState.nutrition.weight, 35, 180);
    appState.oneRM.bodyweight = appState.nutrition.weight;
    syncControlsFromState(true);
    renderNutritionTab();
    renderWorkoutTab();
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
    const meals = mealsForDate(true);
    const bucket = meals[item.meal] || { kcal: 0, protein: 0 };
    bucket.kcal = clamp((bucket.kcal || 0) + item.kcal, 0, 4000);
    bucket.protein = clamp((bucket.protein || 0) + item.p, 0, 400);
    meals[item.meal] = bucket;
    renderNutritionTab();
    persistState();
    showToast(`${item.label} (已累加 +${item.kcal}kcal / +${item.p}g 蛋白質)`);
  }

  function addWater(ml) {
    appState.nutrition.waterMl = Math.max(0, (appState.nutrition.waterMl || 0) + ml);
    renderNutritionTab();
    persistState();
  }

  function saveDailyNutritionSnapshot() {
    const targetDate = selectedMealDate || appState.mealDate || getTodayStr();
    const m = mealsForDate();
    const sumKcal = (m.breakfast.kcal || 0) + (m.lunch.kcal || 0) + (m.dinner.kcal || 0) + (m.peri.kcal || 0);
    const sumPro = (m.breakfast.protein || 0) + (m.lunch.protein || 0) + (m.dinner.protein || 0) + (m.peri.protein || 0);

    const existingIdx = appState.nutritionHistory.findIndex((x) => x.date === targetDate);
    const entry = {
      date: targetDate,
      weight: appState.nutrition.weight,
      kcal: sumKcal,
      protein: sumPro,
      waterMl: appState.nutrition.waterMl || 0
    };
    if (existingIdx >= 0) appState.nutritionHistory[existingIdx] = entry;
    else appState.nutritionHistory.push(entry);
    appState.nutritionHistory.sort((a, b) => a.date.localeCompare(b.date));

    renderNutritionTab();
    renderPeriodizationAndHistory();
    persistState();
    showToast(`已保存 ${targetDate} 體重 (${entry.weight}kg) 與飲食紀錄`);
  }

  function renderNutritionTab() {
    syncMealDates();
    const dateInput = document.getElementById('meal-date');
    if (dateInput) dateInput.value = selectedMealDate || appState.mealDate;

    const targets = calcNutritionTargets();
    const goalObj = DATA.GOALS[appState.goal];
    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('nutri-goal-badge', `${goalObj.name}`);
    setTxt('bmr-val', `${targets.bmr}`);
    setTxt('tdee-val', `${targets.tdee}`);
    setTxt('target-kcal-val', `${targets.targetKcal}`);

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

    const meals = mealsForDate();
    const mealDefs = [
      { key: 'breakfast', label: '早餐' },
      { key: 'lunch', label: '午餐' },
      { key: 'dinner', label: '晚餐' },
      { key: 'peri', label: '加餐' }
    ];

    const loggerWrap = document.getElementById('meal-logger-inputs');
    if (loggerWrap) {
      const headerRow = `<div class="ios-meal-row" style="padding-top:0.45rem; padding-bottom:0.45rem;">
        <span class="data-label" style="font-size:0.75rem;">餐別</span>
        <span class="data-label" style="font-size:0.75rem; text-align:right; padding-right:34px;">熱量 kcal</span>
        <span class="data-label" style="font-size:0.75rem; text-align:right; padding-right:34px;">蛋白質 g</span>
      </div>`;
      loggerWrap.innerHTML = headerRow + mealDefs.map((md) => {
        const cur = meals[md.key] || { kcal: 0, protein: 0 };
        return `<div class="ios-meal-row">
          <label class="ios-meal-title" for="meal-kcal-${md.key}">${md.label}</label>
          <div class="meal-input-with-calc">
            <input type="text" inputmode="decimal" id="meal-kcal-${md.key}" class="input-ctrl mono-num" value="${cur.kcal}" aria-label="${md.label}熱量" onchange="FitFlow.updateMealIntake('${md.key}', 'kcal', this.value)">
            <button type="button" class="calc-trigger-btn" onclick="FitFlow.openCalcModal('${md.key}', 'kcal')" aria-label="開啟${md.label}熱量計算機">🧮</button>
          </div>
          <div class="meal-input-with-calc">
            <input type="text" inputmode="decimal" id="meal-pro-${md.key}" class="input-ctrl mono-num" value="${cur.protein}" aria-label="${md.label}蛋白質" onchange="FitFlow.updateMealIntake('${md.key}', 'protein', this.value)">
            <button type="button" class="calc-trigger-btn" onclick="FitFlow.openCalcModal('${md.key}', 'protein')" aria-label="開啟${md.label}蛋白質計算機">🧮</button>
          </div>
        </div>`;
      }).join('');
    }

    updateNutritionProgressBars();
  }

  function updateMealIntake(mealKey, field, val) {
    const str = String(val ?? '').trim();
    if (str === '') return;
    const evaluated = Math.round(evaluateMathExpr(str));
    const meals = mealsForDate(true);
    if (!meals[mealKey]) meals[mealKey] = { kcal: 0, protein: 0 };
    const clamped = clamp(evaluated, 0, field === 'kcal' ? 4000 : 400);
    meals[mealKey][field] = clamped;

    const inputId = field === 'kcal' ? `meal-kcal-${mealKey}` : `meal-pro-${mealKey}`;
    const el = document.getElementById(inputId);
    if (el) el.value = clamped;

    updateNutritionProgressBars();
    persistState();
  }

  function updateNutritionProgressBars() {
    const targets = calcNutritionTargets();
    const m = mealsForDate();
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

    if (kt) kt.textContent = `${sumKcal} / ${targets.targetKcal} kcal`;
    if (kb) {
      kb.style.width = `${kcalPct}%`;
      kb.className = `progress-fill ${sumKcal > targets.targetKcal * 1.1 ? 'error' : 'amber'}`;
    }
    if (pt) pt.textContent = `${sumPro} / ${targets.targetProtein} g`;
    if (pb) pb.style.width = `${proPct}%`;
    if (wt) wt.textContent = `${water} / ${targets.targetWater} ml`;
    if (wb) wb.style.width = `${waterPct}%`;
  }

  function applyRecommendedMeals() {
    const meals = mealsForDate(true);
    if (['breakfast', 'lunch', 'dinner'].some((k) => meals[k].kcal || meals[k].protein) &&
      !confirm('以範例取代選定日期已填寫的三餐數值？')) {
      return;
    }
    const diet = DATA.DIET_MODES[appState.nutrition.dietMode] || DATA.DIET_MODES.fatloss;
    diet.meals.forEach((m) => {
      meals[m.key] = { kcal: m.kcal, protein: m.p };
    });
    renderNutritionTab();
    persistState();
    showToast(`已套用「${diet.name}」至選定日期的攝取紀錄`);
  }

  /* ============================================================
     18. FEEDBACK HUB, AI UPDATE REPORT & UNIVERSAL BACKUP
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
      cat,
      priority,
      exName,
      content,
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
      `- 排課循環模式：${getSplitConfig().name}`,
      `- 累積紀錄：${appState.history.length} 筆｜營養體重紀錄：${appState.nutritionHistory.length} 筆`,
      `- 目前週期設定：第 ${appState.periodization.currentWeek} / ${appState.periodization.totalWeeks} 週（強度目標：${DATA.GOALS[appState.goal].name}）`,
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

    lines.push(``, `## 三、使用者自訂擴充動作（共 ${appState.userExercises.length} 項）`);
    if (appState.userExercises.length === 0) {
      lines.push(`- 尚無新增自訂動作`);
    } else {
      appState.userExercises.forEach((u) => {
        lines.push(`- ${u.name} (${u.en})｜分類：${u.cat}｜肌群：${u.muscles}｜提示：${u.cues}`);
      });
    }

    lines.push(``, `## 四、最近 8 次訓練／有氧／休息摘要`);
    if (recentWorkouts.length === 0) {
      lines.push(`- 尚無紀錄`);
    } else {
      recentWorkouts.forEach((w) => {
        lines.push(`- [${w.date}] ${w.goalName}｜${w.doneSets}組｜外加總量 ${w.totalVolume}kg｜${w.summary}${w.note ? `（備註：${w.note}）` : ''}`);
      });
    }

    lines.push(``, `---`, `請根據以上真實長期使用數據與回饋清單，協助我升級下一版 FitFlow iPhone 17 App（保留 fitflow-backup v2 JSON 相容性）。`);
    return lines.join('\n');
  }

  async function shareOrDownloadFile(content, filename, mimeType) {
    try {
      const file = new File([content], filename, { type: mimeType });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: filename, files: [file] });
        return true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return true;
    }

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
      }, 30000);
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

  function csvCell(value) {
    const str = String(value ?? '');
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(str) ? `'${str}` : str;
    return `"${safe.replaceAll('"', '""')}"`;
  }

  function exportLogs(fmt) {
    if (!appState.history || appState.history.length === 0) {
      showToast('目前尚無訓練紀錄可匯出');
      return;
    }
    const rows = appState.history.map((h) => [
      h.date,
      h.goalName,
      h.readiness ?? '',
      h.doneSets,
      h.totalVolume,
      h.sessionType === 'cardio' ? '有氧日' : h.sessionType === 'rest' ? '休息日' : '外加重量',
      h.rating || 5,
      (h.joints || ['無不適']).join('/'),
      h.summary,
      h.note || ''
    ]);

    const content = fmt === 'csv'
      ? [['日期', '課表類型', '準備度', '完成組數', '總量（kg）', '紀錄分類', '體感評分', '關節狀態', '課表明細', '備註'], ...rows]
          .map((r) => r.map(csvCell).join(',')).join('\r\n')
      : rows.map(([date, goal, readiness, sets, vol, kind, rating, joints, summary, note]) =>
          `[${date}] ${goal}｜準備度 ${readiness || '—'}｜${sets} 組｜${kind} ${vol} kg｜體感 ${rating}/5｜關節 ${joints}\n${summary}${note ? `\n備註：${note}` : ''}`
        ).join('\n\n');

    const box = document.getElementById('export-preview-box');
    const ta = document.getElementById('export-textarea');
    if (box && ta) {
      box.style.display = 'grid';
      ta.value = content;
    }
    shareOrDownloadFile(
      (fmt === 'csv' ? '\uFEFF' : '') + content,
      `fitflow_training_${getTodayStr()}.${fmt}`,
      fmt === 'csv' ? 'text/csv' : 'text/plain'
    );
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
    syncMealDates();
    const payload = JSON.stringify({
      format: 'fitflow-backup',
      version: 2,
      state: appState
    }, null, 2);
    shareOrDownloadFile(payload, `fitflow_backup_${getTodayStr()}.json`, 'application/json');
    showToast('已匯出完整 JSON 備份（相容電腦版與 iPhone 版）');
  }

  function importFullBackupJSON(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target.result || ''));
        const rawState = (parsed && parsed.format === 'fitflow-backup' && parsed.state)
          ? parsed.state
          : parsed;

        if (!rawState || typeof rawState !== 'object' || !rawState.oneRM) {
          showToast('無法讀取這份 FitFlow JSON 備份');
          return;
        }
        const histCount = Array.isArray(rawState.history) ? rawState.history.length : 0;
        if (!confirm(`這份備份包含 ${histCount} 筆紀錄。確定以備份取代目前資料？`)) {
          return;
        }
        appState = hydrateLoadedObject(rawState);
        selectedMealDate = null;
        simulatedTelemetry = null;
        stopRestTimer();
        syncMealDates();
        syncControlsFromState();
        renderAll();
        await persistState();
        showToast(`成功還原備份！（含 ${appState.history.length} 筆紀錄）`);
      } catch (err) {
        showToast('解析備份 JSON 失敗，請確認檔案完整性');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  /* ============================================================
     19. iOS STANDALONE CHECK, SERVICE WORKER & APP INIT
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

  function syncControlsFromState(skipTabSwitch) {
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
    setVal('split-mode-select', appState.splitMode);

    setVal('nutri-sex', appState.nutrition.sex);
    setVal('nutri-age', appState.nutrition.age);
    setVal('nutri-height', appState.nutrition.height);
    setVal('nutri-weight', appState.nutrition.weight);
    setVal('nutri-activity', appState.nutrition.activity || 1.4);

    const t = currentTelemetry();
    setVal('sl-bb', t.bodyBattery);
    setVal('sl-hrv', t.hrv);
    setVal('num-sleep', t.sleepHours);
    setVal('num-rhr', t.rhr);
    setVal('sl-doms', t.doms);

    applyDesktopFrameClass();
    if (!skipTabSwitch) {
      switchTelemetrySubTab(appState.telemetrySubTab || 'readiness');
      switchTab(appState.activeTab || 'workout', true);
    }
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
      showToast('同步完成，正在載入 v1.4.2 最新版（所有紀錄完整保留）…');
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      window.location.reload();
    }
  }

  async function trySilentTaggedClipboardSleepIngest(forceEvenIfSynced) {
    // Automatically absorbs FITFLOW_SLEEP:... from clipboard on app wakeup when browser permits
    if (!forceEvenIfSynced && appState.telemetryDate === getTodayStr()) return false;
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') return false;
    try {
      const txt = (await navigator.clipboard.readText()).trim();
      if (!/FITFLOW_SLEEP\s*[:：=]/i.test(txt)) return false;
      const parsed = parseFreeformSleepString(txt);
      if (parsed && applyImportedSleepMetrics(parsed, '捷徑自動直載')) {
        clearPendingShortcutReturn();
        closeSleepSyncModal();
        syncControlsFromState(true);
        renderAll();
        await persistState();
        const dec = computeScheduleDecision();
        showToast(`🌙 已自動載入睡眠 ${appState.telemetry.sleepHours}h · 今日排課：${dec.activeDay.short.replace(/^D\d+\s*/, '')}`);
        return true;
      }
    } catch (e) {}
    return false;
  }

  async function handleReturnFromShortcut() {
    let isPending = pendingShortcutReturn;
    try {
      if (sessionStorage.getItem('fitflow_pending_shortcut') === '1') isPending = true;
    } catch (e) {}
    if (isPending) {
      updateShortcutReturnUI();
      const autoDone = await trySilentTaggedClipboardSleepIngest(true);
      if (!autoDone) {
        openSleepSyncModal(false);
      }
    } else {
      trySilentTaggedClipboardSleepIngest(false);
    }
  }

  async function initApp() {
    await loadPersistedState();
    checkDailyRollover();

    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const actionParam = params.get('action');
    if (tabParam && ['workout', 'library', 'history', 'nutrition', 'telemetry'].includes(tabParam)) {
      appState.activeTab = tabParam;
    }

    const autoSleepImported = ingestSleepFromUrlParams();

    syncControlsFromState();
    renderAll();
    registerServiceWorker();

    if (autoSleepImported) {
      await persistState();
      const dec = computeScheduleDecision();
      if (isIOSMobileBrowser()) {
        // User's old Shortcut used "Open URLs" and landed in Safari instead of their Home Screen App!
        openSleepSyncModal(true);
      } else {
        showToast(`🌙 已自動載入睡眠 (${appState.telemetry.sleepHours} hr)，今日安排：${dec.activeDay.short.replace(/^D\d+\s*/, '')}`);
      }
    } else if (actionParam === 'feedback') {
      openFeedbackQuickModal('');
    } else if (actionParam === 'sleep') {
      openSleepSyncModal(false);
    } else {
      trySilentTaggedClipboardSleepIngest();
    }

    // Global paste listener so pasting sleep text anywhere inside the phone's page immediately applies it
    document.addEventListener('paste', (ev) => {
      const tag = ev.target?.tagName;
      if ((tag === 'INPUT' || tag === 'TEXTAREA') && ev.target?.id !== 'sleep-paste-input') return;
      const pasted = ev.clipboardData?.getData('text') || '';
      const parsed = parseFreeformSleepString(pasted);
      if (parsed && applyImportedSleepMetrics(parsed, '貼上直載')) {
        ev.preventDefault();
        closeSleepSyncModal();
        syncControlsFromState(true);
        renderAll();
        persistState();
        const dec = computeScheduleDecision();
        showToast(`🌙 已載入睡眠 ${appState.telemetry.sleepHours}h · 今日排課：${dec.activeDay.short.replace(/^D\d+\s*/, '')}`);
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleReturnFromShortcut();
      }
    });

    window.addEventListener('focus', () => {
      handleReturnFromShortcut();
    });

    window.addEventListener('pageshow', () => {
      handleReturnFromShortcut();
    });

    window.addEventListener('hashchange', () => {
      if (ingestSleepFromUrlParams()) {
        syncControlsFromState(true);
        renderAll();
        persistState();
        const dec = computeScheduleDecision();
        showToast(`🌙 已更新睡眠 (${appState.telemetry.sleepHours} hr) → 今日排課：${dec.activeDay.short.replace(/^D\d+\s*/, '')}`);
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      closeExerciseModal();
      closePickerModal();
      closeSaveWorkoutSheet();
      closeCustomExerciseModal();
      closeFeedbackQuickModal();
      closeCalcModal();
      closeSleepSyncModal();
    });

    const handleViewportChange = () => {
      requestAnimationFrame(() => {
        if (appState.activeTab === 'history') renderHistoryTrendChart();
        if (appState.activeTab === 'telemetry' && appState.telemetrySubTab === 'readiness') renderTelemetryChart();
      });
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
  }

  window.FitFlow = {
    switchTab,
    switchTelemetrySubTab,
    toggleDesktopFrame,
    toggleDesktopLandscape,
    toggleWakeLock,
    changeSplitMode,
    selectScheduleSlot,
    toggleForcePlannedStrength,
    applyProgressionChoice,
    setCardioProtocol,
    stepCardioField,
    updateCardioField,
    completeCardioSession,
    completeRestDayCheckIn,
    setGoal,
    toggleWarmup,
    saveExerciseMemo,
    setExerciseFeel,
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
    showPoseEndpoint,
    updateOneRM,
    updatePeriodization,
    setHistoryChartMode,
    deleteHistoryItem,
    selectMealDate,
    updateNutrition,
    setDietMode,
    addQuickFood,
    addWater,
    saveDailyNutritionSnapshot,
    updateMealIntake,
    applyRecommendedMeals,
    openCalcModal,
    closeCalcModal,
    switchCalcTarget,
    pressCalcKey,
    addCalcQuickDelta,
    applyCalcResult,
    openSleepSyncModal,
    closeSleepSyncModal,
    copySleepShortcutUrl,
    copyShortcutName,
    markPendingShortcutReturn,
    quickGrabPhoneSleep,
    copyCurrentSleepToBridge,
    parseSleepFromClipboardOrInput,
    testAutoSleepIngest,
    importSleepDataFile,
    syncTelemetrySlider,
    syncTelemetryNumber,
    toggleAutoRegulate,
    applyTelemetryPreset,
    clearTelemetryPreset,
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
