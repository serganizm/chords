// Keep chord/lyric pairs and tablature together. Prefer breaks between verses.
function splitPages(lines, capacity) {
  const pages = [];
  function cut(start, target) {
    let best = -1, score = Infinity;
    for (let i=start+1; i<lines.length; i++) {
      const prev = lines[i-1], next = lines[i];
      if (prev.classList.contains('chord-line') ||
          (prev.classList.contains('tab-line') && next.classList.contains('tab-line'))) continue;
      const cost = Math.abs(i-target) + (prev.textContent.trim() ? 2 : 0);
      if (cost < score) { best=i; score=cost; }
      if (i>target+3 && best!==-1) break;
    }
    return best<0 ? lines.length : best;
  }
  for (let start=0; start<lines.length;) {
    const end = lines.length-start<=2*capacity ? lines.length : cut(start,start+2*capacity);
    const mid = Math.min(end,cut(start,Math.ceil((start+end)/2)));
    pages.push([lines.slice(start,mid),lines.slice(mid,end)]);
    start=end;
  }
  return pages;
}

function createReader(settings, persist) {
  const view=$('songView'), content=$('songContent'), fit=$('fitBtn'), columns=$('columnsBtn');
  const prefs=settings.reader ||= {};
  const enabled=()=>!prefs.classic;
  const wide=()=>window.innerWidth>=600;
  let lines=[], size=18, anchor=null;
  function profile(){
    if(!enabled())return settings;
    const key=wide()?'wide':'narrow';
    return prefs[key] ||= {fontSize:settings.fontSize||18,speed:settings.speed||1,
      columns:wide(),auto:wide()};
  }
  function setSize(value){
    size=value;
    document.documentElement.style.setProperty('--song-size',value+'px');
    $('fontValue').textContent=value;
  }
  function arrange(two,capacity){
    if(!two){content.replaceChildren(...lines);return;}
    const pages=splitPages(lines,capacity).map(pair=>{
      const page=document.createElement('div');
      page.className='song-page';
      for(const group of pair){
        const col=document.createElement('div');
        col.className='song-column';
        col.append(...group);
        page.append(col);
      }
      return page;
    });
    content.replaceChildren(...pages);
  }
  function refresh(){
    const p=profile(), two=enabled()&&wide()&&p.columns, auto=enabled()&&p.auto;
    $('layoutLabel').textContent=enabled()?'Вернуть прежний вид':'Включить адаптивный вид';
    $('layoutTools').classList.toggle('hidden',!enabled());
    view.classList.toggle('adaptive',enabled());
    view.classList.toggle('wide-reader',enabled()&&wide());
    columns.classList.toggle('hidden',!wide());
    columns.setAttribute('aria-pressed',String(two));
    fit.setAttribute('aria-pressed',String(auto));
    $('speedRange').value=p.speed||1;
    $('speedValue').textContent=$('speedRange').value;
    setSize(p.fontSize||18);
    if(!lines.length||view.classList.contains('hidden'))return;

    const available=Math.max(100,$('scrollDock').getBoundingClientRect().top-12);
    arrange(two,Infinity);
    const targets=two ? [...content.querySelectorAll('.song-column')] : [content];
    const tooWide=()=>targets.some(el=>el.scrollWidth>el.clientWidth+1);
    if(auto){
      let low=8, high=30, best=8;
      while(low<=high){
        const test=Math.floor((low+high)/2);
        setSize(test);
        if(content.offsetHeight<=available&&!tooWide()){ best=test; low=test+1; }
        else high=test-1;
      }
      setSize(best);
    }
    const horizontal=tooWide(), long=content.offsetHeight>available;
    if(two&&long)arrange(true,Math.max(4,Math.floor((available-28)/lines[0].offsetHeight)));
    $('layoutInfo').textContent=horizontal?'Прокрутка по горизонтали':
      long&&auto?'Нужна прокрутка':wide()?(two?'Две колонки':'Одна колонка'):'Узкий экран';
    content.scrollLeft=0;
  }
  // Remember the first visible line before the viewport changes.
  let width=innerWidth,height=innerHeight;
  function remember(){
    if(!lines.length||view.classList.contains('hidden')||width!==innerWidth||height!==innerHeight)return;
    anchor=null;
    if(content.getBoundingClientRect().top>16)return;
    const line=lines.find(el=>el.getBoundingClientRect().bottom>14);
    if(line)anchor={line,top:line.getBoundingClientRect().top};
  }
  function resize(){
    if(width===innerWidth&&height===innerHeight)return;
    width=innerWidth;height=innerHeight;
    const old=anchor;
    refresh();
    if(enabled()&&old?.line.isConnected&&!view.classList.contains('hidden')){
      window.scrollBy(0,old.line.getBoundingClientRect().top-old.top);
    }
    remember();
  }
  // A folded window can resume before the next animation frame.
  window.addEventListener('pageshow',resize);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resize()});
  window.addEventListener('resize',resize);
  window.addEventListener('scroll',remember,{passive:true});
  $('layoutToggle').onclick=()=>{
    prefs.classic=!prefs.classic;
    closeAppMenu();refresh();persist();
    toast(enabled()?'Адаптивный вид включён':'Прежний вид восстановлен');
  };
  columns.onclick=()=>{
    const p=profile();p.columns=!p.columns;refresh();persist();
  };
  fit.onclick=()=>{
    const p=profile();p.auto=!p.auto;refresh();persist();
    if(p.auto)content.scrollIntoView({block:'start'});
  };
  return {profile,refresh,
    render(){
      lines=Array.from(content.children);anchor=null;refresh();
    },
    adjust(delta){
      const p=profile();
      if(enabled())p.auto=false;
      p.fontSize=Math.max(8,Math.min(30,size+delta));refresh();persist();
    }
  };
}
