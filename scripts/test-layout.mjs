import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context={};
vm.runInNewContext(fs.readFileSync('dist/layout.js','utf8'),context);
const makeLine=(type,textContent='line')=>({textContent,classList:{contains:key=>key===type}});
for(const capacity of [4,15,30,Infinity]){
  const lines=Array.from({length:147},(_,i)=>i%7===6 ? makeLine('',' ') :
    makeLine(i%7%2===0?'chord-line':'lyric'));
  lines.splice(12,0,...Array.from({length:6},()=>makeLine('tab-line')));
  const pages=context.splitPages(lines,capacity);
  const result=pages.flat(2);
  assert.equal(result.length,lines.length);
  result.forEach((line,i)=>assert.equal(line,lines[i]));
  for(const col of pages.flat()){
    assert.ok(!col.at(-1)?.classList.contains('chord-line'));
    const tabs=col.filter(l=>l.classList.contains('tab-line'));
    assert.ok(!tabs.length||tabs.length===6);
  }
}
console.log('Layout checks passed');
