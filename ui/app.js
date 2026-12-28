'use strict';
const $ = (id) => document.getElementById(id);
const android = !!window.LumoNative,
  win = window.chrome && window.chrome.webview;
const requests = new Map();
let seq = 0,
  st = 'off',
  since = 0,
  noticeTimer,
  filterStar = false,
  checking = false,
  pingJob = null,
  selecting = null,
  switching = false,
  reserveNode = null,
  lastCheck = '',
  pending = false;
const defaultOpts = {
  motion: true,
  excluded: '',
  mode: 'proxy',
  theme: 'dark',
  port: 10818,
  lan: false,
  bypass: '',
  dns: '1.1.1.1',
  auto: false,
  smart: false,
  reserve: true,
  doh: true,
  dnsV4Only: false,
  monitor: true,
  sort: 'default',
  system: true,
};
let db = { groups: [], chosen: '', opts: { ...defaultOpts } },
  logs = [],
  pings = {},
  failedTests = new Set(),
  collapsed = new Set(),
  saving = Promise.resolve();
const nodes = () => [].concat(...db.groups.map((g) => g.nodes));
const current = () => nodes().find((p) => p.id === db.chosen);
const currentGroup = () => db.groups.find(g => g.nodes.some(p => p.id === db.chosen));
const realityMode = () => db.opts.smart === 'reality';
const autoProfile = {name:'🇪🇺 Авто выбор 🚀', type:'vless', net:'tcp', security:'reality'};
const hasReality = g => !!g && g.nodes.some(Core.isReality);
function selectReality(g) {
  if (!g) return false;
  const first = g.nodes.find(Core.isReality);
  if (!first) return false;
  if (!g.nodes.some(p => p.id === db.chosen && Core.isReality(p))) db.chosen = first.id;
  db.opts.smart = 'reality';
  return true;
}
function autoDetails(g) {
  const peers = g.nodes.filter(Core.isReality);
  const active = realityMode() && currentGroup() === g && st === 'on';
  const info = ['VLESS / TCP / REALITY / JSON', 'Серверов в группе — ' + peers.length,
    active ? 'Основной — ' + current().name : 'Lumo проверит доступ через HTTPS перед подключением.',
    active && reserveNode ? 'Резерв — ' + reserveNode.name : ''].filter(Boolean);
  menu('Авто выбор 🚀', [
    st === 'off' && ['zap','Выбрать этот режим',()=>{ hide(); activateReality(g); }],
    st === 'off' && ['gauge','Проверить серверы REALITY',()=>{ hide(); ping(peers); }],
    active && ['gauge','Проверить связь',()=>{ hide(); if (!checking) runCheck(false); }],
    ['logs','Журнал событий',eventsDialog],
  ], info.join(' · '));
}
function activateReality(g) {
  if (st !== 'off' || selecting || switching || pending || checking)
    return notify('Сначала отключитесь и дождитесь завершения проверки');
  if (!selectReality(g)) return notify('В группе нет VLESS / TCP / REALITY. Обновите подписку.');
  change();
  notify('Выбран VLESS REALITY. Нажмите кнопку подключения.');
}
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const esc = (s) =>
  String(s == null ? '' : s).replace(
    /[<>"'&]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '&': '&amp;' })[c],
  );
const ico = (n) =>
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
  (icons[n] || '') +
  '</svg>';
const btn = (a, n, t) =>
  '<button data-act="' + a + '" title="' + t + '" aria-label="' + t + '">' + ico(n) + '</button>';
document.querySelectorAll('[data-i]').forEach((x) => (x.innerHTML = ico(x.dataset.i)));
$('modes').hidden = android;
function call(op, extra = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq,
      msg = JSON.stringify({ id, op, ...extra });
    if (!android && !win) return reject(Error('Откройте Lumo в приложении'));
    requests.set(id, { resolve, reject });
    if (android) window.LumoNative.post(msg);
    else win.postMessage(msg);
  });
}
function log(t) {
  logs.unshift([new Date().toLocaleTimeString('ru-RU'), t]);
  logs.length = Math.min(80, logs.length);
}
function notify(t) {
  clearTimeout(noticeTimer);
  $('toast').hidden = false;
  $('toast').textContent = t;
  noticeTimer = setTimeout(() => ($('toast').hidden = true), 4200);
}
function fail(e) {
  const t =
    e instanceof SyntaxError || e instanceof TypeError
      ? 'Не удалось прочитать данные. Проверьте ссылку или формат JSON.'
      : e.message || String(e);
  log(t);
  notify(t);
}
function receive(m) {
  if (typeof m.updateProgress === 'number') {
    if (window.updateProgress) window.updateProgress(m.updateProgress);
    return;
  }
  if (m.state) {
    const before = st;
    st = m.state;
    since = m.since || 0;
    if (st === 'off') reserveNode = null;
    else if (m.reserveId) reserveNode = nodes().find(node => node.id === m.reserveId) || null;
    if (before !== st) {
      lastCheck = '';
      checkSerial++;
      checking = false;
      log(st === 'on' ? 'Ядро запущено' : st === 'busy' ? 'Запуск подключения' : 'Отключено');
      if (st === 'on') runCheck(true);
      drawList();
    }
    if (m.error) fail(Error(m.error));
    drawControl();
    return;
  }
  const r = requests.get(m.id);
  if (!r) return;
  requests.delete(m.id);
  if (m.error) r.reject(Error(m.error));
  else r.resolve(m.value);
}
window.receive = receive;
if (win) win.addEventListener('message', (e) => receive(e.data));
function persist() {
  const value = JSON.stringify(db);
  saving = saving.then(() => call('save', { value })).catch(fail);
  return saving;
}
function redraw() {
  document.body.dataset.theme = db.opts.theme;
  document.body.classList.toggle('still', !db.opts.motion);
  document.body.classList.toggle('light', db.opts.theme === 'light');
  drawList();
  drawControl();
}
function change() {
  redraw();
  persist();
}

function flag(p) {
  const m = p.name.match(/[\u{1f1e6}-\u{1f1ff}]{2}/u);
  let code = m
    ? [...m[0]].map((x) => String.fromCharCode(x.codePointAt(0) - 0x1f1e6 + 97)).join('')
    : '';
  if (!code)
    code = {
      германия: 'de',
      нидерланды: 'nl',
      финляндия: 'fi',
      сша: 'us',
      франция: 'fr',
      польша: 'pl',
      россия: 'ru',
      великобритания: 'gb',
      швеция: 'se',
      латвия: 'lv',
      турция: 'tr',
      эстония: 'ee',
      germany: 'de',
      netherlands: 'nl',
      finland: 'fi',
      usa: 'us',
      france: 'fr',
    }[p.name.toLowerCase().split(/[\s|·-]+/)[0]];
  return typeof code === 'string' && /^[a-z]{2}$/.test(code)
    ? '<img class="flag" alt="" src="flags/' + code + '.svg">'
    : '<span class="world">' + ico('globe') + '</span>';
}
function label(p) {
  return esc(p.name.replace(/[\u{1f1e6}-\u{1f1ff}]{2}/gu, '').trim() || p.host);
}
function proto(p) {
  return (
    { ss: 'Shadowsocks', hysteria: 'Hysteria 2', socks: 'SOCKS5', trojan: 'Trojan', vmess: 'VMess' }[
      p.type
    ] || 'VLESS'
  );
}
function sub(p) {
  return esc(
    [proto(p), p.net === 'hysteria' ? '' : p.net, p.security === 'none' ? '' : p.security.toUpperCase(),
      p === autoProfile || (p.raw && p.raw.startsWith('{')) ? 'JSON' : '']
      .filter(Boolean)
      .join(' / ')
      .toUpperCase(),
  );
}
function drawControl() {
  const p = current(),
    group = currentGroup(),
    auto = realityMode() && hasReality(group),
    card = auto ? autoProfile : p,
    busy = st === 'busy',
    on = st === 'on';
  $('dial').className = selecting ? 'busy' : st;
  $('power').disabled = !!window.installing || switching || (selecting ? selecting.cancel : busy || (!on && (pending || checking)));
  $('power').setAttribute('aria-label', selecting ? 'Отменить автоподбор' : on ? 'Отключить' : 'Подключить');
  $('status').textContent = switching ? 'Смена сервера…' : selecting ? selecting.text : busy
    ? 'Подключение'
    : on
      ? lastCheck === 'route'
        ? 'Проверьте туннель'
        : lastCheck === 'dns'
        ? 'DNS не отвечает'
        : lastCheck === 'error'
        ? 'Нет ответа'
        : lastCheck === 'partial'
          ? 'Частичный доступ'
          : lastCheck === 'proxy'
            ? 'Прокси изменён'
        : lastCheck === 'ok'
          ? !android && db.opts.mode === 'proxy'
            ? db.opts.system ? 'Системный прокси' : 'Локальный прокси'
            : 'Подключено'
          : 'Проверка связи'
      : 'Отключено';
  $('selected').innerHTML =
    (card ? flag(card) : '<span class="world">' + ico('globe') + '</span>') +
    '<span class="flex"><span class="ell srvname">' +
    (card ? label(card) : 'Сервер не выбран') +
    '</span><small class="ell">' +
    (auto ? sub(card) : p ? on && reserveNode ? 'Авто · резерв — ' + esc(reserveNode.name) : sub(p) : 'Добавьте подписку или ключ') +
    '</small></span>' +
    ico('chevron-right');
  $('pingLabel').textContent = pingJob ? 'Стоп' : checking ? 'Проверка' : on ? 'Связь' : 'Пинг';
  $('ping').disabled = !p || busy || (checking && !pingJob) || pending || !!selecting || !!window.installing;
  const realitySwitch = realityMode() || hasReality(group);
  const canSwitch = on && !!group && group.nodes.some(n => n !== p && (!realitySwitch || Core.isReality(n)));
  $('smart').lastElementChild.textContent = canSwitch ? 'Сменить' : 'Авто';
  $('smart').title = canSwitch ? 'Подобрать другой сервер' : 'Автоподбор в текущей группе';
  $('smart').setAttribute('aria-label', $('smart').title);
  $('smart').setAttribute('aria-pressed', String(!canSwitch && !!db.opts.smart));
  $('smart').disabled = !p || !!window.installing || switching || (st !== 'off' && !canSwitch) || !!selecting || pending || (!on && checking);
  $('mode').value = db.opts.mode;
  $('mode').disabled = st !== 'off' || !!selecting;
  $('power').classList.toggle('failed', on && ['error','partial','proxy','route','dns'].includes(lastCheck));
  tick();
}
function groupInfo(g) {
  if (!g.url) return '';
  let info = [
    'Обновлено ' +
      new Date(g.time).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
  ];
  if (db.opts.auto) info[0] += ' · Автообновление 12 ч';
  return '<span class="meta">' + esc(info[0]) + '</span>';
}
function drawList() {
  const q = $('query').value.trim().toLowerCase();
  $('pingAll').disabled = !nodes().length || pending || checking || !!selecting || st !== 'off';
  $('sort').style.color = db.opts.sort === 'default' ? '' : 'var(--blue)';
  $('count').textContent = nodes().length || '';
  $('sort').classList.toggle('spin', pending);
  const activeGroup = currentGroup();
  let html = '';
  for (const g of db.groups) {
    const available = hasReality(g);
    const autoSelected = realityMode() && g === activeGroup && available;
    const showAuto = available && !filterStar &&
      [autoProfile.name,sub(autoProfile),g.name].join(' ').toLowerCase().includes(q);
    let ps = g.nodes.filter(
      (p) =>
        (!filterStar || p.star) &&
        [p.name, p.host, p.type, p.net, g.name].join(' ').toLowerCase().includes(q),
    );
    if (!ps.length && !showAuto && (!g.deviceMessage || filterStar || (q && !g.name.toLowerCase().includes(q)))) continue;
    if (db.opts.sort === 'ping')
      ps.sort((a, b) => (pings[a.id] > 0 ? pings[a.id] : 1e6) - (pings[b.id] > 0 ? pings[b.id] : 1e6));
    if (db.opts.sort === 'name') ps.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    if (db.opts.sort === 'star') ps.sort((a, b) => Number(!!b.star) - Number(!!a.star));
    const fold = collapsed.has(g.id) && !q;
    html +=
      '<div class="group" data-g="' +
      g.id +
      '"><div class="row grouphead"><button class="flex" data-act="fold">' +
      ico(fold ? 'chevron-right' : 'chevron-down') +
      '<span class="flex"><span class="ell">' +
      esc(g.name) +
      '</span>' +
      groupInfo(g) +
      '</span></button>' +
      (g.url ? btn('refresh', 'refresh-cw', 'Обновить') : '') +
      (g.nodes.length ? btn('ping', 'gauge', 'Проверить пинг') : '') +
      btn('group', 'ellipsis', 'Действия с группой') +
      '</div>';
    if (g.info) html += quota(g.info);
    if (g.deviceMessage && !fold)
      html += '<div class="hwid-note" role="status">' + esc(g.deviceMessage) +
        '<button data-act="refresh"' + (pending ? ' disabled' : '') + '>' +
        (pending ? 'Обновляем…' : 'Обновить подписку') + '</button></div>';
    if (!fold && showAuto) {
      const delay = autoSelected && st === 'on' && ['ok','partial'].includes(lastCheck) && pings[db.chosen];
      html += '<div class="row server ' + (autoSelected ? 'selected' : '') + '">' +
        '<button class="flex pick" data-act="reality" aria-pressed="' + autoSelected + '">' +
        flag(autoProfile) + '<span class="flex"><span class="ell"><b>' + label(autoProfile) +
        '</b></span><small class="ell">' + sub(autoProfile) + '</small></span><span class="signal">' +
        (delay > 0 ? delay + ' мс' : autoSelected ? ico('check') : ico('zap')) +
        '</span></button><button class="more" data-act="reality-info" aria-label="Об автовыборе REALITY">' +
        ico('chevron-right') + '</button></div>';
    }
    if (!fold)
      for (const p of ps) {
        const t = failedTests.has(p.id) ? -2 : pings[p.id],
          sel = !autoSelected && p.id === db.chosen;
        html +=
          '<div class="row server ' +
          (sel ? 'selected' : '') +
          '" data-p="' +
          p.id +
          '"><button class="flex pick" data-act="select" aria-pressed="' +
          sel +
          '">' +
          flag(p) +
          '<span class="flex"><span class="ell"><b>' +
          (p.star ? '★ ' : '') +
          (available && Core.autoName(p.name) ? proto(p) + ' · вручную' : label(p)) +
          '</b></span><small class="ell">' +
          sub(p) +
          '</small></span><span class="signal ' +
          (t > 0 && t < 300 ? 'ok' : t < 0 ? 'bad' : '') +
          '">' +
          (t > 0 ? t + ' мс' : t === -2 ? 'Нет связи' : t === -1 ? 'Тайм-аут' : t === 0 ? '…' : sel ? ico('check') : '') +
          '</span></button><button class="more" data-act="node" aria-label="Действия с сервером">' +
          ico('chevron-right') +
          '</button></div>';
      }
    html += '</div>';
  }
  if (!html)
    html = nodes().length
      ? '<div class="empty">' +
        ico('search') +
        '<h3>Ничего не найдено</h3><button data-act="clear">Сбросить фильтры</button></div>'
      : '<div class="empty">' +
        ico('server') +
        '<h3>Здесь появятся серверы</h3><p>Добавьте ссылку на подписку или ключ от вашего провайдера.</p><button class="primary" data-act="add">' +
        ico('plus') +
        'Добавить сервер</button></div>';
  $('items').innerHTML = html;
}
function hide() {
  $('veil').hidden = true;
  $('content').innerHTML = '';
}
window.back = () => {
  if (!$('veil').hidden) {
    hide();
    return true;
  }
  return false;
};
function dialog(title, html) {
  $('title').textContent = title;
  $('content').innerHTML = html;
  $('veil').hidden = false;
  $('panel').scrollTop = 0;
}
function menu(title, actions, desc = '') {
  actions = actions.filter(Boolean);
  dialog(
    title,
    (desc ? '<p>' + esc(desc) + '</p>' : '') +
      '<div class="menu">' +
      actions
        .map(
          ([i, t]) =>
            '<button class="' +
            (i === 'trash-2' ? 'danger' : '') +
            '">' +
            ico(i) +
            '<span class="flex">' +
            esc(t) +
            '</span>' +
            ico('chevron-right') +
            '</button>',
        )
        .join('') +
      '</div>',
  );
  $('content')
    .querySelectorAll('button')
    .forEach((el, k) => (el.onclick = () => actions[k][2]()));
}
function field(key, title, value = '', placeholder = '', kind = 'text') {
  const attrs =
    ' id="' + key + '" autocomplete="off" spellcheck="false" placeholder="' + esc(placeholder) + '"';
  return (
    '<label class="field">' +
    esc(title) +
    (kind === 'area'
      ? '<textarea rows="4"' + attrs + '>' + esc(value) + '</textarea>'
      : '<input type="' + kind + '" ' + attrs + ' value="' + esc(value) + '">') +
    '</label>'
  );
}
function check(k, t, v) {
  return (
    '<label class="option"><span class="flex">' +
    t +
    '</span><input id="' +
    k +
    '" type="checkbox" ' +
    (v ? 'checked' : '') +
    '></label>'
  );
}
function form(t, html, f, action = 'Сохранить') {
  dialog(t, html + '<button id="submit" class="primary">' + action + '</button>');
  $('submit').onclick = async (e) => {
    let b = e.currentTarget;
    b.disabled = true;
    try {
      await f();
    } catch (e) {
      fail(e);
    } finally {
      b.disabled = false;
    }
  };
}
function confirmDel(t, f) {
  form(
    'Удалить?',
    '<p>' + esc(t) + '</p>',
    () => {
      f();
      hide();
      change();
    },
    'Удалить',
  );
}
function ensureIdle() {
  if (checking || window.installing) throw Error('Дождитесь окончания проверки или обновления');
  if (selecting || switching) throw Error('Дождитесь окончания автоподбора');
  if (pending) throw Error('Дождитесь обновления подписок');
  if (st !== 'off') throw Error('Сначала отключите соединение');
}
function addMenu() {
  menu('Добавить', [
    ['link', 'Добавить подписку', () => inputForm('url')],
    [
      'clipboard-paste',
      'Вставить из буфера обмена',
      async () => {
        try {
          let s = await call('paste');
          if (!s || !s.trim()) throw Error('Буфер обмена пуст');
          await importText(s);
        } catch (e) {
          fail(e);
        }
      },
    ],
    android && [
      'scan-line',
      'Сканировать QR-код',
      async () => {
        try {
          const s = await call('scan');
          if (!s) return;
          const v = normalize(s);
          if (v.startsWith('https://')) inputForm('url', v);
          else await importText(v);
        } catch (e) {
          fail(e);
        }
      },
    ],
    ['qr-code', 'QR-код из изображения', () => pickFile(true)],
    ['folder-open', 'Импорт из файла', () => pickFile(false)],
    ['pencil', 'Ручной ввод', () => inputForm('text')],
    ['file-text', 'Вставить JSON', () => inputForm('json')],
  ]);
}
function inputForm(k, s = '') {
  const url = k === 'url';
  form(
    url ? 'Добавить подписку' : k === 'json' ? 'Вставить JSON' : 'Ручной ввод',
    (url ? field('alias', 'Название (необязательно)', '', 'Моя подписка') : '') +
      field(
        'raw',
        url ? 'Ссылка HTTPS' : k === 'json' ? 'Конфигурация Xray' : 'Ссылка или несколько ключей',
        s,
        url ? 'https://…' : k === 'json' ? '{"outbounds": […]}' : 'vless://…',
        url ? 'text' : 'area',
      ) +
      '<p>' +
      (url
        ? 'При загрузке и обновлении Lumo отправит провайдеру HWID для этого домена, модель устройства и версию ОС. Провайдер может учесть устройство в лимите.'
        : k === 'json'
          ? 'Импортируется первый поддерживаемый прокси из каждой конфигурации. Правила и входящие порты задаёт Lumo.'
          : 'VLESS, VMess, Trojan, Shadowsocks, SOCKS5 и Hysteria 2. Каждый ключ с новой строки.') +
      '</p>',
    () => importText($('raw').value, $('alias') && $('alias').value.trim(), url),
    'Добавить',
  );
}
function pickFile(pic) {
  $('file').value = '';
  $('file').accept = pic ? 'image/*' : '.txt,.json,.conf,text/plain,application/json';
  $('file').click();
}
$('file').onchange = async () => {
  try {
    const f = $('file').files[0];
    if (!f) return;
    if (f.size > 15e6) throw Error('Файл больше 15 МБ');
    if (f.type.startsWith('image/')) {
      const bmp = await createImageBitmap(f),
        c = document.createElement('canvas'),
        s = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
      c.width = Math.floor(bmp.width * s);
      c.height = Math.floor(bmp.height * s);
      const ctx = c.getContext('2d');
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const code = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (!code) throw Error('QR-код не найден');
      const text = normalize(code.data);
      if (/^https:\/\//i.test(text)) inputForm('url', text);
      else await importText(text);
    } else await importText(await f.text());
  } catch (e) {
    fail(e);
  }
};
function normalize(s) {
  const x = s.trim();
  if (/^happ:\/\/add\//i.test(x)) {
    let v = x.slice(11);
    return v.includes('://') ? v : decodeURIComponent(v);
  }
  if (/^happ:\/\//i.test(x))
    throw Error('Нужна открытая ссылка подписки. Формат Happ Crypt не поддерживается.');
  return x;
}
async function importText(s, alias, onlyURL = false) {
  if (selecting) throw Error('Идёт автоподбор');
  s = normalize(s);
  if (/^https:\/\//i.test(s) && !s.includes('\n')) {
    const u = new URL(s);
    if (u.username || u.password || u.protocol !== 'https:') throw Error('Нужна обычная ссылка HTTPS');
    const g = db.groups.find((g) => g.url === s) || {
      url: s,
      id: id(),
      name: alias || u.hostname,
      nodes: [],
    };
    if (await refresh([g])) {
      hide();
      resetSearch();
    }
    return;
  }
  if (onlyURL || /^http:/i.test(s)) throw Error('Укажите ссылку подписки с https://');
  const { nodes: ps, skipped } = Core.list(s);
  let g = db.groups.find((x) => !x.url);
  if (!g) {
    g = { id: id(), name: 'Мои серверы', nodes: [] };
    db.groups.push(g);
  }
  const seen = new Set(g.nodes.map((p) => p.raw)),
    fresh = ps.filter((p) => !seen.has(p.raw));
  if (!fresh.length) throw Error('Эти серверы уже добавлены');
  g.nodes.push(...fresh.map((p) => ({ ...p, id: id() })));
  if (!current()) {
    db.chosen = g.nodes[0].id;
    if (Core.autoName(current().name) || db.opts.smart) selectReality(g);
  }
  collapsed.delete(g.id);
  hide();
  resetSearch();
  change();
  notify('Добавлено серверов — ' + fresh.length + (skipped ? ' · пропущено ' + skipped : ''));
}
function resetSearch() {
  $('query').value = '';
  filterStar = false;
  drawList();
}
async function refresh(groups) {
  if (pending || selecting || switching || checking || window.installing) return false;
  if (st !== 'off' && groups.some((g) => g.nodes.includes(current()))) {
    notify('Отключитесь для обновления активной подписки');
    return false;
  }
  pending = true;
  drawControl();
  drawList();
  let ok = 0,
    bad = 0;
  try {
    for (const g of groups) {
      try {
        const res = await call('fetch', { url: g.url });
        const { nodes: ps, skipped } = Core.subscription(res);
        const old = new Map(g.nodes.map((p) => [p.raw, p]));
        const fresh = ps.map((p) => {
          const prev = old.get(p.raw);
          return prev ? { ...p, id:prev.id, star:prev.star, name:prev.name } : { ...p, id:id() };
        });
        if (!db.groups.includes(g)) {
          if (res.title && g.name === new URL(g.url).hostname)
            try {
              g.name = (
                res.title.startsWith('base64:') ? Core.un64(res.title.slice(7)) : res.title
              ).slice(0, 80);
            } catch {}
          db.groups.push(g);
        }
        if (realityMode() && currentGroup() === g && hasReality(g) && !fresh.some(Core.isReality))
          throw Error('В обновлении нет серверов VLESS TCP REALITY. Сохранён предыдущий список. Для замены отключите «Авто».');
        g.nodes = fresh;
        delete g.deviceMessage;
        g.time = Date.now();
        g.info = res.info;
        collapsed.delete(g.id);
        if (!current()) {
          db.chosen = fresh[0].id;
          if (Core.autoName(fresh[0].name) || db.opts.smart) selectReality(g);
        } else if (db.opts.smart && currentGroup() === g) selectReality(g);
        ok++;
        bad += skipped;
        log('Подписка обновлена, серверов — ' + fresh.length);
      } catch (e) {
        if (e.device && db.groups.includes(g)) {
          g.deviceMessage = e.message;
          collapsed.delete(g.id);
          persist();
        }
        fail(e);
      }
    }
    if (ok) {
      change();
      notify(
        'Обновлено подписок — ' +
          ok +
          ' из ' +
          groups.length +
          (bad ? ' · пропущено ключей ' + bad : ''),
      );
    }
    return !!ok;
  } finally {
    pending = false;
    drawControl();
    drawList();
  }
}
function groupMenu(g) {
  menu(g.name, [
    ['pencil', 'Переименовать', () => rename(g)],
    g.url && [
      'refresh-cw',
      'Обновить',
      () => {
        hide();
        refresh([g]);
      },
    ],
    g.url && ['copy', 'Копировать ссылку', () => copy(g.url)],
    g.url && ['qr-code', 'QR-код подписки', () => showQR(g.url)],
    [
      'gauge',
      'Тест пинга',
      () => {
        hide();
        ping(g.nodes);
      },
    ],
    [
      'trash-2',
      'Удалить группу',
      () =>
        confirmDel('Удалить «' + g.name + '» и все серверы в группе?', () => {
          ensureIdle();
          db.groups = db.groups.filter((x) => x !== g);
          repair();
        }),
    ],
  ]);
}
function repair() {
  if (!current()) {
    db.chosen = (nodes()[0] || {}).id || '';
    db.opts.smart = false;
  }
  if (realityMode() && !selectReality(currentGroup())) db.opts.smart = false;
}
function rename(p) {
  form('Переименовать', field('newname', 'Название', p.name), () => {
    const t = $('newname').value.trim();
    if (!t) throw Error('Укажите название');
    p.name = t.slice(0, 150);
    hide();
    change();
  });
}
async function copy(value) {
  try {
    await call('copy', { value });
    hide();
    notify('Скопировано в буфер обмена');
  } catch (e) {
    fail(e);
  }
}
function showQR(s) {
  try {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const code = qrcode(0, 'M');
    code.addData(s);
    code.make();
    dialog(
      'QR-код',
      '<canvas id="qr"></canvas><p>Код содержит данные доступа. Показывайте его только на доверенных устройствах.</p>',
    );
    const c = $('qr'),
      n = code.getModuleCount();
    c.width = c.height = (n + 8) * 6;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'black';
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) if (code.isDark(i, j)) ctx.fillRect((j + 4) * 6, (i + 4) * 6, 6, 6);
  } catch {
    notify('Не удалось создать QR-код. Скопируйте ссылку.');
  }
}
function nodeMenu(g, p) {
  menu(
    p.name,
    [
      [
        'star',
        p.star ? 'Убрать из избранного' : 'В избранное',
        () => {
          p.star = !p.star;
          hide();
          change();
        },
      ],
      ['pencil', 'Переименовать', () => rename(p)],
      !g.url && [
        'sliders-horizontal',
        'Изменить ключ',
        () =>
          form('Изменить ключ', field('raw', 'Ключ или JSON', p.raw, '', 'area'), () => {
            ensureIdle();
            const a = Core.list($('raw').value);
            if (a.nodes.length !== 1) throw Error('Нужен один сервер');
            g.nodes[g.nodes.indexOf(p)] = { ...a.nodes[0], id: p.id, star: p.star };
            delete pings[p.id];
            failedTests.delete(p.id);
            repair();
            hide();
            change();
          }),
      ],
      [
        'gauge',
        'Тест пинга',
        () => {
          hide();
          ping([p]);
        },
      ],
      ['copy', 'Копировать ключ', () => copy(p.raw)],
      ['file-text', 'Копировать JSON', () => copy(JSON.stringify(Core.config(p, {...db.opts,smart:false}), null, 2))],
      ['qr-code', 'Показать QR-код', () => showQR(p.raw)],
      [
        'trash-2',
        'Удалить сервер',
        () =>
          confirmDel('Удалить «' + p.name + '»?', () => {
            ensureIdle();
            const selected = current() === p;
            g.nodes = g.nodes.filter((x) => x !== p);
            if (selected && g.nodes.length) db.chosen = g.nodes[0].id;
            if (!g.nodes.length) db.groups = db.groups.filter((x) => x !== g);
            repair();
          }),
      ],
    ],
    p.host + ':' + p.port + ' · ' + proto(p) + ' · ' + p.net,
  );
}

function autoUpdate() {
  if (!db.opts.auto || pending || selecting || checking || switching || window.installing || st !== 'off' || document.hidden) return;
  const gs = db.groups.filter(
    (g) => g.url && Date.now() - g.time >= 43200000 && (!g.tried || Date.now() - g.tried > 3600000),
  );
  if (gs.length) {
    gs.forEach((g) => (g.tried = Date.now()));
    refresh(gs);
  }
}
setInterval(autoUpdate, 60000);
document.addEventListener('visibilitychange', autoUpdate);
function settings() {
  menu('Настройки', [
    [
      'route',
      'Маршрутизация и DNS',
      () =>
        form(
          'Маршрутизация',
          field('domains', 'Домены напрямую', db.opts.bypass, 'example.org, example.net', 'area') +
            '<div class="menu" style="margin-top:12px">' +
            check('lan', 'Локальная сеть напрямую', db.opts.lan) +
            check('doh', 'DNS через HTTPS для 1.1.1.1 в VPN и TUN', db.opts.doh) +
            (android ? '' : check('dnsV4Only', 'Только IPv4 в ответах DNS через HTTPS', db.opts.dnsV4Only)) +
            '</div>' +
            field('dns', android ? 'DNS для VPN (IPv4)' : 'DNS для TUN (IPv4 или IPv6)', db.opts.dns) +
            (android ? '' : '<p>По умолчанию доступны IPv4 и IPv6. Если сервер не поддерживает IPv6, включите «Только IPv4» с DNS 1.1.1.1 и DNS через HTTPS. Сайты без IPv4 в этом режиме могут не открыться.</p>') +
            '<p>По умолчанию трафик идёт через выбранный сервер. Исключения по доменам работают для распознанных адресов HTTP, TLS и QUIC.</p>',
          () => {
            ensureIdle();
            const dns = Core.dnsAddress($('dns').value, !android),
              bypass = $('domains').value.trim();
            const dnsV4Only = !android && $('dnsV4Only').checked;
            if (dnsV4Only && (dns !== '1.1.1.1' || !$('doh').checked))
              throw Error('Для «Только IPv4» выберите 1.1.1.1 и DNS через HTTPS');
            if (
              bypass &&
              !bypass
                .split(/[,\s]+/)
                .filter(Boolean)
                .every((s) => /^[a-z0-9.-]+$/i.test(s))
            )
              throw Error('Введите домены без https:// и путей');
            Object.assign(db.opts, { dns, dnsV4Only, bypass, lan: $('lan').checked, doh: $('doh').checked });
            hide();
            change();
          },
        ),
    ],
    android && [
      'monitor',
      'Исключения приложений',
      () =>
        form(
          'Исключения приложений',
          field(
            'apps',
            'Пакеты Android, которые идут напрямую',
            db.opts.excluded,
            'com.example.app',
            'area',
          ) +
            '<p>По одному имени пакета на строку. Изменения вступят в силу при следующем подключении. Lumo всегда исключён для работы ядра.</p>',
          () => {
            ensureIdle();
            const a = $('apps')
              .value.trim()
              .split(/[\s,]+/)
              .filter(Boolean);
            if (a.length > 150 || a.some((x) => !/^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(x)))
              throw Error('Проверьте имена пакетов');
            db.opts.excluded = [...new Set(a)].join('\n');
            hide();
            change();
          },
        ),
    ],
    [
      'sliders-horizontal',
      'Параметры подключения',
      () =>
        form(
          'Подключение',
          field('port', 'Локальный порт HTTP и SOCKS5', db.opts.port, '10818', 'number') +
            '<div class="menu" style="margin-top:13px">' +
            (!android
              ? check('system', 'Использовать системный прокси в режиме Proxy', db.opts.system)
              : '') +
            check('auto', 'Автообновление подписок каждые 12 ч', db.opts.auto) +
            check('monitor', 'Проверять связь каждые 45 с при открытом приложении', db.opts.monitor) +
            check('reserve', 'Резервный сервер в режиме «Авто»', db.opts.reserve) +
            '</div>' +
            '<p>При сбое основного сервера новые соединения могут пойти через резерв из этой же группы. Внешний IP может измениться. В этом режиме ядро проверяет основной сервер каждые 20 секунд.</p>' +
            '<p>Локальный прокси доступен по адресу 127.0.0.1. ' +
            (android
              ? 'Для подключения используется VPN Android.'
              : 'Режим TUN требует запуска Lumo от имени администратора.') +
            '</p>',
          () => {
            ensureIdle();
            const port = Number($('port').value);
            if (!Number.isInteger(port) || port < 1024 || port > 65535)
              throw Error('Задайте порт от 1024 до 65535');
            Object.assign(db.opts, {
              port,
              system: !android && $('system').checked,
              auto: $('auto').checked,
              monitor: $('monitor').checked,
              reserve: $('reserve').checked,
            });
            hide();
            change();
          },
        ),
    ],
    ['sun', 'Оформление · ' + styles[db.opts.theme].name, appearance],
    ['logs', 'Журнал событий', () => eventsDialog()],
    ['info', 'О приложении', () => aboutDialog()],
  ]);
}
function probeServer(node, smart = false, secondary = false) {
  return call('probe', {value:JSON.stringify(Core.config(node,{port:db.opts.port,smart})),port:db.opts.port,secondary});
}
async function ping(ps) {
  if (selecting || st !== 'off' || checking || pending || !ps.length || window.installing) return false;
  const job = pingJob = {cancel:false};
  const stopped = new Promise(resolve => {job.stop = resolve;});
  checking = true;
  drawControl();
  let index = 0,
    ok = 0,
    best = Infinity;
  const worker = async () => {
    while (!job.cancel && index < ps.length) {
      const p = ps[index++];
      failedTests.delete(p.id);
      pings[p.id] = 0;
      try {
        let t = await Promise.race([probeServer(p),stopped]).catch(()=>-1);
        if (!job.cancel && !(t > 0))
          t = await Promise.race([probeServer(p,false,true),stopped]);
        if (job.cancel) { delete pings[p.id]; return; }
        pings[p.id] = t;
        if (t <= 0) failedTests.add(p.id);
        if (t > 0) {
          ok++;
          best = Math.min(t, best);
        }
      } catch {
        pings[p.id] = -1;
      }
    }
  };
  let timer = setInterval(drawList, 400);
  try {
    await Promise.all(Array.from({ length: Math.min(ps.length, 3) }, worker));
    if (job.cancel) { notify('Проверка остановлена'); return false; }
    const msg = ok
      ? 'Ответили ' + ok + ' из ' + ps.length + ' · минимум ' + best + ' мс'
      : 'Нет ответа через HTTPS. Проверьте сеть и подписку.';
    log(msg);
    notify(msg);
    return true;
  } finally {
    clearInterval(timer);
    pingJob = null;
    checking = false;
    drawList();
    drawControl();
  }
}
let checkSerial = 0, lastTestAt = 0;
function monitorConnection() {
  if (db.opts.monitor && st === 'on' && !document.hidden && !checking && !selecting &&
      Date.now() - lastTestAt >= 44000) runCheck(true);
}
setInterval(monitorConnection, 15000);
document.addEventListener('visibilitychange', monitorConnection);
async function runCheck(auto) {
  const serial = ++checkSerial, previous = lastCheck;
  lastTestAt = Date.now();
  const start = since;
  checking = true;
  drawControl();
  try {
    const port = db.opts.port;
    const proxy = !android && db.opts.mode === 'proxy' && db.opts.system;
    const [a, b, owned] = await Promise.all([
      call('test', {port}).catch(() => -1),
      call('test', {port, value: 'secondary'}).catch(() => -1),
      android ? call('tunStatus').catch(()=>false) :
        proxy ? call('proxyStatus', {port}).catch(() => false) : true,
    ]);
    if (serial !== checkSerial || st !== 'on' || since !== start) return;
    const times = [a,b].filter(t => t > 0);
    const brokenRoute = (android && !owned) || (!times.length && [a,b].includes(-2));
    const dnsError = !times.length && [a,b].includes(-3);
    lastCheck = brokenRoute ? 'route' : dnsError ? 'dns' : !owned ? 'proxy' :
      times.length === 2 ? 'ok' : times.length ? 'partial' : 'error';
    if (times.length && owned) failedTests.delete(db.chosen);
    else if (!reserveNode && lastCheck === 'error') failedTests.add(db.chosen);
    drawList();
    const txt = brokenRoute ? (android ? 'Интерфейс VPN недоступен. Переподключитесь.' :
        'Трафик не идёт через адаптер Lumo. Проверьте маршруты и другие VPN.')
      : dnsError ? 'Не удалось получить адреса сайтов. Проверьте DNS, настройки VPN и сеть.'
      : !owned ? 'Системный прокси изменён. Проверьте другой VPN и переподключитесь.'
      : times.length === 0 ? 'Оба теста без ответа. Проверьте сеть или выберите другой сервер.'
      : (times.length === 1 ? 'Ответил один из двух адресов' : 'Оба адреса доступны') +
        ' · ' + times.join(' / ') + ' мс';
    if (!auto || previous !== lastCheck) log(txt);
    if (!auto || (lastCheck !== 'ok' && previous !== lastCheck)) notify(txt);
  } finally {
    if (serial === checkSerial) {
      checking = false;
      drawControl();
    }
  }
}
async function chooseBest(p, skipId) {
  const group = db.groups.find(g => g.nodes.includes(p));
  const job = { text: 'Автоподбор…', cancel: false };
  selecting = job;
  redraw();
  try {
    const found = await selectServer(group.nodes.filter(node => node.id !== skipId), {
      eligible: realityMode() ? Core.isReality : null,
      preferred: p.id,
      reserve: db.opts.reserve,
      cleanup: () => call('cancelProbes'),
      retrySecondary: true,
      cancelled: () => job.cancel || st !== 'off',
      ping: node => call('ping', { host: node.host, port: node.port }),
      result: (node, t) => { pings[node.id] = t; failedTests.delete(node.id); },
      failed: node => { failedTests.add(node.id); delete pings[node.id]; },
      progress: text => { job.text = text; drawControl(); },
      probe: (node,secondary) => {
        drawList();
        return probeServer(node, db.opts.smart, secondary);
      },
    });
    if (job.cancel || !found || st !== 'off') return;
    failedTests.delete(found.candidate.id);
    reserveNode = found.reserve || null;
    if (reserveNode) failedTests.delete(reserveNode.id);
    db.chosen = found.candidate.id;
    resetSearch();
    persist();
    log((realityMode() ? 'Авто · VLESS REALITY · ' : 'Автоподбор · ') + found.ms + ' мс');
    if (db.opts.reserve) log(reserveNode ? 'Подготовлен резервный сервер' : 'Доступен один проверенный сервер');
    return found;
  } finally {
    selecting = null;
    redraw();
  }
}
async function toggle(skipId) {
  if (window.installing) return;
  if (switching) return;
  if (selecting) {
    selecting.cancel = true;
    selecting.text = 'Отмена…';
    drawControl();
    return;
  }
  if (st === 'busy' || (st !== 'on' && (pending || checking))) return;
  if (st === 'on') {
    try {
      await call('stop');
    } catch (e) {
      fail(e);
    }
    return;
  }
  let p = current();
  if (!p) {
    if (db.groups.some(g => g.deviceMessage)) notify('Сначала обновите подписку');
    else addMenu();
    return;
  }
  try {
    let secondaryProbe = false;
    if (db.opts.smart) {
      if (!realityMode() && hasReality(currentGroup())) {
        selectReality(currentGroup());
        p = current();
      }
      const found = await chooseBest(p, skipId);
      if (!found) return;
      p = found.candidate;
      secondaryProbe = found.secondary;
    }
    const conf = Core.config(p, { ...db.opts, android, secondaryProbe, backupProfile: db.opts.smart ? reserveNode : null });
    st = 'busy';
    drawControl();
    await saving;
    await call('start', {
      value: JSON.stringify(conf),
      mode: android ? 'tun' : db.opts.mode,
      port: db.opts.port,
      system: db.opts.system,
      reserveId: reserveNode ? reserveNode.id : '',
      dns: db.opts.dns,
      excluded: db.opts.excluded,
    });
  } catch (e) {
    st = 'off';
    reserveNode = null;
    drawControl();
    fail(e);
  }
}
$('items').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const groupEl=b.closest('[data-g]'), nodeEl=b.closest('[data-p]');
  const g = groupEl && db.groups.find((g) => g.id === groupEl.dataset.g);
  const p = g && nodeEl && g.nodes.find((p) => p.id === nodeEl.dataset.p);
  switch (b.dataset.act) {
    case 'clear':
      resetSearch();
      break;
    case 'add':
      addMenu();
      break;
    case 'fold':
      collapsed.has(g.id) ? collapsed.delete(g.id) : collapsed.add(g.id);
      drawList();
      break;
    case 'reality':
      activateReality(g);
      break;
    case 'reality-info':
      autoDetails(g);
      break;
    case 'select':
      if (selecting || switching || pending || checking || window.installing) return notify('Дождитесь окончания операции');
      if (st !== 'off') {
        notify('Отключитесь для смены сервера');
        return;
      }
      const choose = (smart) => {
        hide();
        if (st !== 'off' || selecting || switching || !nodes().includes(p)) return;
        db.chosen = p.id;
        db.opts.smart = smart;
        change();
        if(smart) notify('Нажмите кнопку подключения для проверки серверов группы');
      };
      if (!hasReality(g) && g.nodes.length > 1 && Core.autoName(p.name)) {
        menu('Автовыбор', [
          ['zap','Подобрать рабочий сервер группы',()=>choose(true)],
          ['server','Только этот профиль · '+proto(p),()=>choose(false)]
        ],'Провайдер прислал профиль '+proto(p)+'. В режиме «Авто» Lumo проверит доступ через серверы этой группы и может выбрать другой протокол.');
      } else choose(false);
      break;
    case 'node':
      nodeMenu(g, p);
      break;
    case 'group':
      groupMenu(g);
      break;
    case 'refresh':
      refresh([g]);
      break;
    case 'ping':
      ping(g.nodes);
      break;
  }
};
$('power').onclick = () => toggle();
$('smart').onclick = () => {
  if (st === 'on') {
    const skipId = db.chosen, session = since;
    form('Сменить сервер?', '<p>Текущее соединение прервётся. До подключения другого сервера трафик может идти напрямую. Lumo проверит другие серверы этой группы и включит режим «Авто».</p>', async () => {
      if (st !== 'on' || session !== since || switching) return hide();
      hide();
      switching = true;
      drawControl();
      try {
        await call('stop');
        for (let n = 0; n < 80 && st !== 'off'; n++)
          await new Promise(resolve => setTimeout(resolve, 100));
        if (st !== 'off') throw Error('Не удалось завершить текущее подключение');
      } finally {
        switching = false;
        drawControl();
      }
      if (!selectReality(currentGroup()) && !realityMode()) db.opts.smart = true;
      change();
      await toggle(skipId);
    }, 'Отключиться и подобрать другой');
    return;
  }
  if (!db.opts.smart && hasReality(currentGroup())) return activateReality(currentGroup());
  db.opts.smart = !db.opts.smart;
  change();
  notify(db.opts.smart
    ? db.opts.reserve ? 'Авто с резервом в текущей группе. При сбое внешний IP может измениться.' : 'Автоподбор в текущей группе включён. Нажмите кнопку подключения.'
    : 'Включён ручной выбор сервера');
};
$('query').oninput = drawList;
$('add').onclick = addMenu;
$('prefs').onclick = settings;
$('ping').onclick = () => {
  if(pingJob){
    pingJob.cancel=true;
    pingJob.stop(-1);
    call('cancelProbes').catch(()=>{});
    return;
  }
  return st === 'on' ? runCheck(false) : ping(nodes());
};
$('close').onclick = hide;
$('veil').onclick = (e) => {
  if (e.target === $('veil')) hide();
};

function sorting() {
  menu(
    'Сортировка',
    [
      ['default', 'Как в подписке'],
      ['ping', 'По пингу'],
      ['name', 'По названию'],
      ['star', 'Избранное в начале'],
    ].map(([k, t]) => [
      db.opts.sort === k ? 'check' : 'list',
      t,
      () => {
        db.opts.sort = k;
        hide();
        change();
      },
    ]),
  );
}
$('mode').onchange = () => {
  db.opts.mode = $('mode').value;
  change();
  if (db.opts.mode === 'tun') notify('Для TUN запустите Lumo от имени администратора');
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hide();
  if (e.ctrlKey && e.key === 'v' && $('veil').hidden && document.activeElement !== $('query')) {
    e.preventDefault();
    call('paste')
      .then((s) => importText(s))
      .catch(fail);
  }
});
$('selected').onclick = () => {
  const p = current();
  if (!p) return addMenu();
  if (realityMode() && hasReality(currentGroup())) return autoDetails(currentGroup());
  nodeMenu(
    db.groups.find((g) => g.nodes.includes(p)),
    p,
  );
};
async function init() {
  redraw();
  try {
    const data = await call('load');
    if (data) {
      db = JSON.parse(data);
      db.opts = { ...defaultOpts, ...db.opts };
      for (const g of db.groups) {
        for (const p of g.nodes) {
          if (!['ss','hysteria'].includes(p.type) || !p.raw) continue;
          try {
            const parsed=Core.parse(p.raw.startsWith('{') ? JSON.parse(p.raw) : p.raw);
            Object.assign(p,parsed,{name:p.name});
          } catch { /* Keep older saved entries accessible for manual correction. */ }
        }
        if (!g.url) continue;
        const valid = g.nodes.filter((p) => !Core.deviceNotice(p.name));
        if (!valid.length && g.nodes.length)
          g.deviceMessage = 'В Lumo появилась проверка устройства. Обновите подписку, чтобы передать провайдеру HWID и запросить серверы.';
        g.nodes = valid;
      }
      repair();
      redraw();
    }
    const state = await call('status');
    receive(state);
    if (state.state === 'off' && !db.autoMigration15) {
      const g = currentGroup();
      if (g && (db.opts.smart || Core.autoName(current().name))) selectReality(g);
      db.autoMigration15 = true;
      if (data) change();
    }
    log('Lumo запущен');
    autoUpdate();
  } catch (e) {
    fail(e);
  }
}
const styles = {
  dark: {
    name: 'Импульс',
    desc: 'Чёрный и зелёный · волны',
    bg: '#08140d',
    accent: '#76f694',
    icon: 'activity',
  },
  blue: {
    name: 'Глубина',
    desc: 'Тёмно-синий · световые точки',
    bg: '#071725',
    accent: '#58caff',
    icon: 'radio',
  },
  violet: {
    name: 'Орбита',
    desc: 'Фиолетовый · кольца и звёзды',
    bg: '#181026',
    accent: '#c19aff',
    icon: 'circle',
  },
  amber: {
    name: 'Закат',
    desc: 'Графит и янтарь · горизонт',
    bg: '#241609',
    accent: '#ffb45c',
    icon: 'sun',
  },
  light: {
    name: 'Свет',
    desc: 'Светлый · мягкие переливы',
    bg: '#f0f8f3',
    accent: '#13834c',
    icon: 'zap',
  },
};
function appearance() {
  const choices = Object.entries(styles)
    .map(
      ([k, a]) =>
        '<button class="styleChoice" data-style="' +
        k +
        '" aria-pressed="' +
        (k === db.opts.theme) +
        '"><span class="sample" style="background:' +
        a.bg +
        ';color:' +
        a.accent +
        '">' +
        ico(a.icon) +
        '</span><span class="flex">' +
        a.name +
        '<small>' +
        a.desc +
        '</small></span>' +
        ico(k === db.opts.theme ? 'circle-check' : 'circle') +
        '</button>',
    )
    .join('');
  dialog(
    'Оформление',
    '<div class="menu">' +
      choices +
      '</div><div class="menu" style="margin-top:14px">' +
      check('motion', 'Анимация фона и таймера', db.opts.motion) +
      '</div><button id="ready" class="primary">Готово</button>',
  );
  document.querySelectorAll('.styleChoice').forEach(
    (button) =>
      (button.onclick = () => {
        db.opts.theme = button.dataset.style;
        change();
        appearance();
      }),
  );
  $('motion').onchange = () => {
    db.opts.motion = $('motion').checked;
    change();
  };
  $('ready').onclick = hide;
}
init();

function eventsDialog() {
  dialog(
    'Журнал событий',
    logs.map(([t, m]) => '<div class="log">' + esc(t) + '　<b>' + esc(m) + '</b></div>').join('') ||
      '<p>Событий пока нет.</p>',
  );
}
function aboutDialog() {
  dialog(
    'Lumo 1.5.3',
    '<p>Клиент Xray 26.12.22 для ' +
      (android ? 'Android' : 'Windows x64') +
      '. Для подписок Lumo передаёт провайдеру модель, ОС и отдельный HWID для его домена. Исходный системный идентификатор остаётся на устройстве' +
      '. Серверы и подписки добавляет пользователь.</p><p>Пинг проверяет HTTPS через каждый профиль, включая Hysteria 2. Для проверки обновлений Lumo обращается к GitHub. Lumo проверяет доступ к www.gstatic.com и cp.cloudflare.com по HTTPS. В режиме TUN на Windows запросы идут через адаптер Lumo, в остальных режимах через локальный прокси. На Android дополнительно проверяется состояние VPN и ядра. Проверка повторяется каждые 45 секунд, пока окно открыто. Её можно отключить в параметрах подключения. Тест не проверяет трафик других приложений.</p><p>Профили хранятся на устройстве. Не передавайте ключи или QR-коды посторонним.</p><p>Компоненты Xray-core, AndroidLibXrayLite, WebView2, Lucide, flag-icons, ZXing, jsQR, QR Code Generator. Тексты лицензий входят в комплект.</p>',
  );
}

function quota(s) {
  const x = Object.create(null);
  for (const item of s.split(';')) {
    const [key,value] = item.trim().split('=');
    x[key] = value;
  }
  const used = (Number(x.upload) || 0) + (Number(x.download) || 0),
    total = Number(x.total);
  const bar =
    total > 0
      ? '<span class="meter"><i style="--used:' +
        Math.min(100, (100 * used) / total) +
        '"></i><span>' +
        Number((used / 1073741824).toFixed(2)) +
        ' ГБ / ' +
        Number((total / 1073741824).toFixed(1)) +
        ' ГБ</span></span>'
      : '';
  return (
    '<div class="quota row">' +
    ico('info') +
    bar +
    (Number(x.expire) > 0
      ? '<span>Истекает ' + new Date(+x.expire * 1000).toLocaleDateString('ru-RU') + '</span>'
      : '') +
    '</div>'
  );
}

$('home').onclick = () => {
  resetSearch();
  hide();
  $('items').scrollTop = 0;
  document.querySelector('main').scrollTop = 0;
  document.body.classList.remove('expanded');
};
$('events').onclick = eventsDialog;

$('pingAll').onclick = () => ping(nodes());
$('sort').onclick = () =>
  menu('Серверы', [
    ['arrow-down-up', 'Сортировка', sorting],
    [
      'zap',
      'Выбрать по пингу',
      async () => {
        hide();
        try {
          ensureIdle();
          if (checking || pending) return;
          const strict = realityMode();
          const ps = strict ? currentGroup().nodes.filter(Core.isReality) : nodes();
          if (!ps.length) throw Error('Нет серверов для проверки');
          if (!await ping(ps)) return;
          const best = ps
            .filter((p) => pings[p.id] > 0 && nodes().includes(p))
            .sort((x, y) => pings[x.id] - pings[y.id])[0];
          if (best && st === 'off') {
            db.chosen = best.id;
            db.opts.smart = strict ? 'reality' : false;
            resetSearch();
            change();
            notify('Выбран сервер с пингом ' + pings[best.id] + ' мс');
          }
        } catch (e) {
          fail(e);
        }
      },
    ],
    [
      'star',
      filterStar ? 'Показать все серверы' : 'Только избранные',
      () => {
        filterStar = !filterStar;
        hide();
        drawList();
      },
    ],
    db.groups.some((g) => g.url) && [
      'refresh-cw',
      'Обновить подписки',
      () => {
        hide();
        refresh(db.groups.filter((g) => g.url));
      },
    ],
    ['plus', 'Добавить', addMenu],
  ]);
