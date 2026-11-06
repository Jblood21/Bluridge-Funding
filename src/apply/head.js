(function(){
'use strict';
var API='/api';
var PRIVACY_URL='https://bluridgefunding.com/privacy/';   /* address of the privacy policy */
var CONSENT_VERSION='2026-11.1';                          /* change this whenever the consent or privacy words change */
var CONSENT_TEXT='@@CONSENT@@';
var BRAND_PHONE='385-220-5352';                           /* the number in this page's header and footer */
var LOGO='@@LOGO@@';
var ILLUS_RATE=7.5,ILLUS_YEARS=25;                        /* the sample loan terms behind every "estimated debt coverage" figure */
/* One confirmed-email pass is shared with the other tools, because they all live at the same address. */
var VT_KEY='bluridge.pass';
function vget(email){try{var o=JSON.parse(localStorage.getItem(VT_KEY)||'null');if(o&&o.e===String(email||'').trim().toLowerCase()&&o.t&&o.x>Date.now())return o.t}catch(e){}return ''}
function vset(email,tok){try{var m=/^v1\.(\d+)\./.exec(tok||'');localStorage.setItem(VT_KEY,JSON.stringify({e:String(email||'').trim().toLowerCase(),t:tok,x:m?Number(m[1])*1000:Date.now()+86400000}))}catch(e){}}
function vclear(){try{localStorage.removeItem(VT_KEY)}catch(e){}}

var A={step:0,props:[]};
var KEY='bluridge.packet.v1',TTL=30*24*3600*1000;
var SAVED=load();
function load(){try{var j=JSON.parse(localStorage.getItem(KEY));if(j&&j.a&&Date.now()-j.t<TTL)return j;localStorage.removeItem(KEY)}catch(e){}return null}
function persistNow(){try{var o={};Object.keys(A).forEach(function(k){if(k.charAt(0)!=='_'&&k!=='step'&&A[k]!==''&&A[k]!==undefined)o[k]=A[k]});if(Object.keys(o).length<=1&&!(o.props&&o.props.length))return;o.step=Math.min(A.step,idx('send'));localStorage.setItem(KEY,JSON.stringify({t:Date.now(),a:o}))}catch(e){}}
var tmr;function persist(){clearTimeout(tmr);tmr=setTimeout(persistNow,300)}
function clearAll(){try{localStorage.removeItem(KEY)}catch(e){}Object.keys(A).forEach(function(k){delete A[k]});A.step=0;A.props=[];SAVED=null}
