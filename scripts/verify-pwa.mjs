// Service worker unit-style checks with native Node; no browser or dependencies.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import manifest from '../app/manifest.ts';

const meta=manifest();
assert.equal(meta.display,'standalone'); assert.equal(meta.start_url,'/');
assert.ok(meta.icons.some(i=>i.sizes==='192x192'));
assert.ok(meta.icons.some(i=>i.sizes==='512x512' && i.purpose==='maskable'));
for(const i of meta.icons) await readFile('public'+i.src);
const origin='https://lumarail.example';
const handlers=new Map(), stored=new Map(), deleted=[], requested=[];
let offline=false;
const cache={async put(path,response){stored.set(path,response)},async match(path){return stored.get(path)?.clone()}};
const globals={
  self:{location:{origin},addEventListener:(name,fn)=>handlers.set(name,fn),skipWaiting:async()=>{},clients:{claim:async()=>{}}},
  caches:{open:async()=>cache,keys:async()=>['lumarail-offline-v0','lumarail-offline-v1','unrelated'],delete:async(key)=>deleted.push(key)},
  URL,Response,
  fetch:async(request,options)=>{
    const url=new URL(request.url || String(request),origin); requested.push({path:url.pathname,options});
    if(offline) throw new Error('offline');
    return new Response(url.pathname==='/offline.html'?'offline page':'network response',{headers:{'content-type':url.pathname.endsWith('.png')?'image/png':'text/html'}});
  },
};
vm.runInNewContext(await readFile('public/sw.js','utf8'),globals);
async function lifecycle(name){let pending;handlers.get(name)({waitUntil(p){pending=p}});await pending;}
function request(path,mode='cors',method='GET'){let response;handlers.get('fetch')({request:{url:new URL(path,origin).href,mode,method},respondWith(p){response=p}});return response;}
await lifecycle('install');
assert.deepEqual([...stored.keys()].sort(),['/icons/apple-touch-icon.png','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/offline.html']);
assert.ok(requested.every(r=>r.options.credentials==='omit' && r.options.redirect==='error'));
await lifecycle('activate'); assert.deepEqual(deleted,['lumarail-offline-v0']);
for(const path of ['/api/generations','/auth/callback','/demo/16x9-5s.mp4','https://storage.example/signed.mp4?token=private','/icons/icon-192.png?token=private','/_next/static/chunk.js']) assert.equal(request(path),undefined,path);
assert.equal(request('/create','navigate','POST'),undefined);
assert.equal(await (await request('/gallery','navigate')).text(),'network response');
assert.equal(requested.at(-1).options.cache,'no-store');
assert.equal(stored.size,5,'No dynamic response may enter cache');
offline=true;
assert.equal(await (await request('/dashboard','navigate')).text(),'offline page');
assert.equal(await (await request('/icons/icon-192.png')).text(),'network response');
assert.equal(stored.size,5);
console.log('PASS manifest assets; worker install, activation, cache allowlist, network-only private navigation, offline fallback, API and media bypass');
