/* ============================================================
   FitFlow AI — 核心知識庫、逆向運動學力線模型與營養資料庫 (v1.2.0)
   同步本機最新升級版：31 項逆向運動學(IK)器材力線圖解、Mifflin-St Jeor 代謝模型、
   計時活動度動作、自訂動作擴充與台灣外食快選。
   ============================================================ */

window.FITFLOW_DATA = {
  APP_VERSION: '1.4.2-Cupertino',

  SPLIT_MODES: {
    ppl_cardio_7: {
      name: '推/拉/有氧/腿/綜合/休息 7日全能循環',
      days: [
        {
          slotId: 'push',
          short: 'D1 推力',
          title: '推力主項日（胸・前中肩・三頭）',
          type: 'strength',
          exercises: ['bench_press', 'incline_db_press', 'ohp', 'parallel_dips', 'tricep_pushdown']
        },
        {
          slotId: 'pull',
          short: 'D2 拉力',
          title: '拉力主項日（背闊・後肩・二頭）',
          type: 'strength',
          exercises: ['pull_up', 'barbell_row', 'lat_pulldown', 'face_pull', 'hammer_curl']
        },
        {
          slotId: 'cardio_1',
          short: 'D3 有氧',
          title: '有氧心肺與抗旋轉核心日',
          type: 'cardio',
          cardioProtocol: 'zone2',
          exercises: ['pallof_press', 'ab_wheel']
        },
        {
          slotId: 'legs',
          short: 'D4 下肢',
          title: '下肢腿臀主項日（深蹲・後鏈）',
          type: 'strength',
          exercises: ['back_squat', 'rdl', 'bulgarian_split_squat', 'leg_press', 'hanging_leg_raise']
        },
        {
          slotId: 'full_weak',
          short: 'D5 綜合',
          title: '全身綜合與線條補強日',
          type: 'strength',
          exercises: ['front_squat', 'arnold_press', 'one_arm_db_row', 'cable_fly', 'barbell_curl']
        },
        {
          slotId: 'cardio_mob',
          short: 'D6 輕有氧',
          title: '主動恢復有氧與筋膜鬆動日',
          type: 'cardio',
          cardioProtocol: 'jog180',
          exercises: ['thoracic_rotation', 'hip_capsule_mob', 'myofascial_roll']
        },
        {
          slotId: 'rest_full',
          short: 'D7 休息日',
          title: '完全休息與超量恢復日',
          type: 'rest',
          exercises: ['thoracic_rotation', 'hip_capsule_mob', 'myofascial_roll']
        }
      ]
    },
    ul_cardio_7: {
      name: '上下肢分化＋有氧＋雙休息日循環',
      days: [
        {
          slotId: 'upper_a',
          short: 'D1 上肢A',
          title: '上肢肌力 A（水平推拉主導）',
          type: 'strength',
          exercises: ['bench_press', 'barbell_row', 'incline_db_press', 'lat_pulldown', 'face_pull']
        },
        {
          slotId: 'lower_a',
          short: 'D2 下肢A',
          title: '下肢肌力 A（深蹲與股四頭主導）',
          type: 'strength',
          exercises: ['back_squat', 'rdl', 'bulgarian_split_squat', 'pallof_press']
        },
        {
          slotId: 'cardio_a',
          short: 'D3 有氧',
          title: '有氧燃脂與心肺代謝日',
          type: 'cardio',
          cardioProtocol: 'zone2',
          exercises: ['ab_wheel', 'thoracic_rotation']
        },
        {
          slotId: 'rest_1',
          short: 'D4 休息日',
          title: '週中休息與神經修復日',
          type: 'rest',
          exercises: ['hip_capsule_mob', 'myofascial_roll']
        },
        {
          slotId: 'upper_b',
          short: 'D5 上肢B',
          title: '上肢肌力 B（垂直推拉與手臂）',
          type: 'strength',
          exercises: ['ohp', 'pull_up', 'parallel_dips', 'one_arm_db_row', 'barbell_curl', 'tricep_pushdown']
        },
        {
          slotId: 'lower_b',
          short: 'D6 下肢B',
          title: '下肢肌力 B（硬舉與後鏈臀腿）',
          type: 'strength',
          exercises: ['conv_deadlift', 'leg_press', 'pistol_squat', 'hanging_leg_raise']
        },
        {
          slotId: 'rest_2',
          short: 'D7 休息日',
          title: '週末完全休息與超量恢復日',
          type: 'rest',
          exercises: ['thoracic_rotation', 'hip_capsule_mob', 'myofascial_roll']
        }
      ]
    },
    goal_classic: {
      name: '依單一訓練目標固定課表（搭配有氧/休息輪替）',
      days: [
        { slotId: 'goal_s1', short: 'D1 主課表', title: '目標主項訓練 A', type: 'goal_strength', exercises: [] },
        { slotId: 'cardio_g1', short: 'D2 有氧日', title: 'Zone 2 心肺有氧與核心', type: 'cardio', cardioProtocol: 'zone2', exercises: ['pallof_press', 'myofascial_roll'] },
        { slotId: 'goal_s2', short: 'D3 主課表', title: '目標主項訓練 B', type: 'goal_strength', exercises: [] },
        { slotId: 'rest_g1', short: 'D4 休息日', title: '肌肉修復休息日', type: 'rest', exercises: ['thoracic_rotation', 'hip_capsule_mob'] },
        { slotId: 'goal_s3', short: 'D5 主課表', title: '目標主項訓練 C', type: 'goal_strength', exercises: [] },
        { slotId: 'cardio_g2', short: 'D6 有氧/HIIT', title: '間歇代謝或超慢跑有氧日', type: 'cardio', cardioProtocol: 'hiit', exercises: ['ab_wheel', 'myofascial_roll'] },
        { slotId: 'rest_g2', short: 'D7 休息日', title: '完全休息與睡眠回充日', type: 'rest', exercises: ['thoracic_rotation', 'hip_capsule_mob', 'myofascial_roll'] }
      ]
    }
  },

  CARDIO_PROTOCOLS: {
    zone2: {
      id: 'zone2',
      name: 'Zone 2 穩態燃脂心肺',
      minutes: 40,
      targetHr: 135,
      kcalPerMin: 7.5,
      equipment: '坡度跑步機 (坡度8–12 / 速度4.5–5.5)、室內單車或橢圓機',
      guide: '維持「可說完整句子但略喘」的鼻呼吸強度（約最大心率 65–75%），最大化脂肪氧化與粒線體密度，且完全不干擾隔日重訓力量恢復。'
    },
    hiit: {
      id: 'hiit',
      name: 'HIIT 高強度間歇衝刺',
      minutes: 20,
      targetHr: 162,
      kcalPerMin: 11.5,
      equipment: '風扇車、划船機、戰繩或操場衝刺',
      guide: '熱身 5 分鐘 → 執行「20 秒全力輸出 + 40 秒慢速恢復」共 10–12 趟 → 緩和 3 分鐘。提升最大攝氧量 (VO2max) 與運動後過量氧耗 (EPOC)。'
    },
    jog180: {
      id: 'jog180',
      name: '180 步頻超慢跑／恢復慢跑',
      minutes: 35,
      targetHr: 128,
      kcalPerMin: 6.8,
      equipment: '戶外平地、超慢跑墊或跑步機',
      guide: '前腳掌先著地、膝蓋微彎保持彈性，步頻維持 180 bpm 小步輕鬆跑，促進下肢微血管血流並加速重訓後乳酸與代謝廢物清除。'
    },
    ruck_walk: {
      id: 'ruck_walk',
      name: '戶外快走／低壓高消耗步數日',
      minutes: 50,
      targetHr: 115,
      kcalPerMin: 5.5,
      equipment: '戶外快走或微負重背包健走',
      guide: '最適合昨晚睡眠略少或關節微疲勞時執行，零皮質醇壓力下穩定拉高每日非運動活動消耗 (NEAT)。'
    }
  },

  CATEGORIES: [
    '全部',
    '胸部',
    '背部',
    '下肢腿臀',
    '肩部',
    '手臂',
    '核心腹肌',
    '囚徒自重健身進階',
    '關節活動度與筋膜修復'
  ],

  FEEL_TAGS: [
    { id: 'smooth', label: '發力順暢', chip: 'sage' },
    { id: 'pump', label: '泵感極佳', chip: 'cyan' },
    { id: 'heavy', label: '偏重吃力', chip: 'amber' },
    { id: 'joint', label: '關節卡/代償', chip: 'error' }
  ],

  JOINT_TAGS: ['無不適', '前肩/肩袖', '手肘', '手腕', '上背/頸椎', '下背/腰椎', '髖關節/鼠蹊', '膝蓋', '腳踝'],

  FEEDBACK_CATEGORIES: [
    { id: 'exercise_add', label: '動作庫擴充需求', hint: '例如：希望新增臀推、臉拉變式、器械飛鳥或修正某動作圖解' },
    { id: 'program_logic', label: '課表與重量換算', hint: '例如：某目標組數太多、1RM 百分比太重、希望新增三分化課表' },
    { id: 'ux_iphone', label: 'iPhone 17 介面與操作', hint: '例如：組間單手按鈕位置、字體大小、計時器提醒方式' },
    { id: 'nutrition', label: '三餐營養與外食單品', hint: '例如：新增常吃的便當/乳清品牌、調整減脂熱量公式' },
    { id: 'body_pain', label: '身體痠痛/代償觀察', hint: '例如：深蹲過 100kg 右髖夾擠、臥推左手腕微酸，供下次課表調整' },
    { id: 'bug_other', label: '異常回報或其他想法', hint: '記錄任何使用異常或未來升級點子' }
  ],

  QUICK_FOOD_ITEMS: [
    { label: '+ 茶葉蛋 1顆', kcal: 75, p: 7, meal: 'peri' },
    { label: '+ 舒肥雞胸 1包', kcal: 165, p: 33, meal: 'lunch' },
    { label: '+ 無糖豆漿 400ml', kcal: 140, p: 14, meal: 'breakfast' },
    { label: '+ 乳清蛋白 1匙', kcal: 120, p: 25, meal: 'peri' },
    { label: '+ 烤地瓜 150g', kcal: 185, p: 3, meal: 'breakfast' },
    { label: '+ 白飯 1碗(200g)', kcal: 280, p: 6, meal: 'lunch' },
    { label: '+ 香蕉 1根', kcal: 105, p: 1, meal: 'peri' },
    { label: '+ 希臘優格 150g', kcal: 135, p: 14, meal: 'dinner' }
  ],

  BARBELL_LIFTS: [
    'back_squat', 'front_squat', 'bench_press', 'rdl', 'conv_deadlift', 'ohp', 'barbell_row', 'barbell_curl'
  ],

  // Inverse-kinematics biomechanical constraints & apparatus descriptors
  MODEL_DETAILS: {
    back_squat: { rack: [0, -4], leg: [26, 26], ground: 118, lowering: true },
    front_squat: { rack: [4, -3], leg: [26, 26], ground: 118, lowering: true },
    rdl: { ground: 118, lowering: true, leg: [26, 26] },
    conv_deadlift: { ground: 118, leg: [26, 26], phase: ['拉起槓鈴', '控制回到地面'] },
    bulgarian_split_squat: { ground: 118, rearFoot: [48, 88], lowering: true },
    leg_press: { seat: 'leg_press', lowering: true, track: 'ank' },
    bench_press: { seat: 'bench', ground: 116, lowering: true, track: 'wr' },
    incline_db_press: { seat: 'incline', ground: 120, lowering: true, track: 'wr' },
    parallel_dips: { fixedGrip: 'dips', lowering: true, track: 'sh' },
    cable_fly: { ground: 118, anchor: [35, 44], phase: ['向前合攏', '控制打開'] },
    pull_up: { fixedGrip: 'hang', track: 'sh', phase: ['向上拉起', '控制下放'] },
    lat_pulldown: { seat: 'pulldown', ground: 120, anchor: [76, 8], phase: ['向下拉至胸前', '控制上放'] },
    barbell_row: { ground: 118, phase: ['向腹部拉槓', '控制下放'] },
    one_arm_db_row: { seat: 'row', ground: 118, phase: ['肘部向後拉', '控制下放'] },
    ohp: { ground: 118, phase: ['向上推舉', '控制下放'] },
    arnold_press: { seat: 'seated', ground: 116, phase: ['轉腕向上推', '下放並轉腕'] },
    lateral_raise: { ground: 118, mirrorArms: true, phase: ['側向抬臂', '控制下放'] },
    face_pull: { ground: 118, anchor: [139, 34], phase: ['拉向臉部', '控制伸臂'] },
    barbell_curl: { ground: 118, phase: ['屈肘上舉', '控制下放'] },
    tricep_pushdown: { ground: 118, anchor: [104, 16], phase: ['伸肘下壓', '控制屈肘'] },
    hammer_curl: { ground: 118, phase: ['屈肘上舉', '控制下放'] },
    pallof_press: { ground: 118, anchor: [24, 46], phase: ['向前推直', '收回胸前'] },
    hanging_leg_raise: { fixedGrip: 'hang', track: 'ank', phase: ['收腹抬腿', '控制放腿'] },
    ab_wheel: { ground: 118, kneeSupport: true, phase: ['向前推出', '控制回收'] },
    hspu_prison: { ground: 114, fixedGrip: 'floor', wall: 74, lowering: true, track: 'sh' },
    pistol_squat: { ground: 118, freeLeg: [[83, 88], [112, 93]], lowering: true, track: 'hip' },
    prison_bridge: { ground: 114, fixedGrip: 'floor', track: 'hip', phase: ['推地抬髖', '控制還原'] },
    one_arm_pushup: { ground: 110, fixedGrip: 'floor', lowering: true, track: 'sh' },
    thoracic_rotation: { ground: 110, phase: ['旋轉打開胸椎', '慢慢轉回'] },
    hip_capsule_mob: { ground: 110, fixedGrip: 'floor', anchor: [19, 77], track: 'hip', phase: ['骨盆後移', '回到起點'] },
    myofascial_roll: { ground: 110, seat: 'roller', track: 'hip', phase: ['緩慢向一側滾動', '緩慢滾回'] }
  },

  CATEGORY_TEMPLATE_MAP: {
    '胸部': 'bench_press',
    '背部': 'one_arm_db_row',
    '下肢腿臀': 'back_squat',
    '肩部': 'ohp',
    '手臂': 'hammer_curl',
    '核心腹肌': 'pallof_press',
    '囚徒自重健身進階': 'one_arm_pushup',
    '關節活動度與筋膜修復': 'thoracic_rotation'
  },

  EXERCISES: [
    // --- 下肢腿臀 ---
    {
      id: 'back_squat',
      name: '槓鈴背蹲',
      en: 'Barbell Back Squat',
      cat: '下肢腿臀',
      muscles: '股四頭肌、臀大肌、豎脊肌',
      oneRMKey: 'squat',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '下蹲前深吸氣鎖緊核心（瓦式呼吸），站過粘滯點後吐氣',
      setup: '雙腳略寬於肩、腳尖微外八約15–30度；槓鈴置於上背斜方肌上方，肩胛骨下壓收緊形成肌肉墊，槓鈴垂直線對準足中。',
      execution: '髖部與膝蓋同時啟動折疊下蹲，膝蓋朝腳尖方向外撐打開髖部空間；下蹲至髖關節低於膝蓋水平線後，雙腳如踩穿地板般垂直向上推起。',
      errors: '膝蓋內扣（外翻力矩傷半月板與ACL）、重心前移腳跟離地、底端出現「屁股眨眼」腰椎圓屈。',
      cues: '想像雙腳把地面向外「撕開」以啟動臀中肌；視線固定前方斜下方2公尺，維持胸椎挺直與肋骨下壓不外翻。',
      poseStart: { head:[80,22], sh:[79,36], el:[65,46], wr:[71,32], hip:[80,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[60,34,96,34], arrow:[80,44,80,74], muscle:[78,80,12,18,0] },
      poseEnd:   { head:[92,50], sh:[80,62], el:[67,72], wr:[72,59], hip:[64,94], knee:[92,92], ank:[80,118], eq:'barbell', eqPos:[64,60,96,60], arrow:[80,74,80,44], muscle:[68,90,18,12,-15], fault:{ joint:'knee', dx:-14, dy:8, label:'膝蓋內扣 / 腰椎代償' } }
    },
    {
      id: 'front_squat',
      name: '槓鈴前蹲',
      en: 'Barbell Front Squat',
      cat: '下肢腿臀',
      muscles: '股四頭肌、上背胸椎伸肌、核心',
      oneRMKey: 'squat',
      oneRMFactor: 0.80,
      tempo: '3-1-1-0',
      breathing: '頂部吸氣擴張橫膈膜，保持手肘高抬避免塌肩憋氣',
      setup: '採前架位（Front Rack），槓鈴貼緊鎖骨與三角肌前束，雙手肘盡量抬高至平行地面，雙腳與肩同寬。',
      execution: '軀幹保持比背蹲更垂直的角度向下深蹲，膝蓋順勢越過腳尖，感受股四頭肌充分張力，底部停頓後以手肘領先帶動軀幹起身。',
      errors: '手肘下垂導致槓鈴前滑、上背駝背使胸椎崩潰、重心過度壓迫前腳掌。',
      cues: '想像用「手肘指向前方牆壁」來鎖定上背；雙膝順足弓方向前移，足跟與大拇趾球穩固踩地。',
      poseStart: { head:[80,22], sh:[80,36], el:[98,40], wr:[84,36], hip:[78,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[76,34,92,34], arrow:[82,44,82,74], muscle:[80,82,11,16,0] },
      poseEnd:   { head:[84,48], sh:[82,60], el:[102,60], wr:[86,58], hip:[69,94], knee:[94,93], ank:[80,118], eq:'barbell', eqPos:[78,56,94,56], arrow:[82,74,82,44], muscle:[82,88,16,11,10], fault:{ joint:'el', dx:-14, dy:16, label:'手肘塌陷前傾' } }
    },
    {
      id: 'rdl',
      name: '羅馬尼亞硬舉',
      en: 'Romanian Deadlift (RDL)',
      cat: '下肢腿臀',
      muscles: '膕繩肌（腿後）、臀大肌、下背部',
      oneRMKey: 'deadlift',
      oneRMFactor: 0.72,
      tempo: '3-1-1-0',
      breathing: '髖折疊離心下放前吸氣鎖腹壓，夾臀站起過半程吐氣',
      setup: '雙腳與肩同寬、膝關節微彎固定（約15度），雙手握槓貼緊大腿前側，肩胛骨後收下沉、下背反弓繃緊（《硬派健身》要點：可避免股四頭肌過度代償把腿練粗）。',
      execution: '保持小腿幾乎垂直地面，啟動「髖關節向後折疊」將臀部推向後方牆壁，槓鈴沿大腿與小腿前緣貼身滑下至小腿中部（不必觸地），感受到臀部與膕繩肌強烈拉伸後，夾緊臀部將髖向前頂回直立。',
      errors: '變成深蹲（膝蓋前移過多）、槓鈴遠離小腿造成腰椎剪力暴增、下放時腰椎圓背失去反弓張力。',
      cues: '槓鈴全程像刮鬍刀一樣輕貼腿部上下滑動；想像身後有一扇車門，用臀部向後撞開它。',
      poseStart: { head:[80,22], sh:[78,36], el:[82,54], wr:[84,70], hip:[78,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[74,70,94,70], arrow:[84,72,84,96], muscle:[74,82,10,18,0] },
      poseEnd:   { head:[104,48], sh:[92,54], el:[90,74], wr:[88,92], hip:[54,66], knee:[78,94], ank:[80,118], eq:'barbell', eqPos:[78,92,98,92], arrow:[58,66,78,66], muscle:[66,80,16,10,-35], fault:{ joint:'sh', dx:8, dy:14, label:'槓鈴離腿 / 腰椎圓屈' } }
    },
    {
      id: 'conv_deadlift',
      name: '傳統硬舉',
      en: 'Conventional Deadlift',
      cat: '下肢腿臀',
      muscles: '臀大肌、膕繩肌、背闊肌、豎脊肌',
      oneRMKey: 'deadlift',
      oneRMFactor: 1.0,
      tempo: '2-0-1-1',
      breathing: '底部抓槓拉緊空隙後大口吸氣鎖腹壓，拉起鎖定後吐氣',
      setup: '雙腳站距約髖寬，槓鈴垂直位於足中上方（距小腿約2–3公分），雙手於雙膝外側正握或正反握，挺胸沉肩鎖緊背闊肌。',
      execution: '吸氣把槓鈴張力拉緊（Pull the slack out），雙腿如推地般蹬起，槓鈴貼小腿垂直上升；過膝後迅速夾臀向前推髖鎖定，避免過度後仰。',
      errors: '起槓臀部先飆高變成純腰拉、槓鈴偏離足中力線、頂端過度挺腰擠壓腰椎間盤。',
      cues: '想像用腋下夾緊兩顆橘子啟動背闊肌；先「用腿把地板踩下去」，再「用臀部撞向槓鈴」。',
      poseStart: { head:[100,56], sh:[88,64], el:[87,86], wr:[86,111], hip:[62,78], knee:[86,94], ank:[80,118], eq:'barbell', eqPos:[74,104,102,104], arrow:[88,102,88,68], muscle:[68,82,15,12,-20] },
      poseEnd:   { head:[80,22], sh:[80,36], el:[83,59], wr:[86,83], hip:[80,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[72,72,92,72], arrow:[82,72,82,102], muscle:[76,66,12,16,0], fault:{ joint:'hip', dx:-14, dy:-14, label:'屁股先起 / 槓離足中' } }
    },
    {
      id: 'bulgarian_split_squat',
      name: '保加利亞分腿蹲',
      en: 'Bulgarian Split Squat',
      cat: '下肢腿臀',
      muscles: '臀大肌、股四頭肌、骨盆穩定肌',
      oneRMKey: 'squat',
      oneRMFactor: 0.45,
      tempo: '3-1-1-0',
      breathing: '下蹲吸氣穩定骨盆，前腳跟蹬起吐氣',
      setup: '後腳背輕放於後方跳箱或長凳上，前腳跨出約兩腳掌半距離，雙手垂持啞鈴或空手，軀幹微前傾約15度（偏臀）或直立（偏股四頭）。',
      execution: '重心約85%放在前腳，控制前膝與後膝同步下沉至前大腿平行地面，前腳整掌紮實發力推起。',
      errors: '後腳踩太死代償、前膝內扣或骨盆左右歪斜、站距過近導致前腳跟翹起。',
      cues: '後腳只是「剎車支架」不發力；前腳三點（大拇趾球、小趾球、腳跟）抓緊地面。',
      poseStart: { head:[84,22], sh:[82,36], el:[82,54], wr:[82,70], hip:[78,66], knee:[88,92], ank:[92,118], eq:'db', eqPos:[78,70,86,70], arrow:[84,48,84,82], muscle:[84,86,12,16,0] },
      poseEnd:   { head:[88,46], sh:[84,60], el:[84,76], wr:[84,92], hip:[74,88], knee:[98,88], ank:[92,118], eq:'db', eqPos:[80,92,88,92], arrow:[84,82,84,48], muscle:[80,86,16,11,0], fault:{ joint:'knee', dx:-10, dy:8, label:'骨盆歪斜 / 前膝內扣' } }
    },
    {
      id: 'leg_press',
      name: '腿推機',
      en: '45° Leg Press',
      cat: '下肢腿臀',
      muscles: '股四頭肌、臀大肌',
      oneRMKey: 'squat',
      oneRMFactor: 1.8,
      tempo: '3-1-1-0',
      breathing: '下放吸氣，推起至伸直前（保留微彎）吐氣',
      setup: '腰背與尾椎緊貼椅墊，雙腳踩踏板與肩同寬，拉住兩側握把將身體牢牢鎖進座椅。',
      execution: '解鎖安全栓後控制下放至膝蓋呈90–100度（且尾椎不離墊），全腳掌發力將踏板推回，頂端膝蓋不鎖死。',
      errors: '下放過深導致尾椎捲起離墊（極傷腰椎）、頂端膝關節完全鎖死超伸、膝蓋內扣。',
      cues: '下放底限以「屁股不離開靠墊」為準；雙手緊拉握把防止身體滑動。',
      poseStart: { head:[42,72], sh:[54,82], el:[60,92], wr:[68,94], hip:[74,98], knee:[106,68], ank:[126,50], eq:'bw', eqPos:[126,42,126,64], arrow:[102,68,84,84], muscle:[90,82,16,10,-35] },
      poseEnd:   { head:[42,72], sh:[54,82], el:[60,92], wr:[68,94], hip:[74,98], knee:[84,64], ank:[104,54], eq:'bw', eqPos:[104,44,104,68], arrow:[84,84,102,68], muscle:[88,78,18,12,-35], fault:{ joint:'hip', dx:-10, dy:-10, label:'尾椎捲起離墊' } }
    },

    // --- 胸部 ---
    {
      id: 'bench_press',
      name: '槓鈴臥推',
      en: 'Barbell Bench Press',
      cat: '胸部',
      muscles: '胸大肌、前三角肌、肱三頭肌',
      oneRMKey: 'bench',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '出槓頂端深吸氣憋住，下放觸胸推過粘滯點後吐氣',
      setup: '仰臥長凳，雙眼位於槓鈴正下方，肩胛骨後收下沉緊貼凳面、胸椎自然微拱，雙腳踩實地面啟動腿驅（Leg Drive）。',
      execution: '手肘與軀幹呈約45–60度夾角，控制槓鈴斜向下放至下胸骨（乳頭連線下方），輕觸不停彈後沿斜線向上推回肩關節正上方。',
      errors: '手肘90度外展（T字肩夾擠）、出槓前肩胛骨鬆脫圓肩、屁股離凳過度代償。',
      cues: '想像要把槓鈴「折彎」來啟動背闊肌與外旋穩定肩關節；下放時想著「用胸口去迎槓」。',
      poseStart: { head:[38,76], sh:[54,78], el:[56,56], wr:[56,36], hip:[92,80], knee:[118,84], ank:[122,112], eq:'barbell', eqPos:[42,36,70,36], arrow:[56,42,60,72], muscle:[60,74,14,10,0] },
      poseEnd:   { head:[38,76], sh:[54,78], el:[68,88], wr:[64,70], hip:[92,80], knee:[118,84], ank:[122,112], eq:'barbell', eqPos:[50,70,78,70], arrow:[60,72,56,42], muscle:[62,74,16,12,0], fault:{ joint:'el', dx:-14, dy:-18, label:'手肘90度外展肩夾擠' } }
    },
    {
      id: 'incline_db_press',
      name: '上斜啞鈴臥推',
      en: 'Incline Dumbbell Press',
      cat: '胸部',
      muscles: '上胸大肌（鎖骨部）、前三角肌、三頭肌',
      oneRMKey: 'bench',
      oneRMFactor: 0.65,
      tempo: '3-1-1-0',
      breathing: '下放吸氣擴胸，推起合攏時吐氣',
      setup: '調校椅背至30–45度，肩胛後收下壓貼緊椅背，雙手各持啞鈴置於肩上，前臂垂直地面。',
      execution: '手肘微內收45度控制下放至啞鈴貼近上胸外側，感受上胸充分拉伸後，向上推起呈微弧線收攏（不撞擊啞鈴）。',
      errors: '椅背角度過高（>45度）變成前三角主導、下放時聳肩、推頂時肩膀前引離開椅背。',
      cues: '胸骨始終朝天花板打開，想像「用雙臂夾緊腋下」向上推舉。',
      poseStart: { head:[48,46], sh:[58,56], el:[68,38], wr:[70,22], hip:[86,86], knee:[114,90], ank:[118,116], eq:'db', eqPos:[64,22,76,22], arrow:[70,26,64,52], muscle:[64,56,12,10,-30] },
      poseEnd:   { head:[48,46], sh:[58,56], el:[58,72], wr:[62,54], hip:[86,86], knee:[114,90], ank:[118,116], eq:'db', eqPos:[56,54,68,54], arrow:[64,52,70,26], muscle:[66,56,14,12,-30], fault:{ joint:'sh', dx:10, dy:-10, label:'聳肩前引代償' } }
    },
    {
      id: 'parallel_dips',
      name: '雙槓臂屈伸',
      en: 'Parallel Bar Dips',
      cat: '胸部',
      muscles: '下胸大肌、肱三頭肌、前三角肌',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '下放吸氣，雙手推直起身時吐氣',
      setup: '雙手握緊雙槓撐起身體，肩膀用力下壓遠離耳朵（Active Shoulder），雙腳微交叉後勾，軀幹微前傾約20度（偏胸）。',
      execution: '手肘向斜後方彎曲控制下放，直到肩關節與手肘約同高（上臂平行地面），隨即胸肌與三頭發力撐回頂端。',
      errors: '頂部與底部聳肩縮頸（肩峰撞擊）、下放過深超出肩關節囊活動度造成前肩刺痛。',
      cues: '全程維持「長頸鹿脖子」，肩膀死命往下壓；上臂下放到平行地面即可停止下沉。',
      poseStart: { head:[76,22], sh:[78,36], el:[78,54], wr:[78,70], hip:[76,68], knee:[72,92], ank:[64,108], eq:'bw', eqPos:[64,70,92,70], arrow:[78,36,78,60], muscle:[80,46,11,12,0] },
      poseEnd:   { head:[88,46], sh:[84,58], el:[66,58], wr:[78,70], hip:[76,88], knee:[72,108], ank:[64,120], eq:'bw', eqPos:[64,70,92,70], arrow:[78,60,78,36], muscle:[82,60,13,12,15], fault:{ joint:'sh', dx:-4, dy:-10, label:'聳肩肩前傾' } }
    },
    {
      id: 'cable_fly',
      name: '滑輪夾胸',
      en: 'Cable Chest Fly',
      cat: '胸部',
      muscles: '胸大肌內側與整體纖維',
      oneRMKey: 'bench',
      oneRMFactor: 0.3,
      tempo: '2-1-1-1',
      breathing: '打開吸氣，向內合攏擠壓胸肌時吐氣',
      setup: '滑輪設於胸高，雙手握把向前跨出一步採弓箭步穩定重心，手肘微彎約15度固定角度。',
      execution: '保持肘部角度不變，順弧線將雙手向胸前抱攏至雙腕接近，頂峰停頓1秒夾緊胸肌，再慢速控制打開。',
      errors: '手臂伸太直壓迫肘關節、或是屈伸幅度太大變成滑輪推胸、身體隨重量過度前仰。',
      cues: '想像懷裡抱著一棵大樹幹，用「兩側二頭肌靠向胸口」而非只是手掌相碰。',
      poseStart: { head:[80,22], sh:[80,36], el:[56,42], wr:[44,48], hip:[78,66], knee:[86,92], ank:[92,118], eq:'cable', eqPos:[36,48,124,48], arrow:[46,48,76,48], muscle:[80,44,14,10,0] },
      poseEnd:   { head:[80,22], sh:[80,36], el:[92,46], wr:[104,48], hip:[78,66], knee:[86,92], ank:[92,118], eq:'cable', eqPos:[36,48,104,48], arrow:[100,48,60,48], muscle:[82,44,16,12,0], fault:{ joint:'sh', dx:12, dy:-8, label:'含胸圓肩代償' } }
    },

    // --- 背部 ---
    {
      id: 'pull_up',
      name: '引體向上',
      en: 'Pull-Up',
      cat: '背部',
      muscles: '背闊肌、斜方肌中下部、肱二頭肌',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '2-1-1-1',
      breathing: '底部啟動沉肩吸氣，上拉過槓吐氣',
      setup: '雙手略寬於肩正握單槓，雙腳微微併攏並收緊核心與臀部（Hollow Body），避免下肢晃動。',
      execution: '先啟動肩胛骨下沉（反聳肩），再想像「將雙肘往兩側肋骨口袋猛拉」，直到鎖骨接近單槓，控制2–3秒緩慢下放回死懸垂。',
      errors: '手臂先拉導致圓肩聳肩、借力甩腿（Kipping）、動作只做一半沒完全伸展背闊肌。',
      cues: '手指像勾子一樣掛住槓子，專注用「手肘向下砸」而非用二頭肌硬拉。',
      poseStart: { head:[80,46], sh:[80,58], el:[72,38], wr:[68,20], hip:[78,86], knee:[78,106], ank:[78,122], eq:'bw', eqPos:[44,20,116,20], arrow:[80,56,80,30], muscle:[74,64,12,15,0] },
      poseEnd:   { head:[80,22], sh:[80,34], el:[62,48], wr:[68,20], hip:[78,64], knee:[78,86], ank:[78,104], eq:'bw', eqPos:[44,20,116,20], arrow:[80,34,80,58], muscle:[74,44,14,16,0], fault:{ joint:'sh', dx:0, dy:-10, label:'聳肩圓肩拉槓' } }
    },
    {
      id: 'lat_pulldown',
      name: '滑輪下拉',
      en: 'Lat Pulldown',
      cat: '背部',
      muscles: '背闊肌、大圓肌、菱形肌',
      oneRMKey: 'deadlift',
      oneRMFactor: 0.45,
      tempo: '2-1-1-1',
      breathing: '下拉鎖定胸口吐氣，慢速回放吸氣伸展背闊',
      setup: '調整腿擋壓緊大腿，雙手寬握長桿約1.5倍肩寬，軀幹微微後傾約10–15度鎖緊核心。',
      execution: '先沉肩胛後將長桿垂直下拉至鎖骨上方，停頓1秒感受背部擠壓，控制回放至雙臂伸直且肩胛上旋拉伸。',
      errors: '拉至頸後造成頸椎與肩袖受傷（《囚徒健身》警告避免頸後下拉）、過度後仰借力划船。',
      cues: '手腕保持中立不彎折；手肘垂直朝地板指向，胸部主動挺起迎接橫桿。',
      poseStart: { head:[80,44], sh:[80,56], el:[72,36], wr:[68,18], hip:[78,88], knee:[98,92], ank:[98,118], eq:'cable', eqPos:[48,18,112,18], arrow:[78,24,78,52], muscle:[74,64,12,15,0] },
      poseEnd:   { head:[78,44], sh:[78,56], el:[64,70], wr:[76,56], hip:[78,88], knee:[98,92], ank:[98,118], eq:'cable', eqPos:[54,56,104,56], arrow:[78,52,78,24], muscle:[74,64,14,15,0], fault:{ joint:'head', dx:14, dy:6, label:'頸後拉或過度後仰' } }
    },
    {
      id: 'barbell_row',
      name: '槓鈴俯身划船',
      en: 'Barbell Bent-Over Row',
      cat: '背部',
      muscles: '背闊肌、中下斜方肌、菱形肌、核心抗屈曲',
      oneRMKey: 'deadlift',
      oneRMFactor: 0.55,
      tempo: '2-1-1-0',
      breathing: '全程核心繃緊，拉起觸腹時吐氣或短暫憋氣維持腰椎剛性',
      setup: '雙腳與肩同寬，採髖折疊姿勢將軀幹前傾約35–45度，膝微彎，雙手正握槓鈴垂於肩正下方。',
      execution: '維持軀幹角度不動，雙肘貼近身體斜向後上方划動，將槓鈴拉至肚臍與下肋骨之間，擠壓肩胛後控制下放。',
      errors: '起身角度越來越高（變成聳肩甩腰）、下背圓拱代償、用前臂甩重。',
      cues: '想像肚臍處有一個磁鐵把槓鈴吸向腹部；軀幹角自始至終鎖死不動。',
      poseStart: { head:[108,46], sh:[94,52], el:[94,72], wr:[94,92], hip:[58,64], knee:[76,92], ank:[80,118], eq:'barbell', eqPos:[82,92,106,92], arrow:[94,90,78,68], muscle:[76,56,15,10,-20] },
      poseEnd:   { head:[108,46], sh:[94,52], el:[72,56], wr:[78,68], hip:[58,64], knee:[76,92], ank:[80,118], eq:'barbell', eqPos:[66,68,90,68], arrow:[78,68,94,90], muscle:[76,56,17,12,-20], fault:{ joint:'sh', dx:-8, dy:-14, label:'身體起身借力甩腰' } }
    },
    {
      id: 'one_arm_db_row',
      name: '單臂啞鈴划船',
      en: 'Single-Arm Dumbbell Row',
      cat: '背部',
      muscles: '單側背闊肌、菱形肌、核心抗旋轉',
      oneRMKey: 'deadlift',
      oneRMFactor: 0.30,
      tempo: '2-1-1-1',
      breathing: '拉起時吐氣，下放伸展時吸氣',
      setup: '單手單膝撐於長凳，脊椎保持中立水平，支撐側肩膀主動推離凳面不塌陷，另一手垂握啞鈴。',
      execution: '將啞鈴沿弧線往「同側髖骨口袋」方向划起，手肘貼身後拉至與背齊平，控制下放至背闊充分伸展。',
      errors: '骨盆與胸椎大幅旋轉借力、垂直往上聳肩拉起（練到上斜方而非背闊）。',
      cues: '划起來的軌跡像「把啞鈴塞進牛仔褲後口袋」而不是直上直下；胸口始終朝向地面。',
      poseStart: { head:[106,48], sh:[92,52], el:[92,72], wr:[92,94], hip:[56,58], knee:[64,84], ank:[88,118], eq:'db', eqPos:[86,94,98,94], arrow:[92,92,70,66], muscle:[74,56,16,10,0] },
      poseEnd:   { head:[106,48], sh:[92,52], el:[66,46], wr:[70,64], hip:[56,58], knee:[64,84], ank:[88,118], eq:'db', eqPos:[64,64,76,64], arrow:[70,66,92,92], muscle:[74,56,18,12,0], fault:{ joint:'sh', dx:0, dy:-12, label:'旋轉軀幹聳肩拉' } }
    },

    // --- 肩部 ---
    {
      id: 'ohp',
      name: '槓鈴肩推',
      en: 'Barbell Overhead Press',
      cat: '肩部',
      muscles: '前/中三角肌、上胸、三頭肌、核心剛性',
      oneRMKey: 'ohp',
      oneRMFactor: 1.0,
      tempo: '2-0-1-1',
      breathing: '啟動前吸氣撐腹壓並夾緊臀部，推過頭頂後吐氣',
      setup: '雙腳與肩同寬，雙手略寬於肩握槓置於上胸鎖骨前，前臂垂直地面、手肘略位於槓鈴前方，夾臀鎖緊肋骨不外翻。',
      execution: '頭微後仰讓開垂直軌道，雙臂用力將槓鈴垂直向上推起，過額頭後頭部迅速「穿窗」向前探出，鎖定槓鈴於耳際與足中正上方。',
      errors: '腰椎過度前凸後仰（把肩推變成站姿上斜臥推）、手腕向後翻折、槓鈴繞遠弧線前推。',
      cues: '「死命夾緊屁股與腹肌」鎖定骨盆；過頭後馬上把頭往前伸過「窗戶」。',
      poseStart: { head:[80,22], sh:[78,36], el:[84,48], wr:[82,36], hip:[78,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[74,36,90,36], arrow:[82,34,80,12], muscle:[78,36,10,10,0] },
      poseEnd:   { head:[82,22], sh:[78,36], el:[78,24], wr:[78,10], hip:[78,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[70,10,86,10], arrow:[78,12,82,34], muscle:[78,34,12,12,0], fault:{ joint:'hip', dx:14, dy:0, label:'腰椎過度前凸後仰' } }
    },
    {
      id: 'arnold_press',
      name: '阿諾推舉',
      en: 'Arnold Dumbbell Press',
      cat: '肩部',
      muscles: '前/中三角肌全束、旋轉肌群',
      oneRMKey: 'ohp',
      oneRMFactor: 0.55,
      tempo: '2-0-2-0',
      breathing: '旋轉推起時吐氣，控制轉回胸前時吸氣',
      setup: '坐姿背部貼椅，雙手持啞鈴置於胸前上方，掌心朝向自己（起始旋轉位），收緊腹部不挺腰。',
      execution: '上推過程中流暢地將雙臂向外打開並將掌心旋朝前方，在頂端完成過頭推舉，再原路逆向旋回胸前。',
      errors: '過度聳肩借力、重量過重導致肩關節旋轉卡頓彈響、下背離椅反弓。',
      cues: '動作像流暢的機械齒輪旋轉推舉，頂端不需啞鈴互敲，保持肩胛穩定。',
      poseStart: { head:[80,24], sh:[78,38], el:[84,50], wr:[86,38], hip:[78,74], knee:[98,78], ank:[98,112], eq:'db', eqPos:[82,38,90,38], arrow:[86,36,80,12], muscle:[80,38,11,10,0] },
      poseEnd:   { head:[80,24], sh:[78,38], el:[78,24], wr:[78,10], hip:[78,74], knee:[98,78], ank:[98,112], eq:'db', eqPos:[72,10,84,10], arrow:[78,12,86,36], muscle:[78,36,13,12,0], fault:{ joint:'hip', dx:10, dy:-6, label:'下背離椅拱腰' } }
    },
    {
      id: 'lateral_raise',
      name: '啞鈴側平舉',
      en: 'Dumbbell Lateral Raise',
      cat: '肩部',
      muscles: '中三角肌',
      oneRMKey: 'ohp',
      oneRMFactor: 0.25,
      tempo: '2-1-1-0',
      breathing: '舉起吐氣，慢速離心下放吸氣',
      setup: '站姿軀幹微前傾約10度，雙手持啞鈴置於大腿外側前方，肩胛下沉放鬆。',
      execution: '手肘微彎固定，以「手肘帶動」向兩側斜前方約30度（肩胛骨平面）平舉至與肩同高，控制3秒下放。',
      errors: '聳肩用上斜方肌代償、手腕過分內旋倒水姿勢造成肩峰夾擠、靠身體甩動借力。',
      cues: '想像把啞鈴「向左右兩側牆壁遠遠推開」而不是往上提；小指略低於或平於大拇指即可。',
      poseStart: { head:[80,22], sh:[78,36], el:[74,52], wr:[74,68], hip:[78,66], knee:[80,92], ank:[80,118], eq:'db', eqPos:[70,68,78,68], arrow:[74,64,46,38], muscle:[74,38,10,10,0] },
      poseEnd:   { head:[80,22], sh:[78,36], el:[54,36], wr:[36,38], hip:[78,66], knee:[80,92], ank:[80,118], eq:'db', eqPos:[32,38,40,38], arrow:[38,40,70,66], muscle:[68,36,14,10,0], fault:{ joint:'sh', dx:0, dy:-10, label:'聳肩斜方代償' } }
    },
    {
      id: 'face_pull',
      name: '繩索臉拉',
      en: 'Cable Face Pull',
      cat: '肩部',
      muscles: '後三角肌、外旋肌群（棘下肌/小圓肌）、中斜方',
      oneRMKey: 'ohp',
      oneRMFactor: 0.4,
      tempo: '2-2-1-0',
      breathing: '後拉外旋頂峰停頓吐氣，回放吸氣',
      setup: '滑輪調至額頭高度，雙手對握或正握繩索，向後退步拉緊，採穩定分腿站姿。',
      execution: '拉向額頭/雙眼兩側，同時完成「肩外旋」（做出雙手大拇指朝後的健美展示動作），手腕始終在手肘後方或同高，頂峰停頓2秒。',
      errors: '重量太重變成「手肘先行」圓肩內旋划船、軀幹後仰借力。',
      cues: '大拇指用力指向身後牆壁，讓「拳頭跑得比手肘後面」才是真正的肩外旋。',
      poseStart: { head:[80,22], sh:[80,36], el:[98,36], wr:[114,34], hip:[78,66], knee:[84,92], ank:[80,118], eq:'cable', eqPos:[114,34,132,34], arrow:[110,34,84,30], muscle:[74,36,10,10,0] },
      poseEnd:   { head:[80,22], sh:[80,36], el:[64,38], wr:[68,22], hip:[78,66], knee:[84,92], ank:[80,118], eq:'cable', eqPos:[68,22,132,34], arrow:[70,28,110,34], muscle:[72,36,13,11,0], fault:{ joint:'wr', dx:16, dy:14, label:'肩內旋手肘領先' } }
    },

    // --- 手臂 ---
    {
      id: 'barbell_curl',
      name: '槓鈴二頭彎舉',
      en: 'Barbell Bicep Curl',
      cat: '手臂',
      muscles: '肱二頭肌、肱肌',
      oneRMKey: 'bench',
      oneRMFactor: 0.45,
      tempo: '3-1-1-0',
      breathing: '舉起吐氣，慢速下放吸氣',
      setup: '雙腳與肩同寬，夾緊臀部與腹部，雙手與肩同寬反握槓鈴，上臂緊貼身體兩側。',
      execution: '保持手肘定在肋骨兩側不前移，僅彎曲肘關節將槓鈴舉至胸前，頂峰收縮1秒後用3秒慢速下放至完全伸直。',
      errors: '下背甩動借力、手肘大幅向前擺動讓前三角肌接手、沒有完全下放。',
      cues: '想像手肘被螺絲鎖在髖骨上方；手腕保持平直不要向內勾捲。',
      poseStart: { head:[80,22], sh:[80,36], el:[83,59], wr:[86,83], hip:[80,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[74,72,90,72], arrow:[84,70,86,44], muscle:[82,46,7,12,0] },
      poseEnd:   { head:[80,22], sh:[78,36], el:[82,54], wr:[88,36], hip:[78,66], knee:[80,92], ank:[80,118], eq:'barbell', eqPos:[80,36,96,36], arrow:[86,44,84,70], muscle:[84,44,10,12,0], fault:{ joint:'sh', dx:-12, dy:-4, label:'甩腰借力代償' } }
    },
    {
      id: 'tricep_pushdown',
      name: '三頭肌繩索下壓',
      en: 'Tricep Rope Pushdown',
      cat: '手臂',
      muscles: '肱三頭肌（外側頭與長頭）',
      oneRMKey: 'bench',
      oneRMFactor: 0.4,
      tempo: '2-1-1-0',
      breathing: '下壓鎖直吐氣，回放吸氣',
      setup: '面對高位滑輪站立，軀幹微前傾10度，手肘緊夾身體兩側並略微置於身前。',
      execution: '保持上臂完全不動，以肘為軸將繩索向下壓直，在最底端將繩尾向兩側輕微撕開停頓1秒。',
      errors: '聳肩用體重向下壓、手肘在回放時大幅上飄超過胸口高度。',
      cues: '想像兩條上臂用膠帶黏在肋骨上，只允許前臂像雨刷一樣擺動。',
      poseStart: { head:[76,22], sh:[78,36], el:[82,52], wr:[94,40], hip:[74,66], knee:[78,92], ank:[80,118], eq:'cable', eqPos:[94,40,104,16], arrow:[96,42,92,68], muscle:[76,46,8,12,0] },
      poseEnd:   { head:[76,22], sh:[78,36], el:[82,52], wr:[88,72], hip:[74,66], knee:[78,92], ank:[80,118], eq:'cable', eqPos:[88,72,104,16], arrow:[92,68,96,42], muscle:[76,46,10,13,0], fault:{ joint:'el', dx:14, dy:-10, label:'上臂晃動壓肩' } }
    },
    {
      id: 'hammer_curl',
      name: '啞鈴錘式彎舉',
      en: 'Dumbbell Hammer Curl',
      cat: '手臂',
      muscles: '肱橈肌（前臂）、肱肌、二頭肌外側',
      oneRMKey: 'bench',
      oneRMFactor: 0.4,
      tempo: '2-1-1-0',
      breathing: '上舉吐氣，控制下放吸氣',
      setup: '採對握（掌心朝向大腿外側），手腕鎖直中立，上臂貼緊體側。',
      execution: '大拇指領先垂直向上彎舉至肩前，不旋轉前臂，頂端停頓1秒後控制下放。',
      errors: '手腕過度彎曲折腕、身體左右搖晃代償。',
      cues: '保持「拿著鐵鎚敲釘子」的中立握法，能最有效強化手肘穩定度與前臂線條。',
      poseStart: { head:[80,22], sh:[80,36], el:[83,59], wr:[86,83], hip:[80,66], knee:[80,92], ank:[80,118], eq:'db', eqPos:[78,72,86,72], arrow:[84,70,86,44], muscle:[84,56,7,14,0] },
      poseEnd:   { head:[80,22], sh:[78,36], el:[82,54], wr:[88,36], hip:[78,66], knee:[80,92], ank:[80,118], eq:'db', eqPos:[84,36,92,36], arrow:[86,44,84,70], muscle:[86,48,10,15,0], fault:{ joint:'el', dx:12, dy:-8, label:'手肘前飛借力' } }
    },

    // --- 核心腹肌 ---
    {
      id: 'pallof_press',
      name: '帕洛夫推舉',
      en: 'Pallof Anti-Rotation Press',
      cat: '核心腹肌',
      muscles: '腹內外斜肌、腹橫肌、深層抗旋轉核心',
      oneRMKey: 'bodyweight',
      oneRMFactor: 0.25,
      tempo: '2-2-2-0',
      breathing: '前推停頓時短促吐氣鎖緊肋骨，收回時吸氣',
      setup: '側對滑輪機（或彈力帶）站立，雙腳略寬於肩微蹲採運動員預備姿勢，雙手將握把拉至胸口正中。',
      execution: '抵抗側邊拉力，將雙手緩慢垂直向前推直並停頓2秒保持軀幹紋絲不動，再收回胸前。',
      errors: '軀幹被拉力扯向側方旋轉、聳肩憋氣、骨盆過度前傾。',
      cues: '想像身體是一根鋼柱，胸口與肚臍從頭到尾都像雷射筆一樣正對前方。',
      poseStart: { head:[80,22], sh:[80,36], el:[84,50], wr:[90,46], hip:[78,66], knee:[82,92], ank:[80,118], eq:'cable', eqPos:[30,46,90,46], arrow:[90,46,112,46], muscle:[80,56,12,12,0] },
      poseEnd:   { head:[80,22], sh:[80,36], el:[98,44], wr:[114,44], hip:[78,66], knee:[82,92], ank:[80,118], eq:'cable', eqPos:[30,44,114,44], arrow:[114,44,90,44], muscle:[80,56,14,13,0], fault:{ joint:'sh', dx:-14, dy:6, label:'軀幹被拉偏旋轉' } }
    },
    {
      id: 'hanging_leg_raise',
      name: '懸垂舉腿',
      en: 'Hanging Leg Raise',
      cat: '核心腹肌',
      muscles: '腹直肌、髂腰肌、前鋸肌',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '2-1-2-0',
      breathing: '捲骨盆抬腿時用力吐氣，慢速下放吸氣',
      setup: '雙手吊掛單槓，啟動微幅沉肩（Active Hang）避免肩袖懸垂鬆脫，核心先收緊使身體進入空心體位。',
      execution: '不僅抬起大腿，在腿水平後繼續「將骨盆向上捲向肋骨」（尾椎離軸），使腳尖接近單槓，控制2–3秒下放不擺盪。',
      errors: '只做到腿抬到90度（僅練到髖屈肌髂腰肌）、下放時身體像鐘擺一樣前後甩動。',
      cues: '想像要把「屁股的背面亮給正前方的鏡子看」，捲動腰椎才是腹肌發力關鍵。',
      poseStart: { head:[80,46], sh:[80,58], el:[78,38], wr:[78,20], hip:[78,86], knee:[78,104], ank:[78,122], eq:'bw', eqPos:[46,20,114,20], arrow:[80,118,108,64], muscle:[80,74,10,12,0] },
      poseEnd:   { head:[80,46], sh:[80,58], el:[78,38], wr:[78,20], hip:[84,82], knee:[102,62], ank:[108,42], eq:'bw', eqPos:[46,20,114,20], arrow:[108,46,84,114], muscle:[82,74,13,13,0], fault:{ joint:'hip', dx:-16, dy:6, label:'借力擺盪未捲骨盆' } }
    },
    {
      id: 'ab_wheel',
      name: '健腹輪',
      en: 'Ab Wheel Rollout',
      cat: '核心腹肌',
      muscles: '深層腹橫肌、腹直肌、背闊肌抗伸展',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '向前滾動憋住部分腹壓吸氣，拉回時用力吐氣',
      setup: '雙膝跪於軟墊，雙手握健腹輪置於肩正下方，夾緊臀部讓骨盆「後傾」（微駝腰）鎖定抗伸展張力。',
      execution: '手肘伸直不鎖死，以肩部與髖部同步向前滾出，維持下背絕對平坦不塌陷，到達個人控制極限後以腹肌與背闊壓回起始位。',
      errors: '滾出時塌腰變成「香蕉背」（極度壓迫腰椎小面關節）、只動手臂不動髖部。',
      cues: '滾出去全程「死命夾緊屁股」，一旦感覺下背有一絲凹陷就立即停住並收回。',
      poseStart: { head:[76,60], sh:[72,70], el:[74,90], wr:[76,110], hip:[48,74], knee:[44,110], ank:[24,114], eq:'wheel', eqPos:[70,110,82,110], arrow:[78,110,114,110], muscle:[60,76,14,9,0] },
      poseEnd:   { head:[104,88], sh:[96,94], el:[110,104], wr:[122,110], hip:[64,96], knee:[44,110], ank:[24,114], eq:'wheel', eqPos:[116,110,128,110], arrow:[114,110,78,110], muscle:[80,96,18,8,0], fault:{ joint:'hip', dx:6, dy:14, label:'塌腰腰椎過伸代償' } }
    },

    // --- 囚徒自重健身進階 ---
    {
      id: 'hspu_prison',
      name: '囚徒倒立撐',
      en: 'Handstand Push-Up Progression',
      cat: '囚徒自重健身進階',
      muscles: '全三角肌、斜方肌、肱三頭肌、腕關節與核心',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '下放頭部靠近地面時吸氣，手掌推地起身時吐氣',
      setup: '依《囚徒健身全集》進階法：雙手距肩寬置於距牆根約15–25公分處，蹬起靠牆成倒立，僅腳跟輕觸牆面，全身緊繃成自然弓形（進階者可單臂半倒立或槓桿倒立撐）。',
      execution: '完全在肌肉控制中彎曲手肘放低身體，切忌自由落體砸頭，輕觸地面（或下降一半高度）後以手掌根與推力肌協調將身體垂直推起。',
      errors: '快速下落扭傷頸椎、手指代償未用手掌發力、腰部過度反弓成「蠍子倒立」。',
      cues: '用「手掌根推起身體」而非只靠手指；先榨乾牆壁靠牆倒立與標準倒立撐半年基礎，再挑戰單臂半倒立撐。',
      poseStart: { head:[78,94], sh:[78,82], el:[78,96], wr:[78,114], hip:[78,50], knee:[78,30], ank:[78,12], eq:'bw', eqPos:[52,114,104,114], arrow:[78,56,78,86], muscle:[78,82,12,10,0] },
      poseEnd:   { head:[78,108], sh:[78,98], el:[62,104], wr:[78,114], hip:[78,66], knee:[78,44], ank:[78,24], eq:'bw', eqPos:[52,114,104,114], arrow:[78,86,78,56], muscle:[78,96,14,10,0], fault:{ joint:'hip', dx:16, dy:4, label:'塌腰蠍子倒立 / 自由落體' } }
    },
    {
      id: 'pistol_squat',
      name: '單腿深蹲 (手槍蹲)',
      en: 'Pistol Squat',
      cat: '囚徒自重健身進階',
      muscles: '單側股四頭肌、臀大肌、踝背屈與核心',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '下蹲吸氣鎖緊腹壓，單腳踩地推起吐氣',
      setup: '單腳紮實踩地，另一腿伸直向前抬起不觸地，雙臂前平舉作平衡配重，核心與髖屈肌保持高張力（《囚徒健身》六藝之一：以單側肢體承載全部體重）。',
      execution: '控制支撐腿髖膝折疊緩緩下蹲至大腿後側緊貼小腿肚（完全動作幅度），底部停頓1秒避免彈震，再全力蹬地站直。',
      errors: '支撐腳足弓塌陷內扣、底端「坐下去彈起」傷半月板、懸空腿掉落觸地。',
      cues: '初期可踩高處或手扶門框降級練習「柔韌力量」，給肌腱與軟組織足夠適應期。',
      poseStart: { head:[78,22], sh:[78,36], el:[94,38], wr:[108,38], hip:[76,66], knee:[78,92], ank:[78,118], eq:'bw', eqPos:[70,118,88,118], arrow:[78,44,78,84], muscle:[78,84,12,16,0] },
      poseEnd:   { head:[84,58], sh:[78,70], el:[98,70], wr:[114,70], hip:[64,98], knee:[90,94], ank:[78,118], eq:'bw', eqPos:[70,118,88,118], arrow:[78,84,78,44], muscle:[78,94,15,12,0], fault:{ joint:'knee', dx:-10, dy:8, label:'足弓塌陷 / 底部彈震' } }
    },
    {
      id: 'prison_bridge',
      name: '鐵索橋',
      en: 'Full Prison Bridge',
      cat: '囚徒自重健身進階',
      muscles: '全脊椎伸肌群、胸椎伸展、肩關節與髖屈肌拉伸',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '2-3-2-0',
      breathing: '推起時深長吐氣打開胸腔，頂端保持順暢深呼吸',
      setup: '仰臥雙腳屈膝踩穩靠近臀部，雙手反撐置於雙耳兩側掌心貼地，手指朝向肩膀（《囚徒健身》保護脊椎之王牌動作）。',
      execution: '同時用雙手推地與雙腳蹬地，將臀部、下背、胸椎依序向上頂起成圓潤弧形拱橋，雙臂盡量伸直打開胸腔與肩關節，維持頂端控制。',
      errors: '全部壓力折在單一腰椎節段（沒打開胸椎與髖）、手肘外開過大無力撐起。',
      cues: '想像用「胸口去頂後方的牆壁」，把拱度均勻分攤到胸椎與髖關節而非只折腰。',
      poseStart: { head:[38,108], sh:[54,110], el:[42,96], wr:[46,112], hip:[82,110], knee:[102,84], ank:[114,112], eq:'bw', eqPos:[34,114,124,114], arrow:[78,108,78,60], muscle:[78,106,18,8,0] },
      poseEnd:   { head:[48,88], sh:[56,74], el:[48,92], wr:[44,112], hip:[84,54], knee:[106,72], ank:[116,112], eq:'bw', eqPos:[34,114,124,114], arrow:[78,60,78,108], muscle:[74,64,20,10,-15], fault:{ joint:'hip', dx:0, dy:16, label:'胸椎打不開折腰椎' } }
    },
    {
      id: 'one_arm_pushup',
      name: '單臂俯臥撐',
      en: 'One-Arm Push-Up',
      cat: '囚徒自重健身進階',
      muscles: '單側胸大肌、三頭肌、抗旋轉核心、前鋸肌',
      oneRMKey: 'bodyweight',
      oneRMFactor: 1.0,
      tempo: '3-1-1-0',
      breathing: '下放吸氣全身鎖緊，單手推穿地面吐氣',
      setup: '單手掌撐於胸骨正下方地面，另一手背貼後腰，雙腳可微寬於肩以維持抗旋轉力矩，全身繃緊如鐵板。',
      execution: '手肘貼近身體向後彎曲下放至下巴距地面約一拳高，核心死命抵抗身體向側邊翻轉，接著爆發力單臂推回起始位。',
      errors: '軀幹扭成螺旋麻花（髖部歪斜塌陷）、手肘90度外撇。',
      cues: '若力量未達標，遵循《囚徒健身》「從高處（上斜槓桿）逐步降階」原則，維持身體絕對水平。',
      poseStart: { head:[116,54], sh:[104,62], el:[104,84], wr:[104,108], hip:[68,78], knee:[44,92], ank:[24,108], eq:'bw', eqPos:[20,110,124,110], arrow:[104,64,104,96], muscle:[96,68,14,10,0] },
      poseEnd:   { head:[118,84], sh:[104,90], el:[86,94], wr:[104,108], hip:[68,94], knee:[44,102], ank:[24,108], eq:'bw', eqPos:[20,110,124,110], arrow:[104,96,104,64], muscle:[96,90,15,10,0], fault:{ joint:'hip', dx:0, dy:14, label:'骨盆扭轉塌腰' } }
    },

    // --- 關節活動度與筋膜修復 ---
    {
      id: 'thoracic_rotation',
      name: '胸椎旋轉鬆動',
      en: 'Thoracic Spine Rotation',
      cat: '關節活動度與筋膜修復',
      muscles: '胸椎小面關節、胸大肌與前鋸肌筋膜',
      oneRMKey: 'bodyweight',
      oneRMFactor: 0.0,
      tempo: '2-3-2-0',
      breathing: '旋轉打開胸口時深吐氣，讓肋骨隨重力沉降',
      setup: '採側臥屈膝（或四足跪姿手置耳後），下側腳伸直、上側膝蓋壓在泡棉滾筒上鎖死腰椎與骨盆不跟轉（《靈活如豹》原則：在腰椎中立下釋放胸椎）。',
      execution: '上側手臂帶著視線向後方地板大弧度打開旋轉，感受上背與胸前筋膜拉伸，停留2–3次深呼吸後收回。',
      errors: '上側膝蓋離地（變成扭腰椎而非轉胸椎）、聳肩拉扯頸部。',
      cues: '膝蓋必須像釘子一樣「釘死在滾筒或地板上」，只讓胸口以上像書本一樣打開。',
      poseStart: { head:[104,76], sh:[88,82], el:[98,74], wr:[108,74], hip:[54,84], knee:[72,96], ank:[54,108], eq:'bw', eqPos:[32,110,124,110], arrow:[106,72,68,54], muscle:[84,78,14,10,0] },
      poseEnd:   { head:[104,76], sh:[88,82], el:[70,58], wr:[56,48], hip:[54,84], knee:[72,96], ank:[54,108], eq:'bw', eqPos:[32,110,124,110], arrow:[68,54,106,72], muscle:[78,72,18,12,-20], fault:{ joint:'knee', dx:0, dy:-18, label:'膝蓋離地轉到腰椎' } }
    },
    {
      id: 'hip_capsule_mob',
      name: '髖關節囊牽引',
      en: 'Banded Hip Capsule Mobilization',
      cat: '關節活動度與筋膜修復',
      muscles: '髖關節後囊、內收肌群、梨狀肌',
      oneRMKey: 'bodyweight',
      oneRMFactor: 0.0,
      seconds: 60,
      tempo: '2-3-2-0',
      breathing: '深吸氣擴張骨盆底，吐氣時主動放鬆髖窩深層緊繃',
      setup: '將彈力帶套於單側大腿最靠近鼠蹊部根部（若無彈力帶可做側向弓箭步「內收肌振彈伸展」），雙手撐地呈四足或高弓箭步。',
      execution: '順彈力帶側後方拉力，輕輕向後坐入並做小幅度多角度擺動與振彈（《肌筋膜健身全書》彈振原則），釋放深蹲底部的髖夾擠感。',
      errors: '操作時過度用力造成疼痛、在腰椎圓拱下硬壓。',
      cues: '保持腰椎中立，以小幅度「覺察、活化、彈振」刺激膠原蛋白組織彈性，每次每側約60–90秒。',
      poseStart: { head:[108,46], sh:[94,54], el:[94,78], wr:[94,108], hip:[58,64], knee:[64,106], ank:[44,110], eq:'cable', eqPos:[20,76,60,68], arrow:[60,66,42,74], muscle:[60,68,14,12,0] },
      poseEnd:   { head:[104,52], sh:[88,60], el:[90,84], wr:[94,108], hip:[46,72], knee:[60,106], ank:[40,110], eq:'cable', eqPos:[20,76,48,74], arrow:[42,74,60,66], muscle:[52,72,16,14,0], fault:{ joint:'sh', dx:0, dy:10, label:'腰椎過度圓拱' } }
    },
    {
      id: 'myofascial_roll',
      name: '肌筋膜滾壓',
      en: 'Myofascial Foam Rolling',
      cat: '關節活動度與筋膜修復',
      muscles: '大腿前後側、闊筋膜張肌、胸背肌筋膜',
      oneRMKey: 'bodyweight',
      oneRMFactor: 0.0,
      seconds: 60,
      tempo: '緩慢滑動 / 賽前快滾活化',
      breathing: '遇到緊繃激痛點停留，搭配3次深長腹式吐氣放鬆',
      setup: '將泡棉滾筒置於大腿前側、膕繩肌或背闊肌下方，雙手或前臂撐地控制身體下壓重量。',
      execution: '訓練前以較快速度滾壓5–8次喚醒筋膜彈性（《肌筋膜健身全書》指示）；訓練後則以極慢速度逐段滾壓，在痛點處小幅橫向微調與吐氣釋放。',
      errors: '直接猛力滾壓腰椎骨頭或膝蓋關節骨突處、憋氣對抗疼痛。',
      cues: '絕不直接壓迫腰椎下背骨頭；把痛感控制在可深呼吸的「酸爽 6/10 分」。',
      poseStart: { head:[112,72], sh:[98,80], el:[98,96], wr:[104,108], hip:[72,88], knee:[54,94], ank:[30,102], eq:'wheel', eqPos:[52,98,62,108], arrow:[76,94,46,98], muscle:[58,92,18,9,0] },
      poseEnd:   { head:[96,72], sh:[82,80], el:[82,96], wr:[88,108], hip:[56,88], knee:[38,94], ank:[16,102], eq:'wheel', eqPos:[52,98,62,108], arrow:[46,98,76,94], muscle:[64,90,18,9,0], fault:{ joint:'hip', dx:0, dy:16, label:'直接滾壓腰椎關節' } }
    }
  ],

  GOALS: {
    hypertrophy: {
      name: '增肌',
      pct: 0.75,
      sets: 4,
      reps: '8–12 次',
      rest: 90,
      kcalDelta: 300,
      proteinPerKg: 2.0,
      tag: '75% 1RM · 4組 × 8–12次 · 休90s',
      exercises: ['back_squat', 'bench_press', 'rdl', 'barbell_row', 'lateral_raise', 'pallof_press']
    },
    fat_loss: {
      name: '減脂',
      pct: 0.70,
      sets: 3,
      reps: '10–15 次',
      rest: 60,
      kcalDelta: -300,
      proteinPerKg: 2.0,
      tag: '70% 1RM · 高代謝密度 · 休60s',
      exercises: ['rdl', 'incline_db_press', 'lat_pulldown', 'bulgarian_split_squat', 'hanging_leg_raise']
    },
    maintenance: {
      name: '維持',
      pct: 0.78,
      sets: 3,
      reps: '6–8 次',
      rest: 90,
      kcalDelta: 0,
      proteinPerKg: 1.6,
      tag: '78% 1RM · 精簡保肌力 · 休90s',
      exercises: ['back_squat', 'bench_press', 'pull_up', 'ohp', 'ab_wheel']
    },
    power: {
      name: '爆發力',
      pct: 0.85,
      sets: 4,
      reps: '3–5 次',
      rest: 150,
      kcalDelta: 200,
      proteinPerKg: 1.8,
      tag: '85% 1RM · 高品質爆發 · 休150s',
      exercises: ['front_squat', 'conv_deadlift', 'ohp', 'hspu_prison', 'pistol_squat']
    },
    endurance: {
      name: '耐力',
      pct: 0.60,
      sets: 3,
      reps: '15–20 次',
      rest: 45,
      kcalDelta: 0,
      proteinPerKg: 1.6,
      tag: '60% 1RM · 抗乳酸肌耐力 · 休45s',
      exercises: ['leg_press', 'parallel_dips', 'one_arm_db_row', 'barbell_curl', 'tricep_pushdown', 'ab_wheel']
    },
    mobility: {
      name: '調養身體',
      pct: 0.0,
      sets: 3,
      reps: '60 秒 / 8 次',
      rest: 45,
      kcalDelta: 0,
      proteinPerKg: 1.5,
      tag: '自重活動度與肌筋膜修復 · 零疲勞',
      exercises: ['thoracic_rotation', 'hip_capsule_mob', 'myofascial_roll', 'prison_bridge', 'pallof_press']
    }
  },

  WARMUPS: [
    { id: 'wu1', name: '胸椎旋轉鬆動 × 每側 8 次', desc: '釋放胸椎活動度，預防深蹲與肩推腰椎代償' },
    { id: 'wu2', name: '髖關節囊牽引 / 內收肌振彈 × 每側 45 秒', desc: '打開髖關節囊空間，改善下蹲深度與臀部徵召' },
    { id: 'wu3', name: '肌筋膜快滾活化（大腿前後與背闊）× 2 分鐘', desc: '賽前較快節奏滾壓喚醒膠原組織彈性' }
  ],

  DIET_MODES: {
    fatloss: {
      name: '減脂餐範例',
      timing: '訓練前 60 分鐘：地瓜 120g + 黑咖啡；訓練後 30 分鐘內：無糖豆漿 300ml + 水煮蛋 2 顆（避免純極端水煮斷碳導致基礎代謝崩跌）。',
      meals: [
        { key: 'breakfast', title: '早餐（均衡啟動代謝）', foods: '全脂鮮奶 250ml + 水煮蛋 1 顆 + 蒸地瓜 120g（約 1.5 份粗糧，取代極端 7 蛋白餐）', kcal: 410, p: 21, c: 46, f: 14 },
        { key: 'lunch', title: '午餐（高纖低 GI 控糖）', foods: '舒肥雞胸肉 150g + 糙米飯 150g + 清燙花椰菜 200g + 橄欖油淋醬 5ml', kcal: 510, p: 42, c: 54, f: 12 },
        { key: 'dinner', title: '晚餐（輕碳抗餓修復）', foods: '煎鮭魚或鯛魚片 140g + 滷板豆腐 1 塊 + 時蔬沙拉佐有機蘋果醋 15ml', kcal: 430, p: 36, c: 22, f: 20 }
      ]
    },
    bulking: {
      name: '高蛋白增肌餐',
      timing: '訓練前 60–90 分鐘：香蕉 1 根 + 乳清蛋白 1 匙；訓練後 30 分鐘黃金窗口：白飯 200g + 瘦牛肉或雞腿排 180g（利用胰島素敏感度推進肌細胞合成）。',
      meals: [
        { key: 'breakfast', title: '早餐（高蛋白與複合碳水）', foods: '燕麥片 70g + 全蛋 2 顆 + 低脂鮮奶 300ml + 藍莓與堅果 20g', kcal: 620, p: 34, c: 72, f: 20 },
        { key: 'lunch', title: '午餐（高密度能量盈餘）', foods: '去皮雞腿排 200g + 胚芽白飯 250g + 毛豆 60g + 燙青菜 150g', kcal: 780, p: 54, c: 92, f: 19 },
        { key: 'dinner', title: '晚餐（夜間持續胺基酸供應）', foods: '菲力牛排 180g + 馬鈴薯泥 220g + 烤時蔬 + 希臘優格 150g', kcal: 740, p: 56, c: 68, f: 24 }
      ]
    },
    convenience: {
      name: '超商便利餐',
      timing: '訓練前 45 分鐘：超商禦飯糰 1 顆；訓練後 30 分鐘：無糖高纖豆漿 1 瓶 + 茶葉蛋 2 顆（零烹飪負擔即可達標）。',
      meals: [
        { key: 'breakfast', title: '早餐（超商速搭組合）', foods: '烤地瓜（約160g中條）+ 茶葉蛋 2 顆 + 無糖高纖豆漿 400ml', kcal: 495, p: 30, c: 62, f: 13 },
        { key: 'lunch', title: '午餐（健身輕食便當）', foods: '超商健身 G 肉飯盒（雞胸+紫米）+ 關東煮白蘿蔔與滷板豆腐', kcal: 610, p: 44, c: 74, f: 14 },
        { key: 'dinner', title: '晚餐（低脂高蛋白收尾）', foods: '鹽水舒肥雞胸 1 包 + 溫泉蛋 1 顆 + 義式烤蔬菜沙拉（和風醬）', kcal: 410, p: 40, c: 28, f: 14 }
      ]
    },
    mediterranean: {
      name: '地中海抗炎餐',
      timing: '訓練前 60 分鐘：全麥酸種麵包 1 片 + 蜂蜜 10g；訓練後：鮪魚或鮭魚飯糰 + 櫻桃番茄，降低訓練後發炎反應並護關節。',
      meals: [
        { key: 'breakfast', title: '早餐（抗炎好油與全穀）', foods: '全麥麵包 2 片 + 酪梨半顆 + 煎蛋 2 顆 + 特級初榨橄欖油 10ml', kcal: 540, p: 24, c: 44, f: 29 },
        { key: 'lunch', title: '午餐（深海魚 Omega-3）', foods: '香煎鯖魚或鮭魚 160g + 藜麥鷹嘴豆飯 180g + 彩椒菠菜', kcal: 650, p: 42, c: 58, f: 26 },
        { key: 'dinner', title: '晚餐（植化素與優質乳蛋白）', foods: '希臘優格堅果碗 + 雞肉烤時蔬沙拉 + 蘋果醋橄欖油淋醬', kcal: 480, p: 36, c: 34, f: 22 }
      ]
    }
  }
};
