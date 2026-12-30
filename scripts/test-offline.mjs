import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync('dist/app.js','utf8');
const elements={};
const $=id=>elements[id]??={dataset:{},setAttribute(){},addEventListener(){}};
let saved;
const records=[{id:1,text:'abc'},{id:2,text:'  '},{id:3,text:'old'}];
const context={$,state:{songs:[{id:1},{id:2}]},dbGetAll:async()=>records,
  dbGet:async()=>saved,dbPut:async(store,data)=>{assert.equal(store,'meta');saved=data}};
vm.runInNewContext(code.slice(code.indexOf('let libraryStatus='),code.indexOf('async function syncLibrary(')),context);
await context.refreshOfflineInfo();
assert.equal($('offlineCount').textContent,'1 из 2');
assert.equal($('offlineBtn').dataset.status,'warning');
assert.equal($('offlineDate').textContent,'Нет данных');
records[1].text='def';
await context.refreshOfflineInfo(true);
assert.equal($('offlineCount').textContent,'2 из 2');
assert.equal($('offlineBtn').dataset.status,'ready');
assert.ok(saved.value>0);
const previous=saved;
await context.refreshOfflineInfo(false,true);
assert.equal($('offlineBtn').dataset.status,'warning');
assert.equal(saved,previous);
records.pop();records.pop();
await context.refreshOfflineInfo(true);
assert.equal(saved,previous);
assert.equal($('offlineCount').textContent,'1 из 2');
console.log('Offline checks passed');
const stored=new Map([[1,{text:'edit',originalText:'old'}]]);
const old=new Map([[1,{version:1}]]);
const ids=new Set([1]);
const changed=writes=>context.downloadedChanges(writes,stored,old,ids);
assert.equal(changed([]),false);
assert.equal(changed([{id:1,version:1,originalText:'old'}]),false);
assert.equal(changed([{id:1,version:2,originalText:'new'}]),true);
assert.equal(context.downloadedChanges([],stored,old,new Set()),true);
assert.equal(saved.key,'lastDownloadedChange');

// An existing library without a download timestamp must fetch originals once.
const catalog={songs:[{id:1,version:1}]};
let stamp, loads=0, record={id:1,version:1,text:'edit',originalText:'old',localEdit:true};
const noop=()=>{};
Object.assign(context,{
  navigator:{onLine:true},fetch:async()=>({ok:true,json:async()=>catalog}),
  dbGet:async(_,key)=>key==='catalog'?{value:catalog}:stamp,
  dbGetAll:async()=>[record],dbPutAll:async(_,rows)=>{record=rows[0]},
  dbPut:async(_,row)=>{if(row.key==='lastDownloadedChange')stamp=row},
  adoptLibraryIdentity:noop,localEditFor:()=>({text:'edit'}),songSource:()=> 'test',
  loadLyricBundle:async()=>{loads++;return new Map([[1,'old']])},
  pendingPublish:{},renderLibrary:noop,updatePublishStatus:noop,updatePublishWait:noop
});
vm.runInNewContext(code.slice(code.indexOf('async function syncLibrary('),code.indexOf('async function initialize(')),context);
assert.equal(await context.syncLibrary(false),true);
assert.ok(stamp.value);
assert.equal(record.text,'edit');
assert.equal(record.originalText,'old');
const firstStamp=stamp;
assert.equal(await context.syncLibrary(false),true);
assert.equal(loads,1);
assert.equal(stamp,firstStamp);
console.log('Download date migration passed');
