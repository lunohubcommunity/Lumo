'use strict';
// A port check orders candidates. Only a successful HTTPS probe can select one.
async function selectServer(pool, io) {
  if (io.eligible) {
    pool = pool.filter(io.eligible);
    if (!pool.length) throw Error('Нет подходящих серверов VLESS / TCP / REALITY. Обновите подписку или выберите сервер вручную.');
  }
  const tcp = new Map(), udp = [];
  for (const p of pool) {
    if (p.type === 'hysteria' || p.net === 'kcp') {
      udp.push(p);
      continue;
    }
    const key = p.host + ':' + p.port;
    if (!tcp.has(key)) tcp.set(key, {peers:[], delay:Infinity});
    tcp.get(key).peers.push(p);
  }
  const endpoints = [...tcp.values()];
  let next = 0, done = 0, ready = 0, closed = false;
  const start = Date.now();
  const worker = async () => {
    while (!closed && !io.cancelled() && next < endpoints.length && Date.now() - start < 3600) {
      const row = endpoints[next++];
      let ms;
      try { ms = await io.ping(row.peers[0]); } catch { ms = -1; }
      if (closed || io.cancelled()) return;
      row.delay = ms > 0 ? ms : -1;
      if (ms > 0) ready++;
      io.progress('Пинг · ' + ++done + ' из ' + endpoints.length);
    }
  };
  const ranking = Promise.all(Array.from({length:Math.min(8, endpoints.length)},()=>worker().catch(()=>{})));
  let ended = false;
  ranking.then(() => { ended = true; });
  while (!ended && !io.cancelled() && Date.now()-start < 3600 &&
         (Date.now()-start < 600 || (ready < 2 && !udp.length))) {
    await new Promise(r=>setTimeout(r,40));
  }
  closed = true;
  if (io.cancelled()) return;
  // Slow and untested endpoints stay in the queue. Multiple keys on the same
  // port need separate probes because a TCP connection says nothing about auth.
  const rows = endpoints.filter(x=>x.delay > 0).sort((a,b)=>a.delay-b.delay);
  const ranked = rows.map(x=>x.peers[0]);
  ranked.splice(2,0,...udp.slice(0,1));
  ranked.splice(4,0,...udp.slice(1,2));
  for (const row of rows) ranked.push(...row.peers.slice(1));
  ranked.push(...udp.slice(2));
  const preferred = ranked.findIndex(p => p.id === io.preferred);
  if (preferred > 0) ranked.unshift(...ranked.splice(preferred,1));
  if (!ranked.length)
    throw Error('Нет ответа от серверов группы. Проверьте сеть и обновите подписку.');
  return verifyCandidates(ranked, io);
}

async function verifyCandidates(attempts, io) {
  const good = [];
  let index = 0, finished = 0, active = true;
  const start = Date.now();
  let deadline = start + 18000;
  const need = io.reserve ? 2 : 1;
  const enough = () => good.length >= need &&
    (!io.reserve || good.some(x=>x.candidate.host !== good[0].candidate.host));
  const running = () => active && !io.cancelled() && Date.now() < deadline;
  const worker = async () => {
    while (running() && index < attempts.length && !enough()) {
      const candidate = attempts[index++];
      io.progress('Проверка · ' + index + ' из ' + attempts.length);
      let ms, secondary = false;
      try { ms = await io.probe(candidate, false); } catch { ms = -1; }
      if (running() && !(ms > 0) && io.retrySecondary && !enough()) {
        secondary = true;
        try { ms = await io.probe(candidate, true); } catch { ms = -1; }
      }
      if (!running()) return;
      finished++;
      if (Number.isFinite(ms) && ms > 0) {
        io.result(candidate,ms);
        good.push({candidate,ms,secondary});
        // Give in-flight probes a short chance to return a faster or independent peer.
        deadline = Math.min(deadline, Date.now() + (enough() ? 320 : 1900));
      } else io.failed(candidate);
    }
  };
  const workers = Promise.all(Array.from({length:Math.min(3, attempts.length)},()=>worker().catch(()=>{})));
  let ended = false;
  workers.then(()=>{ended=true;});
  try {
    while (running() && !ended && finished < attempts.length)
      await new Promise(r=>setTimeout(r,40));
  } finally {
    active = false;
    await io.cleanup();
  }
  if (io.cancelled()) return;
  if (!good.length)
    throw Error('Ни один из проверенных серверов не ответил через HTTPS. Проверьте сеть или выберите сервер вручную.');
  good.sort((a,b)=>a.ms-b.ms);
  const primary = good[0];
  const other = good.find(x=>x.candidate.host !== primary.candidate.host) ||
    good.find(x=>x.candidate.port !== primary.candidate.port);
  return {...primary,reserve:io.reserve && other ? other.candidate : undefined};
}
if (typeof module !== 'undefined') module.exports = selectServer;
