/* Phrase Trainer — тренажёр английских фраз (PWA) */
(function () {
  'use strict';

  // ===================== Данные =====================
  const DATA = window.PHRASES_DATA || [];
  const ALL = [];
  const BY_ID = {};
  const CAT_BY_ID = {};
  DATA.forEach(function (cat) {
    CAT_BY_ID[cat.id] = cat;
    cat.sections.forEach(function (sec) {
      sec.items.forEach(function (it) {
        const o = {
          id: it.id, en: it.en, ru: it.ru,
          catId: cat.id, catTitle: cat.title, catIcon: cat.icon,
          secId: sec.id, secTitle: sec.title
        };
        ALL.push(o);
        BY_ID[o.id] = o;
      });
    });
  });

  // ===================== Хранилище =====================
  const KEY = 'phrase-trainer-v1';
  const DAY = 86400000;
  const INTERVALS = [0, 1, 3, 7, 16, 35]; // дней для box 0..5
  const GOALS = [5, 10, 15, 20];

  function defaults() {
    return {
      progress: {},
      streak: { last: null, count: 0, today: null, todayKnown: 0, todayNew: 0 },
      settings: { speak: true, direction: 'mix', goal: 10, voiceURI: '' }
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const p = JSON.parse(raw);
        const d = defaults();
        return {
          progress: p.progress || {},
          streak: Object.assign(d.streak, p.streak || {}),
          settings: Object.assign(d.settings, p.settings || {})
        };
      }
    } catch (e) {}
    return defaults();
  }

  let S = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }

  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function rollDay() {
    const t = todayKey();
    if (S.streak.today !== t) {
      S.streak.today = t;
      S.streak.todayKnown = 0;
      S.streak.todayNew = 0;
    }
  }

  function touchStreak() {
    const t = todayKey();
    if (S.streak.last === t) return;
    const y = todayKey(new Date(Date.now() - DAY));
    S.streak.count = S.streak.last === y ? S.streak.count + 1 : 1;
    S.streak.last = t;
  }

  // ===================== Прогресс =====================
  function getRec(id) { return S.progress[id]; }
  function isLearned(id) { const r = S.progress[id]; return !!(r && r.seen && r.box >= 3); }
  function statusOf(id) {
    const r = S.progress[id];
    if (!r || !r.seen) return 'new';
    return r.box >= 3 ? 'known' : 'learning';
  }
  function isFirstTime(id) { const r = S.progress[id]; return !r || !r.seen; }

  function answer(id, knew) {
    rollDay();
    touchStreak();
    let r = S.progress[id];
    if (!r) { r = { box: 0, due: 0, seen: 0, correct: 0, wrong: 0, last: 0 }; S.progress[id] = r; }
    const first = !r.seen;
    r.seen++;
    if (knew) {
      r.correct++;
      r.box = Math.min(5, first ? 1 : r.box + 1);
      r.due = Date.now() + INTERVALS[r.box] * DAY;
      S.streak.todayKnown++;
    } else {
      r.wrong++;
      r.box = 0;
      r.due = Date.now();
    }
    if (first) S.streak.todayNew++;
    r.last = Date.now();
    save();
  }

  function scopeItems(catId, secId) {
    return ALL.filter(function (o) {
      return (!catId || o.catId === catId) && (!secId || o.secId === secId);
    });
  }
  function newAllowance() {
    rollDay();
    return Math.max(0, S.settings.goal - S.streak.todayNew);
  }
  function dueItems(scope) {
    const now = Date.now();
    return scope.filter(function (o) {
      const r = S.progress[o.id];
      return r && r.seen && r.due <= now;
    });
  }
  function newItems(scope) {
    return scope.filter(function (o) { const r = S.progress[o.id]; return !r || !r.seen; });
  }
  function hardItems(scope) {
    return scope.filter(function (o) { const r = S.progress[o.id]; return r && r.seen && r.box < 3; });
  }

  // ===================== Утилиты =====================
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function plural(n, one, few, many) {
    const n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  // ===================== Озвучка =====================
  const hasTTS = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  let voices = [];
  let speakTimer = null;

  function loadVoices() {
    if (!hasTTS) return;
    try { voices = window.speechSynthesis.getVoices() || []; } catch (e) { voices = []; }
  }

  // Английские голоса без дублей
  function enVoices() {
    const seen = {};
    const list = [];
    (voices || []).forEach(function (v) {
      if (!/^en/i.test(String(v.lang || '').replace('_', '-'))) return;
      const key = v.voiceURI || v.name;
      if (!seen[key]) { seen[key] = 1; list.push(v); }
    });
    return list;
  }

  // Оценка «человечности» голоса: нейросетевые и качественные — в приоритете
  function voiceScore(v) {
    const name = String((v.name || '') + ' ' + (v.voiceURI || ''));
    const lang = String(v.lang || '').replace('_', '-');
    let s = 0;
    if (/^en-US/i.test(lang)) s += 20;
    else if (/^en-GB/i.test(lang)) s += 17;
    else if (/^en-(AU|CA|IE|NZ)/i.test(lang)) s += 12;
    else s += 6;
    if (/natural|neural/i.test(name)) s += 120;
    if (/online/i.test(name)) s += 45;
    if (/google\s+(us|uk)\s+english/i.test(name)) s += 70;
    if (/samantha|aria|jenny|guy|ava|allison|serena|daniel|karen|moira|tessa|alex|sonia|ryan|libby/i.test(name)) s += 25;
    if (/premium|enhanced|high|plus|wavenet/i.test(name)) s += 15;
    if (/compact|espeak|festival|pico|robot/i.test(name)) s -= 40;
    if (v.localService === false) s += 12;
    return s;
  }

  function pickVoice() {
    const list = enVoices();
    if (!list.length) return null;
    const want = S.settings.voiceURI;
    if (want) {
      const chosen = list.filter(function (x) { return (x.voiceURI || x.name) === want; })[0];
      if (chosen) return chosen;
    }
    return list.slice().sort(function (a, b) { return voiceScore(b) - voiceScore(a); })[0];
  }

  function voiceLabelText() {
    const v = pickVoice();
    if (v) return (v.name || 'Голос по умолчанию');
    return voices.length ? 'Английский голос не найден' : 'Определяем голоса…';
  }

  function updateVoiceLabel() {
    const el = document.getElementById('voiceLabel');
    if (el) el.textContent = voiceLabelText();
  }

  // Подготовка текста: паузы вместо слэшей, законченная интонация
  function prepareSpeech(text) {
    let t = String(text);
    t = t.replace(/\s*\/\s*/g, ', ');
    t = t.replace(/…/g, '...');
    t = t.replace(/\s+/g, ' ').trim();
    if (t && !/[.!?]$/.test(t)) t += '.';
    return t;
  }

  function speak(text, opts) {
    opts = opts || {};
    if (!hasTTS) { showToast('Озвучка недоступна на этом устройстве'); return; }
    try {
      const synth = window.speechSynthesis;
      if (!voices.length) loadVoices();
      if (synth.speaking || synth.pending) synth.cancel();
      clearTimeout(speakTimer);
      // Небольшая задержка после cancel(): на Android иначе речь может «проглатываться»
      speakTimer = setTimeout(function () {
        try {
          const u = new SpeechSynthesisUtterance(prepareSpeech(text));
          const v = pickVoice();
          u.lang = (v && v.lang) ? v.lang : 'en-US';
          if (v) u.voice = v;
          u.rate = typeof opts.rate === 'number' ? opts.rate : 0.95;
          u.pitch = 1;
          u.volume = 1;
          synth.speak(u);
        } catch (e) {}
      }, opts.immediate ? 0 : 70);
    } catch (e) {}
  }

  function cycleVoice() {
    loadVoices();
    const list = enVoices().sort(function (a, b) { return voiceScore(b) - voiceScore(a); });
    if (!list.length) { showToast('На этом устройстве нет английских голосов'); return; }
    if (list.length === 1) { showToast('Доступен только один английский голос: ' + (list[0].name || '')); speak('Hello! This is how I sound.', { immediate: true }); return; }
    const cur = pickVoice();
    const curKey = cur ? (cur.voiceURI || cur.name) : '';
    const idx = Math.max(0, list.findIndex(function (x) { return (x.voiceURI || x.name) === curKey; }));
    const next = list[(idx + 1) % list.length];
    S.settings.voiceURI = next.voiceURI || next.name;
    save();
    updateVoiceLabel();
    showToast('Голос: ' + (next.name || 'выбран'));
    speak('Hello! This is how I sound. Ready to learn some English?', { immediate: true });
  }

  if (hasTTS) {
    loadVoices();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', function () {
        loadVoices();
        updateVoiceLabel();
      });
    } catch (e) {}
    setTimeout(loadVoices, 600);
    setTimeout(loadVoices, 1800);
  }

  // ===================== Состояние интерфейса =====================
  let view = 'home';
  let session = null;
  let listState = { cat: 'all', q: '', open: new Set() };
  let quizSetup = { cat: 'all', dir: S.settings.direction || 'mix' };
  let deferredPrompt = null;

  const main = document.getElementById('main');
  const tabbar = document.getElementById('tabbar');

  function isStandalone() {
    try {
      return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    } catch (e) { return false; }
  }

  // ===================== Главная =====================
  function renderHome() {
    rollDay();
    const total = ALL.length;
    const learned = ALL.filter(function (o) { return isLearned(o.id); }).length;
    const learning = ALL.filter(function (o) { return statusOf(o.id) === 'learning'; }).length;
    const dueCount = dueItems(ALL).length;
    const fresh = newItems(ALL).length;
    const allow = newAllowance();
    const newToLearn = Math.min(allow, fresh);
    const todayCount = Math.min(30, dueCount) + newToLearn;
    const goal = S.settings.goal;
    const todayKnown = S.streak.todayKnown;
    const todayPct = Math.min(100, Math.round(todayKnown / goal * 100));
    const streak = S.streak.count;
    const hardCount = hardItems(ALL).length;
    const standalone = isStandalone();

    let hint = '';
    if (todayKnown === 0) hint = streak > 0 ? 'Позанимайся сегодня, чтобы не потерять серию.' : 'Начни с нескольких фраз — это займёт пару минут.';
    else if (todayKnown >= goal) hint = 'Цель на сегодня выполнена! 🎉';
    else hint = 'Отличное начало! Осталось ' + (goal - todayKnown) + ' ' + plural(goal - todayKnown, 'фраза', 'фразы', 'фраз') + '.';

    const heroBtn = todayCount > 0
      ? '<button class="btn btn-block hero-btn" data-act="study-due">Учить сегодня · ' + todayCount + '</button>'
      : '<button class="btn btn-block hero-btn" data-act="study-all">Повторить пройденное</button>';

    let html = '' +
      '<header class="topbar"><div><h1>Phrase Trainer</h1><div class="subtitle">Английский в играх, фильмах и музыке</div></div></header>' +
      '<section class="hero">' +
        '<div class="hero-label">Цель на сегодня</div>' +
        '<div class="hero-title">' + (todayKnown >= goal ? 'Цель дня выполнена: ' + todayKnown : todayKnown + ' из ' + goal + ' ' + plural(goal, 'фразы', 'фраз', 'фраз')) + '</div>' +
        '<div class="hero-bar"><i style="width:' + todayPct + '%"></i></div>' +
        '<div class="hero-meta">' +
          '<span>🔥 Серия: <b>' + streak + '</b></span>' +
          '<span>🔁 Повторить: <b>' + dueCount + '</b></span>' +
          '<span>✨ Новых: <b>' + newToLearn + '</b></span>' +
        '</div>' +
        '<div class="hero-btn-wrap">' + heroBtn + '</div>' +
        '<div class="hero-hint">' + hint + '</div>' +
      '</section>' +

      '<div class="stat-grid">' +
        '<div class="stat good"><b>' + learned + '</b><span>выучено</span></div>' +
        '<div class="stat warn"><b>' + learning + '</b><span>в процессе</span></div>' +
        '<div class="stat accent"><b>' + total + '</b><span>всего фраз</span></div>' +
      '</div>' +

      '<div class="section-title">Категории</div>';

    DATA.forEach(function (cat) {
      const items = scopeItems(cat.id);
      const cTotal = items.length;
      const cLearned = items.filter(function (o) { return isLearned(o.id); }).length;
      const pct = cTotal ? Math.round(cLearned / cTotal * 100) : 0;
      html += '' +
        '<div class="cat-card">' +
          '<div class="cat-ico">' + cat.icon + '</div>' +
          '<div class="cat-info">' +
            '<div class="cat-name"><span>' + esc(cat.title) + '</span><small>' + cLearned + ' / ' + cTotal + '</small></div>' +
            '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
          '</div>' +
          '<div class="cat-actions">' +
            '<button class="btn btn-primary" data-act="study-cat" data-cat="' + cat.id + '">Учить</button>' +
            '<button class="btn btn-ghost" data-act="open-list-cat" data-cat="' + cat.id + '">Список</button>' +
          '</div>' +
        '</div>';
    });

    if (hardCount > 0) {
      html += '' +
        '<div class="section-title">Повторение</div>' +
        '<button class="btn btn-ghost btn-block" style="justify-content:space-between" data-act="study-hard">' +
          '<span>🔁 Сложные фразы</span><span style="color:var(--warn)">' + hardCount + '</span>' +
        '</button>';
    }

    html += '' +
      '<div class="section-title">Настройки</div>' +
      '<div class="panel settings">' +
        '<div class="settings-row goal">' +
          '<div class="label">Цель на день<small>Сколько новых фраз учить за день</small></div>' +
          '<div class="chips">' + GOALS.map(function (g) {
            return '<button class="chip' + (S.settings.goal === g ? ' active' : '') + '" data-act="set-goal" data-goal="' + g + '">' + g + '</button>';
          }).join('') + '</div>' +
        '</div>' +
        '<div class="settings-row">' +
          '<div class="label">Озвучивать фразы<small>Произносить английский голосом телефона</small></div>' +
          '<button class="switch' + (S.settings.speak ? ' on' : '') + '" data-act="toggle-speak" role="switch" aria-checked="' + (S.settings.speak ? 'true' : 'false') + '" aria-label="Озвучивание"><span class="sr"></span></button>' +
        '</div>' +
        '<div class="settings-row voice">' +
          '<div class="label">Голос озвучки<small id="voiceLabel">' + esc(voiceLabelText()) + '</small></div>' +
          '<div class="voice-btns">' +
            '<button class="btn btn-ghost btn-sm" data-act="test-voice">▶ Пример</button>' +
            '<button class="btn btn-ghost btn-sm" data-act="next-voice">Другой голос</button>' +
          '</div>' +
        '</div>' +
        (!standalone ? (
          '<div class="settings-row">' +
            '<div class="label">Установить на телефон<small>' + (deferredPrompt ? 'Добавить как приложение на главный экран' : 'Через меню браузера: «Установить приложение» или «На главный экран»') + '</small></div>' +
            (deferredPrompt ? '<button class="btn btn-primary btn-sm" data-act="install-app">Установить</button>' : '') +
          '</div>'
        ) : '') +
        '<div class="settings-row">' +
          '<button class="link-btn danger" data-act="reset-progress">Сбросить весь прогресс</button>' +
        '</div>' +
      '</div>';

    main.innerHTML = html;
  }

  // ===================== Карточки =====================
  function startCards(opts) {
    let ids = [];
    let title = opts.title || 'Карточки';
    let subtitle = opts.subtitle || '';
    if (opts.ids) {
      ids = shuffle(opts.ids);
    } else if (opts.mode === 'due') {
      ids = shuffle(dueItems(ALL)).slice(0, 30).concat(shuffle(newItems(ALL)).slice(0, newAllowance()));
    } else if (opts.mode === 'all') {
      ids = shuffle(scopeItems(opts.catId, opts.secId)).slice(0, 30);
    } else if (opts.mode === 'hard') {
      ids = shuffle(hardItems(scopeItems(opts.catId, opts.secId))).slice(0, 20);
    } else {
      const scope = scopeItems(opts.catId, opts.secId);
      const due = shuffle(dueItems(scope)).slice(0, 30);
      const fresh = shuffle(newItems(scope)).slice(0, newAllowance());
      ids = due.concat(fresh);
      if (!ids.length) ids = shuffle(hardItems(scope)).slice(0, 20);
      if (!ids.length) ids = shuffle(scope).slice(0, 20);
    }
    ids = ids.map(function (x) { return typeof x === 'string' ? x : x.id; }).filter(function (id) { return !!BY_ID[id]; });
    if (!ids.length) {
      showToast(opts.mode === 'hard' ? 'Сложных фраз пока нет — всё выучено!' : 'Нет фраз для занятия');
      return;
    }
    session = {
      kind: 'cards', title: title, subtitle: subtitle, params: opts,
      queue: ids, total: ids.length, idx: 0, flipped: false,
      done: new Set(), again: new Set(), finished: false
    };
    view = 'cards';
    render();
    window.scrollTo(0, 0);
    if (S.settings.speak && session && session.kind === 'cards' && !session.finished) {
      speak(BY_ID[session.queue[session.idx]].en);
    }
  }

  function renderCardsPicker() {
    rollDay();
    const dueCount = dueItems(ALL).length;
    const fresh = newItems(ALL).length;
    const allow = newAllowance();
    const newToLearn = Math.min(allow, fresh);
    const todayCount = Math.min(30, dueCount) + newToLearn;
    const goal = S.settings.goal;
    const hardCount = hardItems(ALL).length;
    const learnedCount = ALL.filter(function (o) { return isLearned(o.id); }).length;

    let html = '' +
      '<header class="topbar"><div><h1>Карточки</h1><div class="subtitle">Флеш-карты: английский → русский</div></div></header>' +
      '<div class="panel">' +
        '<div class="setup-title">Учить сегодня</div>' +
        '<p class="setup-note" style="margin-top:0">К повторению: ' + dueCount + ' · Новых: ' + newToLearn + ' из ' + goal + ' по цели дня</p>' +
        '<div class="bar" style="margin:14px 0 16px"><i style="width:' + Math.min(100, Math.round(S.streak.todayKnown / goal * 100)) + '%"></i></div>' +
        (todayCount > 0
          ? '<button class="btn btn-primary btn-block" data-act="study-due">Начать · ' + todayCount + ' ' + plural(todayCount, 'фраза', 'фразы', 'фраз') + '</button>'
          : '<div class="feedback good" style="margin-top:0">✅ На сегодня всё выполнено! Можно повторить пройденное или пройти тест.</div>') +
      '</div>' +

      '<div class="section-title">По категориям</div>';

    DATA.forEach(function (cat) {
      const items = scopeItems(cat.id);
      const cTotal = items.length;
      const cLearned = items.filter(function (o) { return isLearned(o.id); }).length;
      const pct = cTotal ? Math.round(cLearned / cTotal * 100) : 0;
      html += '' +
        '<div class="cat-card">' +
          '<div class="cat-ico">' + cat.icon + '</div>' +
          '<div class="cat-info">' +
            '<div class="cat-name"><span>' + esc(cat.title) + '</span><small>' + cLearned + ' / ' + cTotal + '</small></div>' +
            '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
          '</div>' +
          '<div class="cat-actions">' +
            '<button class="btn btn-primary" data-act="study-cat" data-cat="' + cat.id + '">Учить</button>' +
          '</div>' +
        '</div>';
    });

    html += '' +
      '<div class="section-title">Ещё</div>' +
      '<button class="btn btn-ghost btn-block" style="justify-content:space-between" data-act="study-hard"' + (hardCount ? '' : ' disabled') + '>' +
        '<span>🔁 Сложные фразы</span><span style="color:var(--warn)">' + hardCount + '</span>' +
      '</button>' +
      '<button class="btn btn-ghost btn-block" style="justify-content:space-between;margin-top:10px" data-act="study-all">' +
        '<span>📚 Повторить пройденное</span><span style="color:var(--muted)">' + Math.min(30, ALL.length) + '</span>' +
      '</button>' +
      '<p class="setup-note">Выучено фраз: ' + learnedCount + ' из ' + ALL.length + '</p>';

    main.innerHTML = html;
  }

  function renderCardsSession() {
    const s = session;
    if (s.finished) { renderCardsResult(); return; }

    const id = s.queue[s.idx];
    const o = BY_ID[id];
    const left = s.total - s.done.size;
    const pct = Math.round(s.done.size / s.total * 100);

    let html = '' +
      '<div class="session-head">' +
        '<button class="icon-btn" data-act="exit-session" aria-label="Закрыть занятие">✕</button>' +
        '<div class="session-title"><b>' + esc(s.title) + '</b><span>' + esc(s.subtitle || 'Осталось: ' + left) + '</span></div>' +
        '<div class="session-count">' + s.done.size + ' / ' + s.total + '</div>' +
      '</div>' +
      '<div class="bar session-progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="flashcard' + (s.flipped ? ' flipped' : '') + '" data-act="flip">' +
        '<div class="card-tag">EN</div>' +
        '<div class="card-en">' + esc(o.en) + '</div>' +
        '<button class="speak-btn" data-act="speak" data-text="' + esc(o.en) + '">🔊 Послушать</button>' +
        (s.flipped
          ? '<div class="card-divider"></div><div class="card-ru">' + esc(o.ru) + '</div><div class="card-from">' + esc(o.catIcon + ' ' + o.catTitle + ' · ' + o.secTitle) + '</div>'
          : '<div class="flip-hint">Нажмите на карточку, чтобы увидеть перевод</div>') +
      '</div>';

    if (s.flipped) {
      html += '' +
        '<div class="grade-row">' +
          '<button class="btn btn-bad" data-act="grade" data-g="no">Не знаю<small>повторим позже</small></button>' +
          '<button class="btn btn-good" data-act="grade" data-g="yes">Знаю<small>следующий повтор</small></button>' +
        '</div>';
    } else {
      html += '<div class="grade-row"><button class="btn btn-primary" data-act="flip">Показать перевод</button></div>';
    }

    main.innerHTML = html;
  }

  function renderCardsResult() {
    const s = session;
    const total = s.total;
    const againN = s.again.size;
    const firstTry = total - againN;
    const perfect = againN === 0;
    const emoji = perfect ? '🎉' : (firstTry >= total * 0.6 ? '👍' : '💪');
    const title = perfect ? 'Идеально!' : 'Сессия завершена!';
    const sub = perfect
      ? 'Все ' + total + ' ' + plural(total, 'фраза', 'фразы', 'фраз') + ' — с первого раза. Так держать!'
      : (firstTry >= total * 0.6 ? 'Хороший результат. Сложные фразы стоит повторить ещё раз.' : 'Ничего страшного: повторение — мать учения.');

    let html = '' +
      '<div class="result-card panel">' +
        '<div class="big-emoji">' + emoji + '</div>' +
        '<h2>' + title + '</h2>' +
        '<p>' + sub + '</p>' +
        '<div class="result-stats">' +
          '<div class="stat good"><b>' + firstTry + '</b><span>с первого раза</span></div>' +
          '<div class="stat warn"><b>' + againN + '</b><span>повторить</span></div>' +
          '<div class="stat accent"><b>' + total + '</b><span>всего</span></div>' +
        '</div>' +
        (againN > 0 ? '<button class="btn btn-primary btn-block" data-act="study-again">Повторить сложные · ' + againN + '</button>' : '') +
        '<button class="btn btn-ghost btn-block" data-act="study-repeat">Пройти набор ещё раз</button>' +
        '<button class="btn btn-ghost btn-block" data-act="go-home">На главную</button>' +
      '</div>';
    main.innerHTML = html;
  }

  function flipCard() {
    if (!session || session.kind !== 'cards' || session.finished || session.flipped) return;
    session.flipped = true;
    renderCardsSession();
  }

  function gradeCard(knew) {
    const s = session;
    if (!s || s.kind !== 'cards' || s.finished) return;
    const id = s.queue[s.idx];
    answer(id, knew);
    if (knew) {
      s.done.add(id);
    } else {
      s.again.add(id);
      const remaining = s.queue.slice(s.idx + 1);
      if (remaining.indexOf(id) === -1) s.queue.push(id);
    }
    s.idx++;
    while (s.idx < s.queue.length && s.done.has(s.queue[s.idx])) s.idx++;
    s.flipped = false;
    if (s.idx >= s.queue.length) {
      s.finished = true;
      renderCardsResult();
      window.scrollTo(0, 0);
      return;
    }
    renderCardsSession();
    if (S.settings.speak) speak(BY_ID[s.queue[s.idx]].en);
  }

  // ===================== Тест =====================
  function makeQuestion(o, catId) {
    let dir = quizSetup.dir;
    if (dir === 'mix') dir = Math.random() < 0.5 ? 'en-ru' : 'ru-en';
    const field = dir === 'en-ru' ? 'ru' : 'en';
    const promptField = dir === 'en-ru' ? 'en' : 'ru';
    const correctText = o[field];
    const pool = scopeItems(catId || o.catId);
    const opts = [correctText];
    const cand = shuffle(pool.filter(function (x) { return x.id !== o.id && x[field] !== correctText; }));
    cand.forEach(function (c) {
      if (opts.length >= 4) return;
      if (opts.indexOf(c[field]) === -1) opts.push(c[field]);
    });
    if (opts.length < 4) {
      shuffle(ALL).forEach(function (c) {
        if (opts.length >= 4) return;
        if (c.id !== o.id && c[field] !== correctText && opts.indexOf(c[field]) === -1) opts.push(c[field]);
      });
    }
    const options = shuffle(opts);
    return { item: o, dir: dir, prompt: o[promptField], options: options, correctIdx: options.indexOf(correctText) };
  }

  function startQuiz() {
    const catId = quizSetup.cat === 'all' ? null : quizSetup.cat;
    const pool = scopeItems(catId);
    if (pool.length < 2) { showToast('Слишком мало фраз для теста'); return; }
    const now = Date.now();
    function weight(o) {
      const r = S.progress[o.id];
      if (!r || !r.seen) return 2;
      if (r.box < 3 && r.due <= now) return 0;
      if (r.box < 3) return 1;
      if (r.due <= now) return 2;
      return 3;
    }
    const qs = shuffle(pool)
      .map(function (o, i) { return { o: o, i: i }; })
      .sort(function (a, b) { return weight(a.o) - weight(b.o) || a.i - b.i; })
      .slice(0, 10)
      .map(function (x) { return x.o; });
    const questions = qs.map(function (o) { return makeQuestion(o, catId); });
    session = { kind: 'quiz', questions: questions, idx: 0, correct: 0, answered: false, selected: -1, finished: false };
    view = 'quiz';
    render();
    window.scrollTo(0, 0);
  }

  function renderQuizSetup() {
    const total = ALL.length;
    const cats = [{ id: 'all', title: 'Все', icon: '✨' }].concat(DATA.map(function (c) { return { id: c.id, title: c.title, icon: c.icon }; }));
    const poolLen = scopeItems(quizSetup.cat === 'all' ? null : quizSetup.cat).length;
    const dirs = [
      { id: 'en-ru', label: '🇬🇧 → 🇷🇺' },
      { id: 'ru-en', label: '🇷🇺 → 🇬🇧' },
      { id: 'mix', label: '🔀 Микс' }
    ];

    let html = '' +
      '<header class="topbar"><div><h1>Тест</h1><div class="subtitle">Выберите правильный перевод из четырёх вариантов</div></div></header>' +
      '<div class="panel">' +
        '<div class="setup-title">Направление перевода</div>' +
        '<div class="chips">' + dirs.map(function (d) {
          return '<button class="chip' + (quizSetup.dir === d.id ? ' active' : '') + '" data-act="set-dir" data-dir="' + d.id + '">' + d.label + '</button>';
        }).join('') + '</div>' +
        '<div class="setup-title" style="margin-top:18px">Категория</div>' +
        '<div class="chips">' + cats.map(function (c) {
          return '<button class="chip' + (quizSetup.cat === c.id ? ' active' : '') + '" data-act="set-quiz-cat" data-cat="' + c.id + '">' + c.icon + ' ' + esc(c.title) + '</button>';
        }).join('') + '</div>' +
        '<p class="setup-note">10 вопросов · ' + poolLen + ' ' + plural(poolLen, 'фраза', 'фразы', 'фраз') + ' в наборе. ' +
          'Вопросы подбираются так, чтобы чаще спрашивать то, что вы ещё не выучили.</p>' +
        '<button class="btn btn-primary btn-block" style="margin-top:16px" data-act="start-quiz">Начать тест</button>' +
      '</div>';

    main.innerHTML = html;
  }

  function renderQuizSession() {
    const s = session;
    if (s.finished) { renderQuizResult(); return; }
    const q = s.questions[s.idx];
    const n = s.questions.length;
    const pct = Math.round((s.idx + (s.answered ? 1 : 0)) / n * 100);
    const keys = ['А', 'Б', 'В', 'Г'];

    let html = '' +
      '<div class="session-head">' +
        '<button class="icon-btn" data-act="exit-session" aria-label="Закрыть тест">✕</button>' +
        '<div class="session-title"><b>Тест</b><span>' + (q.dir === 'en-ru' ? 'Английский → русский' : 'Русский → английский') + '</span></div>' +
        '<div class="session-count">' + (s.idx + 1) + ' / ' + n + '</div>' +
      '</div>' +
      '<div class="bar session-progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="panel" style="padding-bottom:14px">' +
        '<div class="quiz-prompt">' + (q.dir === 'en-ru' ? 'Как переводится фраза?' : 'Как эта фраза звучит по-английски?') + '</div>' +
        '<div class="quiz-word' + (q.dir === 'ru-en' ? ' ru' : '') + '">' + esc(q.prompt) + '</div>' +
        (q.dir === 'en-ru' ? '<div class="quiz-word-wrap" style="padding-bottom:0"><button class="speak-btn" data-act="speak" data-text="' + esc(q.item.en) + '">🔊 Послушать</button></div>' : '') +
      '</div>' +
      '<div class="options">' + q.options.map(function (text, i) {
        let cls = 'option';
        if (s.answered) {
          if (i === q.correctIdx) cls += ' correct';
          else if (i === s.selected) cls += ' wrong';
          else cls += ' dim';
        }
        return '<button class="' + cls + '" data-act="answer" data-i="' + i + '"' + (s.answered ? ' disabled' : '') + '>' +
          '<span class="opt-key">' + keys[i] + '</span><span>' + esc(text) + '</span></button>';
      }).join('') + '</div>';

    if (s.answered) {
      const ok = s.selected === q.correctIdx;
      html += ok
        ? '<div class="feedback good">✅ Верно! <b>' + esc(q.item.en) + '</b> — ' + esc(q.item.ru) + '</div>'
        : '<div class="feedback bad">❌ Правильно: <b>' + esc(q.item.en) + '</b> — ' + esc(q.item.ru) + '</div>';
      html += '<button class="btn btn-primary btn-block" style="margin-top:12px" data-act="next-question">' + (s.idx + 1 >= n ? 'Показать результат' : 'Далее →') + '</button>';
    }

    main.innerHTML = html;
  }

  function renderQuizResult() {
    const s = session;
    const n = s.questions.length;
    const c = s.correct;
    const pct = n ? Math.round(c / n * 100) : 0;
    const emoji = pct >= 90 ? '🏆' : (pct >= 60 ? '🎉' : '💪');
    const title = pct >= 90 ? 'Блестяще!' : (pct >= 60 ? 'Хороший результат!' : 'Есть куда расти');
    const sub = pct >= 90 ? 'Вы отлично знаете эти фразы.' : (pct >= 60 ? 'Неплохо! Загляните в списки, чтобы подтянуть слабые места.' : 'Повторите фразы в карточках — и тест пойдёт легче.');

    main.innerHTML = '' +
      '<div class="result-card panel">' +
        '<div class="big-emoji">' + emoji + '</div>' +
        '<h2>' + title + '</h2>' +
        '<p>' + sub + '</p>' +
        '<div class="result-stats">' +
          '<div class="stat good"><b>' + c + '</b><span>верно</span></div>' +
          '<div class="stat warn"><b>' + (n - c) + '</b><span>ошибок</span></div>' +
          '<div class="stat accent"><b>' + pct + '%</b><span>результат</span></div>' +
        '</div>' +
        '<button class="btn btn-primary btn-block" data-act="quiz-again">Пройти ещё раз</button>' +
        '<button class="btn btn-ghost btn-block" data-act="quiz-setup">К настройкам теста</button>' +
        '<button class="btn btn-ghost btn-block" data-act="go-home">На главную</button>' +
      '</div>';
  }

  function answerQuiz(i) {
    const s = session;
    if (!s || s.kind !== 'quiz' || s.finished || s.answered) return;
    const q = s.questions[s.idx];
    if (i < 0 || i >= q.options.length) return;
    s.answered = true;
    s.selected = i;
    const ok = i === q.correctIdx;
    if (ok) s.correct++;
    answer(q.item.id, ok);
    renderQuizSession();
    if (S.settings.speak) speak(q.item.en);
  }

  function nextQuestion() {
    const s = session;
    if (!s || s.kind !== 'quiz' || s.finished || !s.answered) return;
    s.idx++;
    s.answered = false;
    s.selected = -1;
    if (s.idx >= s.questions.length) {
      s.finished = true;
      renderQuizResult();
      window.scrollTo(0, 0);
      return;
    }
    renderQuizSession();
  }

  // ===================== Списки =====================
  function phraseRow(o) {
    const st = statusOf(o.id);
    const toggleCls = st === 'known' ? ' known' : (st === 'learning' ? ' learning' : '');
    const toggleTitle = st === 'known' ? 'Выучено — нажмите, чтобы вернуть в изучение' : 'Отметить как выученное';
    return '' +
      '<div class="phrase-row">' +
        '<span class="status-dot ' + st + '"></span>' +
        '<div class="phrase-texts">' +
          '<div class="phrase-en">' + esc(o.en) + '</div>' +
          '<div class="phrase-ru">' + esc(o.ru) + '</div>' +
        '</div>' +
        '<div class="row-actions">' +
          '<button class="mini-btn" data-act="speak" data-text="' + esc(o.en) + '" aria-label="Озвучить" title="Озвучить">🔊</button>' +
          '<button class="mini-btn' + toggleCls + '" data-act="toggle-known" data-id="' + o.id + '" aria-label="' + toggleTitle + '" title="' + toggleTitle + '">✓</button>' +
        '</div>' +
      '</div>';
  }

  function renderLists() {
    const cats = [{ id: 'all', title: 'Все', icon: '✨' }].concat(DATA.map(function (c) { return { id: c.id, title: c.title, icon: c.icon }; }));
    let html = '' +
      '<header class="topbar"><div><h1>Списки</h1><div class="subtitle">Все фразы с поиском и отметками</div></div></header>' +
      '<div class="search-wrap">' +
        '<span class="search-ico">🔍</span>' +
        '<input id="searchInput" class="search-input" type="search" inputmode="search" autocomplete="off" placeholder="Поиск по английскому или русскому" value="' + esc(listState.q) + '">' +
        '<button class="search-clear" data-act="clear-search" aria-label="Очистить поиск" style="' + (listState.q ? '' : 'display:none') + '">✕</button>' +
      '</div>' +
      '<div class="chips" id="listChips">' + cats.map(function (c) {
        return '<button class="chip' + (listState.cat === c.id ? ' active' : '') + '" data-act="list-cat" data-cat="' + c.id + '">' + c.icon + ' ' + esc(c.title) + '</button>';
      }).join('') + '</div>' +
      '<div class="list-body" id="listBody"></div>';
    main.innerHTML = html;
    renderListBody();
  }

  function renderListBody() {
    const body = document.getElementById('listBody');
    if (!body) return;
    const q = listState.q.trim().toLowerCase();
    const catId = listState.cat === 'all' ? null : listState.cat;

    if (q) {
      const found = ALL.filter(function (o) {
        if (catId && o.catId !== catId) return false;
        return o.en.toLowerCase().indexOf(q) !== -1 || o.ru.toLowerCase().indexOf(q) !== -1;
      });
      if (!found.length) {
        body.innerHTML = '<div class="empty"><span class="big-emoji">🔍</span>Ничего не найдено. Попробуйте другое слово.</div>';
        return;
      }
      let html = '<p class="setup-note" style="margin:0 4px 10px">Найдено: ' + found.length + '</p>';
      const byCat = {};
      found.forEach(function (o) { (byCat[o.catId] = byCat[o.catId] || []).push(o); });
      DATA.forEach(function (cat) {
        if (!byCat[cat.id]) return;
        html += '<div class="acc open">' +
          '<div class="acc-head" style="cursor:default"><span style="font-size:18px">' + cat.icon + '</span><span class="acc-title">' + esc(cat.title) + '</span><span class="acc-count">' + byCat[cat.id].length + '</span></div>' +
          '<div class="acc-body">' + byCat[cat.id].map(phraseRow).join('') + '</div>' +
        '</div>';
      });
      body.innerHTML = html;
      return;
    }

    const cats = DATA.filter(function (c) { return !catId || c.id === catId; });
    let html = '';
    cats.forEach(function (cat) {
      cat.sections.forEach(function (sec) {
        const open = listState.open.has(sec.id);
        const learned = sec.items.filter(function (it) { return isLearned(it.id); }).length;
        html += '<div class="acc' + (open ? ' open' : '') + '">' +
          '<button class="acc-head" data-act="toggle-section" data-sec="' + sec.id + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
            '<span style="font-size:17px">' + cat.icon + '</span>' +
            '<span class="acc-title">' + esc(sec.title) + '</span>' +
            '<span class="acc-count">' + learned + ' / ' + sec.items.length + '</span>' +
            '<span class="acc-arrow">▼</span>' +
          '</button>' +
          (open ? '<div class="acc-body"><div class="acc-actions"><button class="btn btn-primary btn-sm" data-act="study-sec" data-sec="' + sec.id + '">🃏 Учить этот раздел · ' + sec.items.length + '</button></div>' + sec.items.map(phraseRow).join('') + '</div>' : '') +
        '</div>';
      });
    });
    if (!html) html = '<div class="empty">В этой категории пока нет фраз.</div>';
    body.innerHTML = html;
  }

  function toggleKnown(id) {
    const r = S.progress[id];
    if (r && r.box >= 3) {
      delete S.progress[id];
      showToast('Фраза снова в изучении');
    } else {
      S.progress[id] = {
        box: 3,
        due: Date.now() + 7 * DAY,
        seen: (r ? r.seen : 0) + 1,
        correct: (r ? r.correct : 0) + 1,
        wrong: r ? r.wrong : 0,
        last: Date.now()
      };
      showToast('Отмечено как выученное ✓');
    }
    save();
    renderListBody();
  }

  // ===================== Роутер =====================
  function render() {
    Array.prototype.forEach.call(tabbar.querySelectorAll('.tab'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === view);
    });
    if (view === 'home') renderHome();
    else if (view === 'cards') { if (session && session.kind === 'cards') renderCardsSession(); else renderCardsPicker(); }
    else if (view === 'quiz') { if (session && session.kind === 'quiz') renderQuizSession(); else renderQuizSetup(); }
    else if (view === 'lists') renderLists();
  }

  function switchTab(tab, opts) {
    opts = opts || {};
    if (!opts.keepSession) session = null;
    view = tab;
    render();
    window.scrollTo(0, 0);
  }

  function exitSession() {
    session = null;
    render();
  }

  function handleAction(act, el) {
    switch (act) {
      case 'study-due':
        startCards({ mode: 'due', title: 'Учить сегодня', subtitle: 'Повторение и новые фразы' });
        break;
      case 'study-all':
        startCards({ mode: 'all', title: 'Повторение', subtitle: 'Пройти фразы ещё раз' });
        break;
      case 'study-hard':
        startCards({ mode: 'hard', title: 'Сложные фразы', subtitle: 'То, что ещё не выучено' });
        break;
      case 'study-cat': {
        const cat = CAT_BY_ID[el.getAttribute('data-cat')];
        if (cat) startCards({ mode: 'auto', catId: cat.id, title: cat.icon + ' ' + cat.title, subtitle: 'Карточки по категории' });
        break;
      }
      case 'study-sec': {
        const secId = el.getAttribute('data-sec');
        let sec = null, cat = null;
        DATA.forEach(function (c) { c.sections.forEach(function (s) { if (s.id === secId) { sec = s; cat = c; } }); });
        if (sec) startCards({ mode: 'auto', catId: cat.id, secId: sec.id, title: sec.title, subtitle: cat.icon + ' ' + cat.title });
        break;
      }
      case 'study-again': {
        if (session && session.kind === 'cards' && session.again.size) {
          startCards({ ids: Array.from(session.again), title: 'Сложные фразы', subtitle: 'Повторяем то, что не далось' });
        }
        break;
      }
      case 'study-repeat': {
        if (session && session.kind === 'cards' && session.params) startCards(session.params);
        break;
      }
      case 'flip':
        flipCard();
        break;
      case 'grade':
        gradeCard(el.getAttribute('data-g') === 'yes');
        break;
      case 'exit-session':
        exitSession();
        break;
      case 'go-home':
        switchTab('home');
        break;
      case 'open-list-cat': {
        const catId = el.getAttribute('data-cat');
        session = null;
        view = 'lists';
        listState.cat = catId;
        listState.q = '';
        listState.open = new Set();
        const cat = CAT_BY_ID[catId];
        if (cat && cat.sections.length) listState.open.add(cat.sections[0].id);
        render();
        window.scrollTo(0, 0);
        break;
      }
      case 'set-dir':
        quizSetup.dir = el.getAttribute('data-dir');
        S.settings.direction = quizSetup.dir;
        save();
        renderQuizSetup();
        break;
      case 'set-quiz-cat':
        quizSetup.cat = el.getAttribute('data-cat');
        renderQuizSetup();
        break;
      case 'start-quiz':
      case 'quiz-again':
        startQuiz();
        break;
      case 'quiz-setup':
        session = null;
        renderQuizSetup();
        window.scrollTo(0, 0);
        break;
      case 'answer':
        answerQuiz(parseInt(el.getAttribute('data-i'), 10));
        break;
      case 'next-question':
        nextQuestion();
        break;
      case 'list-cat':
        listState.cat = el.getAttribute('data-cat');
        renderLists();
        break;
      case 'toggle-section': {
        const secId = el.getAttribute('data-sec');
        if (listState.open.has(secId)) listState.open.delete(secId); else listState.open.add(secId);
        renderListBody();
        break;
      }
      case 'speak':
        speak(el.getAttribute('data-text'));
        break;
      case 'toggle-known':
        toggleKnown(el.getAttribute('data-id'));
        break;
      case 'clear-search':
        listState.q = '';
        renderLists();
        break;
      case 'set-goal':
        S.settings.goal = parseInt(el.getAttribute('data-goal'), 10) || 10;
        save();
        render();
        showToast('Цель на день: ' + S.settings.goal + ' ' + plural(S.settings.goal, 'фраза', 'фразы', 'фраз'));
        break;
      case 'toggle-speak':
        S.settings.speak = !S.settings.speak;
        save();
        render();
        showToast(S.settings.speak ? 'Озвучка включена' : 'Озвучка выключена');
        break;
      case 'test-voice':
        speak('Hello! Ready to learn some English?', { immediate: true });
        break;
      case 'next-voice':
        cycleVoice();
        break;
      case 'install-app':
        if (deferredPrompt) {
          deferredPrompt.prompt();
          try {
            deferredPrompt.userChoice.then(function () { deferredPrompt = null; if (view === 'home') render(); });
          } catch (e) { deferredPrompt = null; render(); }
        }
        break;
      case 'reset-progress':
        if (window.confirm('Сбросить весь прогресс? Выученные фразы и серия будут удалены.')) {
          const st = S.settings;
          S = defaults();
          S.settings = st;
          save();
          session = null;
          listState.open = new Set();
          render();
          showToast('Прогресс сброшен');
        }
        break;
      default:
        break;
    }
  }

  // ===================== События =====================
  document.getElementById('app').addEventListener('click', function (e) {
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      const tab = tabBtn.getAttribute('data-tab');
      if (tab === view && !session) return;
      switchTab(tab);
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.hasAttribute('disabled')) return;
    handleAction(el.getAttribute('data-act'), el);
  });

  main.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'searchInput') {
      listState.q = e.target.value;
      const clr = main.querySelector('.search-clear');
      if (clr) clr.style.display = listState.q ? '' : 'none';
      renderListBody();
    }
  });

  document.addEventListener('keydown', function (e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    if (!session) return;
    const onButton = t && t.closest && t.closest('button');
    if (session.kind === 'cards' && !session.finished) {
      if ((e.code === 'Space' || e.key === 'Enter') && !onButton) {
        e.preventDefault();
        if (!session.flipped) flipCard();
      } else if (session.flipped && e.key === 'ArrowRight') {
        gradeCard(true);
      } else if (session.flipped && e.key === 'ArrowLeft') {
        gradeCard(false);
      }
    } else if (session.kind === 'quiz' && !session.finished) {
      if (!session.answered && ['1', '2', '3', '4'].indexOf(e.key) !== -1) {
        answerQuiz(parseInt(e.key, 10) - 1);
      } else if (session.answered && (e.key === 'Enter' || e.code === 'Space') && !onButton) {
        e.preventDefault();
        nextQuestion();
      }
    }
  });

  // Установка PWA
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    if (view === 'home') render();
  });
  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    showToast('Приложение установлено 🎉');
    if (view === 'home') render();
  });

  // ===================== Старт =====================
  rollDay();
  save();
  render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
