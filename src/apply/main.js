
/* ---------- screens ---------- */
var PARTS=['The deal','Income','About you','Your finances','Send'];
var SC=[
 {k:'what',p:0,t:'What do you need, and where?',s:'Start with the basics. Rough answers are fine, and you can change anything before you send.'},
 {k:'nums',p:0,t:'The numbers and the timeline'},
 {k:'timing',p:0,t:'Timing and your current loan'},
 {k:'iprop',p:1,t:'What the property earns and costs',show:function(){return A.use!=='own'},
  s:function(){return A.purpose==='build'?'Use what you expect once the building is finished. A good estimate is fine.':(pur()?'Use the numbers the seller or broker gave you. If you do not have them yet, skip anything you do not know.':'Use your best numbers from the last 12 months. Rough is fine, and you can skip anything you do not know.')}},
 {k:'ibiz',p:1,t:'What the business earns and spends',show:function(){return A.use!=='rent'},
  s:'This is the business that uses the property. Use your last full year, from your tax return or your profit and loss report. A good estimate is fine.'},
 {k:'you',p:2,t:'About you and your goals'},
 {k:'pcash',p:3,t:'Cash and investments',s:'Your personal financial statement lists what you own and what you owe. Lenders ask for one from every owner. Use today\'s values and skip anything you do not have. Please do not enter Social Security numbers or full account numbers.'},
 {k:'pre',p:3,t:'Real estate you own',s:'List each property you own, including your home. For the property you are refinancing, we filled in what you already told us.'},
 {k:'pother',p:3,t:'Other things you own'},
 {k:'powe',p:3,t:'What you owe',s:'Do not repeat the mortgages you listed under real estate.'},
 {k:'pinc',p:3,t:'Income and other obligations'},
 {k:'review',p:4,t:'Check your packet'},
 {k:'send',p:4,t:'Where should we send your packet?',s:'Your packet is ready. Add your contact details and we will email you a code to confirm it is you. Our team will follow up to go over your options.'},
 {k:'done',p:5,t:'Done'}
];
function idx(k){for(var i=0;i<SC.length;i++)if(SC[i].k===k)return i;return -1}
function isVis(i){return !SC[i].show||SC[i].show()}
function vis(){var o=[];for(var i=0;i<SC.length-1;i++)if(isVis(i))o.push(i);return o}
function nextVis(i){for(var j=i+1;j<SC.length;j++)if(isVis(j))return j;return i}
function prevVis(i){for(var j=i-1;j>=0;j--)if(isVis(j))return j;return i}
function cur(){return SC[A.step]}
function fieldsOf(k){return (G[k]||[]).filter(function(f){return !f.show||f.show()})}
function defOf(id){for(var k in G){var g=G[k];for(var i=0;i<g.length;i++)if(g[i].id===id)return g[i]}return null}

/* ---------- deal helpers ---------- */
function acq(){return A.purpose==='buy'||A.purpose==='build'||(A.purpose==='rehab'&&A.rtype==='buy')}
function pur(){return A.purpose==='buy'||(A.purpose==='rehab'&&A.rtype==='buy')}
function isOwn(){return A.purpose==='refi'||A.purpose==='cash'||(A.purpose==='rehab'&&A.rtype==='own')}
function noLoan(){return isOwn()&&A.ltype==='No current loan'}
function hasLoan(){return isOwn()&&!!A.ltype&&A.ltype!=='No current loan'}
function proj(){return A.purpose==='build'||A.purpose==='rehab'}
function isOpt(f){return typeof f.opt==='function'?f.opt():!!f.opt}
function avail(v){return v==='Yes'?', available for review on request':(v==='No'?', not available for review':'')}
function sqftText(v){return /^[\d,]+$/.test(String(v))?Number(String(v).replace(/,/g,'')).toLocaleString('en-US'):String(v)}
function calc(){
  var p=A.purpose,c={};
  if(acq()){c.basis=p==='build'?((num(A.land)==null&&num(A.cbudget)==null)?null:(num(A.land)||0)+(num(A.cbudget)||0)):(p==='rehab'?(num(A.price)==null?null:num(A.price)+(num(A.rbudget)||0)):num(A.price));c.basisLabel=(p==='build'||p==='rehab')?'a project cost':'a price';c.loanAmt=num(A.loan)}
  else if(p==='rehab'){c.basis=num(A.value)==null?null:num(A.value)+(num(A.rbudget)||0);c.basisLabel='a project cost';c.loanAmt=num(A.newloan)}
  else if(p==='refi'){c.basis=num(A.value);c.basisLabel='a value';c.loanAmt=num(A.bal)}
  else if(p==='cash'){c.basis=num(A.value);c.basisLabel='a value';c.loanAmt=num(A.newloan)}
  if(c.basis&&c.loanAmt!=null)c.ltv=Math.round(c.loanAmt/c.basis*1000)/10;
  if(acq()&&c.basis!=null&&c.loanAmt!=null)c.down=c.basis-c.loanAmt;
  if(p==='cash'&&c.loanAmt!=null&&num(A.bal)!=null)c.cashout=c.loanAmt-num(A.bal);
  return c;
}

/* ---------- the income statements ---------- */
function annual(id){var v=num(A[id]);if(v==null)return null;var d=defOf(id);return (A[id+'P']||(d&&d.per)||'y')==='m'?v*12:v}
function pmtYear(loan,rate,yrs){if(!loan||loan<=0)return 0;var r=rate/100/12,n=yrs*12;return r===0?loan/yrs*1:loan*r/(1-Math.pow(1+r,-n))*12}
function ratio(n){return n==null||!isFinite(n)?null:(Math.round(n*100)/100).toFixed(2)+'x'}
function pct1(n){return n==null||!isFinite(n)?null:(Math.round(n*10)/10)+'%'}
var COSTS=[['Property taxes','tax'],['Insurance','ins'],['Utilities','util'],['Repairs and maintenance','rep'],['On-site staff','staff'],['Landscaping, snow removal, and pest control','svc'],['Other operating costs','oexp']];
function propInc(){
  var r=annual('rent');if(r==null)return null;
  var oi=annual('oinc'),vac=0,vp=null;
  if(A.purpose==='build'||A.rbasis==='full'){vp=num(A.vacpct);if(vp==null)vp=5;vac=r*vp/100}
  var egi=r-vac+(oi||0),lines=[],tot=0;
  COSTS.forEach(function(d){var v=annual(d[1]);if(v!=null){lines.push({l:d[0],v:v});tot+=v}});
  var mp=num(A.mgmt);if(mp!=null){var mg=egi*mp/100;lines.push({l:'Management fee ('+(Math.round(mp*10)/10)+'% of income)',v:mg});tot+=mg}
  var noi=egi-tot,c=calc(),ds=c.loanAmt?pmtYear(c.loanAmt,ILLUS_RATE,ILLUS_YEARS):null,cp=annual('curpay');
  return {rent:r,other:oi,vac:vac,vp:vp,egi:egi,lines:lines,opex:tot,noi:noi,ratio:egi>0?tot/egi*100:null,ds:ds,dscr:(ds&&egi>0)?noi/ds:null,cap:c.basis?noi/c.basis*100:null,dy:c.loanAmt?noi/c.loanAmt*100:null,cp:cp,cdscr:cp?noi/cp:null,hasCosts:lines.length>0};
}
function bizInc(){
  var rev=annual('brev');if(rev==null)return null;
  var g=function(k){return annual(k)||0},cogs=g('bcogs'),pay=g('bpay'),rent=g('brent'),oth=g('bother'),own=g('bowner'),it=g('bint'),dep=g('bdep'),add=g('badd');
  var gp=rev-cogs,opx=pay+rent+oth,ebo=gp-opx,net=ebo-own-it-dep,cf=ebo+add,cfa=cf-own;
  var c=calc(),ds=c.loanAmt?pmtYear(c.loanAmt,ILLUS_RATE,ILLUS_YEARS):null;
  var owns=acq(),cfx=owns?cfa+rent:cfa,prev=annual('bprev');
  return {rev:rev,prev:prev,growth:(prev&&prev>0)?(rev-prev)/prev*100:null,cogs:cogs,gp:gp,pay:pay,rent:rent,oth:oth,opx:opx,ebo:ebo,own:own,it:it,dep:dep,net:net,add:add,cf:cf,cfa:cfa,owns:owns,cfx:cfx,ds:ds,dscr:(ds&&cfx!=null)?cfx/ds:null,margin:rev>0?net/rev*100:null};
}

/* ---------- the personal financial statement ---------- */
var ASSETS=[['Cash and investments','Cash and bank accounts','cash'],['Cash and investments','Stocks and bonds','stocks'],['Cash and investments','Retirement accounts','retire'],['Cash and investments','Life insurance cash value','lifeins'],['Money owed to you','Notes and accounts receivable','recv'],['Money owed to you','Due from family or related parties','related'],['Personal property','Vehicles','veh'],['Personal property','Business equipment','mach'],['Personal property','Furniture and personal property','pers'],['Personal property','Other assets','oth']];
var DEBTS=[['Credit cards and lines of credit','cc'],['Car and installment loans','inst'],['Loans from banks, family, or friends','notespay'],['Unpaid taxes','taxowed'],['Loans against life insurance','lifeloans'],['Other debts','odebt']];
function pfsCalc(){
  var props=A.props||[],re=0,mort=0,rent=0,pay=0,rows=[],any=false;
  props.forEach(function(p){var v=num(p.pv),m=num(p.pm),pp=num(p.pp),pr=num(p.pr);if(v!=null)re+=v;if(m!=null)mort+=m;if(pr!=null)rent+=pr*12;if(pp!=null)pay+=pp*12;rows.push({n:p.pn||'',t:p.pt||'',v:v,m:m,pp:pp,pr:pr});if(v!=null||m!=null)any=true});
  var as=[],ds=[],ta=re,td=mort;
  ASSETS.forEach(function(a){var v=num(A[a[2]]);var l=(a[2]==='oth'&&A.othd)?'Other assets: '+A.othd:a[1];as.push({g:a[0],l:l,v:v});if(v!=null){ta+=v;any=true}});
  DEBTS.forEach(function(d){var v=num(A[d[1]]);var l=(d[1]==='odebt'&&A.odebtd)?'Other debts: '+A.odebtd:d[0];ds.push({l:l,v:v});if(v!=null){td+=v;any=true}});
  var sal=num(A.isal),inv=num(A.iinv),oi=num(A.ioth),inc=(sal||0)+(inv||0)+(oi||0)+rent;
  if(sal!=null||inv!=null||oi!=null||rent)any=true;
  var cont=[];
  if(A.cosign==='Yes')cont.push({l:'Co-signed or guaranteed loans for others',v:num(A.cosamt)});
  if(A.claims==='Yes')cont.push({l:'Lawsuits or legal claims against you',v:num(A.clamt)});
  var liquid=(num(A.cash)||0)+(num(A.stocks)||0);
  return {rows:rows,re:re,mort:mort,rentYr:rent,payYr:pay,assets:as,debts:ds,ta:ta,td:td,nw:ta-td,sal:sal,inv:inv,oi:oi,inc:inc,cont:cont,judg:A.judg==='Yes'?(A.judgd||'Yes, no details given'):'',liquid:liquid,any:any,hasRE:props.length>0};
}

/* ---------- field rendering ---------- */
function fieldHTML(f){
  var v=A[f.id]==null?'':A[f.id];
  if((f.t==='money'||f.t==='amt')&&isNum(v))v=num(v).toLocaleString('en-US');
  var id='f_'+f.id,L=typeof f.l==='function'?f.l():f.l,lab=esc(L)+(isOpt(f)&&f.t!=='note'&&f.t!=='check'?' <span class="opt">(optional)</span>':'');
  var cls='field'+(f.full?' full':'')+(A._err&&A._err[f.id]?' err':'');
  var h='<div class="'+cls+'" data-f="'+f.id+'">';
  if(f.t==='note'){return '<div class="field full"><p class="step-note">'+esc(L)+'</p></div>'}
  if(f.t==='rank'){h+='<div class="lab" id="l_rank">'+lab+'</div><div class="rankwrap">'+rankHTML()+'</div>'}
  else if(f.t==='check'){h+='<label class="choice" style="align-items:flex-start;font-weight:400;line-height:1.5"><input type="checkbox" id="'+id+'" data-k="'+f.id+'"'+(v?' checked':'')+' style="margin:3px 12px 0 0;flex:none">'+esc(L)+'</label>'}
  else if(f.t==='radio'){
    h+='<div class="lab" id="l_'+f.id+'">'+lab+'</div><div class="choices '+(f.c||'')+'" role="radiogroup" aria-labelledby="l_'+f.id+'">';
    (typeof f.o==='function'?f.o():f.o).forEach(function(o){h+='<label class="choice"><input type="radio" name="'+f.id+'" data-k="'+f.id+'" value="'+esc(o[0])+'"'+(v===o[0]?' checked':'')+'>'+esc(o[1])+'</label>'});
    h+='</div>';
  }else{
    h+='<label for="'+id+'">'+lab+'</label>';
    if(f.t==='select'){h+='<select id="'+id+'" data-k="'+f.id+'"><option value="">Choose one</option>'+(typeof f.o==='function'?f.o():f.o).map(function(o){return '<option'+(v===o?' selected':'')+'>'+esc(o)+'</option>'}).join('')+'</select>'}
    else if(f.t==='area'){h+='<textarea id="'+id+'" data-k="'+f.id+'" placeholder="'+esc(f.ph||'')+'">'+esc(v)+'</textarea>'}
    else{
      var money=(f.t==='money'||f.t==='amt'),numeric=(money||f.t==='pct'||f.t==='int');
      var type=f.t==='email'?'email':(f.t==='tel'?'tel':(f.t==='date'?'date':'text'));
      var inp='<input id="'+id+'" data-k="'+f.id+'" data-t="'+(money?'money':f.t==='int'?'int':'')+'" type="'+type+'"'+(numeric?' inputmode="decimal"':'')+' class="'+(numeric?'num':'')+'" value="'+esc(v)+'" placeholder="'+esc(f.ph||'')+'" autocomplete="'+(f.id==='email'?'email':f.id==='phone'?'tel':f.id==='name'?'name':'off')+'">';
      if(money)inp='<div class="affix"><i>$</i>'+inp+'</div>';
      else if(f.t==='pct')inp='<div class="affix r">'+inp+'<i>%</i></div>';
      else if(f.suffix)inp='<div class="affix r">'+inp+'<i style="font-size:13px">'+f.suffix+'</i></div>';
      if(f.t==='amt'){var pv=A[f.id+'P']||f.per;inp='<div class="amtrow">'+inp+'<select data-k="'+f.id+'P" aria-label="How often: '+esc(L)+'">'+PER.map(function(o){return '<option value="'+o[0]+'"'+(pv===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select></div>'}
      h+=inp;
    }
    var hn=typeof f.hint==='function'?f.hint():f.hint;if(hn)h+='<p class="hint">'+esc(hn)+'</p>';
    if(f.how)h+='<details class="how"><summary>Where do I find this?</summary><p>'+esc(f.how)+'</p></details>';
  }
  if(f.t==='radio'&&f.how)h+='<details class="how"><summary>What is this?</summary><p>'+esc(f.how)+'</p></details>';
  if(A._err&&A._err[f.id])h+='<p class="msg" role="alert">'+esc(A._err[f.id])+'</p>';
  return h+'</div>';
}
function rankHTML(){
  var r=A.rank||[],h='<div class="rank" role="group" aria-labelledby="l_rank">';
  RANK.forEach(function(n){var i=r.indexOf(n);h+='<button type="button" class="rk" data-rk="'+esc(n)+'" aria-pressed="'+(i>-1)+'" aria-label="'+esc(n)+(i>-1?', ranked '+(i+1)+'. Tap to remove.':', tap to rank')+'"><span class="dot">'+(i>-1?(i+1):'')+'</span>'+esc(n)+'<span class="tp">tap to rank</span></button>'});
  return h+'</div><p style="text-align:center;margin:10px 0 0"><button type="button" class="btn btn-text" id="clearrank" style="text-decoration:underline">Clear ranking</button></p>';
}
var PTYPES=[['home','My home'],['rental','Rental property'],['commercial','Commercial property'],['land','Land'],['other','Other']];
function propsHTML(){
  var P=A.props||[],h='<div class="field full pcards">';
  if(!P.length)h+='<p class="step-note">No properties added. If you do not own any real estate, choose Continue.</p>';
  P.forEach(function(p,i){
    var e=function(q){return A._err&&A._err['p'+i+q]?'<p class="msg" role="alert">'+esc(A._err['p'+i+q])+'</p>':''};
    var mf=function(q,l,hint){var v=p[q]==null?'':p[q];if(isNum(v))v=num(v).toLocaleString('en-US');return '<div class="field'+(A._err&&A._err['p'+i+q]?' err':'')+'"><label for="p'+i+q+'">'+l+' <span class="opt">(optional)</span></label><div class="affix"><i>$</i><input id="p'+i+q+'" data-p="'+i+'.'+q+'" data-t="money" type="text" inputmode="decimal" class="num" value="'+esc(v)+'" autocomplete="off"></div>'+(hint?'<p class="hint">'+hint+'</p>':'')+e(q)+'</div>'};
    h+='<div class="pcard"><div class="ph"><b>Property '+(i+1)+'</b><button type="button" class="btn-text" data-rm="'+i+'" style="text-decoration:underline">Remove</button></div><div class="grid" style="margin-top:14px">'
     +'<div class="field full"><label for="p'+i+'pn">Name or address <span class="opt">(optional)</span></label><input id="p'+i+'pn" data-p="'+i+'.pn" type="text" value="'+esc(p.pn||'')+'" placeholder="Example: 12 Oak St, or my home" autocomplete="off"></div>'
     +'<div class="field full"><label for="p'+i+'pt">What kind is it?</label><select id="p'+i+'pt" data-p="'+i+'.pt"><option value="">Choose one</option>'+PTYPES.map(function(o){return '<option value="'+o[0]+'"'+(p.pt===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join('')+'</select></div>'
     +mf('pv','What it would sell for today','Your best estimate is fine.')+mf('pm','What you still owe on it','Enter 0 if it is paid off.')+mf('pp','Monthly loan payment','Principal and interest.')+mf('pr','Rent you collect each month','Leave blank if you live in it.')
     +'</div></div>';
  });
  h+='<button type="button" class="btn btn-outline" id="addp" style="margin-top:6px"'+(P.length>=25?' disabled':'')+'>'+(P.length?'Add another property':'Add a property')+'</button></div>';
  return h;
}

/* ---------- screens: render ---------- */
function gateLabel(){return (A._codeSent||vget(A.email))?'Send my packet':'Send my code'}
function privacyBlock(){
  return '<div class="field full"><details class="how"><summary>How we handle your information</summary>'
   +'<p>You send your packet only when you choose to. We confirm your email with a one-time code, then email you a PDF copy. Once you confirm, this browser remembers it, so you do not need another code. Clearing your browser data removes that.</p>'
   +'<p>The BluRidge Funding partners and team members who review your packet can see it. We do not sell it. We use Resend to send email, Slack to tell our team a packet came in, and Render to host this tool.</p>'
   +'<p>We keep your packet in this tool for 90 days, then delete it. If we work together, it moves to your loan file, which we keep as the law requires.'+(PRIVACY_URL?' Read our <a href="'+esc(PRIVACY_URL)+'" target="_blank" rel="noopener">privacy policy</a>.':'')+'</p>'
   +'<p>Questions about your information? Call us at <span style="white-space:nowrap">'+BRAND_PHONE+'</span>.</p></details></div>';
}
function codeBlock(){
  return '<div class="field full" data-f="_code"><label class="lab" for="f__code">Verification code</label><input id="f__code" data-k="_code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="'+esc(A._code||'')+'" aria-describedby="codehint"><p class="hint" id="codehint">We emailed a 6-digit code to '+esc(A.email)+'. It expires in 10 minutes. <button class="btn-text" id="resend" type="button" style="min-height:44px;text-decoration:underline">Send a new code</button></p>'+(A._gateErr?'<p class="msg" role="alert">'+esc(A._gateErr)+'</p>':'')+'</div>';
}
function partsHTML(){
  var s=cur(),h='<ol class="parts" aria-label="Parts of the packet">';
  PARTS.forEach(function(n,i){h+='<li'+(i===s.p?' aria-current="step" class="on"':(i<s.p?' class="dn"':''))+'>'+esc(n)+'</li>'});
  return h+'</ol>';
}
function skipBtn(){var p=cur().p;return (p===1||p===3)?'<p class="skip"><button class="btn-text" id="skip" type="button" style="text-decoration:underline">I do not have this yet. Skip to the next part.</button></p>':''}
function formStep(){
  var s=cur(),k=s.k,v=vis(),pos=v.indexOf(A.step),sub=typeof s.s==='function'?s.s():s.s,h='';
  h+='<section class="panel"><h2 class="sec" id="stH" tabindex="-1">'+esc(s.t)+'</h2>'+(sub?'<p class="sub">'+esc(sub)+'</p>':'')+'<div class="grid" id="grid">';
  h+=(k==='pre')?propsHTML():fieldsOf(k).map(fieldHTML).join('');
  if(k==='send'){
    h+=privacyBlock()+(A._codeSent?codeBlock():'')+(!A._codeSent&&A._gateErr?'<p class="msg" role="alert" style="grid-column:1/-1">'+esc(A._gateErr)+'</p>':'')+'<div style="position:absolute;left:-9999px" aria-hidden="true"><label>Website<input id="hp" tabindex="-1" autocomplete="off"></label></div>';
  }
  h+='</div><div id="live" class="live"></div>';
  h+='<div class="actions">'+(A.step>0?'<button class="btn btn-text" id="back" type="button">Back</button>':'<span></span>')+'<button class="btn btn-primary" id="next" type="button"'+(A._busy?' disabled':'')+'>'+(A._busy?'One moment...':(k==='send'?gateLabel():'Continue'))+'</button></div>'+skipBtn()+'</section>';
  return h;
}
function updLive(){
  var el=$('#live');if(!el)return;var k=cur().k,t='',c=calc();
  if(k==='nums'&&c.ltv!=null){t=(proj()?'Loan to cost':'Loan to value')+': <b>'+c.ltv+'%</b> on '+c.basisLabel+' of <b>'+usd(c.basis)+'</b>.'+(acq()&&c.down!=null&&c.down>=0?(proj()?' Equity needed: <b>':' Down payment: <b>')+usd(c.down)+'</b>.':'')+(c.cashout>0?' Cash out: <b>'+usd(c.cashout)+'</b>.':'')}
  if(k==='iprop'){var pi=propInc();if(pi)t='Net operating income: <b>'+usd(pi.noi)+'</b> a year ('+usd(pi.noi/12)+' a month).'+(pi.hasCosts?' Costs take about '+pct1(pi.ratio)+' of income.':' Add the costs below to see your real number.')}
  if(k==='ibiz'){var bi=bizInc();if(bi)t='Profit before owner pay and loan payments: <b>'+usd(bi.cf)+'</b> a year. After owner pay: <b>'+usd(bi.cfa)+'</b>.'}
  if(SC[A.step].p===3){var pc=pfsCalc();if(pc.any)t='Net worth so far: <b>'+usd(pc.nw)+'</b>. You own <b>'+usd(pc.ta)+'</b> and owe <b>'+usd(pc.td)+'</b>.'}
  el.style.display=t?'block':'none';el.innerHTML=t;
}
function hero(){
  var h='<section class="hero"><div class="eyebrow">Loan packet</div><h1>Get your loan packet ready in one sitting.</h1><p class="lead">Tell us about the deal, the income, and your finances. We turn it into one organized packet that a lender can review.</p><p class="sub">About 15 to 20 minutes. Every question is in plain language, and you can skip anything you do not know yet.</p><p class="scope">You are creating a first-look packet. A lender will still need documents to back up the numbers, and we list exactly which ones at the end. Your answers save on this device for 30 days, so you can stop and come back.</p></section>';
  if(SAVED)h+='<div class="resume"><p>You started a packet on '+esc(new Date(SAVED.t).toLocaleDateString('en-US',{month:'long',day:'numeric'}))+'.</p><div><button class="btn btn-primary" id="resume" type="button">Continue where I left off</button><button class="btn btn-outline" id="fresh" type="button">Start over</button></div></div>';
  return h;
}
function render(){
  var s=cur(),root=$('#root'),h='';
  document.body.classList.toggle('wide',s.k==='done');
  if(s.k==='done'){root.innerHTML=doneStep();var d=$('#stH');if(d&&A._focus){d.focus({preventScroll:true});A._focus=false}return}
  if(A.step===0)h+=hero();
  var v=vis(),pos=v.indexOf(A.step)+1;
  h+='<div class="prog" role="group" aria-label="Progress">'+partsHTML()+'<div class="t"><span>Step '+pos+' of '+v.length+'</span></div><div class="bar" role="progressbar" aria-label="Steps completed" aria-valuemin="1" aria-valuemax="'+v.length+'" aria-valuenow="'+pos+'"><i style="width:'+(pos/v.length*100)+'%"></i></div></div>';
  h+=s.k==='review'?reviewStep():formStep();
  root.innerHTML=h;
  updLive();
  var hd=$('#stH');if(hd&&A._focus){hd.focus({preventScroll:true});A._focus=false}
  if(A._focusCode){var ci=$('#f__code');if(ci)ci.focus();A._focusCode=false}
}

/* ---------- validate ---------- */
function validate(){
  var bad={},k=cur().k;
  fieldsOf(k).forEach(function(f){
    if(f.t==='note'||f.t==='rank')return;
    var v=(A[f.id]==null?'':String(A[f.id]).trim());
    if(f.req&&!v&&!isOpt(f))bad[f.id]=f.req;
    if(v&&(f.t==='money'||f.t==='amt'||f.t==='int')&&!isNum(v))bad[f.id]='Enter a number, like 250000';
    if(v&&f.t==='pct'){if(!isNum(v))bad[f.id]='Enter a percent, like 5';else if(num(v)<0||num(v)>100)bad[f.id]='Enter a percent from 0 to 100'}
    if(f.id==='email'&&v&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))bad.email='Add a valid email.';
    if(f.id==='phone'&&v){var pd=v.replace(/\D/g,'');if(pd.length===11&&pd.charAt(0)==='1')pd=pd.slice(1);if(pd.length!==10)bad.phone='Add a 10-digit phone number.'}
  });
  if(k==='pre')(A.props||[]).forEach(function(p,i){['pv','pm','pp','pr'].forEach(function(q){if(p[q]&&!isNum(p[q]))bad['p'+i+q]='Enter a number, like 250000'})});
  A._err=bad;return Object.keys(bad).length===0;
}

/* ---------- review ---------- */
function gaps(){
  var g=[],pi=propInc(),bi=bizInc(),pc=pfsCalc();
  if(A.use!=='own'){if(!pi)g.push({k:'iprop',t:'The rent the property collects'});else if(!pi.hasCosts)g.push({k:'iprop',t:'What it costs to run the property'})}
  if(A.use!=='rent'&&!bi)g.push({k:'ibiz',t:'The business\'s total sales'});
  if(!pc.any)g.push({k:'pcash',t:'Your personal financial statement'});
  else{if(num(A.cash)==null&&num(A.stocks)==null)g.push({k:'pcash',t:'Your cash and investments'});if(pc.inc===0)g.push({k:'pinc',t:'Your yearly income'})}
  return g;
}
function rvCard(title,key,rows,empty){
  var h='<div class="rvcard"><div class="rvh"><h3>'+esc(title)+'</h3><button type="button" class="btn-text" data-go="'+key+'" style="text-decoration:underline">Edit</button></div>';
  h+=rows.length?'<dl>'+rows.map(function(r){return '<div><dt>'+esc(r[0])+'</dt><dd>'+r[1]+'</dd></div>'}).join('')+'</dl>':'<p class="np">'+esc(empty||'Not started')+'</p>';
  return h+'</div>';
}
function reviewStep(){
  var c=calc(),pi=propInc(),bi=bizInc(),pc=pfsCalc(),g=gaps(),h='<section class="panel"><h2 class="sec" id="stH" tabindex="-1">Check your packet</h2><p class="sub">This is what we will send. Tap Edit on anything you want to change.</p><div class="rvgrid">';
  h+=rvCard('The deal','what',[['Request',esc(headline())],['Loan wanted',esc(usd(c.loanAmt)||'Not provided')],[proj()?'Project cost':(pur()?'Price':'Value'),esc(usd(c.basis)||'Not provided')],[proj()?'Loan to cost':'Loan to value',esc(c.ltv!=null?c.ltv+'%':'Not provided')],['Target closing',esc(closingText()||'Not provided')]]);
  var ir=[];if(pi){ir.push(['Property net operating income',esc(usd(pi.noi))+' a year']);if(pi.dscr!=null)ir.push(['Estimated debt coverage',esc(ratio(pi.dscr))])}
  if(bi){ir.push(['Business cash flow after owner pay',esc(usd(bi.cfa))+' a year']);if(bi.dscr!=null&&A.use==='own')ir.push(['Estimated debt coverage',esc(ratio(bi.dscr))])}
  h+=rvCard('Income',(A.use==='own'?'ibiz':'iprop'),ir,'Not started');
  h+=rvCard('About you','you',[['Entity',esc(A.entity||'None named')],['Credit score',esc(A.credit||'Not provided')]]);
  h+=rvCard('Your finances','pcash',pc.any?[['What you own',esc(usd(pc.ta))],['What you owe',esc(usd(pc.td))],['Net worth',esc(usd(pc.nw))],['Real estate listed',esc(String((A.props||[]).length))]]:[]);
  h+='</div>';
  if(g.length){h+='<div class="gaps"><h3>Still missing</h3><p class="hint" style="margin:0 0 8px">You can send without these, but the packet is stronger with them.</p><ul>'+g.map(function(x){return '<li>'+esc(x.t)+' <button type="button" class="btn-text" data-go="'+x.k+'" style="text-decoration:underline">Add</button></li>'}).join('')+'</ul></div>'}
  else h+='<div class="gaps ok"><h3>Everything is in.</h3><p class="hint" style="margin:0">Your packet covers the deal, the income, and your finances.</p></div>';
  h+='<div class="actions"><button class="btn btn-text" id="back" type="button">Back</button><button class="btn btn-primary" id="next" type="button">Looks good, continue</button></div></section>';
  return h;
}

/* ---------- the packet (screen and PDF) ---------- */
function fmtDate(v){var d=new Date(v+'T00:00:00');return isNaN(d)?v:d.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}
function closingText(){if(!A.closeDate&&!A.deadline)return '';if(!A.closeDate)return A.deadline;return fmtDate(A.closeDate)+(A.deadline?' ('+A.deadline.toLowerCase()+')':'')}
function np(v,fmt){return (v==null||v==='')?'<span class="np">Not provided</span>':(fmt?fmt(v):esc(v))}
function usdS(v){var n=num(v);return n==null?null:usd(n)}
function row(a,b){return '<tr><td>'+a+'</td><td>'+b+'</td></tr>'}
function rowO(a,v,fmt){return (v==null||v==='')?'':row(a,fmt?fmt(v):esc(v))}
function purposeText(){if(A.purpose==='rehab')return A.rtype==='buy'?'Purchase and rehab':'Rehab';return {buy:'Purchase',build:'Construction',refi:'Refinance',cash:'Cash-out refinance'}[A.purpose]||''}
var NOUN={'Multifamily':'multifamily property','Office':'office property','Retail':'retail property','Industrial or warehouse':'industrial property','Mixed-use':'mixed-use property','Hotel or hospitality':'hotel','Self-storage':'self-storage property','Medical office':'medical office property','Senior living':'senior living community','Small residential rental (1 to 4 units)':'small residential rental','Land':'parcel of land','Other':'property'};
function headline(){
  var u=/^\d+$/.test(A.units||'')?+A.units:null,loc=[A.city,A.state].filter(Boolean).join(', ');
  var what=(u&&/Multifamily|Mixed|Senior|Small|Self|Hotel/.test(A.ptype||'')?u+'-unit ':'')+(NOUN[A.ptype]||'property');
  return purposeText()+' of '+(/^[aeiou]/i.test(what)?'an ':'a ')+what+(loc?' in '+loc:'');
}
function lede(){
  var c=calc(),p=A.purpose,la=c.loanAmt!=null?usd(c.loanAmt):null,s='The borrower is seeking ';
  if(p==='buy')s+=(la?'a '+la+' loan':'a loan')+' to buy a property'+(c.basis?' priced at '+usd(c.basis):'')+(c.ltv!=null?', about '+c.ltv+'% loan to value':'');
  else if(p==='rehab'&&A.rtype==='buy')s+=(la?'a '+la+' loan':'a loan')+' to buy a property'+(num(A.price)!=null?' priced at '+usd(num(A.price)):'')+' and rehab it'+(c.basis?', with a total project cost of '+usd(c.basis):'')+(c.ltv!=null?', about '+c.ltv+'% loan to cost':'');
  else if(p==='rehab')s+=(la?'a new '+la+' loan':'a new loan')+' to rehab a property'+(num(A.value)!=null?' valued at about '+usd(num(A.value)):'')+(num(A.rbudget)!=null?', with a rehab budget of '+usd(num(A.rbudget)):'')+(c.ltv!=null?', about '+c.ltv+'% loan to cost':'');
  else if(p==='build')s+=(la?'a '+la+' loan':'a loan')+' to build a property'+(c.basis?' with a total project cost of '+usd(c.basis):'')+(c.ltv!=null?', about '+c.ltv+'% loan to cost':'');
  else if(p==='refi')s+='to refinance '+(la?'a '+la+' loan':'an existing loan')+(c.basis?' on a property valued at about '+usd(c.basis):'')+(c.ltv!=null?', about '+c.ltv+'% loan to value':'');
  else s+=(la?'a new '+la+' loan':'a new loan')+(c.basis?' on a property valued at about '+usd(c.basis):'')+(c.cashout>0?', with about '+usd(c.cashout)+' in cash out':'')+(c.ltv!=null?' ('+c.ltv+'% loan to value)':'');
  s+='.';
  if(A.closeDate)s+=' Target closing: '+fmtDate(A.closeDate)+(A.deadline==='Hard deadline'?' (hard deadline)':'')+'.';
  return s;
}
function useText(){return {own:'Occupied by the borrower\'s business',rent:'Rented to others (investment)',both:'Partly owner-occupied, partly rented'}[A.use]||''}
function amtCell(v,neg){return v==null?'<span class="np">Not provided</span>':(neg&&v!==0?'('+usd(Math.abs(v))+')':usd(v))}
function trI(l,yr,cls,note){return '<tr'+(cls?' class="'+cls+'"':'')+'><td>'+esc(l)+(note?' <span class="np">'+esc(note)+'</span>':'')+'</td><td class="n">'+(yr==null?'':(cls&&/neg/.test(cls)?'('+usd(Math.abs(yr))+')':usd(yr)))+'</td><td class="n">'+(yr==null?'':(cls&&/neg/.test(cls)?'('+usd(Math.abs(yr/12))+')':usd(yr/12)))+'</td></tr>'}
function pgHead(label){
  return '<div class="top"><img src="'+LOGO+'" alt="BluRidge Funding"><div class="d">'+esc(label)+'<div class="ct">'+esc(A.name||'')+(A.entity?'<br>'+esc(A.entity):'')+'<br>'+esc(longDate(today()))+'</div></div></div>';
}
function pgFoot(n,t){return '<div class="foot">Prepared from information the borrower provided. Figures are borrower estimates and have not been verified. This packet is not an application, a commitment to lend, or an offer of terms. BluRidge Funding, '+BRAND_PHONE+', bluridgefunding.com.<span class="pn">Page '+n+' of '+t+'</span></div>'}
function pageDeal(){
  var c=calc(),p=A.purpose,pc=pfsCalc(),tbd=pur()&&A.cstat==='none';
  var s1=['Loan requested',c.loanAmt!=null?short(c.loanAmt):'n/a'],s2=[p==='buy'?'Purchase price':(proj()?'Project cost':'Estimated value'),c.basis?short(c.basis):'n/a'],s3=[proj()?'Loan to cost':'Loan to value',c.ltv!=null?c.ltv+'%':'n/a'],
      s4=acq()?[proj()?'Equity needed':'Down payment',c.down!=null&&c.down>=0?short(c.down):'n/a']:(p==='cash'?['Cash out',c.cashout!=null&&c.cashout>0?short(c.cashout):'n/a']:['Current balance',num(A.bal)!=null?short(num(A.bal)):'n/a']);
  var h='<section class="pg">'+pgHead('Loan packet')+'<div class="lbl">'+esc(purposeText())+' request</div><h1>'+esc(headline())+'</h1><p class="lede">'+esc(lede())+'</p>';
  h+='<div class="stats">'+[s1,s2,s3,s4].map(function(x){return '<div><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>'}).join('')+'</div>';
  var addr=[tbd?'TBD':A.addr,[A.city,A.state].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  var cs=pur()?({contract:'Under contract',pending:'Pending, offer made or in negotiation',none:'No specific property yet'}[A.cstat]||''):'';
  var prop=rowO('Name',A.pname)+row('Location',np(addr))+rowO('Purchase status',cs)+row('Type',np(A.ptype))+rowO(/Hotel/.test(A.ptype||'')?'Rooms':'Units',A.units)+rowO('Building size',A.sqft,function(v){return esc(sqftText(v))+' sq ft'})+rowO('Year built',A.year)+row('Use',np(useText()));
  var rh=function(){return rowO('Rehab scope',A.rnature)+rowO('Area of work',A.rarea==='Something else'?(A.rother||'Something else'):A.rarea)+rowO('Planned rehab start',A.rstart)+rowO('Expected duration',A.rtime)};
  var eq=row('Equity needed',np(c.down!=null&&c.down>=0?usd(c.down):null)),req='';
  if(p==='build')req+=row('Land cost',np(usdS(A.land)))+row('Construction budget',np(usdS(A.cbudget)))+row('Total project cost',np(c.basis!=null?usd(c.basis):null))+row('Loan amount',np(usdS(A.loan)))+eq+rowO('Planned start',A.cstart)+rowO('Expected duration',A.ctime);
  else if(p==='buy')req+=row('Purchase price',np(usdS(A.price)))+row('Loan amount',np(usdS(A.loan)))+row('Down payment',np(c.down!=null&&c.down>=0?usd(c.down):null));
  else if(p==='rehab'&&A.rtype==='buy')req+=row('Purchase price',np(usdS(A.price)))+row('Rehab budget',np(usdS(A.rbudget)))+row('Total project cost',np(c.basis!=null?usd(c.basis):null))+row('Loan amount',np(usdS(A.loan)))+eq+rh();
  else if(p==='rehab')req+=row('Estimated value (as is)',np(usdS(A.value)))+row('Rehab budget',np(usdS(A.rbudget)))+row('Current balance',np(usdS(A.bal)))+row('New loan amount',np(usdS(A.newloan)))+rh();
  else{req+=row('Estimated value',np(usdS(A.value)))+row('Current balance',np(usdS(A.bal)));if(p==='cash')req+=row('New loan amount',np(usdS(A.newloan)))+row('Cash out',np(c.cashout!=null&&c.cashout>0?usd(c.cashout):null))}
  if(hasLoan())req+=rowO('Current loan type',A.ltype)+row('Status with current lender',np(A.lstatus))+rowO('Current rate',A.rate)+rowO('Current loan matures',A.mat);
  else if(noLoan())req+=row('Current loan',np('None'))+rowO('Recent history',A.lprior==='Purchased'?'Purchased in the last 12 months':(A.lprior==='Paid off'?'Prior loan paid off in the last 12 months'+(A.lontime==='Yes'?', paid on time':(A.lontime==='No'?', not all paid on time':'')):'Neither'));
  req+=row('Target closing',np(closingText()))+rowO('Open applications',A.openapp)+rowO('Open application details',A.openwho);
  if(proj())req+=rowO('Detailed prospectus',A.prosp?A.prosp+(A.prosp==='Yes'?avail(A.prospreq):''):'');
  if(p!=='build'&&!tbd)req+=rowO('Recent appraisal',A.appr?(A.appr==='Yes'?'Yes'+(A.apprage?', '+A.apprage.toLowerCase()+' ago':'')+avail(A.apprshare):A.appr):'');
  var yn2=function(v){return v==='Yes'?'Yes':(v==='No'?'No':null)};
  var bor=rowO('Borrowing entity',A.entity)+row('Credit score (estimate)',np(A.credit))+rowO('Net worth (from statement)',pc.any?usd(pc.nw):'')+rowO('Cash and marketable securities',pc.any?usd(pc.liquid):'')+rowO('Real estate listed',pc.hasRE?String(A.props.length)+' (see statement)':'')+rowO('Bankruptcy or foreclosure, 7 years',yn2(A.hist))+rowO('Late payments, 2 years',yn2(A.late))+rowO('Circumstances',A.histd);
  h+='<div class="two"><div><h2>The property</h2><table>'+prop+'</table><h2>The borrower</h2><table>'+bor+'</table></div><div><h2>The request</h2><table>'+req+'</table></div></div>';
  if(A.goal||(A.rank&&A.rank.length)||A.notes){h+='<h2>Goal and priorities</h2>';
    if(A.goal)h+='<p>'+esc(A.goal)+'</p>';
    if(A.rank&&A.rank.length)h+='<p class="gp"><b>What matters most:</b> '+A.rank.map(function(n,i){return (i+1)+'. '+esc(n)}).join(' &nbsp; ')+'</p>';
    if(A.notes)h+='<p class="gp"><b>Other notes:</b> '+esc(A.notes)+'</p>'}
  return h+pgFoot(1,4)+'</section>';
}
function propTable(pi){
  var t=A.purpose==='build'?'Property income statement (expected when finished)':(pur()?'Property income statement (as reported by the seller)':'Property income statement');
  var h='<h2>'+esc(t)+'</h2><table class="fin"><tr class="th"><td></td><td class="n">Per year</td><td class="n">Per month</td></tr>';
  h+=trI('Rent',pi.rent);
  if(pi.vac)h+=trI('Vacancy allowance ('+(Math.round(pi.vp*10)/10)+'%)',-pi.vac,'neg',A.purpose==='build'?'':'estimated');
  if(pi.other!=null)h+=trI('Other income',pi.other);
  h+=trI('Effective gross income',pi.egi,'sub');
  if(pi.lines.length){h+='<tr class="grp"><td colspan="3">Operating costs</td></tr>';pi.lines.forEach(function(l){h+=trI(l.l,l.v)});h+=trI('Total operating costs',pi.opex,'sub')}
  else h+='<tr><td colspan="3"><span class="np">Operating costs not provided</span></td></tr>';
  h+=trI('Net operating income',pi.noi,'tot');
  h+='</table><div class="stats s4">';
  var st=[['Costs as % of income',pct1(pi.ratio)||'n/a'],[A.purpose==='build'?'Yield on cost':'Cap rate',pi.cap!=null?pct1(pi.cap):'n/a'],['Debt yield',pi.dy!=null?pct1(pi.dy):'n/a'],['Est. debt coverage',pi.dscr!=null?ratio(pi.dscr):'n/a']];
  h+=st.map(function(x){return '<div><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>'}).join('')+'</div>';
  var nt='Debt coverage is an illustration: the requested loan at '+ILLUS_RATE+'% over '+ILLUS_YEARS+' years'+(pi.ds?' ('+usd(pi.ds)+' a year)':'')+'.';
  if(pi.cdscr!=null)nt+=' On the current loan payment of '+usd(pi.cp)+' a year, coverage is '+ratio(pi.cdscr)+'.';
  h+='<p class="fn">'+esc(nt)+' A lender will set its own vacancy, management, and reserve assumptions and will check these figures against leases and statements.</p>';
  return h;
}
function bizTable(bi){
  var per=A.bperiod?'· '+A.bperiod:'';
  var h='<h2>Business income statement</h2><p class="fn" style="margin:0 0 4pt">'+esc(A.biz?A.biz+(A.bizyrs?', '+A.bizyrs.toLowerCase()+' in business':''):'')+(A.biz&&per?' ':'')+esc(per)+'</p><table class="fin"><tr class="th"><td></td><td class="n">Per year</td><td class="n">Per month</td></tr>';
  h+=trI('Total sales',bi.rev);
  if(bi.cogs)h+=trI('Cost of what the business sells',-bi.cogs,'neg');
  h+=trI('Gross profit',bi.gp,'sub');
  h+='<tr class="grp"><td colspan="3">Running costs</td></tr>';
  if(bi.pay)h+=trI('Employee pay',bi.pay);
  if(bi.rent)h+=trI('Rent for its space',bi.rent);
  if(bi.oth)h+=trI('Everything else',bi.oth);
  h+=trI('Profit before owner pay and loan payments',bi.ebo,'sub');
  if(bi.add)h+=trI('Add back: one-time or personal costs',bi.add);
  h+=trI('Cash flow before owner pay',bi.cf,'sub');
  if(bi.own)h+=trI('Owner pay',-bi.own,'neg');
  h+=trI('Cash flow after owner pay',bi.cfa,'tot');
  if(bi.owns&&bi.rent)h+=trI('If the business owns the building (its rent goes away)',bi.cfx,'sub');
  h+='</table><div class="stats s4">';
  var st=[['Net profit',usd(bi.net)+(bi.margin!=null?' ('+pct1(bi.margin)+')':'')],['Sales growth',bi.growth!=null?pct1(bi.growth):'n/a'],['Interest paid',bi.it?usd(bi.it):'n/a'],['Est. debt coverage',bi.dscr!=null?ratio(bi.dscr):'n/a']];
  h+=st.map(function(x){return '<div><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>'}).join('')+'</div>';
  h+='<p class="fn">Net profit is after owner pay, interest, and depreciation'+(bi.dep?' ('+usd(bi.dep)+')':'')+'. Debt coverage is an illustration: cash flow'+(bi.owns&&bi.rent?' with its rent removed':'')+' after owner pay, against the requested loan at '+ILLUS_RATE+'% over '+ILLUS_YEARS+' years'+(bi.ds?' ('+usd(bi.ds)+' a year)':'')+'. A lender will check these figures against tax returns.</p>';
  return h;
}
function pageIncome(){
  var pi=A.use!=='own'?propInc():null,bi=A.use!=='rent'?bizInc():null;
  var h='<section class="pg">'+pgHead('Income statement');
  if(A.use!=='own'){h+=pi?propTable(pi):'<h2>Property income statement</h2><p class="np">Not provided</p>'}
  if(A.use!=='rent'){h+=bi?bizTable(bi):'<h2>Business income statement</h2><p class="np">Not provided</p>'}
  return h+pgFoot(2,4)+'</section>';
}
function pagePfs(){
  var pc=pfsCalc(),h='<section class="pg">'+pgHead('Personal financial statement');
  h+='<p class="fn" style="margin:0 0 4pt">Statement of '+esc(A.name||'the borrower')+' as of '+esc(longDate(today()))+'. Values are the borrower\'s estimates.</p>';
  h+='<div class="two"><div><h2>What you own</h2><table class="fin">';
  var grp='';
  pc.assets.forEach(function(a){if(a.v==null)return;if(a.g!==grp){grp=a.g;h+='<tr class="grp"><td colspan="2">'+esc(a.g)+'</td></tr>'}h+='<tr><td>'+esc(a.l)+'</td><td class="n">'+usd(a.v)+'</td></tr>'});
  if(pc.hasRE)h+='<tr class="grp"><td colspan="2">Real estate</td></tr><tr><td>Real estate (market value)</td><td class="n">'+usd(pc.re)+'</td></tr>';
  h+='<tr class="tot"><td>Total assets</td><td class="n">'+usd(pc.ta)+'</td></tr></table></div><div><h2>What you owe</h2><table class="fin">';
  pc.debts.forEach(function(d){if(d.v!=null)h+='<tr><td>'+esc(d.l)+'</td><td class="n">'+usd(d.v)+'</td></tr>'});
  if(pc.hasRE)h+='<tr><td>Mortgages on real estate</td><td class="n">'+usd(pc.mort)+'</td></tr>';
  h+='<tr class="tot"><td>Total liabilities</td><td class="n">'+usd(pc.td)+'</td></tr></table>';
  h+='<div class="nw"><small>Net worth</small><strong>'+usd(pc.nw)+'</strong></div>';
  h+='<h2>Yearly income</h2><table class="fin">'+(pc.sal!=null?'<tr><td>Salary and wages</td><td class="n">'+usd(pc.sal)+'</td></tr>':'')+(pc.rentYr?'<tr><td>Rent from real estate</td><td class="n">'+usd(pc.rentYr)+'</td></tr>':'')+(pc.inv!=null?'<tr><td>Investment income</td><td class="n">'+usd(pc.inv)+'</td></tr>':'')+(pc.oi!=null?'<tr><td>Other income</td><td class="n">'+usd(pc.oi)+'</td></tr>':'')+'<tr class="tot"><td>Total yearly income</td><td class="n">'+usd(pc.inc)+'</td></tr></table></div></div>';
  if(pc.hasRE){
    h+='<h2>Real estate you own</h2><table class="fin re"><tr class="th"><td>Property</td><td>Kind</td><td class="n">Value</td><td class="n">Owed</td><td class="n">Equity</td><td class="n">Payment / mo</td><td class="n">Rent / mo</td></tr>';
    pc.rows.forEach(function(r){var tl={home:'Home',rental:'Rental',commercial:'Commercial',land:'Land',other:'Other'}[r.t]||'';h+='<tr><td>'+esc(r.n||'Not named')+'</td><td>'+esc(tl)+'</td><td class="n">'+(r.v!=null?usd(r.v):'')+'</td><td class="n">'+(r.m!=null?usd(r.m):'')+'</td><td class="n">'+((r.v!=null&&r.m!=null)?usd(r.v-r.m):'')+'</td><td class="n">'+(r.pp!=null?usd(r.pp):'')+'</td><td class="n">'+(r.pr!=null?usd(r.pr):'')+'</td></tr>'});
    h+='<tr class="tot"><td colspan="2">Total</td><td class="n">'+usd(pc.re)+'</td><td class="n">'+usd(pc.mort)+'</td><td class="n">'+usd(pc.re-pc.mort)+'</td><td class="n">'+usd(pc.payYr/12)+'</td><td class="n">'+usd(pc.rentYr/12)+'</td></tr></table>';
  }
  h+='<h2>Other obligations and legal matters</h2><table class="fin">'+row('Co-signed or guaranteed loans for others',A.cosign==='Yes'?(num(A.cosamt)!=null?usd(num(A.cosamt)):'Yes, amount not given'):(A.cosign==='No'?'None':'Not answered'))+row('Lawsuits or legal claims against you',A.claims==='Yes'?(num(A.clamt)!=null?usd(num(A.clamt)):'Yes, amount not given'):(A.claims==='No'?'None':'Not answered'))+row('Unpaid court judgments or tax liens',A.judg==='Yes'?esc(pc.judg):(A.judg==='No'?'None':'Not answered'))+'</table>';
  h+='<div class="sig"><div class="line">Signature</div><div class="line">Date</div></div>';
  return h+pgFoot(3,4)+'</section>';
}
function docList(){
  var L=[];function add(t,st){L.push({t:t,st:st==='Yes'?'have':(st?'need':'')})}
  add('Government photo ID for each owner and guarantor');
  add('Last 2 years of personal tax returns, every page');
  add('Last 3 months of bank statements for the accounts on your statement');
  if(A.entity)add('Entity documents: articles of organization and operating agreement');
  if(pur())add('Signed purchase contract and any addenda');
  if(isOwn()&&hasLoan())add('Most recent statement for each loan on the property');
  if(A.use!=='own'&&A.purpose!=='build'){add('Current rent roll and copies of the leases',A.hasrr);add('Last 12 months of income and expenses, plus the 2 years before',A.hast12);add('Latest property tax bill and insurance policy')}
  if(A.use!=='rent'){add('Last 2 to 3 years of business tax returns',A.hasbret);add('Profit and loss and balance sheet for this year so far',A.haspl);add('List of business debts with balances and payments')}
  if(A.purpose==='build')add('Plans, budget, and construction schedule; contractor contract or bids; permits and approvals');
  if(A.purpose==='rehab')add('Scope of work, budget, and timeline for the rehab');
  if(/Hotel/.test(A.ptype||''))add('Last 3 years of hotel operating reports and any franchise agreement');
  add('Your signature and date on the personal financial statement in this packet');
  return L;
}
function pageNext(){
  var h='<section class="pg">'+pgHead('What to gather next')+'<h1 style="font-size:15pt">What to gather next</h1><p class="lede">A lender will want paper to back up the numbers in this packet. Start with the items below. You do not need everything before we talk.</p><ul class="chk">';
  docList().forEach(function(d){h+='<li><span class="bx'+(d.st==='have'?' on':'')+'"></span><span>'+esc(d.t)+(d.st==='have'?' <i>You have this</i>':(d.st==='need'?' <i>Still needed</i>':''))+'</span></li>'});
  h+='</ul><h2>What happens next</h2><p>Our team reviews this packet and calls you to go over initial options. If it looks like a fit, we ask for the documents above and take the deal to the lenders and capital sources that match it. Questions any time: Alan Blood, Managing Partner, '+BRAND_PHONE+', alanblood@bluridgefunding.com.</p>';
  return h+pgFoot(4,4)+'</section>';
}
function packetHTML(){return '<div class="pk">'+pageDeal()+pageIncome()+pagePfs()+pageNext()+'</div>'}

/* ---------- summary text and facts, used by the server ---------- */
function facts(){
  var c=calc(),pi=A.use!=='own'?propInc():null,bi=A.use!=='rent'?bizInc():null,pc=pfsCalc();
  return {headline:headline(),closing:closingText(),loanRequested:c.loanAmt==null?'':c.loanAmt,valueOrPrice:c.basis==null?'':c.basis,ltv:c.ltv==null?'':c.ltv,
    noi:pi?Math.round(pi.noi):'',dscr:pi&&pi.dscr!=null?Math.round(pi.dscr*100)/100:(bi&&bi.dscr!=null?Math.round(bi.dscr*100)/100:''),bizCashFlow:bi?Math.round(bi.cfa):'',
    totalAssets:pc.any?Math.round(pc.ta):'',totalLiabilities:pc.any?Math.round(pc.td):'',netWorth:pc.any?Math.round(pc.nw):'',annualIncome:pc.inc?Math.round(pc.inc):'',asOf:today(),
    address:[A.addr,A.city,A.state].filter(Boolean).join(', ')};
}
function plain(){
  var c=calc(),pi=A.use!=='own'?propInc():null,bi=A.use!=='rent'?bizInc():null,pc=pfsCalc(),L=[];
  L.push('LOAN PACKET');L.push('Contact: '+[A.name,A.role].filter(Boolean).join(', ')+' | '+(A.phone||'')+' | '+(A.email||''));L.push('Consent to be contacted: '+(A.consent?'Yes':'No'));L.push('');
  L.push('DEAL');L.push(headline());L.push(lede());
  if(c.ltv!=null)L.push((proj()?'LTC: ':'LTV: ')+c.ltv+'%');
  if(A.goal)L.push('Goal: '+A.goal);if(A.rank&&A.rank.length)L.push('Priorities: '+A.rank.map(function(n,i){return (i+1)+' '+n}).join(', '));
  L.push('');L.push('INCOME');
  if(pi)L.push('Property: income '+usd(pi.egi)+', costs '+usd(pi.opex)+', NOI '+usd(pi.noi)+(pi.dscr!=null?', est. coverage '+ratio(pi.dscr):''));else if(A.use!=='own')L.push('Property income: not provided');
  if(bi)L.push('Business: sales '+usd(bi.rev)+', cash flow after owner pay '+usd(bi.cfa)+(bi.dscr!=null?', est. coverage '+ratio(bi.dscr):''));else if(A.use!=='rent')L.push('Business income: not provided');
  L.push('');L.push('FINANCES');
  if(pc.any)L.push('Assets '+usd(pc.ta)+', liabilities '+usd(pc.td)+', net worth '+usd(pc.nw)+', yearly income '+usd(pc.inc)+', real estate listed '+(A.props||[]).length);else L.push('Personal financial statement: not provided');
  L.push('');L.push('Prepared from borrower-provided estimates. Not verified.');
  return L.join('\n');
}

/* ---------- done ---------- */
function doneStep(){
  var sub=A._emailed?'We emailed a PDF copy to '+esc(A.email)+'. Our team is reviewing your packet and will contact you to go over initial options.':'Our team is reviewing your packet and will contact you to go over initial options. We could not email your copy, so please save it as a PDF below.';
  return '<section class="keep"><div style="margin-top:36px"><h2 class="sec" id="stH" tabindex="-1">Your loan packet is ready.</h2><p class="sub">'+sub+'</p></div>'
   +'<div class="stagewrap"><div class="paper">'+packetHTML()+'</div></div>'
   +'<div class="actions"><span></span><button class="btn btn-primary" id="print" type="button">Save as PDF</button></div>'
   +'<p class="note">Sign and date the personal financial statement page before you send it to a lender. <button class="btn-text" id="clear" type="button" style="min-height:44px;text-decoration:underline">Clear my answers from this device</button></p></section>';
}
function printIt(){document.body.classList.add('printing');var done=function(){document.body.classList.remove('printing');window.removeEventListener('afterprint',done)};window.addEventListener('afterprint',done);setTimeout(function(){window.print()},60)}

/* ---------- sending ---------- */
function post(path,body){
  return fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    .then(function(r){return r.json().catch(function(){return {}}).then(function(j){return {ok:r.ok,status:r.status,j:j}})})
    .catch(function(){return {ok:false,status:0,j:{}}});
}
function gateMsg(r){
  if(r.status===0)return 'We could not reach the server. Check your connection and try again.';
  if(r.status===429)return 'Too many tries. Please wait a few minutes and try again.';
  return (r.j&&r.j.message)||'Something went wrong. Please try again.';
}
var TS_KEY='0x4AAAAAAFyTWmomA3Py0j00';
/* Cloudflare Turnstile: returns a one-use token, or '' if the check could not run. The server decides what to do with an empty token. */
function getTs(){
  return new Promise(function(resolve){
    var done=false,box=null,id=null,tries=0;
    function fin(t){if(done)return;done=true;try{if(window.turnstile&&id!=null)window.turnstile.remove(id)}catch(e){}if(box&&box.parentNode)box.parentNode.removeChild(box);resolve(t||'')}
    (function go(){
      if(done)return;
      if(!window.turnstile){if(++tries>50)return fin('');return setTimeout(go,100)}
      box=document.createElement('div');box.setAttribute('style','position:fixed;left:50%;top:35%;transform:translateX(-50%);z-index:99999');
      document.body.appendChild(box);
      try{id=window.turnstile.render(box,{sitekey:TS_KEY,appearance:'interaction-only',callback:function(t){fin(t)},'error-callback':function(){fin('')},'timeout-callback':function(){fin('')}})}catch(e){fin('')}
      setTimeout(function(){fin('')},60000);
    })();
  });
}
function sendCode(note){
  A._busy=true;A._gateErr=note||'';render();
  getTs().then(function(tk){return post('/code',{kind:'packet',email:A.email,website:($('#hp')&&$('#hp').value)||'',_turnstile:tk})}).then(function(r){
    A._busy=false;
    if(r.ok){A._codeSent=true;A._code='';A._focusCode=true;toast('Code sent')}
    else{A._gateErr=gateMsg(r);A._codeSent=false}
    render();
  });
}
function collect(){
  var ans={};
  Object.keys(A).forEach(function(k){if(k.charAt(0)!=='_'&&k!=='step'&&A[k]!==''&&A[k]!==undefined)ans[k]=A[k]});
  ['iprop','ibiz'].forEach(function(k){G[k].forEach(function(f){if(f.t==='amt'&&A[f.id]!==undefined&&A[f.id]!=='')ans[f.id+'P']=A[f.id+'P']||f.per})});
  return ans;
}
function submitPacket(tok){
  var code=String(A._code||'').replace(/\D/g,'');
  if(!tok&&code.length!==6){A._gateErr='Enter the 6-digit code from your email.';render();var ci=$('#f__code');if(ci)ci.focus();return}
  A._busy=true;A._gateErr='';render();
  post('/submit',{kind:'packet',src:window.brSrc&&window.brSrc(),email:A.email,code:tok?undefined:code,token:tok||undefined,answers:collect(),consent:{given:true,text:CONSENT_TEXT,version:CONSENT_VERSION},website:($('#hp')&&$('#hp').value)||''}).then(function(r){
    A._busy=false;
    if(r.ok){if(r.j&&r.j.token)vset(A.email,r.j.token);A._emailed=!!(r.j&&r.j.emailed);A._codeSent=false;A._code='';A.step=idx('done');A._focus=true;persistNow();render();window.scrollTo({top:0,behavior:'smooth'})}
    else if(r.j&&r.j.error==='token'){vclear();sendCode('For your security, confirm your email again.')}
    else{A._gateErr=gateMsg(r);A._focusCode=!tok;render()}
  });
}

/* ---------- moving between screens ---------- */
function go(i){A._err={};A.step=i;A._focus=true;seed();persistNow();render();window.scrollTo({top:0,behavior:'smooth'})}
/* The first time someone reaches the real estate list on a refinance, add the property they already told us about. */
function seed(){
  if(cur().k!=='pre'||A.reseed||(A.props&&A.props.length))return;
  A.reseed='1';
  if(isOwn()){var pi=propInc(),rent=annual('rent');A.props=[{pn:[A.addr,A.city].filter(Boolean).join(', ')||A.pname||'',pt:A.use==='own'||A.use==='both'?'commercial':'rental',pv:A.value||'',pm:A.purpose==='rehab'?(A.bal||''):(A.bal||''),pp:annual('curpay')!=null?String(Math.round(annual('curpay')/12)):'',pr:rent!=null&&A.use!=='own'?String(Math.round(rent/12)):''}]}
}

/* ---------- events ---------- */
var root=$('#root');
function setProp(a,val){var q=a.split('.'),i=+q[0];if(!A.props[i])return;A.props[i][q[1]]=val}
root.addEventListener('input',function(e){
  var t=e.target,pa=t.getAttribute&&t.getAttribute('data-p');
  if(pa){setProp(pa,t.value);var w0=t.closest('.field');if(w0&&w0.classList.contains('err')){w0.classList.remove('err');var m0=$('.msg',w0);if(m0)m0.remove()}updLive();persist();return}
  var k=t.getAttribute&&t.getAttribute('data-k');if(!k||t.type==='checkbox'||t.type==='radio')return;
  A[k]=t.value;
  if(k==='email'&&A._codeSent){A._codeSent=false;A._code='';render();var ee=$('#f_email');if(ee){ee.focus();try{ee.setSelectionRange(ee.value.length,ee.value.length)}catch(x){}}return}
  var w=t.closest('[data-f]');if(w&&w.classList.contains('err')){w.classList.remove('err');var m=$('.msg',w);if(m)m.remove();if(A._err)delete A._err[k]}
  updLive();persist();
  if(k==='email'&&cur().k==='send'){var nb=$('#next');if(nb&&!A._busy)nb.textContent=gateLabel()}
});
root.addEventListener('change',function(e){
  var t=e.target,pa=t.getAttribute&&t.getAttribute('data-p');
  if(pa){setProp(pa,t.value);persist();return}
  var k=t.getAttribute&&t.getAttribute('data-k');if(!k)return;
  A[k]=(t.type==='checkbox')?(t.checked?'yes':''):t.value;
  if(A._err)delete A._err[k];
  var d=defOf(k);
  if(t.type==='checkbox'){var w=t.closest('[data-f]');if(w){var m=$('.msg',w);if(m)m.remove();w.classList.remove('err')}}
  if(d&&d.re){render()}else updLive();
  persist();
});
root.addEventListener('blur',function(e){
  var t=e.target;if(!t||!t.getAttribute)return;var tp=t.getAttribute('data-t');if(!tp||t.value.trim()==='')return;
  var n=num(t.value);if(n==null||!isNum(t.value))return;
  t.value=tp==='int'?String(Math.round(n)):n.toLocaleString('en-US');
  var pa=t.getAttribute('data-p');if(pa)setProp(pa,t.value);else if(t.getAttribute('data-k'))A[t.getAttribute('data-k')]=t.value;
},true);
root.addEventListener('click',function(e){
  var b=e.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-rk')){var nm=b.getAttribute('data-rk'),r=(A.rank||[]).slice(),i=r.indexOf(nm);if(i>-1)r.splice(i,1);else r.push(nm);A.rank=r;$('.rankwrap').innerHTML=rankHTML();var nb=$('.rankwrap [data-rk="'+nm+'"]');if(nb)nb.focus();persist();return}
  if(b.id==='clearrank'){A.rank=[];$('.rankwrap').innerHTML=rankHTML();persist();return}
  if(b.id==='addp'){A.props=A.props||[];if(A.props.length<25){A.props.push({pn:'',pt:'',pv:'',pm:'',pp:'',pr:''});render();var ni=$('#p'+(A.props.length-1)+'pn');if(ni)ni.focus()}return}
  if(b.hasAttribute('data-rm')){A.props.splice(+b.getAttribute('data-rm'),1);A._err={};persist();render();return}
  if(b.hasAttribute('data-go')){go(idx(b.getAttribute('data-go')));return}
  if(b.id==='skip'){var p=cur().p,j=A.step;while(j<SC.length-1&&(SC[j].p===p||!isVis(j)))j++;go(j);return}
  if(b.id==='next'){
    if(cur().k!=='review'&&!validate()){render();var f=$('.field.err input,.field.err select,.field.err textarea,.field.err .choice input');if(f)f.focus();return}
    A._err={};
    if(cur().k==='send'){if(A._busy)return;if(A._codeSent)submitPacket();else{var tk=vget(A.email);if(tk)submitPacket(tk);else sendCode()}return}
    go(nextVis(A.step));return;
  }
  if(b.id==='back'){go(prevVis(A.step));return}
  if(b.id==='resume'){Object.keys(SAVED.a).forEach(function(k){A[k]=SAVED.a[k]});if(!A.props)A.props=[];SAVED=null;A._focus=true;render();return}
  if(b.id==='fresh'){clearAll();render();return}
  if(b.id==='clear'){if(confirm('Clear everything you entered on this device?')){clearAll();render();window.scrollTo({top:0});toast('Cleared')}return}
  if(b.id==='print'){printIt();return}
  if(b.id==='resend'){if(!A._busy)sendCode()}
});
/* The server loads this page, hands it the checked answers, and prints the result. */
window.__bluridgeRender=function(ans){
  Object.keys(A).forEach(function(k){delete A[k]});Object.keys(ans||{}).forEach(function(k){A[k]=ans[k]});if(!A.props)A.props=[];
  A.step=idx('done');SAVED=null;render();return {summary:plain(),facts:facts()};
};
render();
})();
