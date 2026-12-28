'use strict';
// Test IPv6 transport on Windows loopback. Wintun and system routes are not involved.
const net = require('node:net');
const dgram = require('node:dgram');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const core = require('../ui/core');
const id = '2997f7cf-93e6-40cf-8995-8e93cc776345';
const ip = '::1';
const children = [];
function run(cfg){
  const child=spawn(process.argv[2],['run','-c','stdin:'],{windowsHide:true});
  children.push(child);
  child.stdout.on('data',data=>{if(/failed to start/i.test(data))console.error(String(data));});
  child.stderr.pipe(process.stderr);
  child.stdin.end(JSON.stringify(cfg));
}
async function unused(){
  const s=net.createServer().listen(0,ip);
  await once(s,'listening');
  const port=s.address().port;
  await new Promise(resolve=>s.close(resolve));
  return port;
}
async function test(){
  const tcp=net.createServer(s=>{
    s.on('error',err=>{if(err.code!=='ECONNRESET')throw err;});
    s.pipe(s);
  }).listen(0,ip);
  const udp=dgram.createSocket('udp6');
  let sender,client;
  try{
    await once(tcp,'listening');
    const port=tcp.address().port;
    udp.on('message',(buf,src)=>udp.send(buf,src.port,src.address));
    udp.bind(port,ip);
    await once(udp,'listening');
    const outer=await unused(),inner=await unused();
    const cfg=core.config(core.parse('vless://'+id+'@127.0.0.1:'+outer),{mode:'tun'});
    // Keep the transport to the VPN server local and v4. The destination is v6.
    cfg.inbounds=[{protocol:'dokodemo-door',tag:'vpn',listen:ip,port:inner,
      settings:{network:'tcp,udp',address:ip,port}}];
    run({log:{loglevel:'warning'},
      inbounds:[{protocol:'vless',listen:'127.0.0.1',port:outer,settings:{decryption:'none',clients:[{id}]}}],
      outbounds:[{protocol:'freedom',settings:{firewall:[{action:'allow',ip:[ip],port},{action:'block'}]}}]});
    run(cfg);
    await sleep(900);
    const msg=Buffer.from('IPv6 via VLESS');
    const deadline=AbortSignal.timeout(6000);
    client=net.connect(inner,ip);
    await once(client,'connect',{signal:deadline});
    client.write(msg);
    let reply=Buffer.alloc(0);
    while(reply.length<msg.length)
      reply=Buffer.concat([reply,(await once(client,'data',{signal:deadline}))[0]]);
    assert.deepEqual(reply,msg);
    console.log('IPv6 TCP via VLESS OK');
    sender=dgram.createSocket('udp6');
    sender.send(msg,inner,ip);
    const [answer]=await once(sender,'message',{signal:deadline});
    assert.deepEqual(answer,msg);
    console.log('IPv6 UDP via VLESS OK');
  }finally{
    if(client)client.destroy();
    if(sender)sender.close();
    tcp.close();
    udp.close();
    for(const child of children)child.kill();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1;});
