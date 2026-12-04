/* ============================================================
   FitFlow AI — iPhone 17 長期記錄與迭代回饋核心引擎 (v1.2.0)
   整合本機升級版：逆向運動學(IK)器材力線引擎、課表進行鎖定(Session Lock)、
   Mifflin-St Jeor 活動量代謝模型、跨日餐食日曆、模擬預覽分離與雙向備份相容。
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
      schemaVersion: 3,
      lastActiveDate: today,
      activeTab: 'workout',
      telemetrySubTab: 'readiness',
      historyChartMode: 'volume',
      desktopFrame: true,
      goal: 'hypertrophy',
      oneRM: { squat: 120, bench: 90, deadlift: 145, ohp: 60, bodyweight: 72 },
      telemetry: { bodyBattery: 84, hrv: 72, sleepHours: 7.6, rhr: 53, doms: 3, autoRegulate: true },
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

  function hydrateLoadedObject(loaded) {
    const base = createDefaultState();
    const merged = mergeState(base, loaded);
    if (loaded.setLogs && typeof loaded.setLogs === 'object') merged.setLogs = loaded.setLogs;
    if (loaded.exerciseMemos && typeof loaded.exerciseMemos === 'object') merged.exerciseMemos = loaded.exerciseMemos;
    if (loaded.todayExFeel && typeof loaded.todayExFeel === 'object') merged.todayExFeel = loaded.todayExFeel;
    if (loaded.mealHistory && typeof loaded.mealHistory === 'object') merged.mealHistory = loaded.mealHistory;
    if (loaded.telemetryHistory && typeof loaded.telemetryHistory === 'object') merged.telemetryHistory = loaded.telemetryHistory;
    if (loaded.session && isValidDateStr(loaded.session.date)) merged.session = loaded.session;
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
    if (appState.lastActiveDate && appState.lastActiveDate !== today) {
      appState.waterMl = 0;
      appState.nutrition.waterMl = 0;
      appState.lastActiveDate = today;
      persistState();
    }
  }

  /* ============================================================
     2. COMBINED EXERCISE CATALOG & BIOMECHANICAL IK RENDERER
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
      const dumbbell = ([x, y]) => line([x - 5, y], [x + 5, y]) + dot([x - 5, y], 2.3) + dot([x + 5, y], 2.3);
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
     4. SCREEN WAKE LOCK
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
     5. READINESS SCORE & NON-DESTRUCTIVE TELEMETRY SIMULATION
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
      return { mode: 'normal', factor: 1.0, label: '自動調節已關閉 (100%)', chipClass: 'cyan', title: '手動模式 — 維持原定 100% 課表' };
    }
    if (score >= 75) {
      return { mode: 'normal', factor: 1.0, label: '100% 正常執行', chipClass: 'sage', title: '生理準備度極佳 — 執行 100% 課表容量' };
    }
    if (score >= 50) {
      return { mode: 'deload', factor: 0.8, label: '減少工作組數', chipClass: 'amber', title: '中度疲勞警示 — 減少工作組數' };
    }
    return { mode: 'recovery', factor: 0.5, label: '切換活動度修復', chipClass: 'error', title: '高壓疲勞警戒 — 建議切換為關節活動度與筋膜修復' };
  }

  function updateTelemetryDisplays() {
    const score = computeReadiness();
    const reg = getRegulationMode(score);
    const t = currentTelemetry();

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

    const minutes = Math.round(t.sleepHours * 60);
    setTxt('stage-duration', `${Math.floor(minutes / 60)} 小時 ${minutes % 60} 分`);
    setTxt(
      'telemetry-source',
      simulatedTelemetry
        ? '模擬預覽 · 不列入趨勢'
        : appState.telemetryDate === getTodayStr()
          ? '今日手動輸入'
          : '目前顯示預設值或上次輸入'
    );

    const toggleEl = document.getElementById('auto-reg-toggle');
    const boxEl = document.getElementById('auto-reg-box');
    if (toggleEl && boxEl) {
      toggleEl.classList.toggle('done', !!t.autoRegulate);
      toggleEl.setAttribute('aria-pressed', String(!!t.autoRegulate));
      boxEl.textContent = t.autoRegulate ? '✓' : '';
    }

    const stays = appState.session || (appState.customExercises && reg.mode === 'recovery');
    setTxt(
      'reg-status-title',
      appState.session
        ? '本次訓練已開始，維持目前課表'
        : stays
          ? '準備度偏低，保留自訂動作並調整組數'
          : reg.title
    );
    const chip = document.getElementById('reg-status-chip');
    if (chip) {
      chip.textContent = stays ? '保留目前動作' : reg.label;
      chip.className = `status-chip ${reg.chipClass}`;
    }
    setTxt('reg-status-desc', `Body Battery ${t.bodyBattery} · HRV ${t.hrv} ms · 睡眠 ${t.sleepHours} hr · RHR ${t.rhr} bpm · DOMS ${t.doms}/10`);
  }

  function updateTelemetryValue(key, value) {
    if (value === '' || !Number.isFinite(Number(value))) return;
    const bounds = { bodyBattery: [5, 100], hrv: [10, 150], sleepHours: [3, 12], rhr: [38, 95], doms: [1, 10] };
    simulatedTelemetry = null;
    appState.telemetry[key] = clamp(value, ...bounds[key]);
    appState.telemetryDate = getTodayStr();
    appState.telemetryHistory[appState.telemetryDate] = {
      score: computeReadiness(),
      hrv: appState.telemetry.hrv
    };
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
    syncControlsFromState(true);
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    showToast('已套用模擬預覽（不覆寫真實趨勢紀錄）');
  }

  function clearTelemetryPreset() {
    simulatedTelemetry = null;
    syncControlsFromState(true);
    updateTelemetryDisplays();
    renderWorkoutTab();
    renderTelemetryChart();
    showToast('已結束模擬，恢復顯示個人設定');
  }

  /* ============================================================
     6. ZERO-CDN RETINA CANVAS CHART ENGINE
     ============================================================ */
  function drawDualLineChart(canvas, labels, seriesA, seriesB) {
    if (!canvas || !canvas.parentElement) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(260, rect.width || 340);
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
        grad.addColorStop(0, 'rgba(99, 199, 214, 0.28)');
        grad.addColorStop(1, 'rgba(99, 199, 214, 0.01)');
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
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      validPts.forEach((p) => {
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
        { label: '準備度 (分)', data: scores, color: '#63c7d6' },
        { label: 'HRV (ms)', data: hrvs, color: '#87d69b' }
      );
      return;
    }

    const score = computeReadiness();
    const hrv = currentTelemetry().hrv;
    drawDualLineChart(
      canvas,
      ['D-6', 'D-5', 'D-4', 'D-3', 'D-2', '昨日', '今日'],
      { label: 'Readiness 預覽', data: [78, 82, 74, 69, 75, 81, score], color: '#63c7d6' },
      { label: 'HRV (ms)', data: [66, 70, 63, 58, 64, 69, hrv], color: '#87d69b' }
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
          : '於「三餐營養」點擊「儲存選定日期體重與飲食快照」即可累積長期曲線';
      }
      drawDualLineChart(canvas, labels, { label: '體重 (kg)', data: weights, color: '#87d69b' }, null);
      return;
    }

    const sessions = appState.history.slice(-10);
    if (sessions.length === 0) {
      if (emptyHint) emptyHint.textContent = '儲存第一筆訓練後，此處將自動繪製真實外加重量總量曲線';
      drawDualLineChart(canvas, ['尚未記錄'], { label: '外加重量總量 (kg)', data: [0], color: '#63c7d6' }, null);
      return;
    }
    if (emptyHint) emptyHint.textContent = `顯示最近 ${sessions.length} 次訓練外加重量總量變化`;
    const labels = sessions.map((s) => s.date.slice(5));
    const vols = sessions.map((s) => s.totalVolume || 0);
    drawDualLineChart(canvas, labels, { label: '外加重量總量 (kg)', data: vols, color: '#63c7d6' }, null);
  }

  /* ============================================================
     7. WORKOUT TAB (Session Locking, Timed Sets, Steppers, Memos)
     ============================================================ */
  function workoutPlan() {
    if (appState.session) return appState.session;
    const mode = getRegulationMode(computeReadiness()).mode;
    const goal = mode === 'recovery' ? 'mobility' : appState.goal;
    return {
      goal,
      deload: mode === 'deload',
      exercises: (Array.isArray(appState.customExercises) && appState.customExercises.length > 0)
        ? appState.customExercises
        : DATA.GOALS[goal].exercises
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
      deload: plan.deload,
      exercises: plan.exercises.slice(),
      date: getTodayStr(),
      readiness: appState.telemetryDate === getTodayStr() && !simulatedTelemetry ? computeReadiness() : computeReadiness(appState.telemetry)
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
    if (existing && existing.goal === plan.goal && existing.work && existing.work.length > 0) {
      return existing;
    }

    const targetSets = Math.max(1, goalObj.sets - Number(plan.deload));
    const lastPerf = getExerciseLastPerformance(ex.id);
    const calcKg = calcWorkingWeight(ex, goalObj);
    const kg = (!ex.seconds && plan.goal !== 'mobility' && lastPerf && lastPerf.kg > 0) ? lastPerf.kg : calcKg;
    const reps = ex.seconds || (plan.goal === 'mobility' ? 8 : (parseInt(goalObj.reps, 10) || 8));

    let previousKg = 0;
    const ramp = kg >= 30 ? [20, kg * 0.5, kg * 0.75].flatMap((weight, index) => {
      const rounded = Math.max(20, Math.round(weight / 2.5) * 2.5);
      if (rounded <= previousKg || rounded >= kg) return [];
      previousKg = rounded;
      return [{ label: ['空槓', '50%', '75%'][index], kg: rounded, reps: [10, 5, 3][index], done: false }];
    }) : [];

    const work = Array.from({ length: targetSets }, () => ({ kg, reps, rpe: 8, done: false }));
    appState.setLogs[ex.id] = { goal: plan.goal, ramp, work };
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
    showToast(appState.session ? `下次訓練將採用「${DATA.GOALS[goalKey].name}」` : `已切換目標：${DATA.GOALS[goalKey].name}`);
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

  function renderWorkoutTab() {
    const plan = workoutPlan();
    const goalObj = DATA.GOALS[plan.goal];
    const sesDateEl = document.getElementById('session-date');
    if (sesDateEl) {
      sesDateEl.textContent = appState.session ? `進行中訓練鎖定日期：${appState.session.date}` : '';
    }
    document.querySelectorAll('.goal-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.goal === appState.goal);
    });
    const tagEl = document.getElementById('goal-spec-tag');
    if (tagEl) tagEl.textContent = `${goalObj.name} · ${goalObj.tag}`;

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
      const unitLabel = ex.seconds ? '秒數' : '次數';
      const stepRepDelta = ex.seconds ? 15 : 1;

      logs.work.forEach((s) => {
        totalSets++;
        if (s.done) {
          doneSets++;
          totalVol += setVolume(ex, s);
        }
      });

      const lastBanner = lastPerf
        ? `<div class="well" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px;">
             <span class="data-label" style="color:var(--tertiary);">上次最佳 (${lastPerf.date.slice(5)})：${lastPerf.kg > 0 ? `${lastPerf.kg}kg × ` : ''}${lastPerf.reps}${ex.seconds ? '秒' : '次'} @RPE${lastPerf.rpe}${lastPerf.e1rm ? ` · e1RM ${lastPerf.e1rm}` : ''}</span>
             ${!ex.seconds && lastPerf.kg > 0 ? `<button type="button" class="btn btn-sm" style="min-height:28px; padding:2px 8px;" onclick="FitFlow.applyLastWeight('${ex.id}')">帶入+2.5kg</button>` : ''}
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
        return `<button type="button" class="filter-chip ${active ? 'active' : ''}" style="min-height:30px; padding:2px 10px; font-size:0.72rem;" onclick="FitFlow.setExerciseFeel('${ex.id}', '${ft.id}')">${ft.label}</button>`;
      }).join('');

      const weightBadge = logs.work[0] && logs.work[0].kg > 0
        ? `${logs.work[0].kg} kg`
        : ex.oneRMKey === 'bodyweight'
          ? '自重／無外加負重'
          : '重量自填';

      return `<article class="ex-card">
        <div class="panel-header">
          <div>
            <div class="data-label">${escapeHtml(ex.cat)} · ${escapeHtml(ex.muscles)}</div>
            <h3 class="subhead">${exIdx + 1}. ${escapeHtml(ex.name)} <span class="data-label">(${escapeHtml(ex.en)})</span></h3>
          </div>
          <span class="status-chip cyan">${weightBadge}</span>
        </div>

        ${lastBanner}

        <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')" title="點擊開啟逆向運動學動態解析">
          <div class="pose-box">
            ${drawExercise(ex, 0, { width: 118, height: 96 })}
            <span class="pose-caption">起始 Setup</span>
          </div>
          <span class="data-label" style="color:var(--primary);">▶ 動態圖解</span>
          <div class="pose-box">
            ${drawExercise(ex, 1, { width: 118, height: 96 })}
            <span class="pose-caption">終點 End</span>
          </div>
        </div>

        <input type="text" class="memo-input" placeholder="器材設定/個人備忘（例：椅背第3格、握距食指壓環…）" value="${escapeHtml(memoVal)}" onchange="FitFlow.saveExerciseMemo('${ex.id}', this.value)">

        ${rampHtml}

        <div class="set-header-row">
          <span style="text-align:center;">組</span>
          <span style="text-align:center;">重量 (kg)</span>
          <span style="text-align:center;">${unitLabel}</span>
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

  function applyLastWeight(exId) {
    const last = getExerciseLastPerformance(exId);
    const log = appState.setLogs[exId];
    if (!last || !log) return;
    lockWorkout();
    const nextKg = last.kg > 0 ? last.kg + 2.5 : 0;
    log.work.forEach((w) => {
      w.kg = nextKg;
      w.reps = last.reps;
    });
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
    showToast(`已依漸進超負荷帶入 ${nextKg} kg × ${last.reps}`);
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
    updateTelemetryDisplays();
    renderWorkoutTab();
    persistState();
    showToast('已重設為預設課表');
  }

  /* ============================================================
     8. POST-WORKOUT SAVE & FEEDBACK SHEET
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

    const sumEl = document.getElementById('post-workout-summary-line');
    if (sumEl) {
      sumEl.textContent = `今日完成 ${doneSets} 組 · 外加重量總量 ${Math.round(totalVol).toLocaleString()} kg · Readiness ${computeReadiness()} 分`;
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
          unit: unit,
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
    const goalName = DATA.GOALS[session ? session.goal : appState.goal].name;

    const summary = detailedExercises.map((ex) => {
      const feelObj = DATA.FEEL_TAGS.find((f) => f.id === ex.feel);
      const setsStr = ex.sets.map((s) => `${s.kg ? `${s.kg} kg × ` : ''}${s.reps}${ex.unit} @${s.rpe}`).join(' / ');
      return `${ex.name}${feelObj ? `[${feelObj.label}]` : ''} ${setsStr}`;
    }).join('；');

    const record = {
      id: Date.now(),
      date: dateStr,
      goalName: goalName,
      readiness: session ? session.readiness : computeReadiness(),
      hrv: appState.telemetry.hrv,
      doneSets: doneSets,
      totalVolume: Math.round(totalVol),
      volumeType: 'external',
      rating: sessionRating,
      joints: selectedJointTags.slice(),
      note: noteVal,
      summary: summary,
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
    closeSaveWorkoutSheet();
    syncControlsFromState(true);
    renderAll();
    persistState();
    showToast(`已儲存 ${dateStr} 訓練與體感回饋（共 ${doneSets} 組）`);
  }

  /* ============================================================
     9. WALL-CLOCK REST TIMER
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
     10. EXERCISE LIBRARY, CUSTOM EXERCISES & PICKER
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
      countLbl.textContent = `顯示 ${filtered.length} / 共 ${allEx.length} 項動作 · 含起始、終點與常見錯誤標記`;
    }

    const grid = document.getElementById('library-grid');
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="panel">
        <p style="margin:0;">找不到符合「${escapeHtml(query)}」的動作，可清除關鍵字或點擊上方「+ 新增自訂動作」！</p>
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
        ${last ? `<div class="data-label" style="color:var(--tertiary);">最近紀錄 (${last.date})：${last.kg > 0 ? `${last.kg}kg × ` : ''}${last.reps}${ex.seconds ? '秒' : '次'}</div>` : ''}
        ${memo ? `<div class="well" style="font-size:0.8125rem; color:var(--warning);">備忘：${escapeHtml(memo)}</div>` : ''}
        <div class="ex-diagram-strip" onclick="FitFlow.openExerciseModal('${ex.id}')">
          <div class="pose-box">
            ${drawExercise(ex, 0, { width: 112, height: 92 })}
            <span class="pose-caption">起始 Setup</span>
          </div>
          <span class="data-label" style="color:var(--primary);">▶ 動態示範</span>
          <div class="pose-box">
            ${drawExercise(ex, 1, { width: 112, height: 92 })}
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
     11. INTERACTIVE IK EXERCISE MODAL & POSE ENDPOINT SWITCH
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
     12. 1RM, PERIODIZATION & HISTORY LOGS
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
    showToast('已刪除此筆訓練紀錄');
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

    const setTxt = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setTxt('header-cycle-info', `第 ${p.currentWeek}/${p.totalWeeks} 週 · 檢驗：${testWeek} · 累積 ${appState.history.length} 練`);
    setTxt('cycle-phase-badge', phaseName);
    setTxt('cycle-week-display', `W${p.currentWeek} / ${p.totalWeeks}`);
    setTxt('cycle-countdown-display', testWeek);
    setTxt('cycle-pct-display', `${pct}%`);

    const bar = document.getElementById('cycle-progress-bar');
    if (bar) bar.style.width = `${pct}%`;

    const sbd = appState.oneRM.squat + appState.oneRM.bench + appState.oneRM.deadlift;
    setTxt('rm-ratio-summary', `總和三大項 (SBD)：${sbd} kg · 課表依目標百分比自動四捨五入至 2.5 kg`);

    renderHistoryTrendChart();

    const histList = document.getElementById('history-list');
    if (!histList) return;
    if (!appState.history || appState.history.length === 0) {
      histList.innerHTML = `<div class="well">
        <div style="font-weight:600; margin-bottom:4px;">尚無已儲存的訓練紀錄</div>
        <p class="data-label" style="margin:0;">於「今日課表」勾選完成的工作組並點擊「完成訓練並記錄今日體感與回饋」，紀錄將永久保存在本機並支援匯出備份。</p>
      </div>`;
      return;
    }

    histList.innerHTML = appState.history.slice().reverse().map((item) => {
      const painAlert = Array.isArray(item.joints) && item.joints.some((j) => j !== '無不適')
        ? `<span class="status-chip error">注意：${escapeHtml(item.joints.join('、'))}</span>`
        : '';
      const volLabel = item.volumeType === 'external' ? '外加重量總量' : '訓練容量';
      return `<div class="well" style="display:grid; gap:6px;">
        <div class="panel-header">
          <span style="font-weight:700;">${escapeHtml(item.date)} · ${escapeHtml(item.goalName)}</span>
          <div class="action-row">
            <span class="status-chip sage">體感 ${item.rating || 5}/5</span>
            <span class="status-chip cyan">R:${item.readiness ?? '—'}</span>
          </div>
        </div>
        <div class="data-label">完成 ${item.doneSets} 組 · ${volLabel} ${(item.totalVolume || 0).toLocaleString()} kg</div>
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
     13. MIFFLIN-ST JEOR NUTRITION & MULTI-DATE MEAL LOGGER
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
    showToast(`${item.label} (${item.kcal}kcal / ${item.p}g 蛋白質)`);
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

    const meals = mealsForDate();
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
    if (val === '' || !Number.isFinite(Number(val))) return;
    const meals = mealsForDate(true);
    if (!meals[mealKey]) meals[mealKey] = { kcal: 0, protein: 0 };
    meals[mealKey][field] = clamp(val, 0, field === 'kcal' ? 4000 : 400);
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
     14. FEEDBACK HUB, AI UPDATE PROMPT & UNIVERSAL v2 BACKUP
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

    lines.push(``, `## 三、使用者自訂擴充動作（共 ${appState.userExercises.length} 項）`);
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
        lines.push(`- [${w.date}] ${w.goalName}｜${w.doneSets}組｜外加總量 ${w.totalVolume}kg｜體感 ${w.rating || 5}/5｜${w.summary}${w.note ? `（筆記：${w.note}）` : ''}`);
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
      h.volumeType === 'external' ? '外加重量' : '舊版容量',
      h.rating || 5,
      (h.joints || ['無不適']).join('/'),
      h.summary,
      h.note || ''
    ]);

    const content = fmt === 'csv'
      ? [['日期', '訓練目標', '準備度', '完成組數', '總量（kg）', '總量類型', '體感評分', '關節狀態', '課表明細', '訓練筆記'], ...rows]
          .map((r) => r.map(csvCell).join(',')).join('\r\n')
      : rows.map(([date, goal, readiness, sets, vol, kind, rating, joints, summary, note]) =>
          `[${date}] ${goal}｜準備度 ${readiness || '—'}｜${sets} 組｜${kind} ${vol} kg｜體感 ${rating}/5｜關節 ${joints}\n${summary}${note ? `\n筆記：${note}` : ''}`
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
        if (!confirm(`這份備份包含 ${histCount} 筆訓練紀錄。確定以備份取代目前資料？`)) {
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
        showToast(`成功還原備份！（含 ${appState.history.length} 筆訓練紀錄）`);
      } catch (err) {
        showToast('解析備份 JSON 失敗，請確認檔案完整性');
      } finally {
        event.target.value = '';
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  /* ============================================================
     15. iOS STANDALONE CHECK, SERVICE WORKER & APP INIT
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
      showToast('同步完成，正在載入 v1.2 最新版本（訓練紀錄完整保留）…');
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      window.location.reload();
    }
  }

  async function initApp() {
    await loadPersistedState();
    checkDailyRollover();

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

    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      closeExerciseModal();
      closePickerModal();
      closeSaveWorkoutSheet();
      closeCustomExerciseModal();
      closeFeedbackQuickModal();
    });

    window.addEventListener('resize', () => {
      if (appState.activeTab === 'history') renderHistoryTrendChart();
      if (appState.activeTab === 'telemetry' && appState.telemetrySubTab === 'readiness') renderTelemetryChart();
    });
  }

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
