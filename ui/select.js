'use strict';
// Measure unique TCP endpoints in parallel, then verify the actual proxy one at a time.
async function selectServer(pool, io) {
  const tcp = new Map(), udp = [];
  for (const p of pool) {
    if (p.type === 'hysteria' || p.net === 'kcp') {
      udp.push(p);
      continue;
    }
    const key = p.host + ':' + p.port;
    if (!tcp.has(key)) tcp.set(key, []);
    tcp.get(key).push(p);
  }
  const endpoints = [...tcp.values()], ready = [];
  let next = 0, done = 0;
  const deadline = Date.now() + 4800;
  const worker = async () => {
    while (!io.cancelled() && next < endpoints.length && Date.now() < deadline) {
      const peers = endpoints[next++];
      let delay;
      try { delay = await io.ping(peers[0]); } catch { delay = -1; }
      if (io.cancelled()) return;
      for (const p of peers) io.result(p, delay);
      if (delay > 0) ready.push({ peers, delay });
      io.progress('Пинг · ' + ++done + ' из ' + endpoints.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, endpoints.length) }, worker));
  if (io.cancelled()) return;
  ready.sort((a,b) => a.delay - b.delay);
  const ranked = ready.map(x => x.peers[0]);
  // UDP profiles cannot be ranked via TCP. Reserve a place for a real connection test.
  ranked.splice(2, 0, ...udp.slice(0, 1));
  ranked.push(...ready.flatMap(x => x.peers.slice(1)), ...udp.slice(1));
  const attempts = ranked.slice(0, 5);
  if (!attempts.length) throw Error('Нет ответа от серверов группы. Проверьте сеть и обновите подписку.');
  let best;
  for (let i = 0; i < attempts.length; i++) {
    if (io.cancelled()) return;
    const candidate = attempts[i];
    io.progress('Проверка · ' + (i + 1) + ' из ' + attempts.length);
    let ms;
    try { ms = await io.probe(candidate); }
    catch (e) {
      if (/порт занят|порт от|порт должен/i.test(e.message)) throw e;
      ms = -1;
    }
    if (io.cancelled()) return;
    if (ms > 0) {
      if (!best || ms < best.ms) best = { candidate, ms };
      if (ms < 1200 || i >= 2) return best;
    } else io.failed(candidate);
    if (best && i >= 2) break;
  }
  if (best) return best;
  throw Error('Не удалось проверить соединение через серверы группы. Попробуйте выбрать сервер вручную.');
}
if (typeof module !== 'undefined') module.exports = selectServer;
