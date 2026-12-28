'use strict';
const Core = (() => {
  const decode = (s) => {
    try {
      return decodeURIComponent(s || '');
    } catch {
      return s;
    }
  };
  function un64(str) {
    const bin = atob(str.trim().replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  const cut = (s, sep) => {
    let n = s.indexOf(sep);
    return n < 0 ? [s, ''] : [s.slice(0, n), s.slice(n + sep.length)];
  };
  function fromJson(raw) {
    const o = raw.outbounds
      ? raw.outbounds.find((x) =>
          ['vless', 'vmess', 'trojan', 'shadowsocks', 'ss', 'socks', 'hysteria','hysteria2','hy2'].includes(x.protocol),
        )
      : raw;
    if (!o) throw Error('Нет поддерживаемого выхода');
    const s = o.settings || {},
      a = (s.vnext || s.servers || [s])[0],
      u = (a.users || [a])[0],
      t = o.streamSettings || {},
      tls = t.tlsSettings || {},
      r = t.realitySettings || {},
      net = (t.network || 'tcp').toLowerCase(),
      v = t[net + 'Settings'] || (net === 'splithttp' && t.xhttpSettings) || {};
    return {
      type: o.protocol === 'shadowsocks' ? 'ss' : ['hysteria2','hy2'].includes(o.protocol) ? 'hysteria' : o.protocol,
      host: a.address,
      port: a.port,
      name: raw.remarks || o.tag || a.address,
      key: u.id || a.password || u.user || v.auth || a.auth || '',
      pass: u.pass || '',
      method: a.method || a.cipher || u.security,
      flow: u.flow,
      encryption: u.encryption,
      q: {
        type: net,
        security: t.security && t.security.toLowerCase(),
        sni: tls.serverName || r.serverName,
        fp: tls.fingerprint || r.fingerprint,
        pbk: r.password || r.publicKey,
        sid: r.shortId,
        spx: r.spiderX,
        alpn: (tls.alpn || []).join(','),
        path: v.path,
        host: v.host || (v.headers && (v.headers.Host || v.headers.host)),
        serviceName: v.serviceName,
        authority: v.authority,
        mode: v.mode,
        fm: t.finalmask ? JSON.stringify(t.finalmask) : undefined,
        extra: ['xhttp','splithttp'].includes(net) ? JSON.stringify(v.extra || v) : undefined,
      },
    };
  }
  function parse(raw) {
    let p;
    if (typeof raw === 'object') p = fromJson(raw);
    else {
      let [type, body] = cut(raw.trim(), '://');
      type = type.toLowerCase();
      if (type === 'socks5') type = 'socks';
      if (type === 'shadowsocks') type = 'ss';
      if (['hy2', 'hysteria2'].includes(type)) type = 'hysteria';
      let [main, remark] = cut(body, '#'),
        [addr, params] = cut(main, '?');
      const q = Object.create(null),
        name = decode(remark);
      new URLSearchParams(params).forEach((value,key)=>{q[key]=value;});
      if (type === 'vmess' && !addr.includes('@')) {
        const j = JSON.parse(un64(addr));
        p = {
          type,
          name: j.ps || name,
          host: j.add,
          port: j.port,
          key: j.id,
          method: j.scy,
          aid: +j.aid || 0,
          q: {
            type: j.net,
            security: j.tls,
            host: j.host,
            path: j.path,
            sni: j.sni,
            alpn: j.alpn,
            fp: j.fp,
            serviceName: j.path,
            headerType: j.type,
          },
        };
      } else {
        const legacySS = type === 'ss' && !addr.includes('@');
        if (legacySS) addr = un64(decode(addr).replace(/\/$/, ''));
        if (type === 'socks' && !addr.includes(':')) addr = un64(addr);
        const at = addr.lastIndexOf('@');
        let auth = at < 0 ? '' : addr.slice(0, at),
          loc = addr.slice(at + 1).replace(/\/$/, '');
        if (type === 'hysteria') {
          if (/^(\[[^\]]+\]|[^:/\s]+)$/.test(loc)) loc += ':443';
          const multi=loc.match(/^(.+):(\d+(?:[,-]\d+)+)$/);
          if(multi){q.mport=multi[2];loc=multi[1]+':'+q.mport.split(/[,-]/)[0];}
        }
        let m = loc.match(/^(\[[^\]]+\]|[^:/\s]+):(\d+)$/);
        if (!m) throw Error('Проверьте адрес и порт сервера');
        p = { type, name, host: m[1].replace(/^\[|\]$/g, ''), port: +m[2], q, key: decode(auth) };
        if (type === 'ss' || (type === 'socks' && auth)) {
          let plain = legacySS ? auth : decode(auth);
          if (!plain.includes(':')) plain = un64(plain);
          let [first, rest] = cut(plain, ':');
          if (type === 'ss') {
            p.method = first.toLowerCase();
            p.key = rest;
            if (q.plugin) throw Error('Плагины Shadowsocks не поддерживаются');
          } else {
            p.key = first;
            p.pass = rest;
          }
        }
      }
    }
    const { type, host, key, q } = p;
    for (const val of Object.values(q))
      if (val != null && typeof val !== 'string') throw Error('Проверьте параметры транспорта');
    if (!['vless', 'vmess', 'ss', 'socks', 'trojan', 'hysteria'].includes(type))
      throw Error('Неизвестный протокол');
    if (typeof host !== 'string' || !host || /[\s\\/@?#]/.test(host) || host.length > 253)
      throw Error('Неверный адрес');
    p.port = Number(p.port);
    if (!Number.isInteger(p.port) || p.port < 1 || p.port > 65535) throw Error('Недопустимый порт');
    if ((!key && type !== 'socks') || typeof key !== 'string') throw Error('Нет ключа');
    if (type === 'ss' && (!p.method || typeof p.method !== 'string'))
      throw Error('Не задан метод Shadowsocks');
    p.name = String(p.name || host)
      .replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '')
      .slice(0, 150);
    p.raw = typeof raw === 'string' ? raw : JSON.stringify(raw);
    p.net = type === 'hysteria' ? 'hysteria' : q.type || 'tcp';
    if (
      !['tcp', 'raw', 'ws', 'grpc', 'xhttp', 'splithttp', 'httpupgrade', 'hysteria', 'kcp'].includes(
        p.net,
      )
    )
      throw Error('Транспорт не поддерживается');
    p.security = q.security || (['trojan', 'hysteria'].includes(type) ? 'tls' : 'none');
    if (type === 'hysteria') {
      if (p.security !== 'tls') throw Error('Для Hysteria 2 требуется TLS');
      if (q.obfs && q.obfs !== 'salamander') throw Error('Не поддерживается параметр obfs этого профиля');
      if (q.obfs && !q['obfs-password']) throw Error('Не указан пароль obfs');
      if (q.pinSHA256 || q.ech) throw Error('Параметры сертификата или ECH этой ссылки пока не поддерживаются');
    }
    if (!['tls', 'none', 'reality'].includes(p.security)) throw Error('Неизвестный тип защиты');
    if (p.security === 'reality' && (!q.pbk || !q.sni)) throw Error('Для REALITY нужны pbk и sni');
    return p;
  }
  const autoName = (name) => /авто[\s_-]*(?:выбор|подбор)|auto[\s_-]*(?:select|choice)/i.test(name);
  const isReality = (p) => !!p && p.type === 'vless' && ['tcp','raw'].includes(p.net) &&
    p.security === 'reality' && !!p.key && !!p.q && !!p.q.sni && !!p.q.pbk;

  // Extract individual endpoints from a provider's auto profile. Never execute
  // provider-supplied listeners, routing, proxy chains or local file settings.
  function expandAuto(line) {
    if (!line || !Array.isArray(line.outbounds) || line.outbounds.length < 2 || deviceNotice(line.remarks) ||
        !(autoName(line.remarks) || (line.routing && line.routing.balancers && line.routing.balancers.length))) return [line];
    const peers = line.outbounds.filter(o => {
      const t = o && o.streamSettings;
      return t && o.protocol === 'vless' && String(t.security).toLowerCase() === 'reality' &&
        ['tcp','raw'].includes(String(t.network || 'tcp').toLowerCase()) && !o.proxySettings && !(t.sockopt && t.sockopt.dialerProxy);
    });
    if (!peers.length) return [line];
    return peers.map((o, i) => ({
      remarks: String(o.tag || 'REALITY ' + (i+1)).slice(0,150), outbounds:[o]
    }));
  }
  function list(input) {
    let s = input.trim().replace(/^\uFEFF/, '');
    if (!s || s.length > 2e6) throw Error('Пустые данные или превышен лимит 2 МБ');
    if (!s.includes('://') && !/^[\[{]/.test(s))
      try {
        s = un64(s).trim();
      } catch {}
    let lines = /^[\[{]/.test(s)
      ? [].concat(JSON.parse(s))
      : s
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter((x) => x && !x.startsWith('#'));
    if (lines.length > 1500) throw Error('Лимит 1500 серверов');
    lines = [].concat(...lines.map(expandAuto));
    if (lines.length > 1500) throw Error('Лимит 1500 серверов');
    const nodes = [],
      seen = new Set();
    let skipped = 0,
      error;
    for (let line of lines)
      try {
        const p = parse(line);
        if (!seen.has(p.raw)) {
          seen.add(p.raw);
          nodes.push(p);
        }
      } catch (e) {
        skipped++;
        error = e;
      }
    if (!nodes.length) throw Error((error && error.message) || 'Нет доступных серверов');
    return { nodes, skipped };
  }
  function deviceNotice(name) {
    if (/(?:лимит устройств (?:достигнут|исчерпан|превышен)|(?:превышен|достигнут|исчерпан) лимит устройств|device limit (?:reached|exceeded))/i.test(name))
      return 'limit';
    if (/(?:нужна|требуется) проверка устройств|device verification required|hwid (?:is )?(?:required|not supported)/i.test(name))
      return 'unsupported';
    return '';
  }
  function subscription(res) {
    const reason = res.device;
    const data = reason ? { nodes: [] } : list(res.body);
    const nodes = data.nodes.filter((p) => !deviceNotice(p.name));
    if (!nodes.length) {
      const limit = reason === 'limit' || data.nodes.some((p) => deviceNotice(p.name) === 'limit');
      const error = Error(limit
        ? 'Достигнут лимит устройств. Освободите место в кабинете провайдера или обратитесь в поддержку.'
        : 'Провайдер не подтвердил HWID. Проверьте список устройств и поддержку Lumo у провайдера.');
      error.device = true;
      throw error;
    }
    return { nodes, skipped: data.skipped + data.nodes.length - nodes.length };
  }
  function xhttpOptions(q, path) {
    let extra = {};
    if (q.extra) {
      if (q.extra.length > 32768) throw Error('Слишком много параметров XHTTP');
      try { extra = JSON.parse(q.extra); }
      catch { throw Error('Проверьте параметры extra в профиле XHTTP'); }
      if (!extra || typeof extra !== 'object' || Array.isArray(extra))
        throw Error('Некорректный формат XHTTP');
    }
    const opts = { path, host: q.host || '', mode: q.mode || extra.mode || 'auto' };
    // Import transport parameters only. Do not merge arbitrary settings into the Xray config.
    const copy = (source, target, keys) => {
      for (const k of keys.split(' ')) {
        const v = source[k];
        if (v == null) continue;
        if (!['number','boolean','string'].includes(typeof v) || /[\r\n\0]/.test(String(v)))
          throw Error('Некорректное значение параметра XHTTP');
        target[k] = v;
      }
    };
    copy(extra, opts, 'xPaddingBytes xPaddingObfsMode xPaddingKey xPaddingHeader xPaddingPlacement xPaddingMethod uplinkHTTPMethod sessionIDPlacement sessionIDKey sessionIDTable sessionIDLength seqPlacement seqKey uplinkDataPlacement uplinkDataKey uplinkChunkSize noGRPCHeader noSSEHeader scMaxEachPostBytes scMinPostsIntervalMs scMaxBufferedPosts scStreamUpServerSecs serverMaxHeaderBytes');
    if (extra.xmux) {
      opts.xmux = {};
      copy(extra.xmux, opts.xmux, 'maxConcurrency maxConnections cMaxReuseTimes hMaxRequestTimes hMaxReusableSecs hKeepAlivePeriod');
    }
    return opts;
  }
  function hyOptions(q) {
    let fm={};
    if(q.fm){
      try {fm=JSON.parse(q.fm);} catch {throw Error('Некорректные настройки Hysteria 2');}
      if(!fm || typeof fm!=='object')throw Error('Проверьте параметры QUIC');
    }
    const options={}, udp=[];
    const quic=fm.quicParams || {};
    const mask = name => ((Array.isArray(fm.udp) && fm.udp.find(x=>x && x.type===name)) || {}).settings || {};
    const congestion=String(quic.congestion || q.congestion || '').toLowerCase();
    if (congestion) {
      if(!['bbr','reno','brutal','force-brutal'].includes(congestion))throw Error('Неизвестная настройка QUIC');
      options.quicParams={congestion};
      for(const k of ['bbrProfile','brutalUp','brutalDown']){
        const v=quic[k];
        if(typeof v==='string'||typeof v==='number')options.quicParams[k]=v;
      }
    }
    const portList=q.mport || mask('udphop').remotePorts;
    if(portList){
      const ranges=String(portList).split(',');
      if(ranges.length>100 || !ranges.every(part=>{
        if(!/^\d{1,5}(-\d{1,5})?$/.test(part))return false;
        const [lo,hi=lo]=part.split('-').map(Number);
        return lo>=1 && hi>=lo && hi<=65535;
      }))throw Error('Проверьте диапазон портов Hysteria 2');
      udp.push({type:'udphop',settings:{mode:'intervalRemote',remotePorts:ranges.join(',')}});
    }
    const pass=q['obfs-password'] || mask('salamander').password;
    if(typeof pass==='string' && pass)udp.push({type:'salamander',settings:{password:pass}});
    if(udp.length)options.udp=udp;
    return options;
  }
  function outbound(p) {
    const { type, net, q, key, host, port, security } = p;
    const a = { address: host, port },
      streamSettings = { network: net, security },
      o = { tag: 'proxy', protocol: type, settings: {}, streamSettings };
    if (!['kcp', 'hysteria'].includes(net))
      streamSettings.sockopt = { tcpKeepAliveIdle: 30, tcpKeepAliveInterval: 15 };
    if (type === 'vless' || type === 'vmess') {
      const u = { id: key };
      if (type === 'vless') {
        u.encryption = q.encryption || p.encryption || 'none';
        u.flow = q.flow || p.flow || '';
      } else {
        u.security = p.method || 'auto';
        u.alterId = p.aid || 0;
      }
      o.settings = { ...a, ...u };
    } else if (type === 'hysteria') {
      o.settings = { version: 2, ...a };
      streamSettings.hysteriaSettings = { version: 2, auth: key };
      const options=hyOptions(q);
      if(Object.keys(options).length)streamSettings.finalmask=options;
    } else {
      if (type === 'ss') {
        o.protocol = 'shadowsocks';
        a.method = p.method.trim().toLowerCase();
        if(a.method==='chacha20-poly1305') a.method='chacha20-ietf-poly1305';
        if(a.method==='xchacha20-poly1305')a.method='xchacha20-ietf-poly1305';
        a.password = key;
      }
      if (type === 'socks' && key) Object.assign(a, { user: key, pass: p.pass || '' });
      if (type === 'trojan') a.password = key;
      o.settings = a;
    }
    if (security === 'tls') {
      const tls = { serverName: q.sni || q.peer || q.host || host };
      if (q.fp) tls.fingerprint = q.fp;
      if (q.alpn) tls.alpn = q.alpn.split(',').map((x) => x.trim());
      streamSettings.tlsSettings = tls;
    }
    if (security === 'reality')
      streamSettings.realitySettings = {
        serverName: q.sni,
        fingerprint: q.fp || 'chrome',
        publicKey: q.pbk,
        shortId: q.sid || '',
        spiderX: q.spx || '/',
      };
    let path = q.path || '/';
    if (net === 'ws' || net === 'httpupgrade')
      streamSettings[net + 'Settings'] = { path, host: q.host || '' };
    if (net === 'xhttp' || net === 'splithttp')
      streamSettings.xhttpSettings = xhttpOptions(q, path);
    if (net === 'grpc')
      streamSettings.grpcSettings = {
        serviceName: q.serviceName || '',
        authority: q.authority || '',
        multiMode: q.mode === 'multi',
      };
    if (net === 'kcp') streamSettings.kcpSettings = { seed: q.seed || '' };
    if (['tcp', 'raw'].includes(net) && q.headerType === 'http')
      streamSettings.tcpSettings = {
        header: { type: 'http', request: { path: [path], headers: { Host: [q.host || host] } } },
      };
    return o;
  }
  function dnsAddress(value, allowV6) {
    const text = value.trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text) && text.split('.').every(n => Number(n) <= 255))
      return text.split('.').map(Number).join('.');
    if (allowV6 && text.includes(':') && /^[0-9a-f:.]+$/i.test(text)) {
      try {
        const address = new URL('http://[' + text + ']/').hostname.slice(1,-1);
        if (address && address !== '::' && !/^ff/i.test(address)) return address;
      } catch (_) {}
    }
    throw Error(allowV6 ? 'Проверьте адрес DNS (IPv4 или IPv6)' : 'Проверьте IPv4-адрес DNS');
  }
  function config(p, opt = {}) {
    const strict = opt.smart === 'reality';
    if (strict && (!isReality(p) || (opt.backupProfile && !isReality(opt.backupProfile))))
      throw Error('Для автовыбора нужны серверы VLESS / TCP / REALITY');
    const build = profile => outbound(strict ? { ...profile, net:'tcp' } : profile);
    const rules = [],
      domains = (opt.bypass || '')
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((d) => 'domain:' + d);
    if (domains.length) rules.push({ type: 'field', domain: domains, outboundTag: 'direct' });
    if (opt.lan)
      rules.push({
        type: 'field',
        ip: [
          '10.0.0.0/8',
          '192.168.0.0/16',
          '172.16.0.0/12',
          '127.0.0.0/8',
          '169.254.0.0/16',
          '::1/128',
          'fc00::/7',
          'fe80::/10',
        ],
        outboundTag: 'direct',
      });
    const sniffing = {
      enabled: !!domains.length,
      destOverride: ['http', 'tls', 'quic'],
      routeOnly: true,
    };
    const inbounds = [
      {
        tag: 'local',
        listen: '127.0.0.1',
        port: opt.port || 10818,
        protocol: 'mixed',
        settings: { udp: true },
        sniffing,
      },
    ];
    const tunnel = opt.mode === 'tun' || opt.android;
    const encryptedDNS = tunnel && (!opt.dns || opt.dns === '1.1.1.1') && opt.doh !== false;
    // On-link DNS peers stay on Wintun even when a physical adapter has a
    // more specific route for the public resolver. Xray handles both peers.
    const peers = ['172.28.77.2', 'fd71:5:77::2'];
    if (tunnel) {
      const settings = opt.android
        ? { name: 'lumo', mtu: 1400 }
        : {
            name: 'Lumo',
            mtu: 1400,
            gateway: ['172.28.77.1/30', 'fd71:5:77::1/126'],
            dns: encryptedDNS ? peers : [opt.dns || '1.1.1.1'],
            autoSystemRoutingTable: ['0.0.0.0/0', '::/0'],
            autoOutboundsInterface: 'auto',
            autoSystemWfpBlockLeak: ['dns', 'misconfigtun'],
          };
      inbounds.push({ tag: 'vpn', protocol: 'tun', settings, sniffing });
    }
    const outbounds = [build(p), { tag: 'direct', protocol: 'freedom' }];
    if (encryptedDNS) {
      // Route the resolver itself through the selected server, never through a LAN exception.
      rules.unshift(
        { type: 'field', inboundTag: ['lumo-resolver'], outboundTag: 'proxy' },
        { type: 'field', inboundTag: ['vpn'], network:'tcp,udp', port: '53',
          ip: opt.android ? ['1.1.1.1'] : [...peers,'1.1.1.1'], outboundTag: 'dns-out' },
      );
      // Answer AAAA immediately with NODATA only when the user requests IPv4 DNS.
      const settings = !opt.android && opt.dnsV4Only
        ? { rules: [{ qType: 28, action: 'return', rCode: 0 }] } : {};
      outbounds.push({ tag: 'dns-out', protocol: 'dns', settings });
    }
    const routing = { domainStrategy: 'AsIs', rules };
    let observatory;
    if (opt.backupProfile && opt.backupProfile !== p) {
      const backup = build(opt.backupProfile);
      backup.tag = 'reserve';
      outbounds.push(backup);
      // Use one primary until the observatory detects an outage. Never fail over to freedom.
      routing.balancers = [{
        tag: 'resilient', selector: ['proxy'], strategy: { type: 'random' }, fallbackTag: 'reserve',
      }];
      if (encryptedDNS) rules[0] = {type:'field',inboundTag:['lumo-resolver'],balancerTag:'resilient'};
      rules.push({ type:'field', network:'tcp,udp', balancerTag:'resilient' });
      observatory = {
        subjectSelector: ['proxy'], probeURL: opt.secondaryProbe
          ? 'https://cp.cloudflare.com/generate_204' : 'https://www.gstatic.com/generate_204',
        probeInterval: '20s', enableConcurrency: true,
      };
    }
    return {
      ...(observatory ? {observatory} : {}),
      ...(encryptedDNS ? { dns: { tag: 'lumo-resolver', servers: opt.android
        ? ['https://1.1.1.1/dns-query']
        : ['https://1.1.1.1/dns-query','https://1.0.0.1/dns-query'] } } : {}),
      log: { loglevel: 'warning' },
      inbounds,
      outbounds,
      routing,
    };
  }
  return { parse, list, config, un64, outbound, subscription, deviceNotice, isReality, autoName, dnsAddress };
})();
if (typeof module !== 'undefined') module.exports = Core;
