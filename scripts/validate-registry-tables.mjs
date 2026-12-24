// Supplement the live React fixture checks with a layout probe for each table
// declaration, including hard-to-reach technical and season-transition screens.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

function tableShapes() {
  const dir='apps/player-registry/src';
  const shapes=[];
  for(const file of readdirSync(dir,{recursive:true}).filter(f=>f.endsWith('.tsx'))) {
    const source=readFileSync(join(dir,file),'utf8');
    const tables=[...source.matchAll(/<div className="(table-scroll|match-table-wrap)[^"]*">\s*<table(?: className="([^"]+)")?>(.*?)<\/table>/gs)];
    assert.equal(tables.length,source.match(/<table\b/g)?.length??0,file+' needs a scroll container or a new table fixture');
    for(const [,wrap,classes='',markup] of tables) {
      const head=markup.split('</thead>')[0];
      const headers=[...head.matchAll(/<th\b[^>]*>(.*?)<\/th>/gs)].map(m=>m[1].replace(/\{[^}]*\}/g,'CR'));
      assert.ok(headers.length,file+' missing table headings');
      if(headers[0]==='Statistic')headers.splice(1,1,'Home','Away');
      shapes.push({file,wrap,classes,headers});
    }
  }
  assert.ok(shapes.length>=31,'Registry table coverage dropped');
  return shapes;
}

export async function checkTableLayouts(page) {
  const shapes=tableShapes();
  const viewport=page.viewportSize();
  // A separate document uses the same built styles without resizing or
  // navigating the commissioner's session. Row data here is synthetic.
  const probe=await page.context().newPage();
  try {
    const css=await page.evaluate(()=>Array.from(document.styleSheets)
      .flatMap(sheet=>Array.from(sheet.cssRules,rule=>rule.cssText)).join('\n'));
    await probe.setContent('<!doctype html><div class="app-shell"><aside></aside><main class="main-content"><section class="sporting-panel profile-stack"></section></main></div>');
    await probe.addStyleTag({content:css});
    await probe.evaluate(shapes=>{
      const panel=document.querySelector('section');
      const badge='<span class="club-identity"><span class="club-fallback">GC</span><span>Greensboro Crescent CC</span></span>';
      const club='<span class="table-club">Manchester Borough CC</span>';
      const cells={
        Club:badge, Team:badge, Home:badge, Away:badge, Match:'<span class="fixture-clubs">'+badge+badge+'</span>',
        'Stadium / club':'City Park<br>'+badge, Opening:club, Closing:club, From:club, To:club,
        'Participants / feeder':club+' v '+club, 'Date / player':'<span class="table-value">2026-12-24</span><br>Alexandra Thompson',
        Player:'<button class="profile-inline-link">Alexandra Thompson</button>',
        'Conditional release':'Dominic Smith', Reason:'<div class="table-prose">A recorded decision with enough explanation to wrap onto multiple lines in a narrow column.</div>',
        'Operator / reason':'<div class="table-prose">'+'a'.repeat(64)+'</div>',
        'Season / competition':'December 2026<small>League competition</small>',
        Score:'<span class="table-value">100–98</span>', 'Score / status':'<span class="table-value">100–98</span> · Accepted',
        Date:'<span class="table-value">2026-12-24</span>', 'Local kickoff':'Wed, Dec 23, 7:00 PM',
        'Due (ET)':'Dec 23, 7:00 PM', Action:'<button>Review details</button>', Status:'Accepted', Venue:'Crescent Park'
      };
      for(const {wrap,classes,headers} of shapes) {
        const box=document.createElement('div');
        box.className=wrap;
        const table=document.createElement('table');
        table.className=classes;
        const head=table.createTHead().insertRow(),row=table.createTBody().insertRow();
        for(const key of headers) {
          head.appendChild(document.createElement('th')).textContent=key;
          row.insertCell().innerHTML=cells[key]??'100';
        }
        box.append(table);
        panel.append(box);
      }
    },shapes);
    for(const width of [320,390,768,1024,1280,1440]) {
      await probe.setViewportSize({width,height:850});
      const {pageFits,rows}=await probe.evaluate(()=>({
        pageFits:document.documentElement.scrollWidth<=innerWidth+1,
        rows:Array.from(document.querySelectorAll('table'),table=>{
          const wrap=table.parentElement;
          const intact=[...table.querySelectorAll('.club-identity > span:last-child,.table-value,.table-club')].every(el=>{
            const range=document.createRange();range.selectNodeContents(el);
            return range.getClientRects().length===1 && el.getBoundingClientRect().right<=el.closest('td').getBoundingClientRect().right+1;
          });
          wrap.scrollLeft=wrap.scrollWidth;
          const end=table.rows[1].lastElementChild.getBoundingClientRect().right;
          const reachable=end<=wrap.getBoundingClientRect().right+1;
          const scrolls=wrap.scrollLeft>1;
          wrap.scrollLeft=0;
          return {intact,reachable,scrolls,extra:table.offsetWidth-wrap.clientWidth};
        })
      }));
      assert.equal(rows.length,shapes.length);
      assert.ok(pageFits,'Whole-page overflow at '+width);
      const scrolls=[];
      rows.forEach((row,i)=>{
        const label=shapes[i].file+' '+shapes[i].headers.slice(0,2).join('/');
        assert.ok(row.intact && row.reachable,label+' at '+width+' '+JSON.stringify(row));
        if(row.scrolls)scrolls.push(label+' +'+row.extra+'px');
      });
      console.log('Registry table shapes',JSON.stringify({width,count:rows.length,scrolling:scrolls.length,desktop:width>=1024?scrolls:[]}));
      if(width>=1280)assert.deepEqual(scrolls,[],'Unnecessary desktop scrolling at '+width);
    }
  } finally {
    await probe.close();
    assert.deepEqual(page.viewportSize(),viewport);
  }
}
