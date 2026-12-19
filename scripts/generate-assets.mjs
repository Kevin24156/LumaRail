// Reproducible original demo artwork and icons. Requires Node + FFmpeg, no AI API.
import { mkdirSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const temp = mkdtempSync(join(tmpdir(), 'lumarail-art-'));
const inputs = [];
const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const mix = (a,b,t) => a.map((c,i) => c+(b[i]-c)*clamp(t));
const fract = (x) => x-Math.floor(x);
const rand = (x,y) => fract(Math.sin(x*12.9898+y*78.233)*43758.5453);

function ppm(name,w,h,pixel) {
  const bytes = Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const p=pixel(x,y,w,h); const i=(y*w+x)*3;
    for(let j=0;j<3;j++) bytes[i+j]=Math.round(clamp(p[j],0,255));
  }
  const path=join(temp,name+'.ppm');
  inputs.push(path);
  writeFileSync(path,Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`),bytes]));
  return path;
}

function run(args) {
  const result=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],{stdio:'inherit'});
  if(result.status!==0) throw new Error('FFmpeg asset generation failed: '+args.at(-1));
}

// Golden-hour desert matte painting, with hand-built mountain ridges, haze,
// optical bloom, a winding road and subtle deterministic texture.
function scene(x,y,w,h) {
  const u=x/w, v=y/h, X=(u-.5)*w/h;
  let c=mix([16,28,40],[110,83,88],clamp(v/.51));
  c=mix(c,[226,151,102],clamp((v-.27)/.36));
  const sunDist=Math.hypot(X-.06,(v-.37));
  c=mix(c,[255,189,114],Math.exp(-sunDist*4.8)*.45);
  // Thin cloud ribbons, visible primarily in the warm sky.
  const cloud=Math.max(0,Math.sin(X*8+Math.sin(v*20)*2+v*130)-.44)*Math.exp(-(((v-.25)*5)**2))*.13;
  c=mix(c,[229,154,123],cloud);
  if(sunDist<.115) c=mix([255,206,142],[255,238,182],clamp(1-sunDist/.115));
  const ridges=[
    [.57,.065,2.6,0,[107,86,95],[121,93,95]],
    [.62,.085,3.7,1.5,[77,70,82],[94,75,79]],
    [.69,.10,4.2,4.8,[55,56,65],[74,63,65]],
    [.77,.055,5.8,6.4,[36,40,46],[55,48,48]],
  ];
  for(const [base,amplitude,freq,phase,top,bottom] of ridges) {
    const ridge=base-amplitude*(.68*Math.sin(X*freq+phase)+.37*Math.sin(X*freq*2.2+phase)+.15*Math.sin(X*freq*5.4+phase*1.8)+.06*Math.sin(X*freq*13));
    if(v>ridge) c=mix(top,bottom,clamp((v-ridge)*4));
  }
  if(v>.72) {
    const t=(v-.72)/.28;
    const ground=mix([58,47,47],[22,26,31],Math.pow(t,.75));
    c=mix(c,ground,clamp(t*3));
    const roadCenter=.03+.125*Math.sin(t*3.3)-.1*t;
    const roadWidth=.004+.22*t*t;
    const off=Math.abs(X-roadCenter);
    if(off<roadWidth) c=mix([89,73,68],[40,40,43],t);
    if(off<roadWidth && off>roadWidth-.001-.004*t) c=mix(c,[190,135,85],.45);
    if(off<.0006+.0025*t && Math.sin((1/(t+.12))*21)>.0) c=mix(c,[231,181,101],.69);
    // Natural foreground rock/grit detail, scaled with perspective.
    if(off>roadWidth) c=c.map((n)=>n+(rand(Math.floor(X*380),Math.floor(v*460))-.5)*t*9);
  }
  const vignette=1-.29*clamp(Math.hypot(X*.64,(v-.5)*.8));
  const grain=(rand(x,y)-.5)*3.1;
  return c.map(n=>n*vignette+grain);
}

// Original mark: three angled amber frame rails in the safe maskable zone.
function icon(x,y,w,h) {
  const u=x/w, v=y/h;
  const glow=clamp(1-Math.hypot(u-.47,v-.47)*1.8);
  let c=mix([13,17,24],[40,45,57],glow*.8);
  for(let i=0;i<3;i++) {
    const center=.357+i*.144, height=.25+i*.069;
    const dx=u-center+.20*(v-.5), dy=v-.5;
    const d=Math.hypot(Math.max(Math.abs(dx)-.037,0),Math.max(Math.abs(dy)-height/2+.012,0));
    const opacity=clamp((.014-d)*w);
    c=mix(c,mix([255,157,71],[255,224,158],clamp(1-v)),opacity);
  }
  return c;
}

try {
  mkdirSync('public/demo',{recursive:true}); mkdirSync('public/icons',{recursive:true});
  const shapes=[['16x9',854,480,'16/9'],['9x16',480,854,'9/16'],['1x1',480,480,'1/1']];
  for(const [name,w,h,dar] of shapes) {
    const art=ppm('scene-'+name,w*2,h*2,scene);
    for(const duration of [5,10]) {
      const out=`public/demo/${name}-${duration}s.mp4`;
      const filter=`zoompan=z='1.015+0.00050*on':x='iw*(1-1/zoom)/2':y='ih*(1-1/zoom)/2':d=${duration*24}:s=${w}x${h}:fps=24,setdar=${dar},noise=alls=2:allf=t`;
      run(['-i',art,'-vf',filter,'-frames:v',String(duration*24),'-an','-c:v','libx264','-preset','fast','-crf','23','-pix_fmt','yuv420p','-movflags','+faststart',out]);
      console.log('Created '+out);
    }
  }
  const mark=ppm('app-icon',1024,1024,icon);
  for(const [name,size] of [['icon-192',192],['icon-512',512],['maskable-512',512],['apple-touch-icon',180]]) {
    run(['-i',mark,'-vf',`scale=${size}:${size}:flags=lanczos`,'-frames:v','1','-update','1',`public/icons/${name}.png`]);
    console.log('Created public/icons/'+name+'.png');
  }
} finally {
  for(const input of inputs) unlinkSync(input);
  rmdirSync(temp);
}
