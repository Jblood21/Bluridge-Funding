(function(){try{var K='br_src',L=localStorage,P=new URLSearchParams(location.search),G=function(n){return(P.get(n)||'').slice(0,80)},C={s:G('utm_source'),m:G('utm_medium'),c:G('utm_campaign'),r:'',l:location.pathname.slice(0,100),t:Date.now()};try{var H=document.referrer&&new URL(document.referrer).hostname;if(H&&H!==location.hostname)C.r=H.slice(0,80)}catch(e){}var O=null;try{O=JSON.parse(L.getItem(K)||'null')}catch(e){}var tagged=function(x){return x&&(x.s||x.m||x.c||x.r)};if(!O||Date.now()-O.t>2592e6||(!tagged(O)&&tagged(C)))L.setItem(K,JSON.stringify(C))}catch(e){}window.brSrc=function(){try{var x=JSON.parse(localStorage.getItem('br_src')||'null');if(x)delete x.t;return x}catch(e){return null}}})();

/* Subtle reveal on scroll: one short fade-up per block, once. Skipped for reduced motion. */
(function(){try{
if(!('IntersectionObserver' in window)||window.matchMedia('(prefers-reduced-motion:reduce)').matches)return;
var els=document.querySelectorAll('.section-head,.card,.principal-photo,.cta-band,.answer,.proof,table.params');
if(!els.length)return;document.documentElement.classList.add('mo');
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px',threshold:.08});
els.forEach(function(el,i){el.style.setProperty('--d',(i%3)*70+'ms');io.observe(el)});
}catch(e){}})();
