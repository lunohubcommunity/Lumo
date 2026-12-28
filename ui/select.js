'use strict';
// TCP is only a shortlist. Confirm that the server actually carries HTTPS.
async function selectServer(pool, io) {
  if (io.eligible) {
    pool = pool.filter(io.eligible);
    if (!pool.length) throw Error('Нет подходящих серверов VLESS / TCP / REALITY. Обновите подписку или выберите сервер вручную.');
  }
  const tcp = new Map(),
    udp = [];
  for (const p of pool) {
    if (p.type === 'hysteria' || p.net === 'kcp') {
      udp.push(p);
      continue;
    }
    const key = p.host + ':' + p.port;
    if (!tcp.has(key)) tcp.set(key, []);
    tcp.get(key).push(p);
  }
  const endpoints = [...tcp.values()],
    ready = [];
  let next = 0,
    done = 0;
  const deadline = Date.now() + 3600;
  let closed = false;
  const stopped = () => closed || io.cancelled();
  const worker = async () => {
    while (!stopped() && next < endpoints.length && Date.now() < deadline) {
      const peers = endpoints[next++];
      let delay;
      try {
        delay = await io.ping(peers[0]);
      } catch {
        delay = -1;
      }
      if (stopped()) return;
      if (delay > 0) ready.push({ peers, delay });
      io.progress('Пинг · ' + ++done + ' из ' + endpoints.length);
    }
  };
  const all = Promise.all(Array.from({ length: Math.min(8, endpoints.length) }, worker));
  {
    let ended = false;
    all.then(() => {
      ended = true;
    });
    const until = Date.now() + 750;
    while (
      !ended &&
      !io.cancelled() &&
      Date.now() < deadline &&
      (Date.now() < until || (ready.length < 2 && !udp.length))
    ) {
      await new Promise((r) => setTimeout(r, 60));
    }
    closed = true;
  }
  if (io.cancelled()) return;
  ready.sort((a, b) => a.delay - b.delay);
  const ranked = ready.map((x) => x.peers[0]);
  // UDP profiles cannot be ranked via TCP. Reserve a place for a real connection test.
  ranked.splice(2, 0, ...udp.slice(0, 1));
  ranked.splice(4, 0, ...udp.slice(1, 2));
  ranked.push(...ready.flatMap((x) => x.peers.slice(1)), ...udp.slice(2));
  const preferred = pool.find((p) => p.id === io.preferred);
  if (preferred && ranked.includes(preferred)) {
    ranked.splice(ranked.indexOf(preferred), 1);
    ranked.unshift(preferred);
  }
  const attempts = ranked.slice(0, 6);
  if (!attempts.length)
    throw Error('Нет ответа от серверов группы. Проверьте сеть и обновите подписку.');
  return verifyCandidates(attempts, io);
}
async function verifyCandidates(attempts, io) {
  const good = [];
  let index = 0,
    finished = 0,
    active = true;
  const started = Date.now();
  let deadline = started + 14500;
  const worker = async () => {
    while (
      active &&
      !io.cancelled() &&
      index < attempts.length &&
      good.length < (io.reserve ? 2 : 1)
    ) {
      const candidate = attempts[index++];
      io.progress('Проверка · ' + index + ' из ' + attempts.length);
      let ms;
      try {
        ms = await io.probe(candidate);
      } catch {
        ms = -1;
      }
      if (!active || io.cancelled()) return;
      finished++;
      if (ms > 0) {
        io.result(candidate, ms);
        good.push({ candidate, ms });
        deadline = Math.min(deadline, Date.now() + (io.reserve ? 1700 : 450));
      } else io.failed(candidate);
    }
  };
  // A slow result may arrive after the deadline. Workers check active before publishing it.
  const workers = Promise.allSettled(Array.from({ length: Math.min(3, attempts.length) }, worker));
  try {
    while (!io.cancelled() && finished < attempts.length && Date.now() < deadline) {
      if (good.length >= (io.reserve ? 2 : 1) && Date.now() - started >= 250) break;
      await new Promise((r) => setTimeout(r, 60));
    }
  } finally {
    active = false;
    await io.cleanup();
    if (finished === attempts.length) await workers;
  }
  if (io.cancelled()) return;
  if (!good.length)
    throw Error(
      'Ни один из проверенных серверов не ответил через HTTPS. Проверьте сеть или выберите сервер вручную.',
    );
  good.sort((a, b) => a.ms - b.ms);
  const primary = good[0];
  const other = good.find((x) => x.candidate.host !== primary.candidate.host) || good[1];
  return { ...primary, reserve: io.reserve ? other?.candidate : undefined };
}
if (typeof module !== 'undefined') module.exports = selectServer;
