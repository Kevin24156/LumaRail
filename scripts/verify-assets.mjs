import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

function check(command,args) {
  const result=spawnSync(command,args,{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr || `${command} failed`);
  return result.stdout;
}
for(const [name,ratio] of [['16x9','16:9'],['9x16','9:16'],['1x1','1:1']]) for(const duration of [5,10]) {
  const path=`public/demo/${name}-${duration}s.mp4`;
  const {streams:[video]}=JSON.parse(check('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,pix_fmt,display_aspect_ratio,duration,nb_frames','-of','json',path]));
  assert.equal(video.codec_name,'h264'); assert.equal(video.pix_fmt,'yuv420p');
  assert.equal(video.display_aspect_ratio,ratio); assert.equal(Number(video.duration),duration);
  assert.equal(Number(video.nb_frames),duration*24);
  const bytes=readFileSync(path);
  assert.equal(bytes.toString('ascii',4,8),'ftyp');
  let offset=0, moov=-1, mdat=-1;
  while(offset+8<=bytes.length) {
    const length=bytes.readUInt32BE(offset), type=bytes.toString('ascii',offset+4,offset+8);
    assert.ok(length>=8 && offset+length<=bytes.length, 'Invalid MP4 box');
    if(type==='moov') moov=offset;
    if(type==='mdat') mdat=offset;
    offset+=length;
  }
  assert.ok(moov>=0 && mdat>moov,'MP4 is not faststart');
  check('ffmpeg',['-v','error','-i',path,'-f','null','-']);
  console.log(`PASS ${path} (${ratio}, ${duration}s, decoded)`);
}
for(const [name,size] of [['icon-192',192],['icon-512',512],['maskable-512',512],['apple-touch-icon',180]]) {
  const path=`public/icons/${name}.png`;
  const {streams:[icon]}=JSON.parse(check('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height','-of','json',path]));
  assert.equal(icon.codec_name,'png'); assert.equal(icon.width,size); assert.equal(icon.height,size);
  console.log(`PASS ${path} (${size}×${size})`);
}
