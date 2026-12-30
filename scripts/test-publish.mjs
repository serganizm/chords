import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app=fs.readFileSync('dist/app.js','utf8');
const worker=fs.readFileSync('worker/index.js','utf8');
function extract(code,names){
  return names.map(name=>{
    const match=code.match(new RegExp('^(?:async )?function '+name+'[(]','m'));
    assert.ok(match,name);
    return code.slice(match.index).split(/\n(?=[^ \t}])/)[0];
  }).join('\n');
}
const song={id:'a',artist:'A',title:'B',originalText:'   X',text:'   X',localEdit:true};
const state={song,transpose:2};
const button={classList:{toggle(){}},setAttribute(){}};
let prompts=0,posts=0,accept=false,remote='A - B\r\n\r\n   X\r\n';
const ctx={state,publishing:false,pendingPublish:{},auth:{allowed:true},settings:{fontSize:8},
  $:()=>button,window:{confirm(){prompts++;return accept}},toast(){},updatePublishWait(){},
  api:async()=>({exists:true,text:remote}),publishSong:async payload=>{
    posts++; assert.equal(payload.text,'A - B\n\n    X');return {queued:true};
  },markPending(id){ctx.pendingPublish[id]=true}};
vm.runInNewContext(extract(app,['normalizeSongText','lyricsKey','lyricsMatch','isSongSynced','songSource',
  'catalogText','updatePublishStatus','confirmPublication','publishCurrentSong']),ctx);
ctx.updatePublishStatus();
assert.equal(button.disabled,true);
await ctx.publishCurrentSong();
assert.equal(prompts,0);
song.text='    X';
await ctx.publishCurrentSong();
assert.equal(prompts,1);
assert.equal(posts,0);
accept=true;
await Promise.all([ctx.publishCurrentSong(),ctx.publishCurrentSong()]);
await ctx.publishCurrentSong();
assert.equal(posts,1);
assert.equal(prompts,2);
ctx.pendingPublish={};
remote='different';
await ctx.publishCurrentSong();
assert.equal(posts,1);

const server={getGithubFile:async()=>({text:'A - B\r\n\r\n   X\r\n',sha:'abc'})};
vm.runInNewContext(extract(worker,['normalizeSongText','catalogText','putGithubFile']),server);
assert.equal((await server.putGithubFile({},'songs/A - B.txt','   X','test')).unchanged,true);
assert.equal(server.catalogText('A - B\n\n   X','songs/A - B.txt'),'   X');
console.log('Publication checks passed');
