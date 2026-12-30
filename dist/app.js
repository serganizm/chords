const $=id=>document.getElementById(id),DB_NAME='chords-db',DB_VERSION=1;
const GOOGLE_CLIENT_ID=document.querySelector('meta[name="google-signin-client_id"]')?.content||'';
const API_BASE=(document.querySelector('meta[name="chords-api"]')?.content||'').replace(/\/$/,'');
const AUTH_KEY='chords-google-token';
function readStoredToken(){const saved=localStorage.getItem(AUTH_KEY)||sessionStorage.getItem(AUTH_KEY)||'';if(saved)localStorage.setItem(AUTH_KEY,saved);sessionStorage.removeItem(AUTH_KEY);return saved}
function saveAuthToken(token){auth.token=token||'';if(token)localStorage.setItem(AUTH_KEY,token);else{localStorage.removeItem(AUTH_KEY);localStorage.removeItem('chords-auth-allowed')}sessionStorage.removeItem(AUTH_KEY)}
const auth={token:readStoredToken(),email:'',name:'',picture:'',allowed:localStorage.getItem('chords-auth-allowed')==='1',quiet:false};
const state={songs:[],view:'artists',artist:null,song:null,transpose:0,scrolling:false,scrollFrame:null,lastTime:0,scrollCarry:0};
const settings=JSON.parse(localStorage.getItem('chords-settings')||'{}');
if(settings.keepAwake==null)settings.keepAwake=true;
const ACCENTS=[{id:'blue',name:'Синий',color:'#455dff'},{id:'indigo',name:'Индиго',color:'#5b53c2'},{id:'teal',name:'Бирюза',color:'#3c8a86'},{id:'green',name:'Зелёный',color:'#4a8a5e'},{id:'amber',name:'Янтарный',color:'#b58538'},{id:'terra',name:'Терракота',color:'#bc6a52'},{id:'wine',name:'Бордовый',color:'#a35c6e'},{id:'plum',name:'Сливовый',color:'#7a5c8c'},{id:'slate',name:'Графит',color:'#5c6d7e'}];
let favorites=new Set(JSON.parse(localStorage.getItem('chords-favorites')||'[]'));
let localEdits=JSON.parse(localStorage.getItem('chords-local-edits')||'{}');
let pendingPublish=JSON.parse(localStorage.getItem('chords-pending-publish')||'{}');
function persistPending(){localStorage.setItem('chords-pending-publish',JSON.stringify(pendingPublish))}
function markPending(id){pendingPublish[id]=Date.now();persistPending()}
function clearPending(id){if(pendingPublish[id]==null)return;delete pendingPublish[id];persistPending()}
function hasPending(){return Object.keys(pendingPublish).length>0}
let drafts=JSON.parse(localStorage.getItem('chords-drafts')||'[]');
const sendingDrafts=new Set();
let publishing=false;
drafts.forEach(draft=>{if(draft.status==='sending')draft.status='saved'});
function persistDrafts(){localStorage.setItem('chords-drafts',JSON.stringify(drafts))}
function discardDeviceLibrary(){const dropped=drafts.length>0||Object.keys(localEdits).length>0||Object.keys(pendingPublish).length>0;drafts=[];persistDrafts();localEdits={};persistLocalEdits();pendingPublish={};persistPending();sendingDrafts.clear();publishing=false;return dropped}
function draftKey(artist,title){return normalize(`${artist}\u0000${title}`)}
function forgetPublishedDrafts(){if(!state.songs.length)return;const keys=new Set(state.songs.map(song=>draftKey(song.artist,song.title)));const next=drafts.filter(draft=>!(draft.status==='sent'&&keys.has(draftKey(draft.artist,draft.title))));if(next.length===drafts.length)return;drafts=next;persistDrafts()}
const NOTES_SHARP=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const NOTE_INDEX={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,H:11,B:11};
const CHORD_NOTE_LATIN={А:'A',а:'A',В:'B',в:'B',С:'C',с:'C',Е:'E',е:'E',Н:'H',н:'H'};
const chordToken=/^([A-H])([#b]?)(.*)$/i;
const chordBody=/^[A-H](?:#|b)?(?:maj|min|dim|aug|sus|add|m)?\d*(?:sus\d*)?(?:[#b\-]\d*)?[+]?(?:\/(?:[A-H](?:#|b)?|\d+))?(?:\((?:[IVX]+|\d+)\))?$/i;
const chordFiller=/^(?:[IVX]+[\^v]*|\d[\d()]*\**|x+[\d()]*|[*\-~.^'`\\/]+|\d*\|[-\d|xhbrp~()]*\|?)$/i;
let wakeLock=null;

function openDb(){return new Promise((resolve,reject)=>{const request=indexedDB.open(DB_NAME,DB_VERSION);request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('songs'))db.createObjectStore('songs',{keyPath:'id'});if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta',{keyPath:'key'})};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
async function dbGet(store,key){const db=await openDb();return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function dbPut(store,value){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function dbGetAll(store){const db=await openDb();return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)})}
async function dbPutAll(store,values){if(!values.length)return;const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite'),os=tx.objectStore(store);for(const value of values)os.put(value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
async function dbDelete(store,key){const db=await openDb();return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.objectStore(store).delete(key);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}
function persist(){localStorage.setItem('chords-settings',JSON.stringify(settings))}
function persistLocalEdits(){localStorage.setItem('chords-local-edits',JSON.stringify(localEdits))}
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('show'),2400)}
function normalize(value){return value.toLowerCase().replace(/ё/g,'е')}
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function plural(n,a,b,c){const n10=n%10,n100=n%100;return n10===1&&n100!==11?a:n10>=2&&n10<=4&&(n100<12||n100>14)?b:c}
function groups(){const map=new Map();for(const song of state.songs){if(!map.has(song.artist))map.set(song.artist,[]);map.get(song.artist).push(song)}return[...map].sort((a,b)=>a[0].localeCompare(b[0],'ru'))}
const songBar = $('statusBand');
let lastSongY = 0;
window.addEventListener('scroll', () => {
  if (!songBar.classList.contains('song-toolbar') || $('menuBtn').classList.contains('open')) return;
  const maxY = document.documentElement.scrollHeight - window.innerHeight;
  const y = Math.max(0, Math.min(window.scrollY, maxY));
  if (y === lastSongY) return;
  songBar.classList.toggle('song-bar-hidden', y > lastSongY && y >= songBar.offsetHeight);
  lastSongY = y;
}, { passive: true });
songBar.addEventListener('focusin', () => songBar.classList.remove('song-bar-hidden'));

function setHeader(title,back=false){
  lastSongY = 0;
  songBar.classList.remove('song-bar-hidden');
  $('pageTitle').textContent=title;$('backBtn').classList.toggle('hidden',!back&&!songBar.classList.contains('song-toolbar'))}
function row(icon,title,meta,onClick){const button=document.createElement('button');button.className='artist-row';button.innerHTML=`<span class="row-icon">${icon}</span><span class="row-copy"><span class="row-title">${escapeHtml(title)}</span><span class="row-meta">${escapeHtml(meta)}</span></span><span class="chevron">›</span>`;button.onclick=onClick;return button}
function setSongChrome(show){
  if($('adjustPanel').open)$('adjustPanel').close();
  const header=document.querySelector('.topbar');
  const back=$('backBtn');
  (show ? songBar : header).prepend(back);
  (show ? songBar : header.querySelector('.header-actions')).append($('menuBtn'));
  header.classList.toggle('hidden',show);
  songBar.classList.remove('song-bar-hidden');
  songBar.classList.toggle('song-toolbar',show);
  $('scrollDock').classList.toggle('hidden',!show);
  lastSongY=0;
}
function syncVisualViewport(){const vv=window.visualViewport;
  document.documentElement.style.setProperty('--vv-left',(vv?.offsetLeft||0)+'px');
  document.documentElement.style.setProperty('--vv-width',(vv?.width||document.documentElement.clientWidth)+'px');
  const height=Math.max(1,Math.round(vv?.height||window.innerHeight||document.documentElement.clientHeight||0));const top=Math.max(0,Math.round(vv?.offsetTop||0));const bottom=Math.max(0,Math.round((window.innerHeight||height)-(top+height)));document.documentElement.style.setProperty('--vv-height',height+'px');document.documentElement.style.setProperty('--vv-top',top+'px');document.documentElement.style.setProperty('--vv-bottom',bottom+'px');document.documentElement.classList.toggle('editor-compact',height<640)}
function bindVisualViewport(){syncVisualViewport();window.addEventListener('resize',syncVisualViewport);window.visualViewport?.addEventListener('resize',syncVisualViewport);window.visualViewport?.addEventListener('scroll',syncVisualViewport)}
function showLibrary(){stopScroll();state.song=null;$('songView').classList.add('hidden');setSongChrome(false);$('libraryView').classList.remove('hidden');closeAppMenu();updatePublishStatus();renderLibrary();window.scrollTo(0,state.artist?artistSongsScrollY:artistsScrollY)}
function draftRow(draft){const wrap=document.createElement('div');wrap.className='draft-row';const main=document.createElement('button');main.type='button';main.className='row-main';const status=draft.status==='sent'?'Отправлено':'Не отправлено';main.innerHTML=`<span class="row-icon">${escapeHtml((draft.artist.trim()[0]||'♪').toUpperCase())}</span><span class="row-copy"><span class="row-title">${escapeHtml(draft.title)}</span><span class="row-meta">${escapeHtml(draft.artist)} · ${status}</span></span>`;main.onclick=()=>openDraft(draft);const send=document.createElement('button');send.type='button';send.className='send-draft-btn';send.textContent=draft.status==='sending'?'Отправка':draft.status==='sent'?'Отправлено':'Отправить';send.disabled=draft.status!=='saved'||sendingDrafts.has(draft.id);send.onclick=event=>{event.stopPropagation();sendDraft(draft.id)};wrap.append(main,send);return wrap}
function renderLibrary(){forgetPublishedDrafts();const query=normalize($('searchInput').value.trim()),list=$('libraryList');list.innerHTML='';const appendDrafts=items=>{for(const draft of items)list.append(draftRow(draft))};if(query){state.view='search';setHeader('Поиск');const matches=state.songs.filter(s=>normalize(`${s.artist} ${s.title}`).includes(query));const draftMatches=drafts.filter(d=>normalize(`${d.artist} ${d.title}`).includes(query));$('summaryText').textContent=`Найдено: ${matches.length+draftMatches.length}`;appendDrafts(draftMatches);for(const song of matches)list.append(row('♪',song.title,song.artist,()=>openSong(song)));if(!matches.length&&!draftMatches.length)list.innerHTML='<div class="empty">Ничего не найдено</div>';return}if(state.artist){state.view='songs';setHeader(state.artist,true);const songs=state.songs.filter(s=>s.artist===state.artist);const mine=drafts.filter(d=>d.artist===state.artist);const count=songs.length+mine.length;$('summaryText').textContent=`${count} ${plural(count,'песня','песни','песен')}`;appendDrafts(mine);for(const song of songs)list.append(row(favorites.has(song.id)?'★':'♪',song.title,favorites.has(song.id)?'В избранном':'Открыть аккорды',()=>openSong(song)));return}state.view='artists';setHeader('Аккорды');const all=groups();$('summaryText').textContent=`${state.songs.length} ${plural(state.songs.length,'песня','песни','песен')} · ${all.length} исполнителей`;appendDrafts(drafts);for(const[artist,songs]of all)list.append(row(artist[0].toUpperCase(),artist,`${songs.length} ${plural(songs.length,'песня','песни','песен')}`,()=>{rememberNavScroll();artistSongsScrollY=0;state.artist=artist;renderLibrary();window.scrollTo(0,0);pushNav({view:'artist',artist,scrollY:0})}))}
function isTabLine(line){return /^\s*[A-Ha-h]\|/.test(line)}
function latinizeChordNotes(value){return String(value).replace(/[АаВвСсЕеНн]/g,ch=>CHORD_NOTE_LATIN[ch]||ch)}
function chordPartCore(part){let core=String(part).replace(/^[\|:,\[\]{}'`]+|[\|:,\[\]{}'`]+$/g,'');const ok=value=>chordBody.test(value)||chordFiller.test(value);if(ok(core))return core;if(core.startsWith('(')&&ok(core.slice(1)))return core.slice(1);if(core.endsWith(')')&&ok(core.slice(0,-1)))return core.slice(0,-1);if(core.startsWith('(')&&core.endsWith(')')&&ok(core.slice(1,-1)))return core.slice(1,-1);return core}
function chordNotationOnly(line){return line.replace(/(^|\s)(?:Вступление|Проигрыш|Соло|Intro|Outro|Solo)\s*:\s*/gi,'$1').replace(/\((?:outro|hold)\)/gi,'').replace(/(^|\s)(?:stop|hold)(?=\s|$)/gi,'$1').replace(/\}\s*(?:x\s*)?\d+\s*(?:раза?)?/gi,'').replace(/(^|\s)\d+\s*раза?(?=\s|$)/gi,'$1')}
function isChordLine(line){if(isTabLine(line))return false;const trimmed=chordNotationOnly(line).trim();if(!trimmed||trimmed.length>=100)return false;const parts=latinizeChordNotes(trimmed).split(/\s+/).filter(Boolean);if(!parts.length)return false;let hasChord=false;for(const part of parts){const core=chordPartCore(part);if(!core)continue;if(chordBody.test(core)){hasChord=true;continue}if(chordFiller.test(core))continue;return false}return hasChord}
function alignedSongLines(text){const lines=text.split('\n'),first=lines.findIndex(line=>line.trim());if(first>=0&&isChordLine(lines[first])&&!/^\s/.test(lines[first])){const next=lines.slice(first+1).find(line=>line.trim()),indent=next?.match(/^\s+/)?.[0];if(indent)lines[first]=indent+lines[first]}return lines}
function transposeChord(token,steps){const match=latinizeChordNotes(token).match(chordToken);if(!match)return token;const key=match[1].toUpperCase()+match[2],index=NOTE_INDEX[key];if(index===undefined)return token;let suffix=match[3];suffix=suffix.replace(/\/([A-H])([#b]?)/gi,(_,n,a)=>'/'+NOTES_SHARP[(NOTE_INDEX[n.toUpperCase()+a]+steps+120)%12]);return NOTES_SHARP[(index+steps+120)%12]+suffix}
function renderChordLine(line){return line.replace(/\S+/g,part=>{const latin=latinizeChordNotes(part),chord=chordPartCore(latin);if(!chordBody.test(chord))return escapeHtml(part);const start=latin.indexOf(chord);if(start<0)return escapeHtml(part);const changed=transposeChord(chord,state.transpose);return`${escapeHtml(part.slice(0,start))}<button class="song-chord" type="button" data-chord="${escapeHtml(changed)}" aria-label="Показать аппликатуры ${escapeHtml(changed)}">${escapeHtml(changed)}</button>${escapeHtml(part.slice(start+chord.length))}`})}
function renderSongLine(line){
  if(isTabLine(line))return `<div class="song-line tab-line">${escapeHtml(line)||' '}</div>`;
  if(isChordLine(line))return `<div class="song-line chord-line">${renderChordLine(line)||' '}</div>`;
  return `<div class="song-line">${escapeHtml(line)||' '}</div>`;
}

// Group source lines without changing their text, chord offsets or editor data.
function compactRows(lines){
  const rows=[];
  let pair=null;
  const section=/^\s*(?:\[|(?:\d+[.)]?\s*)?(?:куплет|припев|бридж|переход|вступление|проигрыш|соло|кода|финал|verse|chorus|bridge|intro|outro|solo)(?:\s|:|$))/i;
  function lyric(line){
    return line?.trim() && !isTabLine(line) && !isChordLine(line) &&
      !section.test(line) && !/^\s*[-–—=*|]+\s*$/.test(line);
  }
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    let unit;
    if(isChordLine(line)&&!section.test(line)&&lyric(lines[i+1])){
      unit=[line,lines[++i]];
    }else if(lyric(line)){
      unit=[line];
    }else{
      pair=null;
      rows.push([[line]]);
      continue;
    }
    if(!pair){
      pair=[unit];
      rows.push(pair);
    }else{
      pair.push(unit);
      pair=null;
    }
  }
  return rows;
}

function renderSongText(){
  syncPanelValues();
  const lines=alignedSongLines(state.song.text);
  const compact=!!settings.compactLines;
  const content=$('songContent');
  const group=unit=>unit.map(renderSongLine).join('');
  $('compactBtn').setAttribute('aria-pressed',String(compact));
  $('compactLabel').textContent=compact?'Компактный':'Классический';
  content.classList.toggle('compact-lines',compact);
  content.innerHTML=compact ? compactRows(lines).map(row=>{
    if(row.length===1)return group(row[0]);
    const units=row.map(unit=>`<div class="song-phrase">${group(unit)}</div>`).join('');
    return `<div class="song-pair">${units}</div>`;
  }).join('') : group(lines);
  $('transposeValue').textContent=state.transpose>0?`+${state.transpose}`:state.transpose;
}


// Аппликатуры читаются из локального файла; полная база заранее сохраняется service worker для офлайн-режима.
let chordDatabasePromise=null,chordDialogPositions=[],chordDialogIndex=0,chordDialogSymbol='',chordDialogNotice='',chordDialogButton=null,chordDialogOverflow='';
const CHORD_DB_KEYS=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
function loadChordDatabase(){if(!chordDatabasePromise)chordDatabasePromise=fetch('guitar-chords.json').then(response=>{if(!response.ok)throw new Error('База аппликатур недоступна');return response.json()}).catch(error=>{chordDatabasePromise=null;throw error});return chordDatabasePromise}
function dbNote(note){const match=note.match(/^([A-H])([#b]?)$/i);if(!match)return null;const value=NOTE_INDEX[match[1].toUpperCase()+match[2]];return value===undefined?null:CHORD_DB_KEYS[value]}
function chordEntries(database,symbol){const match=symbol.match(/^([A-H])([#b]?)(.*)$/i);if(!match)return[];const key=dbNote(match[1]+match[2]);if(!key)return[];let suffix=match[3];if(!suffix||suffix==='maj')suffix='major';else if(suffix==='m'||suffix==='min')suffix='minor';suffix=suffix.replace(/\/([A-H])([#b]?)/gi,(_,letter,accidental)=>'/'+(dbNote(letter+accidental)||letter+accidental));return(database.chords[key.replace('#','sharp')]||[]).find(entry=>entry.suffix===suffix)?.positions||[]}
function lookupChord(database,symbol){
  let normalized=symbol.replace(/\((?:[IVX]+|\d+)\)$/i,''),notice=normalized!==symbol?'Помета позиции из текста не учитывается.':'';
  normalized=normalized.replace(/^([A-H])m#(?=\/|$|\d)/i,'$1#m').replace(/^([A-H])m?sus([24])$/i,'$1sus$2').replace(/^([A-H][#b]?)M$/,'$1maj').replace(/7-5$/i,'7b5');
  if(normalized!==symbol&&!notice)notice=`Показаны варианты для ${normalized}.`;
  let positions=chordEntries(database,normalized);
  if(!positions.length&&normalized.includes('/')){const main=normalized.split('/')[0];positions=chordEntries(database,main);if(positions.length)notice=`Схемы с указанным басом нет. Показаны варианты ${main} без него.`}
  return{positions,notice};
}
function chordBarres(position){return(position.barres||[]).filter(barre=>position.frets.filter(fret=>fret===barre).length>=2)}
function chordPositionName(position){const base=position.baseFret||1,barre=chordBarres(position)[0];if(barre)return`Баррэ на ${base+barre-1}-м ладу`;if(base===1)return position.frets.includes(0)?'Открытая позиция':'Позиция у порожка';return`Позиция с ${base}-го лада`}
function chordPositionCode(position){return position.frets.map(fret=>fret<0?'x':fret===0?'0':String((position.baseFret||1)+fret-1)).join(' ')}
function chordPositionInstruction(position){const barre=chordBarres(position)[0];if(barre)return`Указательным пальцем зажмите струны на ${position.baseFret+barre-1}-м ладу. Остальные пальцы поставьте по схеме.`;return position.frets.includes(0)?'Поставьте пальцы по схеме. Струны с символом × не играйте, ○ оставьте открытыми.':'Поставьте пальцы по схеме. Струны с символом × не играйте.'}
function drawChordDiagram(position){
  const x=string=>50+string*42,y=fret=>64+(fret-.5)*52,base=position.baseFret||1;
  let svg='';
  for(let fret=0;fret<=4;fret++)svg+=`<line x1="50" y1="${64+fret*52}" x2="260" y2="${64+fret*52}" stroke="#69728b" stroke-width="${fret===0&&base===1?6:2}"/>`;
  for(let string=0;string<6;string++)svg+=`<line x1="${x(string)}" y1="64" x2="${x(string)}" y2="272" stroke="#69728b" stroke-width="2"/>`;
  if(base!==1)svg+=`<text x="23" y="95" text-anchor="middle" fill="var(--accent)" font-size="20" font-weight="800">${base}</text>`;
  position.frets.forEach((fret,string)=>{if(fret<=0)svg+=`<text x="${x(string)}" y="48" text-anchor="middle" font-size="26" font-weight="700" fill="var(--accent)">${fret===0?'○':'×'}</text>`});
  const drawnBarres=new Set();
  for(const barre of chordBarres(position)){const strings=position.frets.map((fret,index)=>fret===barre?index:-1).filter(index=>index>=0);drawnBarres.add(barre);const first=strings[0],last=strings.at(-1),left=x(first)-11,width=x(last)-x(first)+22;svg+=`<rect x="${left}" y="${y(barre)-16}" width="${width}" height="32" rx="16" fill="var(--accent)"/><text x="${left+width/2}" y="${y(barre)+7}" text-anchor="middle" fill="white" font-size="21" font-weight="800">${position.fingers[first]||1}</text>`}
  position.frets.forEach((fret,string)=>{if(fret<=0||drawnBarres.has(fret))return;const finger=position.fingers[string];svg+=`<circle cx="${x(string)}" cy="${y(fret)}" r="18" fill="var(--accent)"/>${finger?`<text x="${x(string)}" y="${y(fret)+7}" text-anchor="middle" fill="white" font-size="21" font-weight="800">${finger}</text>`:''}`});
  ['E','A','D','G','B','e'].forEach((label,string)=>svg+=`<text x="${x(string)}" y="305" text-anchor="middle" fill="#5a637c" font-size="20" font-weight="700">${label}</text>`);
  $('chordDiagram').innerHTML=svg;
}
function renderChordDialog(){
  const position=chordDialogPositions[chordDialogIndex];
  $('chordDialogMessage').classList.toggle('hidden',!!position);
  $('chordDiagramCard').classList.toggle('hidden',!position);
  $('chordInstruction').classList.toggle('hidden',!position);
  $('chordPager').classList.toggle('hidden',!position);
  $('chordLegend').classList.toggle('hidden',!position);
  if(!position)return;
  $('chordPositionName').textContent=chordPositionName(position);
  $('chordFretCode').textContent=chordPositionCode(position);
  $('chordInstruction').textContent=[chordDialogNotice,chordPositionInstruction(position)].filter(Boolean).join(' ');
  $('chordCounter').textContent=`${chordDialogIndex+1} / ${chordDialogPositions.length}`;
  $('chordPrev').disabled=$('chordNext').disabled=chordDialogPositions.length<2;
  $('chordDiagram').setAttribute('aria-label',`Аккорд ${chordDialogSymbol}, ${chordPositionName(position)}, ${chordPositionCode(position)}`);
  drawChordDiagram(position);
}
async function openChordDialog(symbol,button){
  stopScroll();chordDialogSymbol=symbol;chordDialogNotice='';chordDialogButton=button;chordDialogPositions=[];chordDialogIndex=0;
  $('chordDialogTitle').textContent=symbol;$('chordDialogMessage').textContent='Загружаю аппликатуры…';renderChordDialog();
  chordDialogOverflow=document.body.style.overflow;document.body.style.overflow='hidden';$('chordDialog').classList.remove('hidden');$('chordDialogClose').focus();
  try{const database=await loadChordDatabase();if($('chordDialog').classList.contains('hidden')||chordDialogSymbol!==symbol)return;const found=lookupChord(database,symbol);chordDialogPositions=found.positions;chordDialogNotice=found.notice;if(!chordDialogPositions.length)$('chordDialogMessage').textContent='Для этого обозначения пока нет готовой аппликатуры в локальной базе.';renderChordDialog()}
  catch{if(!$('chordDialog').classList.contains('hidden')&&chordDialogSymbol===symbol)$('chordDialogMessage').textContent='Не удалось загрузить базу аппликатур. Попробуйте открыть аккорд ещё раз.'}
}
function closeChordDialog(){if($('chordDialog').classList.contains('hidden'))return;$('chordDialog').classList.add('hidden');document.body.style.overflow=chordDialogOverflow;if(chordDialogButton?.isConnected)chordDialogButton.focus();chordDialogButton=null}
function moveChordDialog(step){if(!chordDialogPositions.length)return;chordDialogIndex=(chordDialogIndex+step+chordDialogPositions.length)%chordDialogPositions.length;renderChordDialog()}
function songSource(song){return song.source||`${song.artist} - ${song.title}.txt`}
function localEditFor(song){const edit=song&&localEdits[song.id];if(!edit?.text)return null;if(edit.source&&edit.source!==songSource(song))return null;return edit}
function adoptLibraryIdentity(oldCatalog,catalog){const ids=new Set(catalog.songs.map(song=>song.id));let editsChanged=false;for(const key of Object.keys(localEdits)){const song=catalog.songs.find(item=>item.id===key);if(!song||(localEdits[key].source&&localEdits[key].source!==songSource(song))){delete localEdits[key];editsChanged=true}}if(editsChanged)persistLocalEdits();const oldById=new Map((oldCatalog?.songs||[]).map(song=>[String(song.id),song])),bySource=new Map(catalog.songs.map(song=>[song.source,song])),kept=[];let favChanged=false;for(const id of favorites){if(ids.has(id)){kept.push(id);continue}favChanged=true;const next=bySource.get(oldById.get(String(id))?.source);if(next)kept.push(next.id)}if(favChanged){favorites=new Set(kept);localStorage.setItem('chords-favorites',JSON.stringify(kept))}let pendingChanged=false;for(const key of Object.keys(pendingPublish)){if(!ids.has(key)){delete pendingPublish[key];pendingChanged=true}}if(pendingChanged)persistPending()}
function lyricsKey(text){return normalizeSongText(text)}
function normalizeSongText(text){return String(text||'').replace(/\r\n?/g,'\n').replace(/^\n+/,'').replace(/\n+$/,'')}
function lyricsMatch(a,b){return lyricsKey(a)===lyricsKey(b)}
async function openSong(song,options={}){let stored=await dbGet('songs',song.id);if(!stored?.text&&navigator.onLine){await syncLibrary(false);stored=await dbGet('songs',song.id)}const fallback=localEditFor(song);if(!stored?.text&&!fallback?.text){toast('Песня ещё не загружена на устройство');return}if(!options.skipHistory)rememberNavScroll();state.song={...song,text:fallback?.text||stored.text,originalText:stored?.originalText||stored?.text||'',localEdit:!!fallback||!!stored.localEdit};state.transpose=0;$('libraryView').classList.add('hidden');$('songView').classList.remove('hidden');setSongChrome(true);$('songArtist').textContent=song.artist;$('songTitle').textContent=song.title;setHeader(song.artist,true);closeAppMenu();if(pendingPublish[song.id]&&lyricsMatch(state.song.text,state.song.originalText))clearPending(song.id);updateLocalEditStatus();updatePublishStatus();updatePublishWait();renderSongText();window.scrollTo(0,0);if(!options.skipHistory)pushNav({view:'song',artist:song.artist,id:song.id})}
function updateLocalEditStatus(){$('localEditStatus').classList.toggle('hidden',!state.song?.localEdit)}
function updatePublishWait(){const pending=!!(state.song&&pendingPublish[state.song.id]);$('publishWaitStatus').classList.toggle('hidden',!pending);$('updateBtn').classList.toggle('active',hasPending())}
function isSongSynced(){
  const song=state.song;
  return !song || !song.originalText || lyricsMatch(song.text,song.originalText);
}
function updatePublishStatus(){
  const btn=$('publishSongBtn'), song=state.song;
  btn.classList.toggle('hidden',!song);
  if(!song)return;
  const draft=song.draft && drafts.find(item=>item.id===song.id);
  const pending=song.draft
    ? draft?.status==='sending'||sendingDrafts.has(song.id)
    : publishing===song.id||!!pendingPublish[song.id];
  const synced=song.draft ? draft?.status==='sent' : isSongSynced();
  const status=pending?'pending':synced?'synced':song.draft?'draft':'dirty';
  for(const key of ['pending','synced','draft','dirty'])btn.classList.toggle(key,key===status);
  btn.disabled=!auth.allowed||!!publishing||pending||synced||!!(song.draft&&!draft);
  const label=pending?'Отправка':synced?(song.draft?'Отправлено':'На сайте'):song.draft?'Черновик':'Изменено';
  $('publishLabel').textContent=label;
  btn.title=btn.disabled?label:'Опубликовать в GitHub';
  btn.setAttribute('aria-label',btn.disabled?label:label+'. '+btn.title);
}
function openEditor(){if(state.song.draft&&(sendingDrafts.has(state.song.id)||drafts.find(d=>d.id===state.song.id)?.status==='sent'))return;if(publishing===state.song.id||pendingPublish[state.song.id]){toast("Дождитесь обновления каталога");return}syncVisualViewport();$('songEditor').value=state.song.text;$('editorTitle').textContent=state.song.title;$('editorDialog').classList.remove('hidden');document.body.style.overflow='hidden';pushNav({view:'editor'});setTimeout(()=>{syncVisualViewport();$('songEditor').focus()},50)}
function closeEditor(fromHistory){$('editorDialog').classList.add('hidden');if($('addSongDialog').classList.contains('hidden')&&$('signInDialog').classList.contains('hidden'))document.body.style.overflow='';if(!fromHistory&&history.state?.view==='editor')history.back()}
async function saveLocalEdit(){const text=normalizeSongText($('songEditor').value);if(!text.trim()){toast('Текст песни не может быть пустым');return}try{
  if(state.song.draft){
    const draft=drafts.find(d=>d.id===state.song.id);
    if(!draft||draft.status!=='saved')return;
    draft.text=text;persistDrafts();state.song.text=text;renderSongText();closeEditor();return;
  }
  const record=await dbGet('songs',state.song.id),originalText=record?.originalText||record?.text||state.song.text;if(record&&lyricsMatch(text,originalText)){
  delete localEdits[state.song.id];
  persistLocalEdits();
  await dbPut('songs',{...record,id:state.song.id,originalText,text:originalText,localEdit:false});
  Object.assign(state.song,{text:originalText,originalText,localEdit:false});
  renderSongText();updateLocalEditStatus();updatePublishStatus();closeEditor();toast('Нет изменений');return;
}localEdits[state.song.id]={text,updatedAt:Date.now(),source:songSource(state.song)};persistLocalEdits();await dbPut('songs',{...record,id:state.song.id,version:state.song.version,originalText,text,localEdit:true,source:songSource(state.song)});const saved=await dbGet('songs',state.song.id);if(saved?.text!==text)throw new Error('Проверка сохранения не пройдена');state.song.text=text;state.song.localEdit=true;renderSongText();updateLocalEditStatus();updatePublishStatus();closeEditor();toast('Сохранено на этом устройстве')}catch{toast('Не удалось сохранить. Проверьте доступ к хранилищу')}}
async function restoreOriginal(){try{const record=await dbGet('songs',state.song.id);if(!record?.originalText){toast('Исходный текст не найден');return}delete localEdits[state.song.id];persistLocalEdits();await dbPut('songs',{...record,text:record.originalText,localEdit:false});state.song.text=record.originalText;state.song.localEdit=false;$('songEditor').value=record.originalText;renderSongText();updateLocalEditStatus();updatePublishStatus();closeEditor();toast('Исходный текст восстановлен')}catch{toast('Не удалось восстановить исходный текст')}}
const isAndroid=/Android/i.test(navigator.userAgent);
let navQuiet=false,lastBack=0,leavingApp=false,artistsScrollY=0,artistSongsScrollY=0;
function appAtRoot(){return !state.song&&!state.artist&&!($('searchInput').value||'').trim()&&$('editorDialog').classList.contains('hidden')&&$('addSongDialog').classList.contains('hidden')&&$('signInDialog').classList.contains('hidden')}
function exitDialogOpen(){return !$('exitDialog').classList.contains('hidden')}
function isInnerView(data){return ['artist','song','editor','add','signin'].includes(data?.view)}
function reinforceTrap(count=2){if(!isAndroid||leavingApp)return;for(let i=0;i<count;i++)history.pushState({view:'artists',trap:1,depth:(history.state?.depth||0)+1},'')}
let exitGuardUntil=0,swipeClickUntil=0;
function guardExit(){exitGuardUntil=Date.now()+320}
function exitGuarded(){return Date.now()<exitGuardUntil}
function showExitDialog(){if(!isAndroid||exitDialogOpen())return;syncVisualViewport();$('exitDialog').classList.remove('hidden');guardExit()}
function hideExitDialog(){$('exitDialog').classList.add('hidden')}
function dismissExitDialog(){if(!exitDialogOpen()||exitGuarded())return;hideExitDialog();guardExit()}
let exitTimer;
function finishExit(){
  clearTimeout(exitTimer);
  leavingApp=false;
  if(!document.hidden)toast('Для выхода нажмите системную кнопку «Назад»');
}
function leaveApp(){
  if(leavingApp)return;
  hideExitDialog();
  leavingApp=true;
  // Android may refuse to close a standalone window opened by the launcher.
  try{window.close()}catch{}
  if(window.closed)return;
  const nav=window.navigation;
  let steps=history.state?.depth||0;
  if(nav?.currentEntry){
    const entries=nav.entries();
    const index=nav.currentEntry.index;
    steps=0;
    while(entries[index-steps-1]?.sameDocument)steps++;
  }
  exitTimer=setTimeout(finishExit,800);
  if(steps>0)history.go(-steps);
  else finishExit();
}
function rememberNavScroll(){const top=window.scrollY;if(!state.song){if(state.artist)artistSongsScrollY=top;else artistsScrollY=top}history.replaceState({...history.state,scrollY:top},'')}
function pushNav(view){if(navQuiet)return;history.pushState({...view,depth:(history.state?.depth||0)+1},'')}
function goBack(){if(exitDialogOpen()){dismissExitDialog();return}if(exitGuarded())return;const now=Date.now();if(now-lastBack<450)return;const dialog=!$('editorDialog').classList.contains('hidden')||!$('addSongDialog').classList.contains('hidden')||!$('signInDialog').classList.contains('hidden');const inside=dialog||!!state.song||!!state.artist||!!($('searchInput').value||'').trim();if(!inside){if(isAndroid)showExitDialog();return}lastBack=now;if(history.state?.view&&history.state.view!=='artists')history.back();else if(!$('editorDialog').classList.contains('hidden'))closeEditor(true);else if(!$('addSongDialog').classList.contains('hidden'))closeAddSong(true);else if(!$('signInDialog').classList.contains('hidden'))closeSignIn(true);else if(state.song)showLibrary();else if(state.artist){state.artist=null;renderLibrary();window.scrollTo(0,artistsScrollY)}else{$('searchInput').value='';renderLibrary()}}
async function restoreNav(data){navQuiet=true;try{const view=data?.view||'artists';if(view==='editor'||view==='add'||view==='signin')return;if(!$('editorDialog').classList.contains('hidden'))closeEditor(true);if(!$('addSongDialog').classList.contains('hidden'))closeAddSong(true);if(!$('signInDialog').classList.contains('hidden'))closeSignIn(true);if(view==='song'){const draft=drafts.find(item=>item.id===data.id);if(draft){openDraft(draft,{skipHistory:true});return}const song=state.songs.find(item=>String(item.id)===String(data.id));if(song)await openSong(song,{skipHistory:true});return}stopScroll();state.song=null;state.artist=view==='artist'?data.artist||null:null;$('songView').classList.add('hidden');setSongChrome(false);$('libraryView').classList.remove('hidden');renderLibrary();updatePublishStatus();const savedY=Number(data?.scrollY);window.scrollTo(0,Number.isFinite(savedY)?Math.max(0,savedY):view==='artist'?artistSongsScrollY:artistsScrollY)}finally{navQuiet=false}}
function setTranspose(delta){state.transpose=Math.max(-11,Math.min(11,state.transpose+delta));renderSongText()}
function setFont(delta){const size=Math.max(8,Math.min(30,(settings.fontSize||18)+delta));settings.fontSize=size;document.documentElement.style.setProperty('--song-size',size+'px');$('fontValue').textContent=size;syncPanelValues();persist()}
function setSpeed(value){const range=$('speedRange'),speed=Math.max(Number(range.min),Math.min(Number(range.max),Math.round(Number(value)||1)));range.value=speed;$('speedValue').textContent=speed;settings.speed=String(speed);persist()}
function updateScrollToggle(){const button=$('scrollToggle'),label=state.scrolling?'Остановить автопрокрутку':'Включить автопрокрутку';$('scrollDock').classList.toggle('scrolling',state.scrolling);button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(state.scrolling));button.title=label}
function stopScroll(){state.scrolling=false;cancelAnimationFrame(state.scrollFrame);updateScrollToggle();state.lastTime=0;state.scrollCarry=0}
function tick(time){if(!state.scrolling)return;if(state.lastTime){const speed=Number($('speedRange').value);state.scrollCarry+=(time-state.lastTime)*speed/220;const pixels=Math.floor(state.scrollCarry);if(pixels){window.scrollBy(0,pixels);state.scrollCarry-=pixels}}state.lastTime=time;if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2){stopScroll();return}state.scrollFrame=requestAnimationFrame(tick)}
function toggleScroll(){if(state.scrolling)stopScroll();else{state.scrolling=true;updateScrollToggle();state.lastTime=0;state.scrollCarry=0;state.scrollFrame=requestAnimationFrame(tick)}}
function applySettings(){const theme=settings.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');document.documentElement.dataset.theme=theme;
  $('themeValue').textContent=theme==='dark'?'Тем.':'Свет.';
  $('themeBtn').setAttribute('aria-label',theme==='dark'?'Тема тёмная. Включить светлую':'Тема светлая. Включить тёмную');
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.documentElement.style.setProperty('--song-size',(settings.fontSize||18)+'px');$('fontValue').textContent=settings.fontSize||18;$('speedRange').value=settings.speed||1;$('speedValue').textContent=$('speedRange').value;applyAccent(settings.accent||'blue');updateWakeButton()}
function renderAccentMenu(){$('accentMenu').innerHTML=ACCENTS.map(a=>`<button type="button" class="accent-swatch" role="menuitemradio" data-accent="${a.id}" style="--swatch:${a.color}" title="${a.name}" aria-label="${a.name}"></button>`).join('')}
function closeAccentMenu(){$('accentMenu').classList.add('hidden');$('accentBtn').classList.remove('on');$('accentBtn').setAttribute('aria-expanded','false')}
function toggleAccentMenu(){showPanelChoices(false);const hidden=$('accentMenu').classList.toggle('hidden');$('accentBtn').classList.toggle('on',!hidden);$('accentBtn').setAttribute('aria-expanded',String(!hidden));if(!hidden)$('accentMenu').scrollIntoView({block:'nearest'})}
function closeAppMenu(){
  showPanelChoices(false);
  const menu=$('appMenu');
  if(menu.open)menu.close();
  $('menuBtn').classList.remove('open');
  $('menuBtn').setAttribute('aria-expanded','false');
  closeAccentMenu();
}
function positionPopup(menu,trigger){
  if(!menu.open)return;
  const button=trigger.getBoundingClientRect();
  const width=document.documentElement.clientWidth;
  const adjustment=menu.id==='adjustPanel';
  const center=button.left+button.width/2;
  if(adjustment){
    const space=2*(Math.min(center,width-center)-12);
    menu.style.width=Math.min(236,Math.max(164,space),width-24)+'px';
    menu.style.setProperty('--menu-top','8px');
  }
  const edge=adjustment ? center+menu.offsetWidth/2 : button.right;
  const right=Math.max(12,width-edge);
  menu.style.setProperty('--menu-right',Math.min(right,width-menu.offsetWidth-12)+'px');
  const top=adjustment ? button.top+(button.height-menu.offsetHeight)/2 : button.bottom+4;
  menu.style.setProperty('--menu-top',Math.max(8,Math.min(top,window.innerHeight-(adjustment?menu.offsetHeight+12:100)))+'px');
}
function positionAppMenu(){positionPopup($('appMenu'),$('menuBtn'))}
window.addEventListener('resize',()=>{
  positionAppMenu();
  positionPopup($('offlineInfo'),$('offlineBtn'));
});
function toggleAppMenu(){
  const menu=$('appMenu');
  if(menu.open)return closeAppMenu();
  menu.showModal();
  positionAppMenu();
  menu.scrollTop=0;
  $('menuBtn').classList.add('open');
  $('menuBtn').setAttribute('aria-expanded','true');
}
$('appMenu').addEventListener('cancel',event=>{
  event.preventDefault();
  closeAppMenu();
});
$('appMenu').addEventListener('click',event=>{
  if(event.target!==$('appMenu'))return;
  const box=event.target.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>=box.right||
     event.clientY<box.top||event.clientY>=box.bottom)closeAppMenu();
});
function applyAccent(id){if(id==='olive')id='green';const accent=ACCENTS.find(item=>item.id===id)||ACCENTS[0];settings.accent=accent.id;document.documentElement.style.setProperty('--accent',accent.color);for(const btn of $('accentMenu').children){const on=btn.dataset.accent===accent.id;btn.classList.toggle('selected',on);btn.setAttribute('aria-checked',String(on))}}
function updateWakeButton(){const active=!!settings.keepAwake;$('wakeValue').textContent=active?'Вкл.':'Выкл.';$('wakeBtn').title=active?'Разрешить выключение экрана':'Не выключать экран';$('wakeBtn').setAttribute('aria-label',$('wakeBtn').title)}
function tokenPayload(token){try{const part=String(token||'').split('.')[1];if(!part)return{};const padded=part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=');const json=decodeURIComponent([...atob(padded)].map(c=>'%'+(c.charCodeAt(0).toString(16)).padStart(2,'0')).join(''));return JSON.parse(json)}catch{return{}}}
function tokenUsable(token){const exp=Number(tokenPayload(token).exp||0);return exp*1000>Date.now()+60000}
function applyAuthProfile(){if(!auth.token){auth.name='';auth.picture='';return}const payload=tokenPayload(auth.token);auth.email=auth.email||payload.email||'';auth.name=payload.name||'';auth.picture=payload.picture||''}
function updateAuthUi(){applyAuthProfile();const btn=$('accountBtn'),avatar=$('accountAvatar'),initial=$('accountInitial'),logo=$('accountGoogle'),signedIn=!!auth.token;btn.classList.toggle('signed-in',signedIn);avatar.classList.add('hidden');initial.classList.add('hidden');logo.classList.add('hidden');if(signedIn&&auth.picture){if(avatar.src!==auth.picture)avatar.src=auth.picture;avatar.classList.remove('hidden')}else if(signedIn){const letter=(auth.name||auth.email||'?').trim().charAt(0).toUpperCase();initial.textContent=letter;initial.classList.remove('hidden')}else{avatar.removeAttribute('src');logo.classList.remove('hidden')}btn.title=signedIn?(auth.email?`Выйти (${auth.email})`:'Выйти'):'Войти';btn.setAttribute('aria-label',btn.title);$('newSongBtn').classList.toggle('hidden',!auth.allowed);updatePublishStatus();updatePublishWait()}
function handleAuthError(){saveAuthToken('');auth.email='';auth.name='';auth.picture='';auth.allowed=false;updateAuthUi()}
async function api(path,options={}){if(!API_BASE)throw new Error('no api');const headers={'Content-Type':'application/json',...options.headers};if(auth.token)headers.Authorization='Bearer '+auth.token;const response=await fetch(API_BASE+path,{...options,headers});const data=await response.json().catch(()=>({}));if(response.status===401){handleAuthError();throw new Error(data.error||'Сессия истекла, войдите снова')}if(!response.ok)throw new Error(data.error||'Ошибка запроса');return data}
async function refreshMe(){if(!auth.token){auth.email='';auth.name='';auth.picture='';auth.allowed=false;updateAuthUi();return}try{const me=await api('/me');auth.email=me.email||'';auth.allowed=!!me.allowed;localStorage.setItem('chords-auth-allowed',auth.allowed?'1':'0')}catch{if(!auth.token)return}updateAuthUi()}
function initGoogle(){if(!window.google?.accounts?.id||!GOOGLE_CLIENT_ID)return false;if(initGoogle.ready)return true;google.accounts.id.initialize({client_id:GOOGLE_CLIENT_ID,callback:async response=>{saveAuthToken(response.credential);const quiet=auth.quiet;auth.quiet=false;await refreshMe();closeSignIn(true);if(history.state?.view==='signin')history.back();if(!quiet)toast(!auth.token?'Не удалось проверить аккаунт':auth.allowed?'Вход выполнен':'Этот аккаунт не может менять библиотеку')},auto_select:true,cancel_on_tap_outside:true,use_fedcm_for_prompt:true});initGoogle.ready=true;return true}
function restoreAuth(){if(auth.token&&tokenUsable(auth.token)){refreshMe();return}if(!localStorage.getItem(AUTH_KEY))return;auth.quiet=true;const run=()=>{if(!initGoogle())return false;google.accounts.id.prompt(notification=>{if(notification.isNotDisplayed?.()||notification.isSkippedMoment?.()||notification.isDismissedMoment?.())auth.quiet=false});return true};if(run())return;let n=0;const timer=setInterval(()=>{if(run()||++n>50)clearInterval(timer)},200)}
function waitGoogle(){if(initGoogle())return;let n=0;const timer=setInterval(()=>{if(initGoogle()||++n>50)clearInterval(timer)},200)}
function closeSignIn(fromHistory){$('signInDialog').classList.add('hidden');if($('editorDialog').classList.contains('hidden')&&$('addSongDialog').classList.contains('hidden'))document.body.style.overflow='';if(!fromHistory&&history.state?.view==='signin')history.back()}
function signIn(){if(!initGoogle()){toast('Google ещё загружается');return}$('googleBtn').innerHTML='';$('signInDialog').classList.remove('hidden');document.body.style.overflow='hidden';pushNav({view:'signin'});google.accounts.id.renderButton($('googleBtn'),{type:'standard',theme:'filled_blue',size:'large',text:'signin_with',shape:'pill',locale:'ru',width:280})}
function signOut(){saveAuthToken('');auth.email='';auth.name='';auth.picture='';auth.allowed=false;window.google?.accounts?.id?.disableAutoSelect();updateAuthUi();toast('Вы вышли')}
function openAddSong(){syncVisualViewport();$('addSongArtist').value=state.artist||'';$('addSongName').value='';$('addSongText').value='';$('addSongDialog').classList.remove('hidden');document.body.style.overflow='hidden';pushNav({view:'add'});setTimeout(()=>{syncVisualViewport();$('addSongArtist').focus()},50)}
function closeAddSong(fromHistory){$('addSongDialog').classList.add('hidden');if($('editorDialog').classList.contains('hidden')&&$('signInDialog').classList.contains('hidden'))document.body.style.overflow='';if(!fromHistory&&history.state?.view==='add')history.back()}
async function publishSong({artist,title,text,source}){if(!auth.allowed)throw new Error('Нужен вход');toast('Сохраняю в GitHub…');return api('/songs',{method:'POST',body:JSON.stringify({artist,title,text,source})})}
function publishError(error){if(error.message==='no api')return'API ещё не настроен';if(/вход|истекла/i.test(error.message||''))return error.message||'Сессия истекла, войдите снова';return error.message||'Не удалось сохранить в GitHub'}
async function markSongPublished(song,text){
  const record=await dbGet('songs',song.id);
  if(localEdits[song.id]&&!lyricsMatch(localEdits[song.id].text,text))return;
  await dbPut('songs',{...record,id:song.id,version:song.version,originalText:text,text,localEdit:false});
  delete localEdits[song.id];
  persistLocalEdits();
  if(state.song?.id!==song.id)return;
  Object.assign(state.song,{text,originalText:text,localEdit:false});
  renderSongText();updateLocalEditStatus();updatePublishStatus();
}
function openDraft(draft,options={}){stopScroll();if(!options.skipHistory)rememberNavScroll();state.song={id:draft.id,artist:draft.artist,title:draft.title,text:draft.text,originalText:'',localEdit:true,draft:true};state.transpose=0;$('libraryView').classList.add('hidden');$('songView').classList.remove('hidden');setSongChrome(true);$('songArtist').textContent=draft.artist;$('songTitle').textContent=draft.title;setHeader(draft.artist,true);closeAppMenu();updateLocalEditStatus();updatePublishStatus();updatePublishWait();renderSongText();window.scrollTo(0,0);if(!options.skipHistory)pushNav({view:'song',artist:draft.artist,id:draft.id,draft:true})}
function saveNewSong(){const artist=$('addSongArtist').value.trim(),title=$('addSongName').value.trim(),text=normalizeSongText($('addSongText').value);if(!artist||!title){toast('Укажите исполнителя и название');return}if(!text.trim()){toast('Текст песни не может быть пустым');return}const key=draftKey(artist,title);const existing=drafts.find(item=>draftKey(item.artist,item.title)===key&&item.status!=='sent');if(existing?.status==='sending'){toast('Эта песня уже отправляется');return}if(existing){existing.artist=artist;existing.title=title;existing.text=text;existing.status='saved'}else drafts.unshift({id:`draft:${Date.now()}:${Math.random().toString(36).slice(2,8)}`,artist,title,text,status:'saved'});persistDrafts();closeAddSong();if(state.song)showLibrary();else renderLibrary();toast('Сохранено на устройстве. Нажмите «Отправить» в списке')}
async function sendDraft(id){if(sendingDrafts.has(id))return;const draft=drafts.find(item=>item.id===id);if(!draft||draft.status==='sent'||draft.status==='sending')return;if(!auth.allowed){toast('Нужен вход');return}if(!confirmPublication(draft))return;sendingDrafts.add(id);draft.status='sending';persistDrafts();renderLibrary();if(state.song?.id===id)updatePublishStatus();try{
  const remote=await api('/songs?'+new URLSearchParams({artist:draft.artist,title:draft.title}),{cache:'no-store'});
  if(remote.exists)throw new Error('Песня уже есть в GitHub. Обновите каталог и откройте её для редактирования');
  await publishSong({artist:draft.artist,title:draft.title,text:draft.text});const current=drafts.find(item=>item.id===id);if(current)current.status='sent';persistDrafts();renderLibrary();if(state.song?.id===id)updatePublishStatus();toast('Отправлено в GitHub. Нажмите «Загрузить», когда песня появится в каталоге')}catch(error){const current=drafts.find(item=>item.id===id);if(current&&current.status==='sending')current.status='saved';persistDrafts();renderLibrary();if(state.song?.id===id)updatePublishStatus();toast(publishError(error))}finally{sendingDrafts.delete(id);if(state.song?.id===id)updatePublishStatus()}}
function catalogText(raw,path){
  const text=normalizeSongText(raw);
  const [first,...rest]=text.split('\n');
  const name=path.split('/').pop().replace(/\.txt$/i,'').trim().replace(/_+$/,'');
  return first.trim().replace(/_+$/,'')===name ? normalizeSongText(rest.join('\n')) : text;
}
function confirmPublication(song){
  return window.confirm(`Опубликовать «${song.artist} — ${song.title}» в GitHub? Песня будет доступна на сайте.`);
}
async function publishCurrentSong(){
  const song=state.song;
  if(!song||publishing||pendingPublish[song.id])return;
  if(song.draft)return sendDraft(song.id);
  if(!auth.allowed||isSongSynced())return;
  const text=normalizeSongText(song.text), source=songSource(song);
  if(!text.trim()||!confirmPublication(song))return;
  publishing=song.id;
  updatePublishStatus();
  try{
    const remote=await api('/songs?source='+encodeURIComponent(source),{cache:'no-store'});
    let body=text;
    if(remote.exists){
      const original=catalogText(remote.text,source);
      if(lyricsMatch(original,text)){
        await markSongPublished(song,text);
        toast('Эта версия уже в GitHub');return;
      }
      if(!lyricsMatch(original,song.originalText)){
        toast('В GitHub другая версия. Обновите каталог перед отправкой');return;
      }
      const raw=normalizeSongText(remote.text);
      if(raw!==original)body=raw.slice(0,raw.length-original.length)+text;
    }
    const saved=await publishSong({artist:song.artist,title:song.title,text:body,source});
    if(saved.queued){
      markPending(song.id);
      toast('Отправлено в очередь. Обновите каталог после публикации');
    }else{
      clearPending(song.id);
      await markSongPublished(song,text);
      toast(saved.unchanged?'Эта версия уже в GitHub':'Сохранено в GitHub');
    }
    updatePublishWait();
  }catch(error){toast(publishError(error))}
  finally{publishing=false;updatePublishStatus()}
}
async function requestWakeLock(showMessage=true){if(!('wakeLock'in navigator)){if(showMessage){settings.keepAwake=false;persist();updateWakeButton();toast('Устройство не поддерживает запрет выключения экрана')}return}try{wakeLock=await navigator.wakeLock.request('screen');settings.keepAwake=true;persist();updateWakeButton();wakeLock.addEventListener('release',()=>{wakeLock=null})}catch{if(showMessage){settings.keepAwake=false;persist();updateWakeButton();toast('Не удалось включить запрет выключения экрана')}}}
async function toggleWakeLock(){if(settings.keepAwake){settings.keepAwake=false;persist();await wakeLock?.release();wakeLock=null;updateWakeButton();toast('Экран может выключаться')}else{await requestWakeLock(false);if(settings.keepAwake)toast('Экран не будет гаснуть')}}
async function fetchText(file){const response=await fetch(encodeURI(file),{cache:'no-store'});if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.text()}
async function mapPool(items,limit,fn){const results=new Array(items.length);let cursor=0;const worker=async()=>{while(cursor<items.length){const index=cursor++;results[index]=await fn(items[index],index)}};await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));return results}
async function loadLyricBundle(catalog){try{const response=await fetch(`lyrics.json?v=${encodeURIComponent(catalog.version)}`);if(!response.ok)return null;const bundle=await response.json();if(bundle.version!==catalog.version||!Array.isArray(bundle.songs))return null;return new Map(bundle.songs.map(song=>[song.id,song.text]))}catch{return null}}
let libraryStatus='busy', lastSyncFailed=false;
function setLibraryStatus(status,message){
  libraryStatus=status;
  const button=$('offlineBtn');
  button.dataset.status=status;
  button.title=message;
  button.setAttribute('aria-label','Офлайн-библиотека. '+message);
  $('offlineStatus').textContent=message;
  $('offlineMark').setAttribute('d',{
    ready:'M8 15l3 3 5-6',
    busy:'M12 10v9m-4-4 4 4 4-4',
    warning:'M12 11v4m0 3v.1'
  }[status]);
}
function countDownloaded(songs,records){
  const saved=new Set(records.filter(r=>typeof r.text==='string'&&r.text.trim()).map(r=>r.id));
  return songs.filter(song=>saved.has(song.id)).length;
}
async function refreshOfflineInfo(changed=false,failed=false){
  try{
    const [records,last]=await Promise.all([dbGetAll('songs'),dbGet('meta','lastDownloadedChange')]);
    const total=state.songs.length, count=countDownloaded(state.songs,records);
    const full=count===total && total>0;
    let date=last?.value;
    if(changed&&full&&!failed){
      date=Date.now();
      await dbPut('meta',{key:'lastDownloadedChange',value:date});
    }
    $('offlineCount').textContent=count+' из '+total;
    $('offlineDate').textContent=date ? new Date(date).toLocaleString('ru-RU',{
      day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'
    }) : 'Нет данных';
    lastSyncFailed=failed;
    if(failed)setLibraryStatus('warning','Не удалось обновить библиотеку');
    else if(full)setLibraryStatus('ready','Доступно офлайн');
    else setLibraryStatus('warning',total?'Скачаны не все песни':'Нет скачанных песен');
  }catch{
    $('offlineCount').textContent='—';
    $('offlineDate').textContent='Нет данных';
    setLibraryStatus('warning','Не удалось проверить хранилище');
  }
}
$('offlineBtn').onclick=()=>{
  const info=$('offlineInfo');
  info.showModal();
  positionPopup(info,$('offlineBtn'));
  if(libraryStatus!=='busy')refreshOfflineInfo(false,lastSyncFailed);
};
$('offlineClose').onclick=()=>$('offlineInfo').close();
$('offlineInfo').addEventListener('click',event=>{
  const info=$('offlineInfo');
  if(event.target!==info)return;
  const rect=info.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom)info.close();
});

function downloadedChanges(writes,storedById,oldById,newIds){
  for(const id of oldById.keys())if(!newIds.has(id))return true;
  return writes.some(({id,version,originalText})=>{
    const stored=storedById.get(id);
    return !oldById.has(id)||oldById.get(id).version!==version||!stored?.text||
      (stored.originalText??stored.text)!==originalText;
  });
}
async function syncLibrary(showMessage=true){if(!navigator.onLine){if(showMessage)toast('Нет подключения к интернету');return false}if(showMessage)toast('Проверяю обновления…');setLibraryStatus('busy','Синхронизация…');try{const response=await fetch(`catalog.json?v=${Date.now()}`,{cache:'no-store'});if(!response.ok)throw new Error();const catalog=await response.json(),oldCatalog=(await dbGet('meta','catalog'))?.value;
const initialDownload=!(await dbGet('meta','lastDownloadedChange'))?.value;
let dropped=false;if(showMessage){dropped=discardDeviceLibrary();if(!$('editorDialog').classList.contains('hidden'))closeEditor(true);if(!$('addSongDialog').classList.contains('hidden'))closeAddSong(true)}adoptLibraryIdentity(oldCatalog,catalog);const storedById=new Map((await dbGetAll('songs')).map(song=>[song.id,song])),oldById=new Map((oldCatalog?.songs||[]).map(song=>[song.id,song])),pending=[];for(const song of catalog.songs){const stored=storedById.get(song.id),old=oldById.get(song.id),edited=!!(localEditFor(song)||stored?.localEdit);if(showMessage&&edited)dropped=true;const local=!showMessage&&edited;if(local){if(initialDownload||!stored||stored.version!==song.version)pending.push({song,stored,local:true});continue}if(initialDownload||!old||old.version!==song.version||!stored?.text||edited)pending.push({song,stored,local:false})}let texts=null;if(pending.length){$('offlineStatus').textContent='Загружаю песни…';texts=await loadLyricBundle(catalog);if(!texts){let completed=0;await mapPool(pending,6,async item=>{item.text=(await fetchText(item.song.file)).replace(/\s+$/,'');completed++;$('offlineStatus').textContent=`Загрузка ${completed}/${pending.length}`})}}const writes=[];for(const item of pending){const text=texts?texts.get(item.song.id):item.text;if(typeof text!=='string')throw new Error('Нет текста песни');if(item.local)writes.push({...item.stored,id:item.song.id,version:item.song.version,source:songSource(item.song),text:localEditFor(item.song)?.text||item.stored?.text||text,originalText:text,localEdit:true});else writes.push({id:item.song.id,version:item.song.version,source:songSource(item.song),text,originalText:text,localEdit:false})}if(writes.length)await dbPutAll('songs',writes);const newIds=new Set(catalog.songs.map(song=>song.id));for(const old of oldCatalog?.songs||[])if(!newIds.has(old.id))await dbDelete('songs',old.id);await dbPut('meta',{key:'catalog',value:catalog});for(const id of Object.keys(pendingPublish)){const stored=await dbGet('songs',id);const local=localEdits[id]?.text||stored?.text;if(stored?.originalText&&local&&lyricsMatch(local,stored.originalText)){delete localEdits[id];persistLocalEdits();await dbPut('songs',{...stored,text:stored.originalText,localEdit:false});clearPending(id);if(state.song&&String(state.song.id)===String(id)){state.song.text=stored.originalText;state.song.originalText=stored.originalText;state.song.localEdit=false}}}if(showMessage&&state.song?.draft){stopScroll();state.song=null;$('songView').classList.add('hidden');setSongChrome(false);$('libraryView').classList.remove('hidden')}else if(state.song&&!state.song.draft){const fresh=catalog.songs.find(item=>item.id===state.song.id)||catalog.songs.find(item=>item.source&&item.source===songSource(state.song));if(fresh){const stored=await dbGet('songs',fresh.id),edit=localEditFor(fresh);if(stored?.text||edit?.text){state.song={...fresh,text:edit?.text||stored.text,originalText:stored?.originalText||stored?.text||'',localEdit:!!edit||!!stored?.localEdit};if(!$('songView').classList.contains('hidden')){renderSongText();updateLocalEditStatus();updatePublishStatus()}}}}state.songs=catalog.songs;renderLibrary();updatePublishStatus();updatePublishWait();await refreshOfflineInfo((initialDownload&&writes.length>0)||downloadedChanges(writes,storedById,oldById,newIds));if(showMessage){const parts=[];if(dropped)parts.push('Локальные изменения сброшены');if(pending.length)parts.push(`Обновлено песен: ${pending.length}`);toast(parts.length?parts.join('. '):'У вас последняя версия')}return true}catch{await refreshOfflineInfo(false,true);if(showMessage)toast('Не удалось загрузить обновления');return false}}
async function initialize(){bindVisualViewport();applySettings();persist();updateAuthUi();waitGoogle();restoreAuth();if(settings.keepAwake)requestWakeLock(false);const saved=(await dbGet('meta','catalog'))?.value;if(saved){state.songs=saved.songs;renderLibrary();await refreshOfflineInfo()}else{$('libraryList').innerHTML='<div class="empty">Загружаю песни на устройство…</div>';$('summaryText').textContent=''}if(navigator.onLine)await syncLibrary(false);else if(!saved){await refreshOfflineInfo();setLibraryStatus('warning','Нужен интернет');$('libraryList').innerHTML='<div class="empty">Для первой загрузки библиотеки подключитесь к интернету</div>'}}
$('searchInput').addEventListener('input',renderLibrary);$('backBtn').onclick=goBack;$('transposeDown').onclick=()=>setTranspose(-1);$('transposeUp').onclick=()=>setTranspose(1);$('fontDown').onclick=()=>setFont(-1);$('fontUp').onclick=()=>setFont(1);$('scrollToggle').onclick=toggleScroll;$('speedDown').onclick=()=>setSpeed(Number($('speedRange').value)-1);$('speedUp').onclick=()=>setSpeed(Number($('speedRange').value)+1);$('speedRange').addEventListener('input',event=>setSpeed(event.target.value));$('menuBtn').onclick=toggleAppMenu;$('themeBtn').onclick=()=>{settings.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';applySettings();persist();closeAppMenu()};$('accentBtn').onclick=event=>{event.stopPropagation();toggleAccentMenu()};$('accentMenu').addEventListener('click',event=>{const btn=event.target.closest('[data-accent]');if(!btn)return;applyAccent(btn.dataset.accent);persist();closeAppMenu()});$('wakeBtn').onclick=()=>{toggleWakeLock();closeAppMenu()};$('updateBtn').onclick=()=>{closeAppMenu();syncLibrary(true)};$('editSongBtn').onclick=openEditor;$('publishSongBtn').onclick=publishCurrentSong;$('editorClose').onclick=closeEditor;$('editorCancel').onclick=closeEditor;$('editorSave').onclick=saveLocalEdit;$('restoreSongBtn').onclick=restoreOriginal;$('editorDialog').addEventListener('click',event=>{if(event.target===$('editorDialog'))closeEditor()});$('accountBtn').onclick=()=>auth.token?signOut():signIn();$('accountAvatar').onerror=()=>{auth.picture='';updateAuthUi()};$('signInClose').onclick=closeSignIn;$('signInDialog').addEventListener('click',event=>{if(event.target===$('signInDialog'))closeSignIn()});$('newSongBtn').onclick=openAddSong;$('addSongClose').onclick=closeAddSong;$('addSongCancel').onclick=closeAddSong;$('addSongSave').onclick=saveNewSong;$('addSongDialog').addEventListener('click',event=>{if(event.target===$('addSongDialog'))closeAddSong()});$('exitNo').onclick=hideExitDialog;$('exitYes').onclick=leaveApp;$('exitDialog').addEventListener('click',event=>{if(event.target===$('exitDialog'))hideExitDialog()});document.addEventListener('keydown',event=>{if(event.key!=='Escape'||$('appMenu').open||$('offlineInfo').open||$('adjustPanel').open)return;if(!$('exitDialog').classList.contains('hidden')){hideExitDialog();return}if(!$('editorDialog').classList.contains('hidden'))closeEditor();else if(!$('addSongDialog').classList.contains('hidden'))closeAddSong();else if(!$('signInDialog').classList.contains('hidden'))closeSignIn();else closeAppMenu()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&settings.keepAwake&&!wakeLock)requestWakeLock(false)});
document.addEventListener('pointerdown',()=>{if(settings.keepAwake&&!wakeLock)requestWakeLock(false)});
history.scrollRestoration='manual';
history.replaceState({view:'artists'},'');
if(isAndroid)reinforceTrap(4);
window.addEventListener('popstate',()=>{lastBack=Date.now();if(leavingApp){finishExit();return}const data=history.state||{view:'artists'};if(isAndroid&&exitDialogOpen()){reinforceTrap(2);dismissExitDialog();return}if(isAndroid&&appAtRoot()&&!isInnerView(data)){if(exitGuarded()){reinforceTrap(2);return}showExitDialog();reinforceTrap(2);return}restoreNav(data.trap?{view:'artists',scrollY:data.scrollY}:data)});
let edgeSwipe=null;
document.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse')return;const x=event.clientX,edge=x<=28?'left':x>=innerWidth-28?'right':'';if(!edge){edgeSwipe=null;return}edgeSwipe={x,y:event.clientY,edge}},{passive:true});
document.addEventListener('pointerup',event=>{if(!edgeSwipe)return;const dx=event.clientX-edgeSwipe.x,dy=event.clientY-edgeSwipe.y,fromLeft=edgeSwipe.edge==='left'&&dx>72,fromRight=edgeSwipe.edge==='right'&&dx<-72;edgeSwipe=null;if((fromLeft||fromRight)&&Math.abs(dx)>Math.abs(dy)*1.2){swipeClickUntil=Date.now()+700;goBack()}},{passive:true});
document.addEventListener('click',event=>{if(Date.now()>swipeClickUntil||event.target.closest('#exitYes,#exitNo'))return;event.preventDefault();event.stopPropagation()},{capture:true});
document.addEventListener('pointercancel',()=>{edgeSwipe=null});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js');
$('songContent').addEventListener('click',event=>{const button=event.target.closest('.song-chord');if(button)openChordDialog(button.dataset.chord,button)});
$('chordDialogClose').addEventListener('click',closeChordDialog);
$('chordDialog').addEventListener('click',event=>{if(event.target===$('chordDialog'))closeChordDialog()});
$('chordPrev').addEventListener('click',()=>moveChordDialog(-1));
$('chordNext').addEventListener('click',()=>moveChordDialog(1));
document.addEventListener('keydown',event=>{if($('chordDialog').classList.contains('hidden'))return;if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeChordDialog()}else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopImmediatePropagation();moveChordDialog(event.key==='ArrowLeft'?-1:1)}else if(event.key==='Tab'){const items=[$('chordDialogClose'),$('chordPrev'),$('chordNext')].filter(item=>!item.closest('.hidden')&&!item.disabled);const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}},true);
$('compactBtn').onclick=()=>{
  if(!state.song)return;
  settings.compactLines=!settings.compactLines;
  persist();
  renderSongText();
  $('songContent').scrollLeft=0;
};
function applySongPanel(){
  const mode=String(settings.songPanel??2);
  $('songTools').dataset.panel=mode;
  $('panelNumber').textContent=mode==='0'?'Прежний':'№'+mode;
  for(const btn of $('panelChoices').children){
    btn.setAttribute('aria-pressed',String(btn.dataset.choice===mode));
  }
}
function showPanelChoices(open){
  $('panelChoices').classList.toggle('hidden',!open);
  $('panelPicker').setAttribute('aria-expanded',String(open));
  if(open)closeAccentMenu();
}
$('panelPicker').onclick=()=>showPanelChoices($('panelChoices').classList.contains('hidden'));
$('panelChoices').onclick=event=>{
  const target=event.target.closest('[data-choice]');
  if(!target)return;
  settings.songPanel=target.dataset.choice;
  applySongPanel();
  persist();
  closeAppMenu();
};
function syncPanelValues(){
  const shift=state.transpose||0;
  const font=settings.fontSize||18;
  const tone=shift>0?'+'+shift:String(shift);
  $('fontReadout').textContent=font;
  $('transposeReadout').textContent=tone;
  $('fontPopup').setAttribute('aria-label','Размер текста '+font+' пикселей');
  $('transposePopup').setAttribute('aria-label','Тональность '+tone);
  $('classicMode').setAttribute('aria-pressed',String(!settings.compactLines));
  $('compactMode').setAttribute('aria-pressed',String(!!settings.compactLines));
  const isFont=$('adjustPanel').dataset.kind==='font';
  $('adjustRange').value=isFont?font:shift;
  $('adjustValue').textContent=isFont?font+' px':tone;
  $('adjustDown').disabled=isFont?font<=8:shift<=-11;
  $('adjustUp').disabled=isFont?font>=30:shift>=11;
}
function positionAdjustment(){
  const box=$('adjustPanel');
  if(box.open)positionPopup(box,$(box.dataset.kind+'Popup'));
}
function openAdjustment(kind){
  const box=$('adjustPanel'), range=$('adjustRange');
  box.dataset.kind=kind;
  const isFont=kind==='font';
  $('adjustTitle').textContent=isFont?'Размер текста':'Тональность';
  range.min=isFont?8:-11;
  range.max=isFont?30:11;
  syncPanelValues();
  box.showModal();
  positionAdjustment();
  range.focus({preventScroll:true});
}
function adjustBy(delta){
  if(!state.song)return;
  if($('adjustPanel').dataset.kind==='font')setFont(delta);
  else setTranspose(delta);
}
$('fontPopup').onclick=()=>openAdjustment('font');
$('transposePopup').onclick=()=>openAdjustment('transpose');
$('adjustDown').onclick=()=>adjustBy(-1);
$('adjustUp').onclick=()=>adjustBy(1);
$('adjustRange').oninput=event=>{
  const current=$('adjustPanel').dataset.kind==='font'?(settings.fontSize||18):state.transpose;
  adjustBy(Number(event.target.value)-current);
};
$('adjustPanel').onclick=event=>{
  if(event.target!==event.currentTarget)return;
  const rect=event.target.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom)event.target.close();
};
window.addEventListener('resize',positionAdjustment);
$('classicMode').onclick=()=>{if(settings.compactLines)$('compactBtn').click()};
$('compactMode').onclick=()=>{if(!settings.compactLines)$('compactBtn').click()};
applySongPanel();
renderAccentMenu();initialize();
