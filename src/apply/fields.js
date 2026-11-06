
/* ---------- small helpers ---------- */
function $(s,r){return (r||document).querySelector(s)}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
/* Forgiving number reader: "$1,250,000", "1.2m" and "450k" all work. Returns null when there is nothing usable. */
function num(v){
  var s=String(v==null?'':v).trim().toLowerCase().replace(/[$,%\s]/g,'');if(!s)return null;
  var m=/^(-?\d*\.?\d+)([km])?$/.exec(s);
  if(m){var n=parseFloat(m[1]);if(m[2]==='k')n*=1e3;if(m[2]==='m')n*=1e6;return n}
  var f=parseFloat(s.replace(/[^0-9.\-]/g,''));return isNaN(f)?null:f;
}
function isNum(v){var s=String(v==null?'':v).trim().toLowerCase().replace(/[$,%\s]/g,'');return /^-?\d*\.?\d+[km]?$/.test(s)}
function usd(n){if(n==null||isNaN(n))return null;var r=Math.round(Math.abs(n));return (n<0&&r!==0?'-':'')+'$'+r.toLocaleString('en-US')}
function short(n){if(n==null)return null;var a=Math.abs(n),s=n<0?'-':'';if(a>=1e6)return s+'$'+(Math.round(a/1e4)/100)+'M';if(a>=1e3)return s+'$'+Math.round(a/1e3)+'K';return s+'$'+Math.round(a)}
function toast(m){var t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(function(){t.classList.remove('on')},2000)}
function today(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
function longDate(iso){var d=new Date((iso||today())+'T00:00:00');return isNaN(d)?'':d.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}

/* ---------- field definitions ---------- */
/* t = text|tel|email|date|money|pct|int|select|radio|area|check|rank|amt|note
   amt is a dollar amount with a "per month / per year" choice, because people know some bills by the month and others by the year. */
var PER=[['m','per month'],['y','per year']];
function amt(id,l,per,o){var f={id:id,l:l,t:'amt',per:per,opt:1};if(o)for(var k in o)f[k]=o[k];return f}
function mon(id,l,hint,o){var f={id:id,l:l,t:'money',opt:1,hint:hint||''};if(o)for(var k in o)f[k]=o[k];return f}
function yn(id,l,o){var f={id:id,l:l,t:'radio',c:'c2',o:YN,opt:1,re:1,full:1};if(o)for(var k in o)f[k]=o[k];return f}
var DOCQ=[['Yes','Yes'],['No','Not yet'],['Not sure','Not sure']];

var G={};
(function(){
  var a=F[0],b=F[1],i=0;for(;i<b.length;i++)if(b[i].id==='ltype')break;
  G.what=a;G.nums=b.slice(0,i);G.timing=b.slice(i);
  /* a few of the request's questions are flagged so the page redraws when they change */
  ['purpose','rtype','cstat','ptype','use','ltype','lprior','appr','openapp','rarea','prosp'].forEach(function(id){[G.what,G.nums,G.timing].forEach(function(g){g.forEach(function(f){if(f.id===id)f.re=1})})});
})();

G.iprop=[
 {id:'occ',l:'How much of the space is rented today?',t:'select',o:OCC,opt:1,show:function(){return A.purpose!=='build'}},
 {id:'occyr',l:'Has it been rented at about that level for the last 12 months?',t:'radio',c:'c2',o:[['Yes','Yes'],['No','No, less than 12 months']],opt:1,show:function(){return A.purpose!=='build'&&!!A.occ&&A.occ!=='Not yet leased'}},
 amt('rent',function(){return A.purpose==='build'?'Rent you expect each month when it is finished':(pur()?'Rent the property brings in each month':'Rent you collect each month')},'m',{full:1,hint:'Add up the rent from every tenant. If it changes from month to month, use an average.',how:'Look at your rent roll, which is a list of each tenant with their rent. For a property you are buying, the seller or broker can give you the current rent roll.'}),
 {id:'rbasis',l:'Does that rent figure already leave out the empty space?',t:'radio',c:'c1',o:[['actual','Yes. It is what the property really collects, empty space included'],['full','No. It is what we would collect if every space were rented']],opt:1,re:1,full:1,show:function(){return A.purpose!=='build'}},
 {id:'vacpct',l:'How much of the time do you expect space to sit empty?',t:'pct',opt:1,show:function(){return A.purpose==='build'||A.rbasis==='full'},hint:'Your best guess. Lenders usually assume at least 5%. We use 5% if you leave this blank.'},
 amt('oinc','Other income','m',{hint:'Laundry, parking, storage, late fees, or tenants paying you back for utilities or taxes.'}),
 {id:'n1',t:'note',full:1,l:'Now the cost of running the property. Skip anything you do not pay.'},
 amt('tax','Property taxes','y',{how:'It is on the county property tax bill. If you are buying, ask the seller or broker.'}),
 amt('ins','Insurance','y'),
 amt('util','Utilities you pay','m',{hint:'Water, sewer, trash, gas, and electric that the owner pays. Skip what tenants pay directly.'}),
 amt('rep','Repairs, maintenance, and cleaning','y'),
 amt('staff','Pay for on-site staff','y',{hint:'Managers, maintenance, or front-desk staff paid by the property. Skip if none.'}),
 amt('svc','Landscaping, snow removal, and pest control','m'),
 amt('oexp','Anything else it costs to run','y'),
 {id:'mgmt',l:'Management fee, as a percent of rent',t:'pct',opt:1,hint:'What you pay a management company. Enter 0 if you manage it yourself. Lenders often assume 4% to 5% either way.'},
 amt('curpay','Current loan payment','m',{show:function(){return hasLoan()},hint:'Principal and interest only. Leave out taxes and insurance.'}),
 {id:'n2',t:'note',full:1,l:'Two quick questions so we know what to ask for next.'},
 {id:'hasrr',l:'Do you have a current rent roll?',t:'radio',c:'c3',o:DOCQ,opt:1,full:1,how:'A rent roll lists each tenant or unit, the rent, and when the lease ends. Property managers and sellers usually have one.'},
 {id:'hast12',l:'Do you have a report of the last 12 months of income and expenses?',t:'radio',c:'c3',o:DOCQ,opt:1,full:1,show:function(){return A.purpose!=='build'}}
];

G.ibiz=[
 {id:'biz',l:'What does the business do?',t:'text',full:1,opt:1,ph:'Example: dental practice, auto repair shop, restaurant'},
 {id:'bizyrs',l:'Years in business',t:'select',o:BIZYRS,opt:1},
 {id:'bperiod',l:'Which period are these numbers for?',t:'select',o:['Last full calendar year','Last 12 months','Next 12 months (projected)'],opt:1},
 amt('brev','Total sales (revenue)','y',{full:1,hint:'Everything customers paid you, before any costs.',how:'On a business tax return this is usually the first line. Your profit and loss report shows it as total income or total sales.'}),
 amt('bprev','Total sales the year before','y',{hint:'Lets us see whether the business is growing.'}),
 amt('bcogs','Cost of what you sell','y',{hint:'Materials, products, supplies, and subcontractors. Skip if you sell your time or services with no direct costs.'}),
 amt('bpay','Pay for employees (not owners)','y',{hint:'Wages plus payroll taxes and benefits.'}),
 amt('brent','Rent the business pays for its space today','m',{hint:'Enter 0 if the business already owns where it operates.'}),
 amt('bother','Everything else it costs to run','y',{hint:'Utilities, insurance, advertising, software, vehicles, supplies, and fees.'}),
 amt('bowner','What the owners pay themselves','y',{hint:'Salary and regular draws for you and any partners.'}),
 amt('bint','Interest on business loans','y',{hint:'The interest part only, not the principal.'}),
 amt('bdep','Depreciation and amortization','y',{hint:'A paper expense on a tax return. It is not cash you spent.'}),
 amt('badd','One-time or personal costs paid through the business','y',{full:1,hint:'For example a one-time legal bill or a family vehicle. A lender may add these back to your profit.'}),
 {id:'n3',t:'note',full:1,l:'Two quick questions so we know what to ask for next.'},
 {id:'hasbret',l:'Do you have the last 2 to 3 years of business tax returns?',t:'radio',c:'c3',o:DOCQ,opt:1,full:1},
 {id:'haspl',l:'Do you have a profit and loss report for this year so far?',t:'radio',c:'c3',o:DOCQ,opt:1,full:1}
];

G.you=[
 {id:'entity',l:'Borrowing entity',t:'text',opt:1,full:1,ph:'Name of the LLC or company that will own the property, if any'},
 {id:'credit',l:'Your credit score (estimate)',t:'select',o:CREDIT,req:'Choose a range.',hint:'The owner or guarantor with the largest stake. A guess is fine.'},
 yn('hist','Any bankruptcy or foreclosure in the last 7 years?'),
 yn('late','Any late payments in the last 2 years?'),
 {id:'histd',l:'Brief explanation of the circumstances',t:'text',opt:1,full:1,show:function(){return A.hist==='Yes'||A.late==='Yes'}},
 {id:'goal',l:'What is the goal of this deal?',t:'area',full:1,opt:1,ph:'e.g. Acquire a stabilized 24-unit and lock long-term financing; or bridge a value-add until it stabilizes.'},
 {id:'rank',l:'What matters most on this deal? Tap in order of importance.',t:'rank',full:1,opt:1},
 {id:'notes',l:'Anything else we should know about this deal?',t:'area',full:1,opt:1,ph:'Condition, recent improvements, tenant situation, prior declines, or anything unusual.'}
];

G.pcash=[
 mon('cash','Cash and bank accounts','Add up your checking, savings, and money market accounts, plus cash on hand.'),
 mon('stocks','Stocks and bonds','Investments you could sell on any business day, outside retirement accounts.'),
 mon('retire','Retirement accounts (401k, IRA)','The current balance of your 401(k), IRA, and similar accounts.'),
 mon('lifeins','Cash value of life insurance','The amount you would get if you cashed the policy in today. Not the death benefit.')
];
G.pother=[
 mon('recv','Money owed to you','Loans you made to others and unpaid customer invoices.'),
 mon('related','Money owed to you by family or partners','Money relatives or business partners owe you that you expect to collect.'),
 mon('veh','Vehicles','Cars, trucks, boats, and RVs, at what they would sell for today.'),
 mon('mach','Business equipment','Tools, machinery, and equipment you or your business own, at what they would resell for.'),
 mon('pers','Furniture and personal property','At what you could sell it for used, not what it cost new.'),
 mon('oth','Anything else of value','Anything that is not listed above.'),
 {id:'othd',l:'What is the "anything else"?',t:'text',opt:1,full:1,show:function(){return num(A.oth)!=null&&num(A.oth)!==0}}
];
G.powe=[
 mon('cc','Credit cards and lines of credit','Use what you owe today.'),
 mon('inst','Car and installment loans','Loans you repay with a fixed payment, like a car loan or boat loan.'),
 mon('notespay','Loans from banks, family, or friends','Business loans, personal loans, and money borrowed from family or friends. Do not repeat mortgages you listed under real estate.'),
 mon('taxowed','Unpaid taxes','Income, property, or payroll taxes you owe and have not paid yet.'),
 mon('lifeloans','Loans against life insurance','Money you borrowed against the cash value of a policy.'),
 mon('odebt','Any other debts','Any debt that is not listed above.'),
 {id:'odebtd',l:'What are the "other debts"?',t:'text',opt:1,full:1,show:function(){return num(A.odebt)!=null&&num(A.odebt)!==0}}
];
G.pinc=[
 mon('isal','Salary and wages, per year','Your yearly pay before taxes.'),
 mon('iinv','Investment income, per year','Interest, dividends, and gains you receive in a year.'),
 mon('ioth','Other income, per year','Pensions, business distributions, and anything else you earn in a year.'),
 {id:'n4',t:'note',full:1,l:'Rent from the properties you list under real estate is counted automatically.'},
 yn('cosign','Have you co-signed or guaranteed a loan for someone else?'),
 mon('cosamt','Total amount of those loans','If the borrower stops paying, the lender can ask you for this amount.',{show:function(){return A.cosign==='Yes'}}),
 yn('claims','Are there any lawsuits or legal claims against you?'),
 mon('clamt','Amount claimed','The total the other side is asking for.',{show:function(){return A.claims==='Yes'}}),
 yn('judg','Do you have any unpaid court judgments or tax liens?'),
 {id:'judgd',l:'Tell us briefly what they are',t:'text',opt:1,full:1,show:function(){return A.judg==='Yes'}}
];
G.send=[
 {id:'name',l:'Your name',t:'text',req:'Add your name.'},
 {id:'role',l:'Your role',t:'select',o:ROLE,req:'Choose your role.'},
 {id:'email',l:'Email',t:'email',req:'Add a valid email.'},
 {id:'phone',l:'Phone',t:'tel',req:'Add a phone number.'},
 {id:'consent',l:CONSENT_TEXT,t:'check',full:1,req:'Check the box to send your packet.'}
];
