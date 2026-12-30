import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const app=fs.readFileSync('dist/app.js','utf8');
const constants=app.split('\n').filter(line=>/^const (chordBody|chordFiller|CHORD_NOTE_LATIN)=/.test(line));
const helpers=app.slice(app.indexOf('function isTabLine('),app.indexOf('function transposeChord('));
const grouping=app.slice(app.indexOf('function compactRows('),app.indexOf('function renderSongText('));
const ctx={};
vm.runInNewContext([...constants,helpers,grouping].join('\n'),ctx);
const pair=['  Am     G','  Первая строка',' F   C',' Вторая строка'];
const rows=ctx.compactRows(pair);
assert.equal(rows.length,1);
assert.deepEqual(Array.from(rows[0],unit=>Array.from(unit)),[pair.slice(0,2),pair.slice(2)]);
for(const boundary of ['','Припев:','[Verse 2]','E|---0--2','Проигрыш: Am']){
  assert.equal(ctx.compactRows(['Строка',boundary,'Строка']).length,3);
}
let count=0;
for(const name of fs.readdirSync('songs').filter(n=>n.endsWith('.txt'))){
  const lines=ctx.alignedSongLines(fs.readFileSync('songs/'+name,'utf8').replace(/\r\n?/g,'\n'));
  const groups=ctx.compactRows(lines);
  assert.deepEqual(Array.from(groups.flat(2)),Array.from(lines));
  for(const row of groups){
    assert.ok(row.length<=2);
    if(row.length===2)for(const unit of row){
      assert.ok(unit.at(-1).trim()&&!ctx.isTabLine(unit.at(-1))&&!ctx.isChordLine(unit.at(-1)));
      if(unit.length===2)assert.ok(ctx.isChordLine(unit[0]));
    }
  }
  count++;
}
console.log(count,'songs passed');
